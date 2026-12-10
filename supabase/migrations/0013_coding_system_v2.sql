-- ============================================================
-- 0013: 质性编码体系 v2 数据层
--
-- 背景：编码手册《国外新闻媒体涉华报道质性编码手册》要求
--   1) 每篇文章只能归入一个一级框架（互斥、单值、按编码员独立）
--   2) 二三级节点必须隶属该主框架
--   3) 4 类辅助属性（议题领域/信息来源/评价方式/话语呈现策略）多选、独立标注
--   4) 支持 AI 全量预编码 + 人工抽样复核，需要区分来源与置信度
--
-- 新增表：
--   coding_attributes   辅助属性定义（34 条，见 0014 种子）
--   article_frames      文章级主框架（source: ai | human）
--   article_attributes  文章级辅助属性标注（多值）
--
-- 幂等：全部 create ... if not exists / drop policy if exists。
-- 执行：Supabase SQL Editor（在 0014 种子之前执行）。
-- ============================================================

-- ── 1. 辅助属性定义表 ──
create table if not exists public.coding_attributes (
  id          uuid primary key default uuid_generate_v4(),
  group_code  text not null check (group_code in ('issue', 'source', 'evaluation', 'strategy')),
  code        text not null,                 -- A / B … S1 … E1 … T1
  label       text not null,                 -- 中文名
  definition  text,                          -- 操作性定义
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (group_code, code)
);

create index if not exists idx_coding_attributes_group on public.coding_attributes(group_code, sort_order);

-- ── 2. 文章级主框架 ──
create table if not exists public.article_frames (
  id             uuid primary key default uuid_generate_v4(),
  article_id     uuid not null references public.articles(id) on delete cascade,
  coder_id       uuid references public.profiles(id) on delete cascade,
  framework_id   uuid not null references public.coding_frameworks(id) on delete restrict,
  node_id        uuid not null references public.coding_nodes(id) on delete restrict,
  source         text not null check (source in ('ai', 'human')),
  confidence     numeric(4, 3),                                          -- 仅 AI：0-1
  model          text,                                                   -- 仅 AI
  prompt_version text,                                                   -- 仅 AI
  evidence       jsonb default '{}'::jsonb,                              -- {rationale, quotes[]}
  review_status  text not null default 'not_reviewed'
                 check (review_status in ('not_reviewed', 'pending', 'accepted', 'modified', 'rejected')),
  reviewed_by    uuid references public.profiles(id),
  reviewed_at    timestamptz,
  note           text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  -- 人工行必须有 coder_id；AI 行必须没有
  constraint article_frames_coder_chk check (
    (source = 'human' and coder_id is not null) or (source = 'ai' and coder_id is null)
  )
);

create index if not exists idx_article_frames_article on public.article_frames(article_id);
create index if not exists idx_article_frames_node on public.article_frames(node_id);
create index if not exists idx_article_frames_source on public.article_frames(source, review_status);

-- 每篇文章最多 1 条 AI 主框架；每个编码员每篇最多 1 条人工主框架
create unique index if not exists uq_article_frames_ai
  on public.article_frames(article_id) where source = 'ai';
create unique index if not exists uq_article_frames_human
  on public.article_frames(article_id, coder_id) where source = 'human';

-- ── 3. 文章级辅助属性标注 ──
create table if not exists public.article_attributes (
  id            uuid primary key default uuid_generate_v4(),
  article_id    uuid not null references public.articles(id) on delete cascade,
  coder_id      uuid references public.profiles(id) on delete cascade,
  attribute_id  uuid not null references public.coding_attributes(id) on delete restrict,
  source        text not null check (source in ('ai', 'human')),
  is_primary    boolean not null default false,      -- 议题领域：主要/次要
  confidence    numeric(4, 3),
  review_status text not null default 'not_reviewed'
                check (review_status in ('not_reviewed', 'pending', 'accepted', 'modified', 'rejected')),
  created_at    timestamptz not null default now(),
  constraint article_attributes_coder_chk check (
    (source = 'human' and coder_id is not null) or (source = 'ai' and coder_id is null)
  )
);

