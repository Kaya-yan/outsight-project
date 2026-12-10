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
  // Nvivo 式：每个选中的二/三级节点附 1–2 条原文引证
  nodes: z
    .array(
      z.object({
        code: z.string(),
        quotes: z.array(z.string()).max(3).default([]),
      }),
    )
    .default([]),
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

/** 引证比对规范化：去空白差异（模型可能压缩空格/换行） */
function normalizeQuote(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 在正文中定位引证（三级容错，尽量救回被轻微改写的引证）：
 * 1) 精确匹配
 * 2) 空白规范化后匹配
 * 3) 取前 60% 词做弹性匹配（词间允许任意空白），命中的原文片段作为引证
 */
function matchQuoteInText(
  fullText: string,
  quote: string,
): { text: string; start: number; end: number } | null {
  const q = quote.trim();
  if (q.length < 12) return null;

  // 1) 精确
  const exact = fullText.indexOf(q);
  if (exact >= 0) return { text: q, start: exact, end: exact + q.length };

  // 2) 空白规范化后匹配
  const norm = locateQuote(fullText, q);
  if (norm) return { text: fullText.slice(norm.start, norm.end), start: norm.start, end: norm.end };

  // 3) 前缀弹性匹配（允许换行/空格差异）
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length < 4) return null;
  const take = Math.max(4, Math.ceil(words.length * 0.6));
  const pattern = words.slice(0, take).map(escapeRegex).join("[\\s\\u3000]+");
  try {
    const re = new RegExp(pattern);
    const m = re.exec(fullText);
    if (m && m.index >= 0) {
      const start = m.index;
      const end = start + m[0].length;
      if (end - start >= 30) return { text: fullText.slice(start, end), start, end };
    }
  } catch {
    /* 忽略非法正则 */
  }
  return null;
}

/** 在全文中的定位（返回 UTF-16 偏移；找不到返回 null） */
function locateQuote(fullText: string, quote: string): { start: number; end: number } | null {
  const direct = fullText.indexOf(quote);
  if (direct >= 0) return { start: direct, end: direct + quote.length };
  // 规范化后再找：以空白压缩后的位置近似映射
  const flat = fullText.replace(/\s+/g, " ");
  const q = normalizeQuote(quote);
  const idx = flat.indexOf(q);
  if (idx < 0) return null;
  // 粗略映射回原文偏移（按压缩前后累计长度）
  let srcIdx = 0;
  let flatIdx = 0;
  let start = -1;
  let end = -1;
  while (srcIdx < fullText.length) {
    if (flatIdx === idx) start = srcIdx;
    if (flatIdx === idx + q.length) { end = srcIdx; break; }
    const ch = fullText[srcIdx];
    if (/\s/.test(ch)) {
      // 连续空白折叠为一个空格
      if (flat[flatIdx] === " ") flatIdx += 1;
      srcIdx += 1;
    } else {
      flatIdx += 1;
      srcIdx += 1;
    }
  }
  if (start >= 0 && end > start) return { start, end };
  return null;
}

function extractJson(raw: string): unknown {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      const sub = cleaned.slice(start, end + 1);
      try {
        return JSON.parse(sub);
      } catch {
        // 最后一次尝试：修复被截断的 JSON
        const repaired = repairTruncatedJson(cleaned.slice(start));
        return JSON.parse(repaired);
      }
    }
    throw new Error("模型输出不是合法 JSON");
  }
}

