-- ============================================================================
-- 星语飞船：CloudBase → Supabase 后端迁移
-- 日期：2026-12-09
-- 来源：归档 migrations/ + functions/（CloudBase PostgreSQL + Node Event 函数）
-- 目标：Supabase 项目 starship-message（ref zjtdvaqgpskpexygvbkn，新加坡）
-- 范围：只迁移结构与后端行为；不迁移 CloudBase 现有业务数据。
--      Supabase 现有 games 数据（TEST99 等）原样保留。
-- 执行：Supabase 控制台 SQL Editor，粘贴全文执行。幂等，可重复执行。
--
-- 架构说明：
--   浏览器不直连业务表。四个业务入口是 SECURITY DEFINER 的 RPC
--   （create_game / get_game / post_score / get_best_score），以 postgres
--   身份运行、绕过 RLS；anon 只能 EXECUTE 这些 RPC，不能读写表。
--   service role 不进入浏览器。
--   Origin/Referer 检查无法在 Postgres RPC 内复现（PostgREST 不转发
--   这些头），由 RLS + 服务端校验 + 限流替代；与 v11 Supabase 版一致。
--   限流键指纹取自 PostgREST 转发的 request.headers（X-Forwarded-For +
--   Referer/Origin host）；取不到 IP 时退化为全局桶并放宽限额。
-- ============================================================================

-- ---------- 0. 删除旧版 create_game / get_game / increment_clears ----------
-- v11 的 create_game 带 p_code（10 参数，客户端生成邀请码），新版 9 参数、
-- 服务端生成邀请码；v11 的 get_game 返回行类型，新版返回 jsonb。
-- CREATE OR REPLACE 只能替换同签名同返回类型的函数，所以先删掉旧重载。
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('create_game', 'get_game', 'increment_clears')
  LOOP
    EXECUTE 'DROP FUNCTION ' || r.oid::regprocedure;
  END LOOP;
END $$;

-- ---------- 1. games 表：补齐 CloudBase 结构 ----------
ALTER TABLE public.games
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS games_created_at_idx
  ON public.games (created_at DESC);

-- 补齐 CHECK 约束（已存在的跳过；已有数据不满足某条时只记 NOTICE，不中断）。
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('games_message_length_check', 'CHECK (char_length(btrim(message)) BETWEEN 1 AND 2000)'),
    ('games_recipient_length_check', 'CHECK (char_length(btrim(recipient)) BETWEEN 0 AND 32)'),
    ('games_author_length_check', 'CHECK (char_length(btrim(author)) BETWEEN 0 AND 32)'),
    ('games_difficulty_check', 'CHECK (difficulty IN (''easy'', ''medium'', ''hard'', ''challenge''))'),
    ('games_rocket_type_check', 'CHECK (rocket_type IN (''classic'', ''cartoon'', ''future''))'),
    ('games_background_type_check', 'CHECK (background_type IN (''nebula'', ''aurora'', ''cloud''))'),
    ('games_planet_type_check', 'CHECK (planet_type IN (''earth'', ''pink'', ''crystal''))'),
    ('games_music_style_check', 'CHECK (music_style IN (''lively'', ''romantic'', ''epic''))'),
    ('games_clears_non_negative_check', 'CHECK (clears >= 0)'),
    ('games_code_format_check', 'CHECK (code ~ ''^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$'')')
  ) AS t(name, def) LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = c.name AND conrelid = 'public.games'::regclass
    ) THEN
      BEGIN
        EXECUTE 'ALTER TABLE public.games ADD CONSTRAINT ' || quote_ident(c.name) || ' ' || c.def;
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'games constraint % not added (existing data?): %', c.name, SQLERRM;
      END;
    END IF;
  END LOOP;
END $$;

ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.games FROM anon, authenticated, PUBLIC;

-- ---------- 2. score_records：每局分数明细 ----------
CREATE TABLE IF NOT EXISTS public.score_records (
  id bigserial PRIMARY KEY,
  code varchar(6) NOT NULL,
  difficulty varchar(16) NOT NULL DEFAULT 'medium',
  score integer NOT NULL,
  duration_seconds numeric NOT NULL DEFAULT 0,
  distance numeric NOT NULL DEFAULT 0,
  hits integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT score_records_score_non_negative_check CHECK (score >= 0),
  CONSTRAINT score_records_duration_non_negative_check CHECK (duration_seconds >= 0),
  CONSTRAINT score_records_distance_non_negative_check CHECK (distance >= 0),
  CONSTRAINT score_records_hits_non_negative_check CHECK (hits >= 0),
  CONSTRAINT score_records_difficulty_check CHECK (difficulty IN ('easy', 'medium', 'hard', 'challenge'))
);

