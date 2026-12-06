-- 通关次数原子递增：在数据库函数内完成 UPDATE + updated_at 刷新，避免先读后写造成并发丢计数。
CREATE OR REPLACE FUNCTION public.increment_game_clear(p_code text)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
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

GRANT EXECUTE ON FUNCTION public.increment_game_clear(text) TO service_role;
