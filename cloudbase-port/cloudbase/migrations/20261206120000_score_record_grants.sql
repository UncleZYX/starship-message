-- 补充分数表序列与 RPC 执行权限，保证服务端云函数可写入和读取最高分记录。
GRANT SELECT, INSERT ON public.score_records TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.score_records_id_seq TO service_role;
GRANT EXECUTE ON FUNCTION public.save_score_record(text, text, integer, numeric, numeric) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_top_score_record() TO PUBLIC;
