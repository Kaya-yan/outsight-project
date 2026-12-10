import type { Client } from "./base";
import { fetchAllPages } from "./base";
import type { Database } from "@/types/database";
import { cohenKappaMulti, kappaOverSets, jaccard, type LabelPair } from "@/lib/stats/coding-kappa";

/**
 * 分层抽样（媒体 × AI 判定框架）+ 三层信度计算。
 */

export interface SampleResult {
  total: number;
  strata: Array<{ stratum: string; size: number }>;
}

/** 按 媒体 × AI 框架 分层随机抽样；会清空并重建样本 */
export async function createStratifiedSample(
  client: Client,
  coderId: string,
  size: number,
): Promise<SampleResult> {
  const target = Math.min(Math.max(size, 10), 500);

  const frames = await fetchAllPages<{ article_id: string; node_id: string }>(() =>
    client.from("article_frames").select("article_id, node_id").eq("source", "ai"),
  );
  const { data: nodes } = await client.from("coding_nodes").select("id, code, level").eq("level", 1);
  const codeByNode = new Map((nodes ?? []).map((n) => [n.id, n.code]));

  const articles = await fetchAllPages<{ id: string; media: string | null }>(() =>
    client.from("articles").select("id, media").eq("is_archived", false),
  );
  const mediaById = new Map(articles.map((a) => [a.id, a.media ?? "unknown"]));

  // 组内候选
  const strata = new Map<string, string[]>();
  for (const f of frames) {
    const code = codeByNode.get(f.node_id);
    if (!code) continue;
    const media = mediaById.get(f.article_id) ?? "unknown";
    const key = `${media}|${code}`;
    if (!strata.has(key)) strata.set(key, []);
    strata.get(key)!.push(f.article_id);
  }
  if (strata.size === 0) throw new Error("还没有任何 AI 编码结果，无法抽样（请先跑批量编码）");

  const totalCandidates = [...strata.values()].reduce((s, v) => s + v.length, 0);
  const rows: Array<Database["public"]["Tables"]["coding_sample"]["Insert"]> = [];
  const picked = new Set<string>();

  // 按比例分配，非空层至少 1 篇
  const allocation: Array<{ key: string; take: number }> = [];
  let allocated = 0;
  for (const [key, list] of strata) {
    const take = Math.max(1, Math.round((list.length / totalCandidates) * target));
    allocation.push({ key, take });
    allocated += take;
  }
  // 超出目标则从最大层回退
  allocation.sort((a, b) => b.take - a.take);
  for (const a of allocation) {
    if (allocated <= target) break;
    const list = strata.get(a.key)!;
    const min = Math.min(a.take, list.length, 1);
    const reducible = a.take - min;
    const cut = Math.min(reducible, allocated - target);
    a.take -= cut;
    allocated -= cut;
  }

  for (const { key, take } of allocation) {
    const list = [...strata.get(key)!];
    // Fisher-Yates 洗牌后取前 take
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    for (const id of list.slice(0, take)) {
      if (picked.has(id)) continue;
      picked.add(id);
      rows.push({ article_id: id, stratum: key, selected_by: coderId });
    }
  }

  await client.from("coding_sample").delete().neq("id", "00000000-0000-0000-0000-000000000000");
  if (rows.length > 0) {
    // 分批插入，避免单次请求过大
    for (let i = 0; i < rows.length; i += 100) {
      const { error } = await client.from("coding_sample").insert(rows.slice(i, i + 100));
      if (error) throw new Error(`写入样本失败: ${error.message}`);
    }
  }

  const summary = new Map<string, number>();
  for (const r of rows) {
    const key = r.stratum ?? "unknown";
    summary.set(key, (summary.get(key) ?? 0) + 1);
  }
  return {
    total: rows.length,
    strata: [...summary.entries()].map(([stratum, s]) => ({ stratum, size: s })).sort((a, b) => a.stratum.localeCompare(b.stratum)),
  };
}

interface FrameRow {
  article_id: string;
  coder_id: string | null;
  node_id: string;
  source: string;
}

export interface ReliabilityReport {
  scope: "sample" | "all";
  articleCount: number;
  frame: {
    humanHuman: { kappa: number; po: number; n: number };
    aiHuman: { kappa: number; po: number; n: number; confusion: Record<string, Record<string, number>> };
  };
  nodes: {
    humanHuman: { kappa: number; matched: number; onlyA: number; onlyB: number; universe: number; jaccard: number };
    aiHuman: { kappa: number; matched: number; onlyA: number; onlyB: number; universe: number; jaccard: number };
  };
  attributes: {
    humanHuman: Array<{ code: string; label: string; group: string; kappa: number; n: number }>;
    aiHuman: Array<{ code: string; label: string; group: string; kappa: number; n: number }>;
  };
}

