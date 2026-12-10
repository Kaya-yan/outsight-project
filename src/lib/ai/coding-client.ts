import { z } from "zod";
import { callLLMStream } from "./llm-client";
import type { Database } from "@/types/database";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * AI 两阶段质性编码（依据《国外新闻媒体涉华报道质性编码手册》）
 *
 * 阶段 A：在 5 个互斥一级框架中判主导框架（单值 + 置信度 + 理由 + 原文引证）
 * 阶段 B：在该框架子树内选二级/三级节点，并标注 4 类辅助属性
 *
 * 设计要点：
 * - 手册定义从数据库读取（coding_nodes / coding_attributes），与种子数据天然同步
 * - 严格 JSON 输出 + Zod 校验 + 失败重试 1 次
 * - 阶段 B 的节点选择被限制在阶段 A 判定框架的子树内（严格归类原则）
 */

type Client = SupabaseClient<Database>;

export const CODING_PROMPT_VERSION = "coding-v2.0";
const MODEL = process.env.DEEPSEEK_MODEL || "deepseek-v4-flash";
const MAX_CONTENT_CHARS = 12000;

export interface CodebookNode {
  id: string;
  code: string;
  label: string;
  description: string | null;
  level: number;
  lft: number | null;
  rgt: number | null;
}

export interface CodebookAttribute {
  id: string;
  group_code: "issue" | "source" | "evaluation" | "strategy";
  code: string;
  label: string;
  definition: string | null;
}

export interface Codebook {
  frameworkId: string;
  nodes: CodebookNode[];
  attributes: CodebookAttribute[];
}

const FrameSchema = z.object({
  frame: z.enum(["1", "2", "3", "4", "5"]),
  confidence: z.number().min(0).max(1),
  rationale: z.string().min(1).max(1200),
  evidence: z.array(z.string()).max(5).default([]),
});

const NodesSchema = z.object({
  l2: z.array(z.string()).default([]),
  l3: z.array(z.string()).default([]),
  issue: z.array(z.string()).default([]),
  issue_primary: z.array(z.string()).default([]),
  source: z.array(z.string()).default([]),
  evaluation: z.array(z.string()).default([]),
  strategy: z.array(z.string()).default([]),
});

export type FrameResult = z.infer<typeof FrameSchema>;
export type NodesResult = z.infer<typeof NodesSchema>;

/** 读取当前启用框架的手册数据 */
export async function loadCodebook(client: Client): Promise<Codebook> {
  const { data: fw, error: fwErr } = await client
    .from("coding_frameworks")
    .select("id")
    .eq("is_active", true)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (fwErr) throw new Error(`读取编码框架失败: ${fwErr.message}`);
  if (!fw) throw new Error("没有启用中的编码框架（请先执行 0014 种子迁移）");

  const { data: nodes, error: nErr } = await client
    .from("coding_nodes")
    .select("id, code, label, description, level, lft, rgt")
    .eq("framework_id", fw.id)
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  if (nErr) throw new Error(`读取编码节点失败: ${nErr.message}`);

  const { data: attrs, error: aErr } = await client
    .from("coding_attributes")
    .select("id, group_code, code, label, definition")
    .eq("is_active", true)
    .order("group_code")
    .order("sort_order", { ascending: true });
  if (aErr) throw new Error(`读取辅助属性失败: ${aErr.message}`);

  return {
    frameworkId: fw.id,
    nodes: (nodes ?? []) as CodebookNode[],
    attributes: (attrs ?? []) as CodebookAttribute[],
  };
}

/** 正文截断：首尾拼接，保留信息量最大的部分 */
export function truncateContent(text: string): { text: string; truncated: boolean } {
  const t = text.trim();
  if (t.length <= MAX_CONTENT_CHARS) return { text: t, truncated: false };
  const head = t.slice(0, 9000);
  const tail = t.slice(-3000);
  return { text: `${head}\n\n[……中段省略……]\n\n${tail}`, truncated: true };
}

function extractJson(raw: string): unknown {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error("模型输出不是合法 JSON");
  }
}

