import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { runAiCoding } from "@/lib/ai/coding-client";

/** POST /api/ai/coding/run  { articleId } —— 对单篇执行两阶段 AI 编码（幂等，覆盖旧 AI 结果） */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  let articleId: string;
  try {
    const body = await request.json();
    articleId = body.articleId;
    if (!articleId) throw new Error("missing");
  } catch {
    return NextResponse.json({ error: "缺少 articleId" }, { status: 400 });
  }

  try {
    const outcome = await runAiCoding(supabase, articleId);
    return NextResponse.json({ success: true, ...outcome });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[AiCoding] article=${articleId} failed:`, msg);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
