import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { listAttributeGroups } from "@/lib/data-access/coding-v2";

/** GET /api/coding/attributes —— 4 类辅助属性定义（按分组） */
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  try {
    const groups = await listAttributeGroups(supabase);
    return NextResponse.json({ data: groups });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "查询失败" }, { status: 500 });
  }
}