/** 阶段 A：主框架判定 */
export async function classifyFrame(content: string, codebook: Codebook): Promise<FrameResult> {
  const l1 = codebook.nodes.filter((n) => n.level === 1);
  const frameList = l1.map((n) => `【${n.code} ${n.label}】\n${n.description ?? ""}`).join("\n\n");

  const system =
    "你是话语分析编码员，严格依据《国外新闻媒体涉华报道质性编码手册》判断一篇新闻的主导报道框架。" +
    "只输出一个 JSON 对象，不要输出任何其他文字、不要使用 Markdown 代码块。";

  const user = `【报道正文】
${content}

【五个互斥一级框架及定义】
${frameList}

【判定规则】
1. 每篇文章只能归入一个一级框架，必须依据"主导叙事"判断，不得同时选两个。
2. 机遇框架不要求全文无负面内容；只有积极发展/正面价值/合作贡献构成主导叙事时才判机遇。
3. 不能因为文章同时出现正面和负面内容就判"混合/矛盾"；只有当不同方向的评价共同构成文章主要叙事逻辑（并置、对照、转折）时才判混合/矛盾。
4. 若中国不是文章的主要报道对象、仅作为背景或边缘提及，判"5 无关/忽略框架"。
5. 若中国是文章核心对象、即使报道完全负面，也不得判 5，应按其叙事归入威胁或其他框架。
6. 置信度 confidence 反映判断的确定程度（0-1）；边界模糊时给出较低置信度。

输出 JSON（严格按此结构）：
{"frame":"1|2|3|4|5","confidence":0.0,"rationale":"200字以内的判定理由，说明主导叙事","evidence":["原文中的短引证，最多3条，每条不超过80字"]}`;

  let lastErr = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = await callLLMStream(system, user, { maxTokens: 900, timeoutMs: 60000, json: true, temperature: 0.2 });
    if (res.error) { lastErr = res.error; continue; }
    try {
      const parsed = FrameSchema.parse(extractJson(res.text ?? ""));
      return parsed;
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(`阶段A（框架判定）失败: ${lastErr}`);
}

/** 阶段 B：框架内节点选择 + 辅助属性 */
export async function selectNodesAndAttributes(
  content: string,
  frameCode: string,
  codebook: Codebook,
): Promise<NodesResult> {
  const root = codebook.nodes.find((n) => n.level === 1 && n.code === frameCode);
  if (!root) throw new Error(`框架 ${frameCode} 不存在`);

  const inSubtree = (n: CodebookNode) =>
    root.lft != null && root.rgt != null && n.lft != null && n.rgt != null &&
    n.lft > root.lft && n.rgt < root.rgt;

  const l2 = codebook.nodes.filter((n) => n.level === 2 && inSubtree(n));
  const l3 = codebook.nodes.filter((n) => n.level === 3 && inSubtree(n));

  const l2List = l2.map((n) => `${n.code} ${n.label}：${n.description ?? ""}`).join("\n");
  const l3ByL2 = new Map<string, CodebookNode[]>();
  for (const n of l3) {
    const parentCode = n.code.split(".").slice(0, 2).join(".");
    if (!l3ByL2.has(parentCode)) l3ByL2.set(parentCode, []);
    l3ByL2.get(parentCode)!.push(n);
  }
  const l3List = l2
    .map((p) => {
      const kids = l3ByL2.get(p.code) ?? [];
      if (kids.length === 0) return "";
      return `  ${p.code} ${p.label}\n` + kids.map((k) => `    ${k.code} ${k.label}：${k.description ?? ""}`).join("\n");
    })
    .filter(Boolean)
    .join("\n");

  const groupLabel: Record<string, string> = {
    issue: "议题领域",
    source: "信息来源",
    evaluation: "评价方式",
    strategy: "话语呈现策略",
  };
  const attrList = (["issue", "source", "evaluation", "strategy"] as const)
    .map((g) => {
      const items = codebook.attributes.filter((a) => a.group_code === g);
      return `【${groupLabel[g]}】（可多选）\n` + items.map((a) => `${a.code} ${a.label}：${a.definition ?? ""}`).join("\n");
    })
    .join("\n\n");

  const system =
    "你是话语分析编码员。文章的主框架已经确定，你只需在该框架内部选择二级/三级节点，并标注四类辅助属性。" +
    "只输出一个 JSON 对象，不要输出任何其他文字、不要使用 Markdown 代码块。";

  const user = `【报道正文】
${content}

【已确定的主框架】
${root.code} ${root.label}

【该框架下的二级节点（至少选 1 个）】
${l2List}

【该框架下的三级节点（可选，宁缺勿滥；必须隶属所选二级节点）】
${l3List}

【辅助属性】
${attrList}

【规则】
1. l2/l3 只能从上面列出的编号中选择；不得选择其他框架的节点。
2. 至少选择 1 个二级节点；三级节点只选报道中有明确对应的话语表现，没有就留空数组。
3. 议题领域 issue 可多选；issue_primary 必须是 issue 的子集，表示主要议题。
4. 信息来源 source、评价方式 evaluation、话语呈现策略 strategy 均可多选，只能选报道中确有体现的项。
5. 只依据正文内容判断，不得推测正文未出现的信息。

输出 JSON（严格按此结构，未选中的项用空数组）：
{"l2":["1.2"],"l3":["1.2.1"],"issue":["B"],"issue_primary":["B"],"source":["S2"],"evaluation":["E2"],"strategy":["T1"]}`;

  let lastErr = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = await callLLMStream(system, user, { maxTokens: 1200, timeoutMs: 90000, json: true, temperature: 0.2 });
    if (res.error) { lastErr = res.error; continue; }
    try {
      return NodesSchema.parse(extractJson(res.text ?? ""));
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(`阶段B（节点与属性）失败: ${lastErr}`);
}

export interface AiCodingOutcome {
  frameCode: string;
  frameLabel: string;
  confidence: number;
  rationale: string;
  evidence: string[];
  l2Codes: string[];
  l3Codes: string[];
  attributes: Record<string, string[]>;
  issuePrimary: string[];
  reviewStatus: "not_reviewed" | "pending";
  warnings: string[];
  truncated: boolean;
}

const LOW_CONFIDENCE = 0.65;

/** 完整流程：两阶段 + 校验 + 落库（幂等：重复跑会覆盖 AI 结果） */
export async function runAiCoding(
  client: Client,
  articleId: string,
): Promise<AiCodingOutcome> {
  const { data: article, error } = await client
    .from("articles")
    .select("id, title, full_text, content")
    .eq("id", articleId)
    .maybeSingle();
  if (error) throw new Error(`读取文章失败: ${error.message}`);
  if (!article) throw new Error("文章不存在");

  const body = (article.full_text ?? article.content ?? "").trim();
  if (body.length < 200) throw new Error("正文过短（<200 字符），无法编码");

  const codebook = await loadCodebook(client);
  const { text, truncated } = truncateContent(body);

  // 阶段 A
  const frame = await classifyFrame(text, codebook);
  const frameNode = codebook.nodes.find((n) => n.level === 1 && n.code === frame.frame);
  if (!frameNode) throw new Error(`框架节点 ${frame.frame} 缺失`);

  // 阶段 B
  const picked = await selectNodesAndAttributes(text, frame.frame, codebook);

  // 校验：节点必须属于该框架子树
  const warnings: string[] = [];
  const root = frameNode;
  const inSubtree = (n: CodebookNode) =>
    root.lft != null && root.rgt != null && n.lft != null && n.rgt != null &&
    n.lft > root.lft && n.rgt < root.rgt;

  const validL2 = new Set(codebook.nodes.filter((n) => n.level === 2 && inSubtree(n)).map((n) => n.code));
  const validL3 = new Set(codebook.nodes.filter((n) => n.level === 3 && inSubtree(n)).map((n) => n.code));
  const validAttr = new Map<string, Set<string>>();
  for (const g of ["issue", "source", "evaluation", "strategy"]) {
    validAttr.set(g, new Set(codebook.attributes.filter((a) => a.group_code === g).map((a) => a.code)));
  }

  const l2Codes = [...new Set(picked.l2)].filter((c) => {
    if (validL2.has(c)) return true;
    warnings.push(`丢弃不属于该框架的二级节点 ${c}`);
    return false;
  });
  const l3Codes = [...new Set(picked.l3)].filter((c) => {
    if (validL3.has(c)) return true;
    warnings.push(`丢弃不属于该框架的三级节点 ${c}`);
    return false;
  });
  const cleanGroup = (g: string, codes: string[]) => {
    const valid = validAttr.get(g)!;
    return [...new Set(codes)].filter((c) => {
      if (valid.has(c)) return true;
      warnings.push(`丢弃无效属性 ${g}:${c}`);
      return false;
    });
  };
  const attrs = {
    issue: cleanGroup("issue", picked.issue),
    source: cleanGroup("source", picked.source),
    evaluation: cleanGroup("evaluation", picked.evaluation),
    strategy: cleanGroup("strategy", picked.strategy),
  };
  const issuePrimary = cleanGroup("issue", picked.issue_primary).filter((c) => attrs.issue.includes(c));

  if (l2Codes.length === 0) warnings.push("模型未给出有效的二级节点");
  if (attrs.issue.length === 0) warnings.push("模型未给出议题领域");
  if (attrs.source.length === 0) warnings.push("模型未给出来源类型");

  const needsReview =
    frame.confidence < LOW_CONFIDENCE ||
    frame.frame === "4" || // 混合/矛盾边界最模糊：全部进人工复核
    warnings.length > 0;
  const reviewStatus: "not_reviewed" | "pending" = needsReview ? "pending" : "not_reviewed";

  // ── 落库（覆盖本文章旧的 AI 结果）──
  const evidence = { rationale: frame.rationale, quotes: frame.evidence, warnings, truncated, prompt_version: CODING_PROMPT_VERSION };
  const { data: existing } = await client
    .from("article_frames")
    .select("id")
    .eq("article_id", articleId)
    .eq("source", "ai")
    .maybeSingle();

  const frameRow: Database["public"]["Tables"]["article_frames"]["Insert"] = {
    article_id: articleId,
    coder_id: null,
    framework_id: codebook.frameworkId,
    node_id: frameNode.id,
    source: "ai" as const,
    confidence: frame.confidence,
    model: MODEL,
    prompt_version: CODING_PROMPT_VERSION,
    evidence,
    review_status: reviewStatus,
  };
  if (existing) {
    const { id: _id, article_id: _aid, ...updateRow } = frameRow;
    void _id; void _aid;
    const { error: upErr } = await client.from("article_frames").update(updateRow).eq("id", existing.id);
    if (upErr) throw new Error(`写入主框架失败: ${upErr.message}`);
  } else {
    const { error: insErr } = await client.from("article_frames").insert(frameRow);
    if (insErr) throw new Error(`写入主框架失败: ${insErr.message}`);
  }

  // 属性：先清空旧 AI 行再写入
  await client.from("article_attributes").delete().eq("article_id", articleId).eq("source", "ai");
  const attrRows: Database["public"]["Tables"]["article_attributes"]["Insert"][] = [];
  for (const [group, codes] of Object.entries(attrs)) {
    for (const code of codes) {
      const def = codebook.attributes.find((a) => a.group_code === group && a.code === code);
      if (!def) continue;
      attrRows.push({
        article_id: articleId,
        coder_id: null,
        attribute_id: def.id,
        source: "ai",
        is_primary: group === "issue" && issuePrimary.includes(code),
        confidence: frame.confidence,
        review_status: reviewStatus,
      });
    }
  }
  if (attrRows.length > 0) {
    const { error: attrErr } = await client.from("article_attributes").insert(attrRows);
    if (attrErr) throw new Error(`写入辅助属性失败: ${attrErr.message}`);
  }

  // 节点代码也存一份到 evidence，便于复核界面直接展示
  const nodeSummary = { l2: l2Codes, l3: l3Codes };
  await client
    .from("article_frames")
    .update({ evidence: { ...evidence, nodes: nodeSummary } })
    .eq("article_id", articleId)
    .eq("source", "ai");

  // 编码成功 → 文章状态置「编码完成」（已封存不动）。
  // 此前未回写状态，导致语料页筛「编码完成」永远为空。
  await client
    .from("articles")
    .update({ status: "编码完成" })
    .eq("id", articleId)
    .neq("status", "已封存");

  return {
    frameCode: frame.frame,
    frameLabel: frameNode.label,
    confidence: frame.confidence,
    rationale: frame.rationale,
    evidence: frame.evidence,
    l2Codes,
    l3Codes,
    attributes: attrs,
    issuePrimary,
    reviewStatus,
    warnings,
    truncated,
  };
}
