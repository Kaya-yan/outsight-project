-- ============================================================
-- 0016: 回填「已 AI 编码」文章的状态为「编码完成」
--
-- 背景：AI 编码管线最初未回写 articles.status，导致语料页筛选
-- 「编码完成」为空。代码已修复；本迁移回填此前的存量。
-- 幂等；已封存文章不动。
-- ============================================================

update public.articles a
set status = '编码完成'
where a.status <> '已封存'
  and exists (
    select 1 from public.article_frames f
    where f.article_id = a.id and f.source = 'ai'
  );
