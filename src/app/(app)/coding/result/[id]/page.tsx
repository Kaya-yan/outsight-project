"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

interface QuoteItem {
  text: string;
  start: number | null;
  end: number | null;
}

interface NodeWithQuotes {
  code: string;
  label: string;
  description: string | null;
  quotes: QuoteItem[];
}

interface ResultData {
  frame: { code: string; label: string } | null;
  confidence: number | null;
  evidence: { rationale?: string; quotes?: string[]; warnings?: string[]; truncated?: boolean };
  reviewStatus: string;
  attributes: Array<{ code: string; label: string; group_code: string; is_primary: boolean }>;
  fullText: string;
  nodes: { l2: NodeWithQuotes[]; l3: NodeWithQuotes[] };
}

const GROUP_LABELS: Record<string, string> = {
  issue: "议题领域",
  source: "信息来源",
  evaluation: "评价方式",
  strategy: "话语呈现策略",
};

const STATUS_LABELS: Record<string, string> = {
  not_reviewed: "未复核",
  pending: "待复核",
  accepted: "已采纳",
  modified: "已改判",
  rejected: "转人工",
};

interface Range {
  id: string;
  start: number;
  end: number;
  code: string;
  text: string;
}

export default function AiResultPage() {
  const params = useParams<{ id: string }>();
  const articleId = params?.id as string;
  const [data, setData] = useState<ResultData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [acting, setActing] = useState(false);
  const [activeRange, setActiveRange] = useState<string | null>(null);
  const textRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/coding/ai-result?articleId=${articleId}`);
      const json = await res.json();
      if (!res.ok) { setError(json.error ?? "加载失败"); return; }
      if (!json.data) { setError("该文章还没有 AI 编码结果"); return; }
      setData(json.data);
    } finally {
      setLoading(false);
    }
  }, [articleId]);

  useEffect(() => {
    if (articleId) load();
  }, [articleId, load]);

  // 收集高亮区间：优先用已存偏移，缺失时在正文中查找
  const ranges = useMemo<Range[]>(() => {
    if (!data) return [];
    const full = data.fullText;
    const list: Range[] = [];
    const all = [...data.nodes.l2, ...data.nodes.l3];
    all.forEach((n) => {
      n.quotes.forEach((q, qi) => {
        let start = q.start;
        let end = q.end;
        if (start == null || end == null) {
          const idx = full.indexOf(q.text);
          if (idx < 0) return;
          start = idx;
          end = idx + q.text.length;
        }
        list.push({ id: `${n.code}-${qi}`, start, end, code: n.code, text: q.text });
      });
    });
    // 排序并合并重叠
    list.sort((a, b) => a.start - b.start);
    const merged: Range[] = [];
    for (const r of list) {
      const last = merged[merged.length - 1];
      if (last && r.start <= last.end) {
        // 重叠：保留较长的，但记下另一个 code 供右侧定位
        last.end = Math.max(last.end, r.end);
        last.code = `${last.code}/${r.code}`;
        last.id = `${last.id}|${r.id}`;
      } else {
        merged.push({ ...r });
      }
    }
    return merged;
  }, [data]);

  // 正文分段渲染
  const segments = useMemo(() => {
    if (!data) return [];
    const full = data.fullText;
    const out: Array<{ type: "text" | "mark"; content: string; id?: string; code?: string }> = [];
    let cursor = 0;
    for (const r of ranges) {
      if (r.start > cursor) out.push({ type: "text", content: full.slice(cursor, r.start) });
      out.push({ type: "mark", content: full.slice(r.start, r.end), id: r.id, code: r.code });
      cursor = r.end;
    }
    if (cursor < full.length) out.push({ type: "text", content: full.slice(cursor) });
    return out;
  }, [data, ranges]);

  const jumpTo = (id: string) => {
    const prefix = id.split("|")[0];
    const el = textRef.current?.querySelector(`[data-range="${CSS.escape(prefix)}"]`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setActiveRange(prefix);
      window.setTimeout(() => setActiveRange((cur) => (cur === prefix ? null : cur)), 2200);
    }
  };

  const act = async (action: "accept" | "reject") => {
    setActing(true);
    try {
      const res = await fetch("/api/coding/ai-result", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ articleId, action }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { alert(json.error ?? "操作失败"); return; }
      await load();
    } finally {
      setActing(false);
    }
  };

  if (loading) return <div className="text-sm text-[#7F8A93]">加载中…</div>;
  if (error) return <div className="text-sm text-[#E17055]">{error}</div>;
  if (!data) return null;

  const grouped: Record<string, ResultData["attributes"]> = { issue: [], source: [], evaluation: [], strategy: [] };
  for (const a of data.attributes) grouped[a.group_code]?.push(a);

  return (
    <div className="space-y-4 max-w-6xl">
      <div className="flex items-center justify-between">
        <div>
          <a href="/coding/ai" className="text-xs text-[#4A90A4] hover:underline">← 返回批量编码 / 复核</a>
          <h1 className="text-lg font-semibold text-[#2D3436] mt-1">AI 编码结果 · 片段对照</h1>
          <p className="text-xs text-[#7F8A93]">状态：{STATUS_LABELS[data.reviewStatus] ?? data.reviewStatus}</p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" className="h-8 text-xs bg-[#5DAD93] hover:bg-[#4e9a82] text-white" onClick={() => act("accept")} disabled={acting}>
            采纳
          </Button>
          <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => act("reject")} disabled={acting}>
            转人工
          </Button>
          <a
            href={`/coding/manual/${articleId}`}
            className="h-8 inline-flex items-center rounded-md border border-[#E2E5E9] px-3 text-xs text-[#4A90A4] hover:bg-[#F0F2F5]"
          >
            人工编码
          </a>
        </div>
      </div>

      {/* 主框架摘要 */}
      <Card className="border-[#E2E5E9]">
        <CardContent className="p-4">
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="text-xs text-[#7F8A93]">主框架</span>
            <span className="text-lg font-semibold text-[#4A90A4]">
              {data.frame ? `${data.frame.code} ${data.frame.label}` : "—"}
            </span>
            {data.confidence != null && (
              <span className="text-xs text-[#7F8A93]">置信度 {Math.round(data.confidence * 100)}%</span>
            )}
            <span className="text-xs text-[#7F8A93]">· 高亮片段 {ranges.length} 处</span>
          </div>
          {data.evidence?.rationale && (
            <p className="text-xs text-[#636E72] mt-2 leading-relaxed">{data.evidence.rationale}</p>
          )}
          {(data.evidence?.warnings?.length ?? 0) > 0 && (
            <p className="text-[11px] text-[#E17055] mt-1">校验提示：{data.evidence.warnings!.join("；")}</p>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        {/* 左：正文 + 高亮 */}
        <Card className="border-[#E2E5E9] lg:col-span-3">
          <CardContent className="p-4">
            <h2 className="text-sm font-medium text-[#2D3436] mb-2">正文</h2>
            <div
              ref={textRef}
              className="text-[13px] leading-7 text-[#2D3436] whitespace-pre-wrap max-h-[70vh] overflow-y-auto pr-2"
            >
              {segments.length === 0 ? (
                <span className="text-[#7F8A93]">（无正文）</span>
              ) : (
                segments.map((s, i) =>
                  s.type === "text" ? (
                    <span key={i}>{s.content}</span>
                  ) : (
                    <mark
                      key={i}
                      data-range={s.id?.split("|")[0]}
                      title={`节点 ${s.code}`}
                      onClick={() => setActiveRange(s.id?.split("|")[0] ?? null)}
                      className={`cursor-pointer rounded px-0.5 transition-colors ${
                        activeRange && s.id?.includes(activeRange)
                          ? "bg-[#E1A055] text-[#2D3436]"
                          : "bg-[#5DAD93]/25 text-[#2D3436] hover:bg-[#5DAD93]/40"
                      }`}
                    >
                      {s.content}
                    </mark>
                  ),
                )
              )}
            </div>
          </CardContent>
        </Card>

        {/* 右：节点列表 + 引证 */}
        <Card className="border-[#E2E5E9] lg:col-span-2">
          <CardContent className="p-4 space-y-4 max-h-[70vh] overflow-y-auto">
            <div>
              <h2 className="text-sm font-medium text-[#2D3436] mb-2">
                二级节点（{data.nodes.l2.length}）
              </h2>
              {data.nodes.l2.length === 0 ? (
                <p className="text-xs text-[#E17055]">未选择二级节点</p>
              ) : (
                <div className="space-y-2">
                  {data.nodes.l2.map((n) => (
                    <NodeBlock key={n.code} node={n} color="#4A90A4" onJump={jumpTo} />
                  ))}
                </div>
              )}
            </div>

            <div>
              <h2 className="text-sm font-medium text-[#2D3436] mb-2">
                三级节点（{data.nodes.l3.length}）
              </h2>
              {data.nodes.l3.length === 0 ? (
                <p className="text-xs text-[#7F8A93]">未选择三级节点</p>
              ) : (
                <div className="space-y-2">
                  {data.nodes.l3.map((n) => (
                    <NodeBlock key={n.code} node={n} color="#5DAD93" onJump={jumpTo} />
                  ))}
                </div>
              )}
            </div>

            <div className="border-t border-[#F0F2F5] pt-3">
              <h2 className="text-sm font-medium text-[#2D3436] mb-2">辅助属性</h2>
              {(["issue", "source", "evaluation", "strategy"] as const).map((g) => (
                <div key={g} className="mb-2">
                  <p className="text-[11px] text-[#7F8A93] mb-1">{GROUP_LABELS[g]}</p>
                  {grouped[g].length === 0 ? (
                    <p className="text-[11px] text-[#7F8A93]">无</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {grouped[g].map((a) => (
                        <span
                          key={a.code}
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] ${
                            a.is_primary ? "bg-[#E17055]/10 text-[#b04a33] font-medium" : "bg-[#F0F2F5] text-[#636E72]"
                          }`}
                        >
                          {a.code} {a.label}
                          {a.is_primary && " · 主要"}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function NodeBlock({
  node,
  color,
  onJump,
}: {
  node: NodeWithQuotes;
  color: string;
  onJump: (id: string) => void;
}) {
  return (
    <div className="rounded-md border border-[#F0F2F5] p-2">
      <div className="flex items-baseline gap-2">
        <span className="text-xs font-mono font-medium" style={{ color }}>{node.code}</span>
        <span className="text-xs text-[#2D3436]">{node.label}</span>
      </div>
      {node.description && <p className="text-[11px] text-[#7F8A93] mt-0.5">{node.description}</p>}
      {node.quotes.length === 0 ? (
        <p className="text-[11px] text-[#E1A055] mt-1">无原文引证</p>
      ) : (
        <ul className="mt-1 space-y-1">
          {node.quotes.map((q, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => onJump(`${node.code}-${i}`)}
                className="text-left w-full border-l-2 pl-2 text-[11px] text-[#636E72] hover:bg-[#F0F2F5] rounded-r"
                style={{ borderColor: color }}
                title="点击定位到正文"
              >
                {q.text.length > 160 ? `${q.text.slice(0, 160)}…` : q.text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
