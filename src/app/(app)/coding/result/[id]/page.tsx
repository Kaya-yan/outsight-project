"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

interface NodeItem {
  code: string;
  label: string;
  description: string | null;
}

interface ResultData {
  frame: { code: string; label: string } | null;
  confidence: number | null;
  evidence: { rationale?: string; quotes?: string[]; warnings?: string[]; truncated?: boolean };
  reviewStatus: string;
  attributes: Array<{ code: string; label: string; group_code: string; is_primary: boolean }>;
  nodes: { l2: NodeItem[]; l3: NodeItem[] };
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

export default function AiResultPage() {
  const params = useParams<{ id: string }>();
  const articleId = params?.id as string;
  const [data, setData] = useState<ResultData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [acting, setActing] = useState(false);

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
    <div className="space-y-4 max-w-4xl">
      <div className="flex items-center justify-between">
        <div>
          <a href="/coding/ai" className="text-xs text-[#4A90A4] hover:underline">← 返回批量编码 / 复核</a>
          <h1 className="text-lg font-semibold text-[#2D3436] mt-1">AI 编码结果</h1>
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

      {/* 主框架 */}
      <Card className="border-[#E2E5E9]">
        <CardContent className="p-4">
          <h2 className="text-sm font-medium text-[#2D3436] mb-2">主框架</h2>
          <div className="flex items-baseline gap-3">
            <span className="text-xl font-semibold text-[#4A90A4]">
              {data.frame ? `${data.frame.code} ${data.frame.label}` : "—"}
            </span>
            {data.confidence != null && (
              <span className="text-xs text-[#7F8A93]">置信度 {Math.round(data.confidence * 100)}%</span>
            )}
          </div>
          {data.evidence?.rationale && (
            <p className="text-xs text-[#636E72] mt-2 leading-relaxed">{data.evidence.rationale}</p>
          )}
          {(data.evidence?.quotes?.length ?? 0) > 0 && (
            <div className="mt-3 space-y-1">
              <p className="text-[11px] text-[#7F8A93]">原文引证</p>
              {data.evidence.quotes!.map((q, i) => (
                <blockquote key={i} className="border-l-2 border-[#5DAD93] pl-2 text-[11px] text-[#636E72]">
                  {q}
                </blockquote>
              ))}
            </div>
          )}
          {(data.evidence?.warnings?.length ?? 0) > 0 && (
            <p className="text-[11px] text-[#E17055] mt-2">校验提示：{data.evidence.warnings!.join("；")}</p>
          )}
          {data.evidence?.truncated && (
            <p className="text-[11px] text-[#E1A055] mt-1">注：正文过长已截断首尾处理</p>
          )}
        </CardContent>
      </Card>

      {/* 二级/三级节点 */}
      <Card className="border-[#E2E5E9]">
        <CardContent className="p-4 space-y-3">
          <h2 className="text-sm font-medium text-[#2D3436]">二级 / 三级节点</h2>
          <div>
            <p className="text-[11px] text-[#7F8A93] mb-1">二级节点（{data.nodes.l2.length}）</p>
            {data.nodes.l2.length === 0 ? (
              <p className="text-xs text-[#E17055]">未选择二级节点</p>
            ) : (
              <ul className="space-y-1">
                {data.nodes.l2.map((n) => (
                  <li key={n.code} className="text-xs text-[#2D3436]">
                    <span className="font-mono text-[#4A90A4] mr-1">{n.code}</span>
                    {n.label}
                    {n.description && <span className="block text-[11px] text-[#7F8A93] ml-8">{n.description}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <p className="text-[11px] text-[#7F8A93] mb-1">三级节点（{data.nodes.l3.length}）</p>
            {data.nodes.l3.length === 0 ? (
              <p className="text-xs text-[#7F8A93]">未选择三级节点</p>
            ) : (
              <ul className="space-y-1">
                {data.nodes.l3.map((n) => (
                  <li key={n.code} className="text-xs text-[#2D3436]">
                    <span className="font-mono text-[#5DAD93] mr-1">{n.code}</span>
                    {n.label}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 辅助属性 */}
      <Card className="border-[#E2E5E9]">
        <CardContent className="p-4 space-y-3">
          <h2 className="text-sm font-medium text-[#2D3436]">辅助属性</h2>
          {(["issue", "source", "evaluation", "strategy"] as const).map((g) => (
            <div key={g}>
              <p className="text-[11px] text-[#7F8A93] mb-1">{GROUP_LABELS[g]}（{grouped[g].length}）</p>
              {grouped[g].length === 0 ? (
                <p className="text-xs text-[#7F8A93]">无</p>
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
        </CardContent>
      </Card>
    </div>
  );
}
