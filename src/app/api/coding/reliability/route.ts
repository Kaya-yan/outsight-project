import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getReliability } from "@/lib/data-access/coding-reliability";

/** GET /api/coding/reliability?scope=sample|all —— 三层信度（框架/节点/属性） */
export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const scope = searchParams.get("scope") === "all" ? "all" : "sample";

  try {
    const report = await getReliability(supabase, scope);
    return NextResponse.json({ data: report });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "计算失败" }, { status: 500 });
  }
}
