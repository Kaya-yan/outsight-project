/**
 * 本地实测：用真实 DeepSeek 跑 阶段A + 阶段B，检查框架判定、节点选择、引证定位。
 * 不写数据库。用法：node scripts/_run-coding-test.mjs [样本数]
 */
import fs from "node:fs";
import path from "node:path";

// 1) 加载 .env.local
const envText = fs.readFileSync(".env.local", "utf8");
for (const line of envText.split(/\r?\n/)) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2].trim();
}

// 2) 准备临时副本（放在项目内才能解析 node_modules；把扩展名补上才能被 Node ESM 解析）
const tmp = path.join(process.cwd(), ".tmp-coding-test");
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });
for (const f of ["llm-client.ts", "coding-client.ts"]) {
  const src = fs.readFileSync(path.join("src/lib/ai", f), "utf8");
  const fixed = src.replace(/from "\.\/llm-client"/g, 'from "./llm-client.ts"');
  fs.writeFileSync(path.join(tmp, f), fixed, "utf8");
}

const { classifyFrame, selectNodesAndAttributes } = await import(
  "file:///" + path.join(tmp, "coding-client.ts").replace(/\\/g, "/")
);
const { FRAMES, ATTRIBUTES } = await import("../scripts/codebook-data.mjs");

// 3) 由 codebook-data 构造 Codebook
let counter = 0;
function build(node, level, parentLft) {
  const entry = { code: node.code, label: node.name, description: node.definition, level, lft: ++counter, rgt: 0 };
  const children = (node.children ?? []).map((c) => build(c, level + 1, entry.lft));
  counter += 1;
  entry.rgt = counter;
  return { entry, children };
}
const nodes = [];
for (const frame of FRAMES) {
  const { entry, children } = build(frame, 1);
  nodes.push(entry);
  const walk = (list) => {
    for (const c of list) {
      nodes.push(c.entry);
      if (c.children?.length) walk(c.children);
    }
  };
  walk(children);
}
const attributes = [];
for (const [group, def] of Object.entries(ATTRIBUTES)) {
  for (const item of def.items) {
    attributes.push({
      id: `${group}:${item.code}`,
      group_code: group,
      code: item.code,
      label: item.label ?? item.name,
      definition: item.definition,
    });
  }
}
const codebook = { frameworkId: "test", nodes, attributes };
console.log(`codebook: nodes=${nodes.length} attrs=${attributes.length}`);

// 4) 取样本（harvester outbox 中的英文长文）
const outbox = path.join("..", "outsight-harvester", "state", "outbox");
const files = fs.existsSync(outbox) ? fs.readdirSync(outbox).filter((f) => f.endsWith(".json")) : [];
const samples = [];
for (const f of files) {
  try {
    const rec = JSON.parse(fs.readFileSync(path.join(outbox, f), "utf8"));
    const text = (rec.paragraphs ?? []).join("\n\n");
    const words = (rec.words ?? 0);
    const asciiRatio = (text.match(/[a-zA-Z]/g) ?? []).length / Math.max(text.length, 1);
    if (words >= 400 && asciiRatio > 0.7 && text.length > 1500) {
      samples.push({ id: f, title: rec.dbTitle ?? rec.id, text });
    }
  } catch {
    /* skip */
  }
}
const limit = Number(process.argv[2] ?? 3);
const offset = Number(process.argv[3] ?? 0);
const picked = samples.slice(offset, offset + limit);
console.log(`样本候选 ${samples.length}，本次测试 ${picked.length} 篇\n`);

// 5) 逐篇跑
for (const s of picked) {
  console.log("=".repeat(70));
  console.log("标题:", String(s.title).slice(0, 90));
  const t0 = Date.now();
  try {
    const frame = await classifyFrame(s.text, codebook);
    const tA = Date.now() - t0;
    console.log(`阶段A: ${frame.frame} ${codebook.nodes.find((n) => n.code === frame.frame)?.label} (${(frame.confidence * 100).toFixed(0)}%) ${tA}ms`);
    console.log("理由:", frame.rationale.slice(0, 160));

    const b0 = Date.now();
    const picked2 = await selectNodesAndAttributes(s.text, frame.frame, codebook);
    const tB = Date.now() - b0;
    console.log(`阶段B: ${tB}ms, 节点数=${picked2.nodes.length}`);

    let missing = 0;
    let quotesTotal = 0;
    for (const n of picked2.nodes) {
      const label = codebook.nodes.find((x) => x.code === n.code)?.label ?? "?";
      const found = n.quotes.filter((q) => s.text.replace(/\s+/g, " ").includes(q.replace(/\s+/g, " ").slice(0, 40)));
      quotesTotal += n.quotes.length;
      missing += n.quotes.length - found.length;
      console.log(`  ${n.code} ${label} — ${n.quotes.length} 条引证${found.length < n.quotes.length ? `（${n.quotes.length - found.length} 条未命中）` : ""}`);
      for (const q of n.quotes.slice(0, 2)) console.log(`     「${q.slice(0, 80)}${q.length > 80 ? "…" : ""}」`);
    }
    console.log(`属性: issue=${picked2.issue.join(",") || "-"} source=${picked2.source.join(",") || "-"} eval=${picked2.evaluation.join(",") || "-"} strategy=${picked2.strategy.join(",") || "-"}`);
    console.log(`引证合计 ${quotesTotal}，未命中 ${missing}`);
    console.log(`总耗时 ${Date.now() - t0}ms`);
  } catch (e) {
    console.log("❌ 失败:", e instanceof Error ? e.message : e);
  }
  console.log("");
}
