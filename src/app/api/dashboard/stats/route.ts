import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getDashboardStats } from "@/lib/data-access/dashboard";

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  try {
    const stats = await getDashboardStats(supabase);
    return NextResponse.json({ data: stats });
  } catch (err) {
    // fetchAllPages 会抛错（此前本地实现静默断页），此处转 JSON 500
    console.error(`[Dashboard] 统计失败:`, err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "统计失败" }, { status: 500 });
  }
}
