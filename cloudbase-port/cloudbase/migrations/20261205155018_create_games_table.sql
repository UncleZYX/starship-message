-- 星语飞船：邀请信件表（CloudBase PostgreSQL）
-- 该表仅由后端云函数访问；浏览器不直连本表，因此不向 anon/authenticated 开放业务 GRANT。

CREATE TABLE IF NOT EXISTS public.games (
  code varchar(6) PRIMARY KEY,
  message text NOT NULL,
  recipient text NOT NULL DEFAULT '',
  author text NOT NULL DEFAULT '',
  difficulty varchar(16) NOT NULL DEFAULT 'medium',
  rocket_type varchar(16) NOT NULL DEFAULT 'classic',
  background_type varchar(16) NOT NULL DEFAULT 'nebula',
  planet_type varchar(16) NOT NULL DEFAULT 'earth',
  music_style varchar(16) NOT NULL DEFAULT 'lively',
  assist_mode boolean NOT NULL DEFAULT false,
  clears integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT games_message_length_check CHECK (char_length(btrim(message)) BETWEEN 1 AND 2000),
  CONSTRAINT games_recipient_length_check CHECK (char_length(btrim(recipient)) BETWEEN 0 AND 32),
  CONSTRAINT games_author_length_check CHECK (char_length(btrim(author)) BETWEEN 0 AND 32),
  CONSTRAINT games_difficulty_check CHECK (difficulty IN ('easy', 'medium', 'hard', 'challenge')),
  CONSTRAINT games_rocket_type_check CHECK (rocket_type IN ('classic', 'cartoon', 'future')),
  CONSTRAINT games_background_type_check CHECK (background_type IN ('nebula', 'aurora', 'cloud')),
  CONSTRAINT games_planet_type_check CHECK (planet_type IN ('earth', 'pink', 'crystal')),
  CONSTRAINT games_music_style_check CHECK (music_style IN ('lively', 'romantic', 'epic')),
  CONSTRAINT games_clears_non_negative_check CHECK (clears >= 0),
  CONSTRAINT games_code_format_check CHECK (code ~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$')
);

CREATE INDEX IF NOT EXISTS games_created_at_idx ON public.games (created_at DESC);

ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;

-- 注意：不创建 anon/authenticated 放行策略。云函数以服务端身份做受控读写；
-- 若后续改为浏览器直连表，必须先补齐最小 GRANT 和逐场景 RLS 策略。
