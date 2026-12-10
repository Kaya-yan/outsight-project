import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCodingStats } from "@/lib/data-access/coding-v2";

/** GET /api/ai/coding/stats?scope=en|domestic|all —— 编码进度与框架分布 */
export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const scopeParam = searchParams.get("scope");
  const scope = scopeParam === "domestic" || scopeParam === "all" ? scopeParam : "en";

  try {
    const stats = await getCodingStats(supabase, scope);
    return NextResponse.json({ data: stats });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "统计失败" }, { status: 500 });
  }
}