/** 计算三层信度；scope=sample 时仅用抽样集 */
export async function getReliability(client: Client, scope: "sample" | "all" = "sample"): Promise<ReliabilityReport> {
  // 1) 范围
  const sampleIds = await fetchAllPages<{ article_id: string }>(() =>
    client.from("coding_sample").select("article_id"),
  );
  const useSample = scope === "sample" && sampleIds.length > 0;
  const scopeIds = useSample ? sampleIds.map((s) => s.article_id) : null;

  // 2) 框架
  const frames = await fetchAllPages<FrameRow>(() =>
    client.from("article_frames").select("article_id, coder_id, node_id, source"),
  );
  const filteredFrames = scopeIds ? frames.filter((f) => scopeIds.includes(f.article_id)) : frames;

  const { data: l1Nodes } = await client.from("coding_nodes").select("id, code").eq("level", 1);
  const codeByNode = new Map((l1Nodes ?? []).map((n) => [n.id, n.code]));

  const byArticle = new Map<string, { ai?: string; humans: string[] }>();
  for (const f of filteredFrames) {
    const code = codeByNode.get(f.node_id);
    if (!code) continue;
    const entry = byArticle.get(f.article_id) ?? { humans: [] };
    if (f.source === "ai") entry.ai = code;
    else if (f.source === "human") entry.humans.push(code);
    byArticle.set(f.article_id, entry);
  }

  const hhPairs: LabelPair[] = [];
  const ahPairs: LabelPair[] = [];
  const confusion: Record<string, Record<string, number>> = {};
  for (const [, e] of byArticle) {
    for (let i = 0; i < e.humans.length; i++) {
      for (let j = i + 1; j < e.humans.length; j++) {
        hhPairs.push({ a: e.humans[i], b: e.humans[j] });
      }
    }
    if (e.ai && e.humans.length > 0) {
      for (const h of e.humans) {
        ahPairs.push({ a: h, b: e.ai });
        if (!confusion[h]) confusion[h] = {};
        confusion[h][e.ai] = (confusion[h][e.ai] ?? 0) + 1;
      }
    }
  }

  const hhFrame = cohenKappaMulti(hhPairs);
  const ahFrame = cohenKappaMulti(ahPairs);

  // 3) 节点层（annotations）
  const anns = await fetchAllPages<{ article_id: string; coder_id: string; node_id: string }>(() =>
    client.from("annotations").select("article_id, coder_id, node_id").eq("source", "human"),
  );
  const scopedAnns = scopeIds ? anns.filter((a) => scopeIds.includes(a.article_id)) : anns;
  const annByArticleCoder = new Map<string, Set<string>>();
  for (const a of scopedAnns) {
    const key = `${a.article_id}|${a.coder_id}`;
    if (!annByArticleCoder.has(key)) annByArticleCoder.set(key, new Set());
    annByArticleCoder.get(key)!.add(a.node_id);
  }
  const hhSetPairs: Array<{ a: Set<string>; b: Set<string> }> = [];
  const ahSetPairs: Array<{ a: Set<string>; b: Set<string> }> = [];
  {
    // 按文章聚合编码员
    const codersByArticle = new Map<string, string[]>();
    for (const a of scopedAnns) {
      if (!codersByArticle.has(a.article_id)) codersByArticle.set(a.article_id, []);
      const arr = codersByArticle.get(a.article_id)!;
      if (!arr.includes(a.coder_id)) arr.push(a.coder_id);
    }
    for (const [articleId, coders] of codersByArticle) {
      for (let i = 0; i < coders.length; i++) {
        for (let j = i + 1; j < coders.length; j++) {
          hhSetPairs.push({
            a: annByArticleCoder.get(`${articleId}|${coders[i]}`) ?? new Set(),
            b: annByArticleCoder.get(`${articleId}|${coders[j]}`) ?? new Set(),
          });
        }
      }
    }
    // AI 节点集合来自 evidence.nodes（阶段 B 结果）
    const aiFrames = await fetchAllPages<{ article_id: string; evidence: Record<string, unknown> | null }>(() =>
      client.from("article_frames").select("article_id, evidence").eq("source", "ai"),
    );
    const aiNodesByArticle = new Map<string, Set<string>>();
    const nodeIdByCode = new Map<string, string>();
    const allNodes = await fetchAllPages<{ id: string; code: string }>(() =>
      client.from("coding_nodes").select("id, code"),
    );
    for (const n of allNodes) nodeIdByCode.set(n.code, n.id);
    for (const f of aiFrames) {
      const ev = f.evidence as { nodes?: { l2?: string[]; l3?: string[] } } | null;
      const codes = [...(ev?.nodes?.l2 ?? []), ...(ev?.nodes?.l3 ?? [])];
      const set = new Set<string>();
      for (const c of codes) {
        const id = nodeIdByCode.get(c);
        if (id) set.add(id);
      }
      aiNodesByArticle.set(f.article_id, set);
    }
    for (const [articleId, coders] of codersByArticle) {
      const aiSet = aiNodesByArticle.get(articleId);
      if (!aiSet) continue;
      for (const coder of coders) {
        ahSetPairs.push({ a: annByArticleCoder.get(`${articleId}|${coder}`) ?? new Set(), b: aiSet });
      }
    }
  }

  const hhNodes = kappaOverSets(hhSetPairs);
  const ahNodes = kappaOverSets(ahSetPairs);

  // 4) 属性层（逐属性二元 Kappa）
  const { data: attrDefs } = await client
    .from("coding_attributes")
    .select("id, code, label, group_code")
    .eq("is_active", true);

  const marks = await fetchAllPages<{ article_id: string; coder_id: string | null; attribute_id: string; source: string }>(() =>
    client.from("article_attributes").select("article_id, coder_id, attribute_id, source"),
  );
  const scopedMarks = scopeIds ? marks.filter((m) => scopeIds.includes(m.article_id)) : marks;

  const humanMarks = new Map<string, Set<string>>(); // article|coder -> attr ids
  const aiMarksByArticle = new Map<string, Set<string>>();
  for (const m of scopedMarks) {
    if (m.source === "human" && m.coder_id) {
      const key = `${m.article_id}|${m.coder_id}`;
      if (!humanMarks.has(key)) humanMarks.set(key, new Set());
      humanMarks.get(key)!.add(m.attribute_id);
    } else if (m.source === "ai") {
      if (!aiMarksByArticle.has(m.article_id)) aiMarksByArticle.set(m.article_id, new Set());
      aiMarksByArticle.get(m.article_id)!.add(m.attribute_id);
    }
  }

  const humanCodersByArticle = new Map<string, string[]>();
  for (const key of humanMarks.keys()) {
    const [articleId, coder] = key.split("|");
    if (!humanCodersByArticle.has(articleId)) humanCodersByArticle.set(articleId, []);
    humanCodersByArticle.get(articleId)!.push(coder);
  }

  function perAttributeKappa(
    pairs: Array<{ articleId: string; a: Set<string>; b: Set<string> }>,
  ): Array<{ code: string; label: string; group: string; kappa: number; n: number }> {
    const out: Array<{ code: string; label: string; group: string; kappa: number; n: number }> = [];
    for (const def of attrDefs ?? []) {
      let n11 = 0, n10 = 0, n01 = 0, n00 = 0;
      for (const p of pairs) {
        const inA = p.a.has(def.id);
        const inB = p.b.has(def.id);
        if (inA && inB) n11 += 1;
        else if (inA) n10 += 1;
        else if (inB) n01 += 1;
        else n00 += 1;
      }
      const N = n11 + n10 + n01 + n00;
      if (N === 0) continue;
      // 双方都未选占比过高时 Kappa 不稳定，仍输出但标注 n
      const po = (n11 + n00) / N;
      const pe = (((n11 + n10) / N) * ((n11 + n01) / N)) + (((n01 + n00) / N) * ((n10 + n00) / N));
      const kappa = Math.abs(1 - pe) < 1e-9 ? (po === 1 ? 1 : 0) : (po - pe) / (1 - pe);
      out.push({ code: def.code, label: def.label, group: def.group_code, kappa: Math.round(kappa * 1000) / 1000, n: N });
    }
    return out;
  }

  const hhAttrPairs: Array<{ articleId: string; a: Set<string>; b: Set<string> }> = [];
  for (const [articleId, coders] of humanCodersByArticle) {
    for (let i = 0; i < coders.length; i++) {
      for (let j = i + 1; j < coders.length; j++) {
        hhAttrPairs.push({
          articleId,
          a: humanMarks.get(`${articleId}|${coders[i]}`) ?? new Set(),
          b: humanMarks.get(`${articleId}|${coders[j]}`) ?? new Set(),
        });
      }
    }
  }
  const ahAttrPairs: Array<{ articleId: string; a: Set<string>; b: Set<string> }> = [];
  for (const [articleId, coders] of humanCodersByArticle) {
    const ai = aiMarksByArticle.get(articleId);
    if (!ai) continue;
    for (const coder of coders) {
      ahAttrPairs.push({ articleId, a: humanMarks.get(`${articleId}|${coder}`) ?? new Set(), b: ai });
    }
  }

  return {
    scope: useSample ? "sample" : "all",
    articleCount: byArticle.size,
    frame: {
      humanHuman: { kappa: round3(hhFrame.kappa), po: round3(hhFrame.po), n: hhFrame.n },
      aiHuman: { kappa: round3(ahFrame.kappa), po: round3(ahFrame.po), n: ahFrame.n, confusion },
    },
    nodes: {
      humanHuman: {
        kappa: round3(hhNodes.kappa), matched: hhNodes.matched, onlyA: hhNodes.onlyA,
        onlyB: hhNodes.onlyB, universe: hhNodes.universe,
        jaccard: round3(jaccard(hhSetPairs)),
      },
      aiHuman: {
        kappa: round3(ahNodes.kappa), matched: ahNodes.matched, onlyA: ahNodes.onlyA,
        onlyB: ahNodes.onlyB, universe: ahNodes.universe,
        jaccard: round3(jaccard(ahSetPairs)),
      },
    },
    attributes: {
      humanHuman: perAttributeKappa(hhAttrPairs).filter((a) => a.n > 0),
      aiHuman: perAttributeKappa(ahAttrPairs).filter((a) => a.n > 0),
    },
  };
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
