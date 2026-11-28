import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCompletionStats } from "@/lib/data-access/article-stats";

/** GET /api/articles/completion-stats —— 全文补完统计（聚合逻辑在 data-access/article-stats） */
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  try {
    const stats = await getCompletionStats(supabase);
    return NextResponse.json(stats);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "统计失败" }, { status: 500 });
  }
}
