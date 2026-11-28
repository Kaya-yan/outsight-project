-- ============================================================
-- 语料数据体检（只读，可随时执行）
-- 用途：量化四类数据问题的规模，为修复提供依据。
-- 在 Supabase SQL Editor 中逐段执行。
-- ============================================================

-- A. 「有正文但状态仍是缺失/NULL」的语料（全文补足面板虚报缺失的来源）
select
  count(*)                                                                as stale_missing_total,
  count(*) filter (where full_text_status is null)                        as null_status,
  count(*) filter (where full_text_status = 'missing')                    as status_missing
from articles
where status <> '已封存'
  and is_archived = false
  and coalesce(btrim(full_text, E' \n\r\t'), '') <> '';

-- A2. 上述问题按媒体分布
select media,
       count(*) as stale_missing
from articles
where status <> '已封存' and is_archived = false
  and coalesce(btrim(full_text, E' \n\r\t'), '') <> ''
  and (full_text_status is null or full_text_status = 'missing')
group by media
order by stale_missing desc;

-- B. 「有正文但 word_count 为 NULL」的语料（字数显示 "-" 的来源）
--    正文优先取 full_text；无 full_text 时对 content 剥离 HTML 后估算
select count(*) as missing_word_count_total
from articles
where word_count is null
  and status <> '已封存'
  and (
    coalesce(btrim(full_text, E' \n\r\t'), '') <> ''
    or coalesce(btrim(regexp_replace(coalesce(content, ''), '<[^>]*>', ' ', 'g'), E' \n\r\t'), '') <> ''
  );

-- C. 两套归档机制的漂移（统计口径互相打架的来源）
select
  count(*) filter (where status = '已封存' and is_archived = false)      as frozen_but_not_archived,
  count(*) filter (where is_archived = true and status <> '已封存')      as archived_but_not_frozen,
  count(*) filter (where is_archived = true and status = '已封存')       as both_set
from articles;

-- D. 字数与实际正文长度差异抽查（前 20 条偏差最大的）
select id, left(title, 40) as title, word_count,
       array_length(regexp_split_to_array(btrim(full_text), '\s+'), 1) as recomputed_words
from articles
where word_count is not null and full_text is not null
  and abs(coalesce(word_count, 0) - coalesce(array_length(regexp_split_to_array(btrim(full_text), '\s+'), 1), 0)) > 200
order by abs(coalesce(word_count, 0) - coalesce(array_length(regexp_split_to_array(btrim(full_text), '\s+'), 1), 0)) desc
limit 20;

-- E. 各状态 × 全文状态总览（对照补足面板与统计页的口径差）
select status,
       full_text_status,
       count(*) as n
from articles
where is_archived = false
group by status, full_text_status
order by status, full_text_status;
