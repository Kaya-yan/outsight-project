import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getManualSession, saveManualCoding } from "@/lib/data-access/coding-manual";

/** GET /api/coding/manual?articleId=… —— 人工编码会话（框架/树/属性/已选） */
export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const articleId = searchParams.get("articleId");
  if (!articleId) return NextResponse.json({ error: "缺少 articleId" }, { status: 400 });

  try {
    const session = await getManualSession(supabase, articleId, user.id);
    return NextResponse.json({ data: session });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "加载失败" }, { status: 500 });
  }
}

/** POST /api/coding/manual —— 保存人工编码（严格归类校验在数据层） */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  let body: {
    articleId?: string;
    frameNodeId?: string;
    nodeIds?: string[];
    attributeIds?: string[];
    issuePrimaryIds?: string[];
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "请求体格式错误" }, { status: 400 });
  }
  if (!body.articleId || !body.frameNodeId) {
    return NextResponse.json({ error: "缺少 articleId 或 frameNodeId" }, { status: 400 });
  }

  try {
    const result = await saveManualCoding(supabase, user.id, {
      articleId: body.articleId,
      frameNodeId: body.frameNodeId,
      nodeIds: body.nodeIds ?? [],
      attributeIds: body.attributeIds ?? [],
      issuePrimaryIds: body.issuePrimaryIds ?? [],
    });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "保存失败" }, { status: 400 });
  }
}
