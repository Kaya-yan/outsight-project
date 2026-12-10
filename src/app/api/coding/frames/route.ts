import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { listFrameNodes } from "@/lib/data-access/coding-review";

/** GET /api/coding/frames —— 5 个一级框架（复核改判下拉用） */
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  try {
    const frames = await listFrameNodes(supabase);
    return NextResponse.json({ data: frames });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "查询失败" }, { status: 500 });
  }
}
