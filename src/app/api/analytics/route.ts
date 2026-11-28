import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { listRounds } from "@/lib/data-access/dual-coding-rounds";

/**
 * Paginated fetch — bypasses PostgREST max-rows (default 1000).
 * Takes a factory that returns a fresh Supabase query builder each call.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchAll<T>(factory: () => any): Promise<T[]> {
  const PAGE = 1000;
  let offset = 0;
  const all: T[] = [];
  while (true) {
    const { data, error } = await factory().range(offset, offset + PAGE - 1);
    if (error || !data || data.length === 0) break;
    all.push(...(data as T[]));
    if (data.length < PAGE) break;
    offset += PAGE;
  }
  return all;
}

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  // Parallel queries: count uses server-side count:"exact", data uses paginated fetch
  const [
    annotationsCountRes,
    allAnnotations,
    articlesCountRes,
    allArticles,
    roundsRes,
    allNodes,
  ] = await Promise.all([
    supabase.from("annotations").select("id", { count: "exact", head: true }),
    fetchAll<{ node_id: string; coder_id: string; article_id: string }>(() =>
      supabase.from("annotations").select("node_id, coder_id, article_id"),
    ),
    supabase.from("articles").select("id", { count: "exact", head: true }).eq("is_archived", false),
    fetchAll<{ media: string | null; period: string | null; status: string | null }>(() =>
      supabase.from("articles").select("media, period, status").eq("is_archived", false),
    ),
    listRounds(supabase, { page: 1, pageSize: 1000 }), // 默认分页只有 20 条，会把轮次统计截断
    fetchAll<{ id: string; label: string }>(() =>
      supabase.from("coding_nodes").select("id, label"),
    ),
  ]);

  // node_id → 可读标签（此前饼图直接显示 uuid 前 8 位，无法辨认）
  const nodeLabels = new Map(allNodes.map((n) => [n.id, n.label]));

  // Framework distribution: count annotations per node LABEL
  // 同名标签（不同框架下的同名节点）合并计数；按 (article, node, coder) 去重，
  // 避免重复标注/AI 建议保存行造成虚高
  const seen = new Set<string>();
  const frameworkDist: Record<string, number> = {};
  const coderWorkload: Record<string, number> = {};
  for (const a of allAnnotations) {
    const key = `${a.article_id}|${a.node_id}|${a.coder_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const label = nodeLabels.get(a.node_id) ?? a.node_id.slice(0, 8);
    frameworkDist[label] = (frameworkDist[label] ?? 0) + 1;
    coderWorkload[a.coder_id] = (coderWorkload[a.coder_id] ?? 0) + 1;
  }

  // Media × period cross-tab
  const mediaPeriod: Record<string, Record<string, number>> = {};
  for (const a of allArticles) {
    const m = a.media ?? "unknown";
    const p = a.period ?? "unknown";
    if (!mediaPeriod[m]) mediaPeriod[m] = {};
    mediaPeriod[m][p] = (mediaPeriod[m][p] ?? 0) + 1;
  }

  // Kappa distribution from dual coding rounds
  const kappaValues = ((roundsRes as unknown as { data?: Array<{ kappa: number | null; status: string }> })?.data ?? [])
    .filter((r) => r.kappa != null)
    .map((r) => r.kappa!);

  return NextResponse.json({
    data: {
      frameworkDistribution: frameworkDist,
      mediaPeriod,
      coderWorkload,
      kappaValues,
      totalAnnotations: annotationsCountRes.count ?? allAnnotations.length,
      totalArticles: articlesCountRes.count ?? allArticles.length,
      totalRounds: (roundsRes as unknown as { count?: number })?.count ?? 0,
    },
  });
}
