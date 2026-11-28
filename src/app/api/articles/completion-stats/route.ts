import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * GET /api/articles/completion-stats
 *
 * 全文补完统计。口径（2026-11 修正）：
 * - 总体：status <> 已封存 且 is_archived = false
 * - 「有正文」以实际数据为准：full_text 非空，或（无 full_text 时）content 剥离 HTML 后非空
 *   —— 此前只看 full_text_status 字段，编辑表单写入正文但未同步状态的行被误报为"缺失"
 * - full_text_status 缺失/NULL 且实际有正文 → 计入 complete（同 manual_uploaded 桶）
 * - 完成率分母排除 paywalled（付费墙文章无法补齐，计入只会让率永远到不了 100%）
 */

type CompletionStatArticle = {
  id: string;
  media: string | null;
  full_text_status: "missing" | "partial" | "complete" | "manual_uploaded" | "paywalled" | null;
  url: string | null;
  full_text: string | null;
  content: string | null;
};

const HTML_TAG_RE = /<[^>]*>/g;

function hasRealText(a: Pick<CompletionStatArticle, "full_text" | "content">): boolean {
  if (a.full_text && a.full_text.trim().length > 0) return true;
  if (a.content && a.content.replace(HTML_TAG_RE, " ").trim().length > 0) return true;
  return false;
}

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  // Paginated fetch — bypasses PostgREST max-rows (default 1000)
  const PAGE = 1000;
  const all: CompletionStatArticle[] = [];
  let offset = 0;
  let fetchError: unknown = null;
  while (true) {
    const { data, error } = await supabase
      .from("articles")
      .select("id, media, full_text_status, url, full_text, content")
      .neq("status", "已封存")
      .eq("is_archived", false)
      .range(offset, offset + PAGE - 1);
    if (error) { fetchError = error; break; }
    if (!data || data.length === 0) break;
    all.push(...(data as CompletionStatArticle[]));
    if (data.length < PAGE) break;
    offset += PAGE;
  }

  if (fetchError) {
    return NextResponse.json({ error: (fetchError as { message: string }).message }, { status: 500 });
  }

  if (all.length === 0) {
    return NextResponse.json({ total: 0, byStatus: {}, byMedia: {}, fetchable: 0 });
  }

  const byStatus: Record<string, number> = {};
  const byMedia: Record<string, Record<string, number>> = {};
  let fetchable = 0;

  for (const a of all) {
    const text = hasRealText(a);
    let bucket = (a.full_text_status ?? "missing") as string;

    // 状态滞后修正：字段标记缺失但实际有正文 → 按已补计
    if (!text && (bucket === "complete" || bucket === "manual_uploaded")) {
      // 字段说完整但实际无正文 → 按缺失计（数据反过来的另一种漂移）
      bucket = "missing";
    } else if (text && (a.full_text_status == null || a.full_text_status === "missing")) {
      bucket = "manual_uploaded";
    }

    byStatus[bucket] = (byStatus[bucket] ?? 0) + 1;

    const media = a.media ?? "unknown";
    if (!byMedia[media]) byMedia[media] = {};
    byMedia[media][bucket] = (byMedia[media][bucket] ?? 0) + 1;

    // 可抓取：缺正文、字段为 missing/partial/NULL、且有 URL
    if (
      !text &&
      (a.full_text_status == null || a.full_text_status === "missing" || a.full_text_status === "partial") &&
      a.url
    ) {
      fetchable += 1;
    }
  }

  return NextResponse.json({
    total: all.length,
    byStatus,
    byMedia,
    fetchable,
  });
}