/** 修复被 max_tokens 截断的 JSON：截到最后完整元素并补齐括号/引号 */
function repairTruncatedJson(input: string): string {
  const stack: string[] = [];
  let inStr = false;
  let esc = false;
  let lastComma = -1;

  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') {
      inStr = true;
      continue;
    }
    if (c === "{" || c === "[") stack.push(c);
    else if (c === "}" || c === "]") stack.pop();
    else if (c === "," && stack.length > 0) lastComma = i;
  }

  let body = input;
  if (inStr) {
    // 截断在字符串中：砍掉该字符串，回退到上一个逗号
    body = lastComma >= 0 ? input.slice(0, lastComma) : input.slice(0, input.search(/"[^"]*$/));
  } else if (stack.length > 0 && !/[}\]\\]\s*$/.test(input)) {
    // 截断在值中间：回退到上一个逗号
    if (lastComma >= 0) body = input.slice(0, lastComma);
  }

  // 重新计算未闭合括号（对裁剪后的 body）
  const st: string[] = [];
  let s = false;
  let e = false;
  for (const c of body) {
    if (s) {
      if (e) e = false;
      else if (c === "\\") e = true;
      else if (c === '"') s = false;
      continue;
    }
    if (c === '"') s = true;
    else if (c === "{" || c === "[") st.push(c);
    else if (c === "}" || c === "]") st.pop();
  }
  let out = body.replace(/,\s*$/, "");
  for (let i = st.length - 1; i >= 0; i--) {
    out += st[i] === "{" ? "}" : "]";
  }
  return out;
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
  let tokens = 1200;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await callLLMStream(system, user, { maxTokens: tokens, timeoutMs: 60000, json: true, temperature: 0.2 });
    if (res.error) { lastErr = res.error; continue; }
    if (res.finishReason === "length") {
      // 输出被截断 → 加倍 token 重试
      lastErr = "输出被 max_tokens 截断";
      tokens = Math.min(tokens * 2, 6000);
      continue;
    }
    try {
      return FrameSchema.parse(extractJson(res.text ?? ""));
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
1. nodes 中每个 code 只能从上面列出的编号中选择；不得选择其他框架的节点。
2. 至少选择 1 个二级节点；三级节点只选报道中有明确对应的话语表现。
3. **每个选中的节点必须给出 1–2 条原文引证（quotes）**：必须逐字摘录正文中的原句或短语（20–150 字），不得改写、拼接或翻译；引证要能直接说明该节点为何成立。找不到合适引证的节点不要选。
4. 议题领域 issue 可多选；issue_primary 必须是 issue 的子集，表示主要议题。
5. 信息来源 source、评价方式 evaluation、话语呈现策略 strategy 均可多选，只能选报道中确有体现的项。
6. 只依据正文内容判断，不得推测正文未出现的信息。

输出 JSON（严格按此结构，未选中的项用空数组）：
{"nodes":[{"code":"2.4","quotes":["原文引证1","原文引证2"]},{"code":"2.4.1","quotes":["原文引证1"]}],"issue":["B"],"issue_primary":["B"],"source":["S2"],"evaluation":["E2"],"strategy":["T1"]}`;

  let lastErr = "";
  let tokens = 4000;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await callLLMStream(system, user, { maxTokens: tokens, timeoutMs: 150000, json: true, temperature: 0.2 });
    if (res.error) { lastErr = res.error; continue; }
    if (res.finishReason === "length") {
      // 逐节点引证会让输出变长；被截断则加倍 token 重试
      lastErr = "输出被 max_tokens 截断";
      tokens = Math.min(tokens * 2, 16000);
      continue;
    }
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

  const validAttr = new Map<string, Set<string>>();
  for (const g of ["issue", "source", "evaluation", "strategy"]) {
    validAttr.set(g, new Set(codebook.attributes.filter((a) => a.group_code === g).map((a) => a.code)));
  }

  const l2Codes: string[] = [];
  const l3Codes: string[] = [];
  const nodeQuotes = new Map<string, Array<{ text: string; start: number; end: number }>>();

  for (const item of picked.nodes) {
    const code = item.code.trim();
    const node = codebook.nodes.find((n) => n.code === code && inSubtree(n) && n.level >= 2);
    if (!node) {
      warnings.push(`丢弃不属于该框架的节点 ${code}`);
      continue;
    }
    // 引证必须能落到正文真实片段上（三级容错），否则丢弃
    const quotes: Array<{ text: string; start: number; end: number }> = [];
    for (const raw of item.quotes) {
      const hit = matchQuoteInText(body, raw);
      if (!hit) {
        warnings.push(`节点 ${code} 的引证未在正文中找到，已丢弃`);
        continue;
      }
      quotes.push(hit);
      if (quotes.length >= 2) break;
    }
    if (quotes.length === 0) {
      warnings.push(`节点 ${code} 没有有效原文引证，保留节点但不生成片段标注`);
    } else {
      nodeQuotes.set(code, quotes);
    }
    if (node.level === 2) l2Codes.push(code);
    else l3Codes.push(code);
  }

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
  const nodeQuotesObj = Object.fromEntries(nodeQuotes);
  const evidence = {
    rationale: frame.rationale,
    quotes: frame.evidence,
    warnings,
    truncated,
    prompt_version: CODING_PROMPT_VERSION,
    node_quotes: nodeQuotesObj,
  };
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

  // ── 片段编码（Nvivo 式）：每个节点 1–2 条引证写入 annotations ──
  await client.from("annotations").delete().eq("article_id", articleId).eq("source", "ai");
  const codeToNodeId = new Map(codebook.nodes.map((n) => [n.code, n.id]));
  const annRows: Database["public"]["Tables"]["annotations"]["Insert"][] = [];
  for (const [code, quotes] of nodeQuotes) {
    const nodeId = codeToNodeId.get(code);
    if (!nodeId) continue;
    for (const q of quotes) {
      annRows.push({
        article_id: articleId,
        node_id: nodeId,
        coder_id: null,
        source: "ai",
        quote_text: q.text,
        start_offset: q.start,
        end_offset: q.end,
        confidence: frame.confidence,
        metadata: { model: MODEL, prompt_version: CODING_PROMPT_VERSION },
      });
    }
  }
  if (annRows.length > 0) {
    // 分批写入，避免单请求过大
    for (let i = 0; i < annRows.length; i += 50) {
      const { error: annErr } = await client.from("annotations").insert(annRows.slice(i, i + 50));
      if (annErr) throw new Error(`写入片段标注失败: ${annErr.message}`);
    }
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
