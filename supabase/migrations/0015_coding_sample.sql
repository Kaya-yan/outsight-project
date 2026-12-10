-- ============================================================
-- 0015: 人工信度抽样表
--
-- 用途：AI 全量编码后，按「媒体 × AI 判定框架」分层随机抽取固定篇数，
-- 由两名编码员独立完整编码，用于计算：
--   · 人工 vs 人工 Kappa（编码方案可靠性）
--   · AI vs 人工 Kappa（AI 效度）
--
-- 幂等，可重复执行。
-- ============================================================

create table if not exists public.coding_sample (
  id          uuid primary key default uuid_generate_v4(),
  article_id  uuid not null references public.articles(id) on delete cascade,
  stratum     text,                       -- 媒体|框架编号，便于核对分层
  selected_by uuid references public.profiles(id),
  note        text,
  created_at  timestamptz not null default now(),
  unique (article_id)
);

create index if not exists idx_coding_sample_stratum on public.coding_sample(stratum);

alter table public.coding_sample enable row level security;

drop policy if exists "Sample is viewable by authenticated users" on public.coding_sample;
create policy "Sample is viewable by authenticated users"
  on public.coding_sample for select using (auth.role() = 'authenticated');

drop policy if exists "Leads can manage sample" on public.coding_sample;
create policy "Leads can manage sample"
  on public.coding_sample for all using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('admin', 'lead_researcher'))
  ) with check (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('admin', 'lead_researcher'))
  );
