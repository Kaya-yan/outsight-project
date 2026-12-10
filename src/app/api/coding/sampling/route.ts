import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createStratifiedSample } from "@/lib/data-access/coding-reliability";

/** POST /api/coding/sampling { size } —— 按 媒体×AI框架 分层随机抽样（重建样本） */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  let size = 200;
  try {
    const body = await request.json();
    if (body?.size) size = Number(body.size);
  } catch {
    /* 允许空体，用默认 200 */
  }

  try {
    const result = await createStratifiedSample(supabase, user.id, size);
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "抽样失败" }, { status: 500 });
  }
}
