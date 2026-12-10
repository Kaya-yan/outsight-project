import type { Client } from "./base";
import { fetchAllPages } from "./base";
import type { Database } from "@/types/database";

/**
 * 编码体系 v2 数据访问：待编码清单、进度统计、AI 结果读取与复核。
 * 表结构见 0013_coding_system_v2.sql
 */

export interface PendingArticle {
  id: string;
  title: string;
  media: string | null;
  publish_date: string | null;
  status: string;
}

export interface CodingStats {
  totalArticles: number;
  aiCoded: number;
  pendingAi: number;
  pendingReview: number;
  accepted: number;
  modified: number;
  rejected: number;
  byFrame: Record<string, number>;
}

/** 语料范围：en=英文主流媒体（默认，排除国媒）；domestic=国媒语料；all=全部 */
export type CorpusScope = "en" | "domestic" | "all";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyScope<T extends { eq: any; neq: any }>(q: T, scope: CorpusScope): T {
  if (scope === "domestic") return q.eq("source", "domestic_media");
  if (scope === "en") return q.neq("source", "domestic_media");
  return q;
}

/** 待 AI 编码的文章（按语料范围 + 媒体筛选，供队友分工） */
export async function listPendingArticles(
  client: Client,
  opts: { limit?: number; media?: string; scope?: CorpusScope } = {},
): Promise<PendingArticle[]> {
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 200);

  let q = client
    .from("articles")
    .select("id, title, media, publish_date, status")
    .eq("is_archived", false)
    .neq("status", "已封存");
  q = applyScope(q, opts.scope ?? "en");
  if (opts.media) q = q.eq("media", opts.media);
  const { data: candidates, error } = await q.order("publish_date", { ascending: false }).limit(2000);
  if (error) throw new Error(`读取待编码文章失败: ${error.message}`);

  const { data: done, error: dErr } = await client
    .from("article_frames")
    .select("article_id")
    .eq("source", "ai")
    .limit(5000);
  if (dErr) throw new Error(`读取已编码清单失败: ${dErr.message}`);

  const doneSet = new Set((done ?? []).map((r) => r.article_id));
  return ((candidates ?? []) as PendingArticle[]).filter((a) => !doneSet.has(a.id)).slice(0, limit);
}

/** 进度统计（按语料范围） */
export async function getCodingStats(
  client: Client,
  scope: CorpusScope = "en",
): Promise<CodingStats> {
  // 范围文章 id（用于把 AI 结果限定在所选语料内）
  const articles = await fetchAllPages<{ id: string; source: string }>(() =>
    client.from("articles").select("id, source").eq("is_archived", false),
  );
  const scopedIds = new Set(
    articles
      .filter((a) => (scope === "all" ? true : scope === "domestic" ? a.source === "domestic_media" : a.source !== "domestic_media"))
      .map((a) => a.id),
  );

  const framesRes = await fetchAllPages<{ article_id: string; node_id: string; review_status: string }>(() =>
    client.from("article_frames").select("article_id, node_id, review_status").eq("source", "ai"),
  );
  const frames = framesRes.filter((f) => scopedIds.has(f.article_id));

  const { data: nodes } = await client.from("coding_nodes").select("id, code, label").eq("level", 1);
  // 分布图只显示框架名（编号前缀会干扰阅读）
  const labelByNode = new Map((nodes ?? []).map((n) => [n.id, n.label]));

  const byFrame: Record<string, number> = {};
  let pendingReview = 0;
  let accepted = 0;
  let modified = 0;
  let rejected = 0;
  for (const r of frames) {
    const label = labelByNode.get(r.node_id) ?? "未知";
    byFrame[label] = (byFrame[label] ?? 0) + 1;
    if (r.review_status === "pending") pendingReview += 1;
    else if (r.review_status === "accepted") accepted += 1;
    else if (r.review_status === "modified") modified += 1;
    else if (r.review_status === "rejected") rejected += 1;
  }

  const totalArticles = scopedIds.size;
  const aiCoded = frames.length;
  return {
    totalArticles,
    aiCoded,
    pendingAi: Math.max(totalArticles - aiCoded, 0),
    pendingReview,
    accepted,
    modified,
    rejected,
    byFrame,
  };
}

/** 某篇文章的 AI 编码结果（框架 + 节点代码 + 属性 + 理由） */
export async function getAiCodingResult(client: Client, articleId: string) {
  const { data: frame } = await client
    .from("article_frames")
    .select("id, node_id, confidence, evidence, review_status, reviewed_at, created_at")
    .eq("article_id", articleId)
    .eq("source", "ai")
    .maybeSingle();
  if (!frame) return null;

  const { data: node } = await client
    .from("coding_nodes")
    .select("id, code, label, description")
    .eq("id", frame.node_id)
    .maybeSingle();

  const { data: marks } = await client
    .from("article_attributes")
    .select("attribute_id, is_primary")
    .eq("article_id", articleId)
    .eq("source", "ai");

  const attrIds = (marks ?? []).map((m) => m.attribute_id);
  let attrs: Array<{ code: string; label: string; group_code: string; is_primary: boolean }> = [];
  if (attrIds.length > 0) {
    const { data: defs } = await client
      .from("coding_attributes")
      .select("id, group_code, code, label")
      .in("id", attrIds);
    const byId = new Map((defs ?? []).map((d) => [d.id, d]));
    attrs = (marks ?? [])
      .map((m) => {
        const d = byId.get(m.attribute_id);
        if (!d) return null;
        return { code: d.code, label: d.label, group_code: d.group_code, is_primary: m.is_primary };
      })
      .filter(Boolean) as typeof attrs;
  }

  // 正文（供 Nvivo 式左右对照视图）
  const { data: article } = await client
    .from("articles")
    .select("full_text, content")
    .eq("id", articleId)
    .maybeSingle();
  const fullText = (article?.full_text ?? article?.content ?? "") as string;

  return {
    frame: node ? { code: node.code, label: node.label } : null,
    confidence: frame.confidence,
    evidence: frame.evidence as Record<string, unknown>,
    reviewStatus: frame.review_status,
    reviewedAt: frame.reviewed_at,
    attributes: attrs,
    fullText,
    nodes: await resolveNodeQuotes(client, articleId),
  };
}

