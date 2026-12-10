import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { listPendingArticles } from "@/lib/data-access/coding-v2";

/** GET /api/ai/coding/pending?limit=20&media=NYT —— 尚未 AI 编码的文章 */
export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const limit = parseInt(searchParams.get("limit") ?? "20", 10);
  const media = searchParams.get("media") ?? undefined;
  const scopeParam = searchParams.get("scope");
  const scope = scopeParam === "domestic" || scopeParam === "all" ? scopeParam : "en";

  try {
    const rows = await listPendingArticles(supabase, { limit, media, scope });
    return NextResponse.json({ data: rows, count: rows.length });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "查询失败" }, { status: 500 });
  }
}
