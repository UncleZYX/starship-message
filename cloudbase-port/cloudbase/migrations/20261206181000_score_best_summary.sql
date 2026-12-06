-- 星语飞船：最高分物化汇总表。
-- 明细表 score_records 继续保留每局完整记录；本表只保存每个邀请码及全网的当前最高分，
-- 结算时读取固定汇总行，避免每次对明细表做排序查询。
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

GRANT SELECT, INSERT, UPDATE ON public.score_best_summary TO service_role;

-- 用既有明细表回填汇总：scope_key 为邀请码；全网记录使用固定 ALL。
INSERT INTO public.score_best_summary (scope_key, score, difficulty, code, record_id, created_at, updated_at)
SELECT DISTINCT ON (sr.code)
  sr.code AS scope_key,
  sr.score,
  sr.difficulty,
  sr.code,
  sr.id AS record_id,
  sr.created_at,
  sr.created_at AS updated_at
FROM public.score_records sr
ORDER BY sr.code, sr.score DESC, sr.created_at ASC
ON CONFLICT (scope_key) DO NOTHING;

INSERT INTO public.score_best_summary (scope_key, score, difficulty, code, record_id, created_at, updated_at)
SELECT DISTINCT ON (1)
  'ALL' AS scope_key,
  sr.score,
  sr.difficulty,
  sr.code,
  sr.id AS record_id,
  sr.created_at,
  sr.created_at AS updated_at
FROM public.score_records sr
ORDER BY 1, sr.score DESC, sr.created_at ASC
ON CONFLICT (scope_key) DO NOTHING;
