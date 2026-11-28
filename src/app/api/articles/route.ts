import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { listArticles, createArticle, updateArticle } from "@/lib/data-access/articles";
import { isWithinResearchPeriod, autoPeriod } from "@/lib/time-filter";
import { normalizeUrl, hashUrl } from "@/lib/dedup";
import { countWordsFromHtml, countWords } from "@/lib/word-count";
import type { CreateArticleInput } from "@/lib/data-access/articles";

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get("page") ?? "1", 10);
  const pageSize = parseInt(searchParams.get("pageSize") ?? "20", 10);
  const media = searchParams.get("media") ?? undefined;
  const period = searchParams.get("period") ?? undefined;
  const status = searchParams.get("status") ?? undefined;
  const search = searchParams.get("search") ?? undefined;
  const fullTextStatusParam = searchParams.get("fullTextStatus") ?? undefined;
  const fullTextStatus = fullTextStatusParam ? fullTextStatusParam.split(",") : undefined;

  const { data, error, count } = await listArticles(supabase, {
    page,
    pageSize,
    media,
    period,
    status,
    fullTextStatus,
    search,
    isArchived: false,
  });

  if (error) return NextResponse.json({ error: "查询失败" }, { status: 500 });

  return NextResponse.json({ data, total: count ?? 0, page, pageSize });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  const body: CreateArticleInput = await request.json();

  if (!body.title || !body.url) {
    return NextResponse.json({ error: "标题和URL为必填项" }, { status: 400 });
  }

  // Time filter: reject articles outside research period
  const periodCheck = isWithinResearchPeriod(body.publish_date);
  if (!periodCheck.valid) {
    return NextResponse.json(
      { error: `发布日期不在研究范围内 (2022-10-01 ~ 2025-12-31): ${periodCheck.reason}` },
      { status: 400 },
    );
  }

  // Dedup check: reject duplicate URLs
  const normalized = normalizeUrl(body.url);
  const urlHash = hashUrl(normalized);
  const { data: existing } = await supabase
    .from("articles")
    .select("id")
    .eq("url_hash", urlHash)
    .limit(1);

  if (existing && existing.length > 0) {
    return NextResponse.json(
      { error: "该URL已存在于数据库中" },
      { status: 409 },
    );
  }

  // Set defaults
  body.status = body.status ?? "已入库";
  body.created_by = user.id;
  body.media = body.media ?? body.source;
  body.source = body.source ?? body.media;
  body.period = body.period ?? autoPeriod(body.publish_date) ?? undefined;
  body.url_hash = urlHash;
  body.full_text_status = body.full_text_status ?? (body.content ? "manual_uploaded" : "missing");
  // 创建时正文存在但未提供字数 → 统一在此计算（content 可能为 HTML，剥离后统计）
  if (body.word_count == null && (body.full_text || body.content)) {
    const source = body.full_text ?? body.content ?? "";
    body.word_count = /<[a-z][^>]*>/i.test(source) ? countWordsFromHtml(source) : countWords(source);
  }

  const { data: article, error } = await createArticle(supabase, body);

  if (error || !article) {
    const msg = error && typeof error === "object"
      ? ((error as Record<string, unknown>).message || (error as Record<string, unknown>).details || JSON.stringify(error))
      : String(error ?? "未知错误");
    return NextResponse.json({ error: msg }, { status: 500 });
  }

  // 正文齐全 → 状态置已清洗；AI 预读由前端创建成功后显式调用
  // /api/ai/pre-read 触发（此前此处 fire-and-forget 在 Vercel serverless
  // 下可能被冻结终止且静默失败，已移除）
  if (body.content && body.content.length > 50) {
    await updateArticle(supabase, article.id, { status: "已清洗" });
  }

  return NextResponse.json({
    success: true,
    data: article,
    message: body.content ? "语料已创建（可在编码页触发 AI 预读）" : "语料已创建",
  }, { status: 201 });
}
