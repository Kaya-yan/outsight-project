import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getArticleById, bulkUpdateStatus } from "@/lib/data-access/articles";
import { ARTICLE_STATUS_TRANSITIONS, type ArticleStatus } from "@/types/database";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "未登录" }, { status: 401 });

  const { articleIds, newStatus } = (await request.json()) as {
    articleIds: string[];
    newStatus: ArticleStatus;
  };

  if (!articleIds?.length || !newStatus) {
    return NextResponse.json({ error: "请提供语料ID列表和目标状态" }, { status: 400 });
  }

  // 逐篇校验，部分成功：此前任一篇状态不符就整批 400，
  // 混合状态的选择集几乎必然整体失败，用户只看到笼统报错
  const updatable: string[] = [];
  const failed: { id: string; title: string; reason: string }[] = [];
  for (const id of articleIds) {
    const { data: article } = await getArticleById(supabase, id);
    if (!article) {
      failed.push({ id, title: "", reason: "未找到该语料" });
      continue;
    }
    const currentStatus = article.status as ArticleStatus;
    const allowed = ARTICLE_STATUS_TRANSITIONS[currentStatus];
    if (!allowed || !allowed.includes(newStatus)) {
      failed.push({ id, title: article.title ?? "", reason: `不能从"${currentStatus}"转为"${newStatus}"` });
      continue;
    }
    updatable.push(id);
  }

  let updated = 0;
  if (updatable.length > 0) {
    const { error } = await bulkUpdateStatus(supabase, updatable, newStatus);
    if (error) return NextResponse.json({ error: "批量更新失败" }, { status: 500 });
    updated = updatable.length;
  }

  if (failed.length > 0) {
    // 部分成功 → 200 带明细；全部失败 → 400 带 error + 明细（符合 api-conventions 错误格式）
    if (failed.length === articleIds.length) {
      return NextResponse.json(
        { error: "所有语料均无法变更该状态", failed },
        { status: 400 },
      );
    }
    return NextResponse.json(
      { success: true, updated, failed, message: `${updated} 篇已更新，${failed.length} 篇未能变更` },
      { status: 200 },
    );
  }

  return NextResponse.json({ success: true, updated, failed: [] });
}
