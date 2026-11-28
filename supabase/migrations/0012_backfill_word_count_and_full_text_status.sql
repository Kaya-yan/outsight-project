-- ============================================================
-- 0012: 历史数据回填 —— word_count 与 full_text_status
--
-- 背景（2026-11 诊断）：
--   1) 编辑表单 / 部分创建路径写入正文但不写 word_count → 表格显示 "-"
--   2) 正文已存在但 full_text_status 仍为 missing/NULL → 全文补足面板虚报缺失
--
-- 本迁移幂等：只处理 word_count is null / status 仍为 missing 的行。
-- word_count 口径：优先 full_text；无 full_text 时对 content 剥离 HTML 后按空白分词
-- （英文语料适用；中文语料在 domestic 表，另有独立统计）。
--
-- 执行方式：Supabase SQL Editor。改数据前建议先执行
-- supabase/diagnostics/audit-article-data.sql 确认规模。
-- ============================================================

begin;

-- 1) 回填 word_count（只补 NULL，不覆盖已有人工值）
update articles
set word_count = array_length(
      regexp_split_to_array(
        btrim(
          coalesce(
            nullif(btrim(full_text, E' \n\r\t'), ''),
            regexp_replace(coalesce(content, ''), '<[^>]*>', ' ', 'g')
          )
        ),
        '\s+'
      ),
      1
    )
where word_count is null
  and (
    coalesce(btrim(full_text, E' \n\r\t'), '') <> ''
    or coalesce(btrim(regexp_replace(coalesce(content, ''), '<[^>]*>', ' ', 'g'), E' \n\r\t'), '') <> ''
  );

-- 2) 同步 full_text_status：有正文但状态缺失/NULL 的行置为 manual_uploaded
--    门槛：正文非空且 ≥ 200 字符（避免把残缺片段标成"已补"）
--    注意：full_text_status = 'partial' / 'paywalled' 的行不动（保留原语义）
update articles
set full_text_status = 'manual_uploaded'
where (full_text_status is null or full_text_status = 'missing')
  and coalesce(btrim(full_text, E' \n\r\t'), '') <> ''
  and length(btrim(full_text, E' \n\r\t')) >= 200;

commit;
