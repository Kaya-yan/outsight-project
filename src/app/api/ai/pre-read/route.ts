import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getArticleById, updateArticle } from "@/lib/data-access/articles";
import { mergeMetadata } from "@/lib/metadata-utils";
import {
  summarize,
  summarizeZh,
  analyzeSentiment,
  suggestFramework,
  extractTerms,
  linguisticCheck,
  analyzeNarrative,
  analyzeSources,
  analyzeTone,
} from "@/lib/ai/ai-client";
import type { ArticleStatus } from "@/types/database";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  const { articleId } = await request.json();
  if (!articleId) {
    return NextResponse.json({ error: "请提供语料ID" }, { status: 400 });
  }

  const { data: article } = await getArticleById(supabase, articleId);
  if (!article) {
    return NextResponse.json({ error: "未找到该语料" }, { status: 404 });
  }

  const content = article.content ?? article.full_text;
  if (!content) {
    return NextResponse.json({ error: "语料无正文内容" }, { status: 400 });
  }

  try {
    // Run all 8 analyses in parallel
    const [
      summary,
      summaryZhResult,
      sentiment,
      framework,
      terms,
      linguistic,
      narrative,
      sources,
      tone,
    ] = await Promise.all([
      summarize(content),
      summarizeZh(content),
      analyzeSentiment(content),
      suggestFramework(content),
      extractTerms(content),
      linguisticCheck(content),
      analyzeNarrative(content),
      analyzeSources(content),
      analyzeTone(content),
    ]);

    const updates: Record<string, unknown> = {};

    if (summary) {
      updates.ai_summary = summary;
    }
    if (sentiment) {
      updates.ai_sentiment = sentiment.sentiment;
      updates.ai_confidence = sentiment.confidence;
    }
    let frameworkHint = "";
    if (framework) {
      frameworkHint = `${framework.framework} (${Math.round(framework.confidence * 100)}%)`;
    }
    if (sentiment) {
      frameworkHint = frameworkHint
        ? `${frameworkHint} | ${sentiment.sentiment} (${Math.round(sentiment.confidence * 100)}%)`
        : `${sentiment.sentiment} (${Math.round(sentiment.confidence * 100)}%)`;
    }
    updates.ai_framework_hint = frameworkHint || undefined;

    if (framework) {
      updates.ai_evidence_quotes = framework.evidence;
    }

    // Update status
    const currentStatus = article.status as ArticleStatus;
    if (["已清洗", "已入库", "已下载全文"].includes(currentStatus)) {
      updates.status = "已预读";
    }

    // Store additional results in metadata
    const meta = (article.metadata ?? {}) as Record<string, unknown>;
    if (terms) meta.ai_terms = terms;
    if (linguistic) meta.ai_linguistic = linguistic;
    if (summaryZhResult) meta.ai_summary_zh = summaryZhResult;
    if (narrative) meta.ai_narrative = narrative;
    if (sources) meta.ai_sources = sources;
    if (tone) meta.ai_tone = tone;
    // 成功即清掉历史失败留痕
    delete meta.pre_read_error;
    delete meta.pre_read_error_at;
    updates.metadata = meta;

    const { data: updated, error } = await updateArticle(supabase, articleId, updates);
    if (error) {
      throw new Error(`预读结果保存失败: ${error instanceof Error ? error.message : JSON.stringify(error)}`);
    }

    return NextResponse.json({
      success: true,
      data: updated,
      results: {
        summary,
        summaryZh: summaryZhResult,
        sentiment,
        framework,
        terms,
        linguistic,
        narrative,
        sources,
        tone,
      },
      message: "AI 预读完成",
    });
  } catch (err) {
    // 失败留痕：此前预读失败完全无痕（文章停在已清洗，AI 字段全空）
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[PreRead] 文章 ${articleId} 预读失败:`, msg);
    try {
      const { data: art } = await getArticleById(supabase, articleId);
      if (art) {
        await updateArticle(supabase, articleId, {
          metadata: mergeMetadata(art.metadata as Record<string, unknown> | null | undefined, {
            pre_read_error: msg.slice(0, 500),
            pre_read_error_at: new Date().toISOString(),
          }),
        });
      }
    } catch {
      // 留痕写入失败则仅保留服务端日志
    }
    return NextResponse.json({ error: `AI 预读失败：${msg.slice(0, 200)}` }, { status: 500 });
  }
}
