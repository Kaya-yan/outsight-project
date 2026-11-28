-- 0011: crawl_jobs 计数器原子递增函数
--
-- 背景：crawl_jobs 表此前在 Supabase 控制台直接创建（无对应迁移文件），
-- 采集批次更新 total_fetched / total_new 时采用"读-改-写"两步更新，
-- 并发批次下存在丢失计数的风险。本迁移提供单条 SQL 的原子递增函数，
-- 代码侧通过 supabase.rpc("increment_crawl_job_counters") 调用。
--
-- 安全性：默认 SECURITY INVOKER，沿用调用方的 RLS 权限上下文，
-- 与 route 中既有的 update 行为一致，不额外提权。
--
-- 幂等：create or replace，可重复执行。
-- 部署：需在 Supabase SQL Editor 中先执行本文件，再部署消费该函数的代码。

create or replace function public.increment_crawl_job_counters(
  p_job_id text,
  p_fetched_delta int default 0,
  p_new_delta int default 0
)
returns void
language sql
volatile
as $$
  update public.crawl_jobs
  set total_fetched = coalesce(total_fetched, 0) + p_fetched_delta,
      total_new     = coalesce(total_new, 0) + p_new_delta
  where id::text = p_job_id;
$$;