CREATE INDEX IF NOT EXISTS score_records_score_desc_idx
  ON public.score_records (score DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS score_records_code_idx
  ON public.score_records (code);

ALTER TABLE public.score_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.score_records FROM anon, authenticated, PUBLIC;

-- ---------- 3. score_best_summary：最高分汇总缓存 ----------
CREATE TABLE IF NOT EXISTS public.score_best_summary (
  scope_key varchar(6) NOT NULL,
  score integer NOT NULL,
  difficulty varchar(16) NOT NULL DEFAULT 'medium',
  code varchar(6) NOT NULL,
  record_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scope_key),
  CONSTRAINT score_best_summary_score_non_negative_check CHECK (score >= 0),
  CONSTRAINT score_best_summary_difficulty_check CHECK (difficulty IN ('easy', 'medium', 'hard', 'challenge'))
);

CREATE INDEX IF NOT EXISTS score_best_summary_score_desc_idx
  ON public.score_best_summary (score DESC, updated_at DESC);

ALTER TABLE public.score_best_summary ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.score_best_summary FROM anon, authenticated, PUBLIC;

-- ---------- 4. request_rate_limits：服务端限流计数器 ----------
CREATE TABLE IF NOT EXISTS public.request_rate_limits (
  key text PRIMARY KEY,
  count integer NOT NULL DEFAULT 1,
  reset_at timestamptz NOT NULL
);

ALTER TABLE public.request_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.request_rate_limits FROM anon, authenticated, PUBLIC;

-- ---------- 5. 限流函数（CloudBase 20261206081200 原样，改为 DEFINER） ----------
CREATE OR REPLACE FUNCTION public.check_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_count integer;
BEGIN
  INSERT INTO public.request_rate_limits AS rl (key, count, reset_at)
  VALUES (p_key, 1, now() + make_interval(secs => p_window_seconds))
  ON CONFLICT (key) DO UPDATE SET
    count = CASE WHEN rl.reset_at <= now() THEN 1 ELSE rl.count + 1 END,
    reset_at = CASE WHEN rl.reset_at <= now() THEN now() + make_interval(secs => p_window_seconds) ELSE rl.reset_at END
  RETURNING count INTO v_count;

  RETURN v_count <= p_limit;
END;
$$;

-- ---------- 6. 客户端指纹（内部辅助；PostgREST 转发的请求头） ----------
-- 从 request.headers 取 X-Forwarded-For 首个 IP + Referer/Origin 的 host。
-- 直连 psql / SQL Editor 时没有这些头，返回 'anon|'，调用方据此放宽限额。
CREATE OR REPLACE FUNCTION public._sm_fingerprint()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
AS $$
DECLARE
  v_headers jsonb;
  v_ip text;
  v_ref text;
  v_host text;
BEGIN
  BEGIN
    v_headers := current_setting('request.headers', true)::jsonb;
  EXCEPTION WHEN OTHERS THEN
    v_headers := NULL;
  END;
  IF v_headers IS NOT NULL THEN
    v_ip := coalesce(v_headers ->> 'x-forwarded-for', v_headers ->> 'x-real-ip');
    IF v_ip IS NOT NULL AND v_ip <> '' THEN
      v_ip := btrim(split_part(v_ip, ',', 1));
    END IF;
    v_ref := coalesce(v_headers ->> 'referer', v_headers ->> 'origin');
    IF v_ref IS NOT NULL AND v_ref <> '' THEN
      v_host := substring(v_ref from '^[A-Za-z][A-Za-z0-9+.-]*://([^/:?#]+)');
      IF v_host IS NULL OR v_host = '' THEN v_host := v_ref; END IF;
    END IF;
  END IF;
  IF v_ip IS NULL OR v_ip = '' THEN v_ip := 'anon'; END IF;
  RETURN v_ip || '|' || coalesce(v_host, '');
END;
$$;

