import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAiCodingResult, reviewAiFrame } from "@/lib/data-access/coding-v2";

/** GET /api/coding/ai-result?articleId=… —— 读取某篇文章的 AI 编码结果 */
export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const articleId = searchParams.get("articleId");
  if (!articleId) return NextResponse.json({ error: "缺少 articleId" }, { status: 400 });

  try {
    const result = await getAiCodingResult(supabase, articleId);
    return NextResponse.json({ data: result });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "查询失败" }, { status: 500 });
  }
}

/** POST /api/coding/ai-result  { articleId, action: accept|reject|modify, frameNodeId? } */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  let body: { articleId?: string; action?: string; frameNodeId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "请求体格式错误" }, { status: 400 });
  }
  const { articleId, action, frameNodeId } = body;
  if (!articleId || !action) return NextResponse.json({ error: "缺少 articleId 或 action" }, { status: 400 });
  if (!["accept", "reject", "modify"].includes(action)) {
    return NextResponse.json({ error: "action 必须是 accept / reject / modify" }, { status: 400 });
  }

  try {
    await reviewAiFrame(
      supabase,
      articleId,
      action as "accept" | "reject" | "modify",
      user.id,
      frameNodeId,
    );
    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "复核失败" }, { status: 500 });
  }
}