export interface QuoteItem {
  text: string;
  start: number | null;
  end: number | null;
}

export interface NodeWithQuotes {
  code: string;
  label: string;
  description: string | null;
  quotes: QuoteItem[];
}

/** 从 annotations（source=ai）读取「节点 + 引证」，供详情页高亮对照 */
async function resolveNodeQuotes(
  client: Client,
  articleId: string,
): Promise<{ l2: NodeWithQuotes[]; l3: NodeWithQuotes[] }> {
  const { data: anns } = await client
    .from("annotations")
    .select("node_id, quote_text, start_offset, end_offset")
    .eq("article_id", articleId)
    .eq("source", "ai");

  if (!anns || anns.length === 0) return { l2: [], l3: [] };

  const nodeIds = [...new Set(anns.map((a) => a.node_id))];
  const { data: nodes } = await client
    .from("coding_nodes")
    .select("id, code, label, level, description")
    .in("id", nodeIds);
  const byId = new Map((nodes ?? []).map((n) => [n.id, n]));

  const grouped = new Map<string, NodeWithQuotes & { level: number }>();
  for (const a of anns) {
    const n = byId.get(a.node_id);
    if (!n) continue;
    if (!grouped.has(n.id)) {
      grouped.set(n.id, { code: n.code, label: n.label, description: n.description, quotes: [], level: n.level });
    }
    if (a.quote_text) {
      grouped.get(n.id)!.quotes.push({
        text: a.quote_text,
        start: a.start_offset ?? null,
        end: a.end_offset ?? null,
      });
    }
  }

  const all = [...grouped.values()].sort((a, b) => a.code.localeCompare(b.code));
  const strip = (n: NodeWithQuotes & { level: number }): NodeWithQuotes => ({
    code: n.code,
    label: n.label,
    description: n.description,
    quotes: n.quotes,
  });
  return {
    l2: all.filter((n) => n.level === 2).map(strip),
    l3: all.filter((n) => n.level === 3).map(strip),
  };
}

/** 复核动作：采纳 / 改判 / 转人工 */
export async function reviewAiFrame(
  client: Client,
  articleId: string,
  action: "accept" | "reject" | "modify",
  reviewerId: string,
  modifyToNodeId?: string,
) {
  const { data: frame } = await client
    .from("article_frames")
    .select("id, framework_id, node_id")
    .eq("article_id", articleId)
    .eq("source", "ai")
    .maybeSingle();
  if (!frame) throw new Error("该文章没有 AI 编码结果");

  if (action === "accept") {
    const { error } = await client
      .from("article_frames")
      .update({ review_status: "accepted", reviewed_by: reviewerId, reviewed_at: new Date().toISOString() })
      .eq("id", frame.id);
    if (error) throw new Error(error.message);
    await client
      .from("article_attributes")
      .update({ review_status: "accepted" })
      .eq("article_id", articleId)
      .eq("source", "ai");
    return;
  }

  if (action === "reject") {
    const { error } = await client
      .from("article_frames")
      .update({ review_status: "rejected", reviewed_by: reviewerId, reviewed_at: new Date().toISOString() })
      .eq("id", frame.id);
    if (error) throw new Error(error.message);
    return;
  }

  // modify：人工改判 → 写人工主框架（source=human），AI 行标记 modified
  if (!modifyToNodeId) throw new Error("改判必须提供目标框架节点");
  const { data: node } = await client
    .from("coding_nodes")
    .select("id, level, framework_id")
    .eq("id", modifyToNodeId)
    .maybeSingle();
  if (!node || node.level !== 1) throw new Error("目标节点必须是一级框架节点");

  const { data: existingHuman } = await client
    .from("article_frames")
    .select("id")
    .eq("article_id", articleId)
    .eq("source", "human")
    .eq("coder_id", reviewerId)
    .maybeSingle();

  const humanRow: Database["public"]["Tables"]["article_frames"]["Insert"] = {
    article_id: articleId,
    coder_id: reviewerId,
    framework_id: node.framework_id,
    node_id: node.id,
    source: "human" as const,
    review_status: "modified" as const,
  };
  if (existingHuman) {
    const { id: _id, article_id: _aid, ...updateRow } = humanRow;
    void _id; void _aid;
    const { error } = await client.from("article_frames").update(updateRow).eq("id", existingHuman.id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await client.from("article_frames").insert(humanRow);
    if (error) throw new Error(error.message);
  }

  const { error: markErr } = await client
    .from("article_frames")
    .update({ review_status: "modified", reviewed_by: reviewerId, reviewed_at: new Date().toISOString() })
    .eq("id", frame.id);
  if (markErr) throw new Error(markErr.message);
}

/** 辅助属性定义（按分组返回，供编码 UI 渲染） */
export async function listAttributeGroups(client: Client) {  const { data, error } = await client
    .from("coding_attributes")
    .select("id, group_code, code, label, definition, sort_order")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  if (error) throw new Error(error.message);
  const groups: Record<string, Array<{ id: string; code: string; label: string; definition: string | null }>> = {
    issue: [], source: [], evaluation: [], strategy: [],
  };
  for (const a of data ?? []) {
    groups[a.group_code]?.push({ id: a.id, code: a.code, label: a.label, definition: a.definition });
  }
  return groups;
}
