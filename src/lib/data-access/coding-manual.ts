import type { Client } from "./base";
import { fetchAllPages } from "./base";

/**
 * 人工编码（v2 手册）：主框架单值 + 框架内节点 + 4 类辅助属性。
 * 严格归类校验：所选节点必须隶属所选主框架子树（lft/rgt 判定）。
 */

export interface ManualSession {
  article: { id: string; title: string; media: string | null; publish_date: string | null; status: string };
  frames: Array<{ id: string; code: string; label: string; description: string | null }>;
  nodes: Array<{ id: string; code: string; label: string; description: string | null; level: number; parentCode: string | null }>;
  attributes: Record<string, Array<{ id: string; code: string; label: string; definition: string | null }>>;
  chosen: {
    frameNodeId: string | null;
    nodeIds: string[];
    attributeIds: string[];
    issuePrimaryIds: string[];
  };
}

export async function getManualSession(
  client: Client,
  articleId: string,
  coderId: string,
): Promise<ManualSession> {
  const { data: article, error } = await client
    .from("articles")
    .select("id, title, media, publish_date, status")
    .eq("id", articleId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!article) throw new Error("文章不存在");

  const { data: fw } = await client
    .from("coding_frameworks")
    .select("id")
    .eq("is_active", true)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();

  const nodes = fw
    ? await fetchAllPages<{
        id: string; code: string; label: string; description: string | null; level: number; lft: number | null; rgt: number | null;
      }>(() =>
        client
          .from("coding_nodes")
          .select("id, code, label, description, level, lft, rgt")
          .eq("framework_id", fw.id)
          .eq("is_active", true)
          .order("sort_order", { ascending: true }),
      )
    : [];

  const frames = nodes.filter((n) => n.level === 1);

  // 当前编码员已保存的人工选择
  const { data: humanFrame } = await client
    .from("article_frames")
    .select("node_id")
    .eq("article_id", articleId)
    .eq("source", "human")
    .eq("coder_id", coderId)
    .maybeSingle();

  const { data: attrMarks } = await client
    .from("article_attributes")
    .select("attribute_id, is_primary")
    .eq("article_id", articleId)
    .eq("source", "human")
    .eq("coder_id", coderId);

  const { data: anns } = await client
    .from("annotations")
    .select("node_id")
    .eq("article_id", articleId)
    .eq("coder_id", coderId);

  const { data: attrs } = await client
    .from("coding_attributes")
    .select("id, group_code, code, label, definition, sort_order")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });

  const attributes: ManualSession["attributes"] = { issue: [], source: [], evaluation: [], strategy: [] };
  for (const a of attrs ?? []) {
    attributes[a.group_code]?.push({ id: a.id, code: a.code, label: a.label, definition: a.definition });
  }

  // 节点仅返回二级/三级，附带父级编号便于分组渲染
  const codeById = new Map(nodes.map((n) => [n.id, n.code]));
  const pickable = nodes
    .filter((n) => n.level >= 2)
    .map((n) => ({
      id: n.id,
      code: n.code,
      label: n.label,
      description: n.description,
      level: n.level,
      parentCode: n.level === 3 ? n.code.split(".").slice(0, 2).join(".") : null,
    }));

  // 仅保留属于所选框架的节点作为候选（如果有已选框架）
  let visibleNodes = pickable;
  if (humanFrame?.node_id) {
    const root = nodes.find((n) => n.id === humanFrame.node_id);
    if (root?.lft != null && root.rgt != null) {
      visibleNodes = pickable.filter((n) => {
        const full = nodes.find((x) => x.id === n.id);
        return !!full && full.lft != null && full.rgt != null && full.lft > root.lft! && full.rgt < root.rgt!;
      });
    }
  }
  void codeById;

  return {
    article,
    frames: frames.map((f) => ({ id: f.id, code: f.code, label: f.label, description: f.description })),
    nodes: visibleNodes,
    attributes,
    chosen: {
      frameNodeId: humanFrame?.node_id ?? null,
      nodeIds: (anns ?? []).map((a) => a.node_id),
      attributeIds: (attrMarks ?? []).map((m) => m.attribute_id),
      issuePrimaryIds: (attrMarks ?? []).filter((m) => m.is_primary).map((m) => m.attribute_id),
    },
  };
}

export interface SaveManualInput {
  articleId: string;
  frameNodeId: string;
  nodeIds: string[];
  attributeIds: string[];
  issuePrimaryIds: string[];
}

