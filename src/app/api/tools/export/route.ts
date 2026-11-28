import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * POST /api/tools/export
 *
 * 语料导出（CSV / JSON）。
 * 2026-11 修正：
 *  - 分页拉全（此前单次查询受 PostgREST 默认 1000 行上限，1785 篇语料全量导出静默截断）
 *  - CSV 转义补齐换行符（此前多行 ai_summary 会撑破行结构），并加 BOM（Excel 直开不乱码）
 *  - JSON 导出默认剥离 content 原始 HTML（体积大头）；需要时传 includeContent: true
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchAll(factory: () => any) {
  const PAGE = 1000;
  let offset = 0;
  const all: Array<Record<string, unknown>> = [];
  while (true) {
    const { data, error } = await factory().range(offset, offset + PAGE - 1);
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;
    all.push(...(data as Array<Record<string, unknown>>));
    if (data.length < PAGE) break;
    offset += PAGE;
  }
  return all;
}

function csvEscape(val: unknown): string {
  if (val === null || val === undefined) return "";
  const str = String(val);
  // 逗号、引号、换行任一出现都需要引号包裹并转义引号
  return str.includes(",") || str.includes('"') || /[\r\n]/.test(str)
    ? `"${str.replace(/"/g, '""')}"`
    : str;
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  const { type, media, period, status, includeContent } = await request.json();

  let query = supabase.from("articles").select("*");
  if (media) query = query.eq("media", media);
  if (period) query = query.eq("period", period);
  if (status) query = query.eq("status", status);
  query = query.eq("is_archived", false);

  // 分页拉全，绕开 PostgREST 单请求行数上限
  const articles = await fetchAll(() => query);

  if (articles.length === 0) {
    return NextResponse.json({ error: "没有符合条件的语料" }, { status: 400 });
  }

  if (type === "json") {
    // content 是原始 HTML，体积大头；默认剥离，需要时显式传入 includeContent
    const rows = includeContent
      ? articles
      : articles.map((a) => {
          const { content: _content, ...rest } = a;
          void _content;
          return rest;
        });
    return NextResponse.json({
      data: rows,
      count: rows.length,
      exportedAt: new Date().toISOString(),
      note: includeContent ? undefined : "content 字段（原始 HTML）默认未导出；如需请传 includeContent: true",
    });
  }

  // CSV export — metadata
  const headers = [
    "id", "title", "media", "period", "status", "publish_date",
    "word_count", "language", "source_type", "ai_summary", "ai_sentiment",
    "ai_framework_hint", "url",
  ];

  const csvRows = [headers.join(",")];
  for (const a of articles) {
    const row = headers.map((h) => csvEscape(a[h]));
    csvRows.push(row.join(","));
  }

  // BOM：让 Excel 正确识别 UTF-8
  const csv = "\uFEFF" + csvRows.join("\r\n");

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="outsight_export_${new Date().toISOString().split("T")[0]}.csv"`,
    },
  });
}