create index if not exists idx_article_attributes_article on public.article_attributes(article_id);
create index if not exists idx_article_attributes_attr on public.article_attributes(attribute_id);

create unique index if not exists uq_article_attributes_ai
  on public.article_attributes(article_id, attribute_id) where source = 'ai';
create unique index if not exists uq_article_attributes_human
  on public.article_attributes(article_id, coder_id, attribute_id) where source = 'human';

-- ── 4. updated_at 触发器（复用既有函数）──
drop trigger if exists set_updated_at_article_frames on public.article_frames;
create trigger set_updated_at_article_frames
  before update on public.article_frames
  for each row execute function public.set_updated_at();

-- ── 5. RLS ──
alter table public.coding_attributes enable row level security;
alter table public.article_frames enable row level security;
alter table public.article_attributes enable row level security;

-- 属性定义：所有人可读；仅管理员/组长可写
drop policy if exists "Attributes are viewable by authenticated users" on public.coding_attributes;
create policy "Attributes are viewable by authenticated users"
  on public.coding_attributes for select using (auth.role() = 'authenticated');

drop policy if exists "Admins and leads can manage attributes" on public.coding_attributes;
create policy "Admins and leads can manage attributes"
  on public.coding_attributes for all using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('admin', 'lead_researcher'))
  ) with check (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('admin', 'lead_researcher'))
  );

-- 主框架：所有登录用户可读；人工行只能写自己的；AI 行须 coder_id 为空
drop policy if exists "Article frames are viewable by authenticated users" on public.article_frames;
create policy "Article frames are viewable by authenticated users"
  on public.article_frames for select using (auth.role() = 'authenticated');

drop policy if exists "Users can insert own or ai frames" on public.article_frames;
create policy "Users can insert own or ai frames"
  on public.article_frames for insert with check (
    (source = 'human' and coder_id = auth.uid())
    or (source = 'ai' and coder_id is null)
  );

drop policy if exists "Users can update own or ai frames" on public.article_frames;
create policy "Users can update own or ai frames"
  on public.article_frames for update using (
    (source = 'human' and coder_id = auth.uid())
    or (source = 'ai')
    or exists (select 1 from public.profiles where id = auth.uid() and role in ('admin', 'lead_researcher'))
  );

drop policy if exists "Users can delete own or ai frames" on public.article_frames;
create policy "Users can delete own or ai frames"
  on public.article_frames for delete using (
    (source = 'human' and coder_id = auth.uid())
    or (source = 'ai')
    or exists (select 1 from public.profiles where id = auth.uid() and role in ('admin', 'lead_researcher'))
  );

-- 辅助属性标注：同上
drop policy if exists "Article attributes are viewable by authenticated users" on public.article_attributes;
create policy "Article attributes are viewable by authenticated users"
  on public.article_attributes for select using (auth.role() = 'authenticated');

drop policy if exists "Users can insert own or ai attributes" on public.article_attributes;
create policy "Users can insert own or ai attributes"
  on public.article_attributes for insert with check (
    (source = 'human' and coder_id = auth.uid())
    or (source = 'ai' and coder_id is null)
  );

drop policy if exists "Users can update own or ai attributes" on public.article_attributes;
create policy "Users can update own or ai attributes"
  on public.article_attributes for update using (
    (source = 'human' and coder_id = auth.uid())
    or (source = 'ai')
    or exists (select 1 from public.profiles where id = auth.uid() and role in ('admin', 'lead_researcher'))
  );

drop policy if exists "Users can delete own or ai attributes" on public.article_attributes;
create policy "Users can delete own or ai attributes"
  on public.article_attributes for delete using (
    (source = 'human' and coder_id = auth.uid())
    or (source = 'ai')
    or exists (select 1 from public.profiles where id = auth.uid() and role in ('admin', 'lead_researcher'))
  );