export async function saveManualCoding(client: Client, coderId: string, input: SaveManualInput) {
  // ── 校验主框架 ──
  const { data: frameNode } = await client
    .from("coding_nodes")
    .select("id, level, framework_id, lft, rgt")
    .eq("id", input.frameNodeId)
    .maybeSingle();
  if (!frameNode || frameNode.level !== 1) throw new Error("主框架节点无效（必须是启用框架的一级节点）");
  if (frameNode.lft == null || frameNode.rgt == null) throw new Error("框架节点缺少嵌套集信息（请重跑 0014 种子）");

  // ── 校验节点必须在框架子树内（严格归类原则）──
  const allNodes = await fetchAllPages<{ id: string; level: number; lft: number | null; rgt: number | null }>(() =>
    client.from("coding_nodes").select("id, level, lft, rgt").eq("framework_id", frameNode.framework_id).eq("is_active", true),
  );
  const validNodeIds = new Set(
    allNodes
      .filter((n) => n.lft != null && n.rgt != null && n.lft > frameNode.lft! && n.rgt < frameNode.rgt!)
      .map((n) => n.id),
  );
  const droppedNodes = input.nodeIds.filter((id) => !validNodeIds.has(id));
  const nodeIds = [...new Set(input.nodeIds)].filter((id) => validNodeIds.has(id));
  if (nodeIds.length === 0) throw new Error("请至少选择一个属于该框架的二级节点");

  // ── 校验辅助属性 ──
  const { data: attrs } = await client
    .from("coding_attributes")
    .select("id, group_code")
    .eq("is_active", true);
  const attrById = new Map((attrs ?? []).map((a) => [a.id, a.group_code]));
  const attributeIds = [...new Set(input.attributeIds)].filter((id) => attrById.has(id));
  const issuePrimaryIds = [...new Set(input.issuePrimaryIds)].filter(
    (id) => attrById.get(id) === "issue" && attributeIds.includes(id),
  );

  // ── 写入人工主框架（覆盖旧记录）──
  const { data: existing } = await client
    .from("article_frames")
    .select("id, node_id")
    .eq("article_id", input.articleId)
    .eq("source", "human")
    .eq("coder_id", coderId)
    .maybeSingle();

  const frameRow = {
    article_id: input.articleId,
    coder_id: coderId,
    framework_id: frameNode.framework_id,
    node_id: frameNode.id,
    source: "human" as const,
    review_status: "not_reviewed" as const,
  };
  if (existing) {
    const { article_id: _a, ...updateRow } = frameRow;
    void _a;
    const { error } = await client.from("article_frames").update(updateRow).eq("id", existing.id);
    if (error) throw new Error(`保存主框架失败: ${error.message}`);
  } else {
    const { error } = await client.from("article_frames").insert(frameRow);
    if (error) throw new Error(`保存主框架失败: ${error.message}`);
  }

  // ── 辅助属性：先清本编码员旧行再写入 ──
  await client
    .from("article_attributes")
    .delete()
    .eq("article_id", input.articleId)
    .eq("source", "human")
    .eq("coder_id", coderId);

  if (attributeIds.length > 0) {
    const rows = attributeIds.map((id) => ({
      article_id: input.articleId,
      coder_id: coderId,
      attribute_id: id,
      source: "human" as const,
      is_primary: issuePrimaryIds.includes(id),
    }));
    const { error } = await client.from("article_attributes").insert(rows);
    if (error) throw new Error(`保存辅助属性失败: ${error.message}`);
  }

  // ── 节点标注：写 annotations（兼容既有统计与 Kappa）──
  await client
    .from("annotations")
    .delete()
    .eq("article_id", input.articleId)
    .eq("coder_id", coderId);
  const annRows = nodeIds.map((nodeId) => ({
    article_id: input.articleId,
    node_id: nodeId,
    coder_id: coderId,
    confidence: 3,
  }));
  if (annRows.length > 0) {
    const { error } = await client.from("annotations").insert(annRows);
    if (error) throw new Error(`保存节点标注失败: ${error.message}`);
  }

  // ── 若存在 AI 结果：人工独立编码即视为对 AI 的改判/校对 ──
  const { data: aiFrame } = await client
    .from("article_frames")
    .select("id, node_id")
    .eq("article_id", input.articleId)
    .eq("source", "ai")
    .maybeSingle();
  if (aiFrame) {
    await client
      .from("article_frames")
      .update({
        review_status: aiFrame.node_id === frameNode.id ? "accepted" : "modified",
        reviewed_by: coderId,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", aiFrame.id);
  }

  // 人工完成编码 → 文章状态置「编码完成」（已封存不动）
  await client
    .from("articles")
    .update({ status: "编码完成" })
    .eq("id", input.articleId)
    .neq("status", "已封存");

  return {
    savedNodes: nodeIds.length,
    savedAttributes: attributeIds.length,
    droppedNodes,
  };
}
