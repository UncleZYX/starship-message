-- 后端服务端函数直接访问分数表，不再依赖自定义 RPC 写入/读取最高分。
GRANT SELECT, INSERT ON public.score_records TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.score_records_id_seq TO service_role;
