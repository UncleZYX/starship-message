-- 星语飞船：通关分数记录与全局最高分。
-- 浏览器不直连本表；只通过受控云函数写入、查询。
CREATE TABLE IF NOT EXISTS public.score_records (
  id bigserial PRIMARY KEY,
  code varchar(6) NOT NULL,
  difficulty varchar(16) NOT NULL DEFAULT 'medium',
  score integer NOT NULL,
  duration_seconds numeric NOT NULL DEFAULT 0,
  distance numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT score_records_score_non_negative_check CHECK (score >= 0),
  CONSTRAINT score_records_duration_non_negative_check CHECK (duration_seconds >= 0),
  CONSTRAINT score_records_distance_non_negative_check CHECK (distance >= 0),
  CONSTRAINT score_records_difficulty_check CHECK (difficulty IN ('easy', 'medium', 'hard', 'challenge'))
);

CREATE INDEX IF NOT EXISTS score_records_score_desc_idx ON public.score_records (score DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS score_records_code_idx ON public.score_records (code);

ALTER TABLE public.score_records ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.save_score_record(
  p_code text,
  p_difficulty text,
  p_score integer,
  p_duration numeric,
  p_distance numeric
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_id integer;
BEGIN
  INSERT INTO public.score_records (code, difficulty, score, duration_seconds, distance)
  VALUES (p_code, p_difficulty, p_score, p_duration, p_distance)
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_top_score_record()
RETURNS TABLE(score integer, difficulty text, created_at timestamptz)
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
BEGIN
  RETURN QUERY
  SELECT sr.score, sr.difficulty, sr.created_at
  FROM public.score_records sr
  ORDER BY sr.score DESC, sr.created_at ASC
  LIMIT 1;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_score_record(text, text, integer, numeric, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_top_score_record() TO service_role;
