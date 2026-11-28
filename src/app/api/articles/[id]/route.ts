import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getArticleById, updateArticle, deleteArticle } from "@/lib/data-access/articles";
import { getProfileById } from "@/lib/data-access/profiles";
import { ARTICLE_STATUS_TRANSITIONS, type ArticleStatus } from "@/types/database";
import { countWords, countWordsFromHtml } from "@/lib/word-count";
import { normalizeUrl, hashUrl } from "@/lib/dedup";

export async function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  const { data, error } = await getArticleById(supabase, params.id);
  if (error) return NextResponse.json({ error: "未找到该语料" }, { status: 404 });

  return NextResponse.json({ data });
}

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

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } },
) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  const { id } = params;
  const rawBody = await request.json();
  const body: Record<string, unknown> = {};
  for (const k of Object.keys(rawBody)) {
    if (PATCH_WHITELIST.has(k)) body[k] = rawBody[k];
  }
  if (Object.keys(body).length === 0) {
    return NextResponse.json({ error: "没有可更新的字段" }, { status: 400 });
  }

  // URL 变更时重算 url_hash（否则去重防线对编辑后的 URL 失明）
  if (typeof body.url === "string" && body.url.trim()) {
    const newUrl = body.url.trim();
    body.url = newUrl;
    body.url_hash = hashUrl(normalizeUrl(newUrl));
  }

  // Validate status transition if status is being changed
  if (body.status) {
    const { data: current } = await getArticleById(supabase, id);
    if (!current) return NextResponse.json({ error: "未找到该语料" }, { status: 404 });

    const currentStatus = current.status as ArticleStatus;
    const newStatus = body.status as ArticleStatus;
    const allowed = ARTICLE_STATUS_TRANSITIONS[currentStatus];
    if (!allowed || !allowed.includes(newStatus)) {
      return NextResponse.json(
        { error: `不能从"${currentStatus}"转为"${newStatus}"` },
        { status: 400 },
      );
    }
  }

  // 正文变更时：重算字数 + 同步全文状态（此前编辑表单写正文不写字数/状态，
  // 导致表格字数显示 "-"、全文补足面板虚报缺失）
  const textProvided = typeof body.full_text === "string" || typeof body.content === "string";
  if (textProvided) {
    const { data: current } = await getArticleById(supabase, id);
    if (current) {
      const incoming = typeof body.full_text === "string" && body.full_text.trim()
        ? body.full_text
        : typeof body.content === "string"
          ? body.content
          : "";
      const looksHtml = /<[a-z][^>]*>/i.test(incoming);
      body.word_count = looksHtml ? countWordsFromHtml(incoming) : countWords(incoming);
      const plainTrimmed = looksHtml
        ? incoming.replace(/<[^>]*>/g, " ").trim()
        : incoming.trim();
      if (plainTrimmed.length >= 200) {
        const cur = current.full_text_status;
        if (!cur || cur === "missing") {
          body.full_text_status = "manual_uploaded";
        }
      }
    }
  }

  const { data, error } = await updateArticle(supabase, id, body);
  if (error) return NextResponse.json({ error: "更新失败" }, { status: 500 });

  return NextResponse.json({ success: true, data });
}

export async function DELETE(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const { id } = params;
  console.log(`[API/DELETE] Request to delete article: ${id}`);

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    console.error(`[API/DELETE] Auth failed:`, authError ?? "no user");
    return NextResponse.json({ error: "未登录" }, { status: 401 });
  }
  console.log(`[API/DELETE] Auth OK: user=${user.id}`);

  // RBAC check
  const { data: profile, error: profileError } = await getProfileById(supabase, user.id);
  if (profileError || !profile) {
    console.error(`[API/DELETE] Profile lookup failed:`, profileError);
    return NextResponse.json({ error: "身份验证失败" }, { status: 403 });
  }
  console.log(`[API/DELETE] Profile found: role=${profile.role}`);

  if (profile.role !== "admin" && profile.role !== "lead_researcher") {
    console.log(`[API/DELETE] Permission denied: role=${profile.role} (need admin/lead_researcher)`);
    return NextResponse.json({ error: "无权限删除" }, { status: 403 });
  }

  console.log(`[API/DELETE] Role check passed. Calling deleteArticle...`);
  const { error } = await deleteArticle(supabase, id);

  if (error) {
    console.error(`[API/DELETE] deleteArticle returned error:`, error);
    const detail = typeof error === "object" && error !== null
      ? ((error as Record<string, unknown>).message || (error as Record<string, unknown>).details || JSON.stringify(error))
      : String(error);
    return NextResponse.json(
      { error: "删除失败", detail },
      { status: 500 },
    );
  }

  console.log(`[API/DELETE] Article ${id} deleted successfully`);
  return NextResponse.json({ success: true });
}
