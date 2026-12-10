import type { Client } from "./base";

/** 五个一级框架节点（供复核改判下拉） */
export async function listFrameNodes(client: Client) {
  const { data, error } = await client
    .from("coding_nodes")
    .select("id, code, label, description")
    .eq("level", 1)
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export interface ReviewQueueRow {
  articleId: string;
  title: string;
  media: string | null;
  publishDate: string | null;
  frameCode: string;
  frameLabel: string;
  confidence: number | null;
  rationale: string;
  reviewStatus: string;
}

/** 待复核队列（低置信度 / 混合矛盾 / 有告警的 AI 结果） */
export async function listReviewQueue(
  client: Client,
  opts: { limit?: number; media?: string; scope?: "en" | "domestic" | "all" } = {},
): Promise<ReviewQueueRow[]> {
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
  const scope = opts.scope ?? "en";

  const { data: frames, error } = await client
    .from("article_frames")
    .select("article_id, node_id, confidence, evidence, review_status")
    .eq("source", "ai")
    .eq("review_status", "pending")
    .order("confidence", { ascending: true })
    .limit(limit * 4);
  if (error) throw new Error(error.message);
  if (!frames || frames.length === 0) return [];

  const articleIds = frames.map((f) => f.article_id);
  let aq = client.from("articles").select("id, title, media, publish_date, source").in("id", articleIds);
  if (opts.media) aq = aq.eq("media", opts.media);
  if (scope === "domestic") aq = aq.eq("source", "domestic_media");
  else if (scope === "en") aq = aq.neq("source", "domestic_media");
  const { data: articles, error: aErr } = await aq;
  if (aErr) throw new Error(aErr.message);

  const { data: nodes } = await client.from("coding_nodes").select("id, code, label").eq("level", 1);
  const nodeById = new Map((nodes ?? []).map((n) => [n.id, n]));
  const articleById = new Map((articles ?? []).map((a) => [a.id, a]));

  const rows: ReviewQueueRow[] = [];
  for (const f of frames) {
    const a = articleById.get(f.article_id);
    if (!a) continue;
    const n = nodeById.get(f.node_id);
    const ev = (f.evidence ?? {}) as Record<string, unknown>;
    rows.push({
      articleId: f.article_id,
      title: a.title,
      media: a.media,
      publishDate: a.publish_date,
      frameCode: n?.code ?? "?",
      frameLabel: n?.label ?? "未知框架",
      confidence: f.confidence,
      rationale: typeof ev.rationale === "string" ? ev.rationale : "",
      reviewStatus: f.review_status,
    });
    if (rows.length >= limit) break;
  }
  return rows;
}
