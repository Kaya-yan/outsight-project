import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { listReviewQueue } from "@/lib/data-access/coding-review";

/** GET /api/ai/coding/review-queue?limit=20&media=NYT —— 待人工复核的 AI 结果 */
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
    const rows = await listReviewQueue(supabase, { limit, media, scope });
    return NextResponse.json({ data: rows, count: rows.length });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "查询失败" }, { status: 500 });
  }
}
