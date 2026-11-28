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
