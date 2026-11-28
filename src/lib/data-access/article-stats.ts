import type { Client } from "./base";
import { fetchAllPages } from "./base";
import { hasUsableText } from "@/lib/word-count";

/**
 * 全文补完统计。口径（2026-11 修正，与迁移 0012 / PATCH 派生逻辑一致）：
 * - 总体：status <> 已封存 且 is_archived = false
 * - 「有正文」以实际数据为准：full_text 非空，或（无 full_text 时）content 剥离 HTML 后非空
 *   —— 此前只看 full_text_status 字段，编辑表单写入正文但未同步状态的行被误报为"缺失"
 * - full_text_status 缺失/NULL 且实际有正文 → 计入 complete（同 manual_uploaded 桶）
 * - 完成率分母排除 paywalled（付费墙文章无法补齐，计入只会让率永远到不了 100%），
 *   分母计算在前端 content-completion-panel 中完成
 */

type CompletionStatArticle = {
  id: string;
  media: string | null;
  full_text_status: "missing" | "partial" | "complete" | "manual_uploaded" | "paywalled" | null;
  url: string | null;
  full_text: string | null;
  content: string | null;
};

export interface CompletionStats {
  total: number;
  byStatus: Record<string, number>;
  byMedia: Record<string, Record<string, number>>;
  fetchable: number;
}

export async function getCompletionStats(client: Client): Promise<CompletionStats> {
  const all = await fetchAllPages<CompletionStatArticle>(() =>
    client
      .from("articles")
      .select("id, media, full_text_status, url, full_text, content")
      .neq("status", "已封存")
      .eq("is_archived", false),
  );

  const byStatus: Record<string, number> = {};
  const byMedia: Record<string, Record<string, number>> = {};
  let fetchable = 0;

  for (const a of all) {
    const text = hasUsableText(a);
    let bucket = (a.full_text_status ?? "missing") as string;

    // 状态漂移修正（双向）：字段与实际正文不一致时，以实际正文为准
    if (!text && (bucket === "complete" || bucket === "manual_uploaded")) {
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

  return { total: all.length, byStatus, byMedia, fetchable };
}
