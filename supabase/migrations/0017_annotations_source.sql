-- ============================================================
-- 0017: annotations 支持 AI 引证（Nvivo 式片段编码）
--
-- 背景：阶段 B 升级后，AI 会为每个选中的二/三级节点给出 1–2 条原文引证。
-- 这些引证写入 annotations（quote_text + 起止偏移），与人工标注同表存储，
-- 但必须区分来源，避免污染「人工标注数 / 编码员工作量 / 人工一致性」等统计。
--
-- 变更：
--   + source 列（'ai' | 'human'，默认 human）
--   + coder_id 允许为空（AI 行无编码员）
--   + 约束：human 必须有 coder_id；ai 必须没有
--   + RLS：允许登录用户写入 source='ai' 的行
--
-- 幂等，可重复执行。
-- ============================================================

alter table public.annotations add column if not exists source text not null default 'human';

-- 已有约束若已存在则先删（幂等）
alter table public.annotations drop constraint if exists annotations_source_check;
alter table public.annotations add constraint annotations_source_check
  check (source in ('ai', 'human'));

alter table public.annotations alter column coder_id drop not null;

alter table public.annotations drop constraint if exists annotations_coder_source_chk;
alter table public.annotations add constraint annotations_coder_source_chk
  check (
    (source = 'human' and coder_id is not null)
    or (source = 'ai' and coder_id is null)
  );

create index if not exists idx_annotations_source on public.annotations(source, article_id);

-- RLS：原插入策略要求 coder_id = auth.uid()，AI 行会失败；重建为按来源区分
drop policy if exists "Users can create own annotations" on public.annotations;
create policy "Users can create own annotations"
  on public.annotations for insert with check (
    (source = 'human' and auth.uid() = coder_id)
    or (source = 'ai' and coder_id is null)
  );

drop policy if exists "Users can update own annotations" on public.annotations;
create policy "Users can update own annotations"
  on public.annotations for update using (
    (source = 'human' and auth.uid() = coder_id)
    or (source = 'ai')
  ) with check (
    (source = 'human' and auth.uid() = coder_id)
    or (source = 'ai' and coder_id is null)
  );

drop policy if exists "Users can delete own annotations" on public.annotations;
create policy "Users can delete own annotations"
  on public.annotations for delete using (
    (source = 'human' and auth.uid() = coder_id)
    or (source = 'ai')
  );