-- ---------- 7. 通关次数原子递增（CloudBase 20261206080500） ----------
CREATE OR REPLACE FUNCTION public.increment_game_clear(p_code text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_clears integer;
BEGIN
  UPDATE public.games
  SET clears = clears + 1,
      updated_at = now()
  WHERE code = p_code
  RETURNING clears INTO v_clears;

  RETURN v_clears;
END;
$$;

-- v11 旧名保留（同行为，供旧客户端 / 本地 server.py 兼容）。
CREATE OR REPLACE FUNCTION public.increment_clears(p_code text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  RETURN public.increment_game_clear(p_code);
END;
$$;

-- ---------- 8. create_game：创建邀请信件（CloudBase createGame 行为） ----------
-- 服务端生成 6 位邀请码；唯一冲突重试最多 20 次。
-- 入参、出参、校验、限流与 CloudBase 版一致；返回 { ok, code } 或 { ok:false, error }。
CREATE OR REPLACE FUNCTION public.create_game(
  p_message text,
  p_recipient text DEFAULT '',
  p_author text DEFAULT '',
  p_difficulty text DEFAULT 'medium',
  p_rocket_type text DEFAULT 'classic',
  p_background_type text DEFAULT 'nebula',
  p_planet_type text DEFAULT 'earth',
  p_music_style text DEFAULT 'lively',
  p_assist_mode boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_message text;
  v_recipient text;
  v_author text;
  v_difficulty text;
  v_rocket_type text;
  v_background_type text;
  v_planet_type text;
  v_music_style text;
  v_assist boolean;
  v_fp text;
  v_limit integer;
  v_allowed boolean;
  v_code text;
  v_attempt integer;
  v_i integer;
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
BEGIN
  -- 归一化：压缩空白、去首尾、截断（与 CloudBase security.normalizeGameInput 一致）
  v_message := btrim(left(regexp_replace(coalesce(p_message, ''), '\s+', ' ', 'g'), 2000));
  v_recipient := btrim(left(regexp_replace(coalesce(p_recipient, ''), '\s+', ' ', 'g'), 32));
  v_author := btrim(left(regexp_replace(coalesce(p_author, ''), '\s+', ' ', 'g'), 32));
  v_difficulty := CASE WHEN coalesce(p_difficulty, '') IN ('easy', 'medium', 'hard', 'challenge') THEN p_difficulty ELSE 'medium' END;
  v_rocket_type := CASE WHEN coalesce(p_rocket_type, '') IN ('classic', 'cartoon', 'future') THEN p_rocket_type ELSE 'classic' END;
  v_background_type := CASE WHEN coalesce(p_background_type, '') IN ('nebula', 'aurora', 'cloud') THEN p_background_type ELSE 'nebula' END;
  v_planet_type := CASE WHEN coalesce(p_planet_type, '') IN ('earth', 'pink', 'crystal') THEN p_planet_type ELSE 'earth' END;
  v_music_style := CASE WHEN coalesce(p_music_style, '') IN ('lively', 'romantic', 'epic') THEN p_music_style ELSE 'lively' END;
  v_assist := (p_assist_mode IS TRUE);

  IF v_message = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'message_required');
  END IF;

  -- 限流：60 秒窗口，创建 8 次/指纹；无 IP 指纹时放宽为全局 60 次/分钟
  v_fp := public._sm_fingerprint();
  v_limit := CASE WHEN v_fp LIKE 'anon|%' THEN 60 ELSE 8 END;
  v_allowed := public.check_rate_limit('create-game:' || v_fp, v_limit, 60);
  IF NOT v_allowed THEN
    RETURN jsonb_build_object('ok', false, 'error', 'rate_limited');
  END IF;

  FOR v_attempt IN 1..20 LOOP
    v_code := '';
    FOR v_i IN 1..6 LOOP
      v_code := v_code || substr(v_alphabet, 1 + floor(random() * 32)::int, 1);
    END LOOP;
    BEGIN
      INSERT INTO public.games (code, message, recipient, author, difficulty, rocket_type, background_type, planet_type, music_style, assist_mode, clears)
      VALUES (v_code, v_message, v_recipient, v_author, v_difficulty, v_rocket_type, v_background_type, v_planet_type, v_music_style, v_assist, 0);
      RETURN jsonb_build_object('ok', true, 'code', v_code);
    EXCEPTION WHEN unique_violation THEN
      CONTINUE; -- 邀请码已被占用，换一个重试
    WHEN OTHERS THEN
      RETURN jsonb_build_object('ok', false, 'error', 'create_failed');
    END;
  END LOOP;
  RETURN jsonb_build_object('ok', false, 'error', 'code_exhausted');
END;
$$;

-- ---------- 9. get_game：按邀请码读取信件 + 该码最高分（CloudBase getGame 行为） ----------
CREATE OR REPLACE FUNCTION public.get_game(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_code text;
  v_fp text;
  v_allowed boolean;
  r record;
  v_best integer;
BEGIN
  v_code := upper(btrim(coalesce(p_code, '')));
  IF v_code !~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;

  -- 限流：60 秒窗口，读取 24 次/指纹+邀请码
  v_fp := public._sm_fingerprint();
  v_allowed := public.check_rate_limit('get-game:' || v_fp || ':' || v_code, 24, 60);
  IF NOT v_allowed THEN
    RETURN jsonb_build_object('ok', false, 'error', 'rate_limited');
  END IF;

  SELECT * INTO r FROM public.games WHERE code = v_code;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;

  SELECT score INTO v_best FROM public.score_best_summary WHERE scope_key = v_code;

  RETURN jsonb_build_object(
    'ok', true,
    'game', jsonb_build_object(
      'code', r.code,
      'message', r.message,
      'recipient', coalesce(r.recipient, ''),
      'author', coalesce(r.author, ''),
      'difficulty', coalesce(r.difficulty, 'medium'),
      'rocketType', coalesce(r.rocket_type, 'classic'),
      'backgroundType', coalesce(r.background_type, 'nebula'),
      'planetType', coalesce(r.planet_type, 'earth'),
      'musicStyle', coalesce(r.music_style, 'lively'),
      'assistMode', (r.assist_mode IS TRUE),
      'clears', coalesce(r.clears, 0),
      'best', CASE WHEN v_best IS NULL THEN NULL ELSE jsonb_build_object('score', v_best) END
    )
  );
END;
$$;

-- ---------- 10. post_score：提交一局分数（CloudBase postScore 行为） ----------
-- 上限：分数 100000，时长 3600 秒，距离 1000000，击中次数 100。
-- 写入明细，刷新邀请码维度 + 全网 ALL 最高分汇总；cleared 时原子递增 clears。
-- 返回 { ok, id, score, best, globalBest, clears }。
CREATE OR REPLACE FUNCTION public.post_score(
  p_code text,
  p_difficulty text DEFAULT 'medium',
  p_score integer DEFAULT 0,
  p_duration numeric DEFAULT 0,
  p_distance numeric DEFAULT 0,
  p_hits integer DEFAULT 0,
  p_cleared boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_code text;
  v_difficulty text;
  v_score integer;
  v_duration numeric;
  v_distance numeric;
  v_hits integer;
  v_cleared boolean;
  v_id bigint;
  v_code_best integer;
  v_global_best integer;
  v_clears integer;
BEGIN
  v_code := upper(btrim(coalesce(p_code, '')));
  v_difficulty := CASE WHEN coalesce(p_difficulty, '') IN ('easy', 'medium', 'hard', 'challenge') THEN p_difficulty ELSE 'medium' END;
  v_score := floor(coalesce(p_score, 0));
  v_duration := greatest(0, coalesce(p_duration, 0));
  v_distance := greatest(0, coalesce(p_distance, 0));
  v_hits := greatest(0, floor(coalesce(p_hits, 0)));
  v_cleared := (p_cleared IS TRUE);

  IF v_code !~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_code');
  END IF;
  IF v_score <= 0 OR v_score > 100000 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_score');
  END IF;
  IF v_duration > 3600 OR v_distance > 1000000 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_score');
  END IF;
  IF v_hits > 100 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_score');
  END IF;

  BEGIN
    INSERT INTO public.score_records (code, difficulty, score, duration_seconds, distance, hits)
    VALUES (v_code, v_difficulty, v_score, v_duration, v_distance, v_hits)
    RETURNING id INTO v_id;
  EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'error', 'network_error');
  END;

  -- 刷新最高分汇总（原子 upsert；仅当新分更高时更新；并发冲突不让提交失败）
  BEGIN
    INSERT INTO public.score_best_summary AS s (scope_key, score, difficulty, code, record_id, updated_at)
    VALUES (v_code, v_score, v_difficulty, v_code, v_id, now())
    ON CONFLICT (scope_key) DO UPDATE SET
      score = EXCLUDED.score,
      difficulty = EXCLUDED.difficulty,
      code = EXCLUDED.code,
      record_id = EXCLUDED.record_id,
      updated_at = now()
    WHERE EXCLUDED.score > s.score;

    INSERT INTO public.score_best_summary AS s (scope_key, score, difficulty, code, record_id, updated_at)
    VALUES ('ALL', v_score, v_difficulty, v_code, v_id, now())
    ON CONFLICT (scope_key) DO UPDATE SET
      score = EXCLUDED.score,
      difficulty = EXCLUDED.difficulty,
      code = EXCLUDED.code,
      record_id = EXCLUDED.record_id,
      updated_at = now()
    WHERE EXCLUDED.score > s.score;
  EXCEPTION WHEN OTHERS THEN
    NULL; -- 汇总失败不让整局提交失败；下面重读当前汇总返回
  END;

  SELECT score INTO v_code_best FROM public.score_best_summary WHERE scope_key = v_code;
  SELECT score INTO v_global_best FROM public.score_best_summary WHERE scope_key = 'ALL';

  v_clears := NULL;
  IF v_cleared THEN
    BEGIN
      v_clears := public.increment_game_clear(v_code);
    EXCEPTION WHEN OTHERS THEN
      v_clears := NULL;
    END;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_id,
    'score', v_score,
    'best', CASE WHEN v_code_best IS NULL THEN NULL ELSE jsonb_build_object('score', v_code_best) END,
    'globalBest', CASE WHEN v_global_best IS NULL THEN NULL ELSE jsonb_build_object('score', v_global_best) END,
    'clears', v_clears
  );
END;
$$;

-- ---------- 11. get_best_score：查最高分（CloudBase getBestScore 行为） ----------
-- code 为空表示全网最高分；直接查 score_records 明细（与 CloudBase 版一致）。
CREATE OR REPLACE FUNCTION public.get_best_score(p_code text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_code text;
  v_score integer;
BEGIN
  v_code := upper(btrim(coalesce(p_code, '')));
  IF v_code <> '' AND v_code !~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_code');
  END IF;

  IF v_code = '' THEN
    SELECT score INTO v_score FROM public.score_records
    ORDER BY score DESC, created_at ASC LIMIT 1;
  ELSE
    SELECT score INTO v_score FROM public.score_records
    WHERE code = v_code ORDER BY score DESC, created_at ASC LIMIT 1;
  END IF;

  IF v_score IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'record', NULL);
  END IF;
  RETURN jsonb_build_object('ok', true, 'record', jsonb_build_object('score', v_score));
END;
$$;

-- ---------- 12. 权限：浏览器只能调 RPC，不能直连表 ----------
GRANT EXECUTE ON FUNCTION public.create_game(text, text, text, text, text, text, text, text, boolean) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_game(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.post_score(text, text, integer, numeric, numeric, integer, boolean) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_best_score(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_clears(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_game_clear(text) TO anon, authenticated;
-- 限流函数只供服务端 RPC 内部调用，不开放给浏览器：
GRANT EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer) TO service_role;
-- 旧版 save_score_record / get_top_score_record 不创建：现行 postScore 直接读写表（见 MIGRATION_NOTES §3.3）。

-- ---------- 13. 执行后验证（只读查询） ----------
SELECT 'games' AS table_name, count(*)::text AS rows FROM public.games
UNION ALL SELECT 'score_records', count(*)::text FROM public.score_records
UNION ALL SELECT 'score_best_summary', count(*)::text FROM public.score_best_summary
UNION ALL SELECT 'request_rate_limits', count(*)::text FROM public.request_rate_limits
ORDER BY 1;

SELECT p.proname AS rpc, pg_get_function_identity_arguments(p.oid) AS args, p.prosecdef AS security_definer
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('create_game', 'get_game', 'post_score', 'get_best_score', 'increment_clears', 'increment_game_clear', 'check_rate_limit')
ORDER BY 1;
