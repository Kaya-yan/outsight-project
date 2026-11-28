import type { Database } from "@/types/database";
import { normalizeUrl, hashUrl } from "@/lib/dedup";
import { countWordsAuto, MIN_FULL_TEXT_CHARS, hasUsableText, looksLikeHtml } from "@/lib/word-count";
import type { FullTextStatus } from "@/types/database";

type ArticleRow = Database["public"]["Tables"]["articles"]["Row"];
type ArticleUpdate = Database["public"]["Tables"]["articles"]["Update"];

/**
 * PATCH 可更新字段白名单：此前 body 直通数据库，登录用户可越权改写
 * created_by / is_archived / url_hash 等敏感字段。
 */
const PATCH_WHITELIST = new Set([
  "title", "title_zh", "url", "source", "media", "source_type",
  "publish_date", "period", "language", "author", "abstract",
  "full_text", "full_text_status", "content", "word_count",
  "keywords", "keyword_combo", "region", "status", "metadata",
]);

/**
 * 过滤 PATCH 请求体到白名单字段，并在 URL 变更时重算 url_hash
 * （否则去重防线对编辑后的 URL 失明）。
 */
export function sanitizeArticleUpdate(rawBody: Record<string, unknown>): ArticleUpdate {
  const body: Record<string, unknown> = {};
  for (const k of Object.keys(rawBody)) {
    if (PATCH_WHITELIST.has(k)) body[k] = rawBody[k];
  }
  if (typeof body.url === "string") {
    const trimmed = body.url.trim();
    body.url = trimmed;
    body.url_hash = trimmed ? hashUrl(normalizeUrl(trimmed)) : null;
  }
  return body as ArticleUpdate;
}

/**
 * 正文变更时的派生字段同步：
 * - 重算 word_count（统一口径，自动识别 HTML）
 * - 正文 ≥ MIN_FULL_TEXT_CHARS 且全文状态仍为缺失/NULL → manual_uploaded
 * 此前编辑表单写正文不写字数/状态，导致表格字数 "-"、补足面板虚报缺失。
 */
export function applyTextDerivedFields(
  current: Pick<ArticleRow, "full_text_status">,
  body: ArticleUpdate,
): void {
  const incoming =
    typeof body.full_text === "string" && body.full_text.trim()
      ? body.full_text
      : typeof body.content === "string"
        ? body.content
        : "";
  if (!incoming) return;
  body.word_count = countWordsAuto(incoming);
  // 阈值按剥离 HTML 后的纯文本长度计算，避免标签充量
  const plainTrimmed = looksLikeHtml(incoming)
    ? incoming.replace(/<[^>]*>/g, " ").trim()
    : incoming.trim();
  if (plainTrimmed.length >= MIN_FULL_TEXT_CHARS) {
    const cur = current.full_text_status as FullTextStatus | null | undefined;
    if (!cur || cur === "missing") {
      body.full_text_status = "manual_uploaded";
    }
  }
}

/** 「正文字段是否在本次请求中被提供」 */
export function isTextProvided(body: ArticleUpdate): boolean {
  return typeof body.full_text === "string" || typeof body.content === "string";
}

export { hasUsableText };
