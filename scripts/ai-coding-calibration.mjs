/**
 * 校准测试：从本地全量语料 pick 不同媒体样本，只看阶段A 判定是否偏负。
 * 用法：node --experimental-strip-types scripts/_run-calibration.mjs <media> <n>
 */
import fs from "node:fs";
import path from "node:path";

const envText = fs.readFileSync(".env.local", "utf8");
for (const line of envText.split(/\r?\n/)) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2].trim();
}

const tmp = path.join(process.cwd(), ".tmp-coding-test");
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });
for (const f of ["llm-client.ts", "coding-client.ts"]) {
  const src = fs.readFileSync(path.join("src/lib/ai", f), "utf8");
  fs.writeFileSync(path.join(tmp, f), src.replace(/from "\.\/llm-client"/g, 'from "./llm-client.ts"'), "utf8");
}
const { classifyFrame } = await import("file:///" + path.join(tmp, "coding-client.ts").replace(/\\/g, "/"));
const { FRAMES, ATTRIBUTES } = await import("../scripts/codebook-data.mjs");

let counter = 0;
function build(node, level) {
  const entry = { code: node.code, label: node.name, description: node.definition, level, lft: ++counter, rgt: 0 };
  const kids = (node.children ?? []).map((c) => build(c, level + 1));
  counter += 1;
  entry.rgt = counter;
  return { entry, kids };
}
const nodes = [];
for (const fr of FRAMES) {
  const { entry, kids } = build(fr, 1);
  nodes.push(entry);
  const walk = (l) => l.forEach((k) => { nodes.push(k.entry); walk(k.kids); });
  walk(kids);
}
const attributes = [];
for (const [g, d] of Object.entries(ATTRIBUTES)) for (const it of d.items) attributes.push({ id: `${g}:${it.code}`, group_code: g, code: it.code, label: it.label ?? it.name, definition: it.definition });
const codebook = { frameworkId: "t", nodes, attributes };

const media = process.argv[2] ?? "Guardian";
const n = Number(process.argv[3] ?? 3);
const all = JSON.parse(fs.readFileSync("中期检查材料/语料数据集/articles_full.json", "utf8"));
const pool = all.filter((a) => a.media === media && (a.full_text ?? "").length > 2000 && /[\u4e00-\u9fff]/.test("") === /[\u4e00-\u9fff]/.test(""));
// 随机取 n 篇（固定种子：按 id 排序后等距）
pool.sort((a, b) => String(a.id).localeCompare(String(b.id)));
const step = Math.max(1, Math.floor(pool.length / n));
const picked = Array.from({ length: n }, (_, i) => pool[(i * step) % pool.length]).filter(Boolean);

console.log(`${media} 样本池 ${pool.length}，测试 ${picked.length} 篇\n`);
const dist = {};
for (const a of picked) {
  const text = (a.full_text ?? "").slice(0, 12000);
  const t0 = Date.now();
  try {
    const fr = await classifyFrame(text, codebook);
    dist[fr.frame] = (dist[fr.frame] ?? 0) + 1;
    console.log(`【${fr.frame} ${nodes.find((x) => x.code === fr.frame)?.label}】${(fr.confidence * 100).toFixed(0)}% ${Date.now() - t0}ms`);
    console.log("  标题:", String(a.title).slice(0, 80));
    console.log("  理由:", fr.rationale.slice(0, 130));
  } catch (e) {
    console.log("❌", a.title, e instanceof Error ? e.message : e);
  }
}
console.log("\n分布:", JSON.stringify(dist));
