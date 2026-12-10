/**
 * 由 codebook-data.mjs 生成 supabase/migrations/0014_seed_codebook_v2.sql
 * - 确定性 UUID（md5 → uuid 格式），parent_id 引用稳定，脚本可重复执行
 * - 计算嵌套集 lft/rgt（每个一级框架内独立编号，与手册编号体系一致）
 * 用法：node scripts/generate-codebook-sql.mjs
 */
import fs from "node:fs";
import crypto from "node:crypto";
import { FRAMEWORK, FRAMES, ATTRIBUTES } from "./codebook-data.mjs";

const uuidFrom = (key) => {
  const h = crypto.createHash("md5").update(key).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
};
const q = (s) => (s == null ? "null" : `'${String(s).replace(/'/g, "''")}'`);

const fwId = uuidFrom(FRAMEWORK.id);
let sortCounter = 0;

/** 建树（扁平 entry 带 children） */
function build(node, parentId, level, color) {
  sortCounter += 1;
  const entry = {
    id: uuidFrom(`coding-node:v2:${node.code}`),
    parentId,
    code: node.code,
    name: node.name,
    definition: node.definition,
    level,
    color,
    sortOrder: sortCounter,
    children: [],
  };
  entry.children = (node.children ?? []).map((c) => build(c, entry.id, level + 1, color));
  return entry;
}

const roots = FRAMES.map((f) => build(f, null, 1, f.color));

/** 嵌套集：每个一级框架独立计数（lft 从 1 开始） */
function assignLftRgt(node, counter) {
  node.lft = ++counter.value;
  for (const c of node.children) assignLftRgt(c, counter);
  node.rgt = ++counter.value;
}
for (const root of roots) assignLftRgt(root, { value: 0 });

/** 先序展平 */
const rows = [];
const flatten = (n) => {
  rows.push(n);
  n.children.forEach(flatten);
};
roots.forEach(flatten);

const nodeRows = rows;
const nodeValues = nodeRows
  .map(
    (r) =>
      `  (${q(r.id)}, ${q(fwId)}, ${r.parentId ? q(r.parentId) : "null"}, ${q(r.code)}, ${q(r.name)}, ${q(r.name)}, ${q(r.definition)}, ${r.level}, ${r.lft}, ${r.rgt}, ${q(r.color)}, ${r.sortOrder})`,
  )
  .join(",\n");

const attrRows = [];
for (const [group, def] of Object.entries(ATTRIBUTES)) {
  def.items.forEach((item, i) => {
    attrRows.push({
      id: uuidFrom(`coding-attr:v2:${group}:${item.code}`),
      group,
      code: item.code,
      label: `${def.label} · ${item.name}`,
      definition: item.definition,
      sortOrder: i + 1,
    });
  });
}
const attrValues = attrRows
  .map((a) => `  (${q(a.id)}, ${q(a.group)}, ${q(a.code)}, ${q(a.label)}, ${q(a.definition)}, ${a.sortOrder})`)
  .join(",\n");

const sql = `-- ============================================================
-- 0014: 编码手册 v2 种子数据（自动生成，勿手改）
-- 来源：scripts/codebook-data.mjs（对照《编码手册》逐条录入）
--   编码框架 1 个 · 节点 ${nodeRows.length} 个
--   辅助属性 ${attrRows.length} 条（议题 6 / 信源 8 / 评价 8 / 策略 12）
-- 幂等：显式 id + on conflict 更新；可重复执行。
-- 前置：先执行 0013_coding_system_v2.sql
-- ============================================================

begin;

-- ── 框架 ──
insert into public.coding_frameworks (id, name, name_zh, description, version, is_active)
values (
  '${fwId}',
  ${q(FRAMEWORK.name)},
  ${q(FRAMEWORK.nameZh)},
  ${q(FRAMEWORK.description)},
  ${FRAMEWORK.version},
  true
)
on conflict (id) do update set
  name = excluded.name,
  name_zh = excluded.name_zh,
  description = excluded.description,
  version = excluded.version,
  is_active = true;

-- 仅保留 v2 为启用框架（历史框架保留数据但停用）
update public.coding_frameworks set is_active = false where id <> '${fwId}';

-- ── 节点（${nodeRows.length}）──
insert into public.coding_nodes
  (id, framework_id, parent_id, code, label, label_zh, description, level, lft, rgt, color, sort_order)
values
${nodeValues}
on conflict (framework_id, code) do update set
  parent_id = excluded.parent_id,
  label = excluded.label,
  label_zh = excluded.label_zh,
  description = excluded.description,
  level = excluded.level,
  lft = excluded.lft,
  rgt = excluded.rgt,
  color = excluded.color,
  sort_order = excluded.sort_order,
  is_active = true;

-- ── 辅助属性（${attrRows.length}）──
insert into public.coding_attributes (id, group_code, code, label, definition, sort_order)
values
${attrValues}
on conflict (group_code, code) do update set
  label = excluded.label,
  definition = excluded.definition,
  sort_order = excluded.sort_order,
  is_active = true;

commit;

-- 自检：应返回 5/26/103 与 6/8/8/12
-- select level, count(*) from public.coding_nodes where framework_id = '${fwId}' group by level order by level;
-- select group_code, count(*) from public.coding_attributes group by group_code order by group_code;
`;

fs.writeFileSync("supabase/migrations/0014_seed_codebook_v2.sql", sql, "utf8");

const byLevel = nodeRows.reduce((m, r) => ((m[r.level] = (m[r.level] ?? 0) + 1), m), {});
const byGroup = attrRows.reduce((m, a) => ((m[a.group] = (m[a.group] ?? 0) + 1), m), {});
console.log("nodes:", nodeRows.length, "byLevel:", JSON.stringify(byLevel));
console.log("attributes:", attrRows.length, "byGroup:", JSON.stringify(byGroup));

// 嵌套集自检：每个根左闭右开、无重叠
for (const r of roots) {
  const count = (function c(n) { return 1 + n.children.reduce((s, x) => s + c(x), 0); })(r);
  const fine = r.rgt - r.lft + 1 === count * 2;
  console.log(`frame ${r.code} ${r.name}: lft=${r.lft} rgt=${r.rgt} nodes=${count} ${fine ? "OK" : "BAD"}`);
}
