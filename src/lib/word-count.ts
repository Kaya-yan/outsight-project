/**
 * 统一的正文字数统计。
 *
 * 英文按空白分词；中文（CJK/日文假名）按字符计数；混合文本两者相加。
 * 之前各写入口径不一致（有的不写、有的按空格分词）导致
 * word_count 缺失或互相矛盾，统一从本模块出。
 */
const CJK_RE = /[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/g;

export function countWords(text: string | null | undefined): number {
  if (!text) return 0;
  const t = text.trim();
  if (!t) return 0;
  const cjkChars = (t.match(CJK_RE) ?? []).length;
  const nonCjk = t.replace(CJK_RE, " ");
  const latinWords = nonCjk.split(/\s+/).filter(Boolean).length;
  return cjkChars + latinWords;
}

/** HTML 剥离后再统计（用于只有原始 content 的场景） */
export function countWordsFromHtml(html: string | null | undefined): number {
  if (!html) return 0;
  return countWords(html.replace(/<[^>]*>/g, " "));
}

const HTML_TAG_RE = /<[^>]*>/;

export function looksLikeHtml(text: string | null | undefined): boolean {
  return Boolean(text && HTML_TAG_RE.test(text));
}

/** 正文字数：自动识别 HTML（content 常为原始 HTML） */
export function countWordsAuto(text: string | null | undefined): number {
  if (!text) return 0;
  return looksLikeHtml(text) ? countWordsFromHtml(text) : countWords(text);
}

/** 「实际有正文」判定：full_text 非空，或 content 剥离 HTML 后非空 */
export function hasUsableText(text: {
  full_text?: string | null;
  content?: string | null;
}): boolean {
  if (text.full_text && text.full_text.trim().length > 0) return true;
  if (text.content && text.content.replace(HTML_TAG_RE, " ").trim().length > 0) return true;
  return false;
}

/** 正文被认可为"已补全文"的最小长度（与迁移 0012 的 SQL 阈值保持一致） */
export const MIN_FULL_TEXT_CHARS = 200;
