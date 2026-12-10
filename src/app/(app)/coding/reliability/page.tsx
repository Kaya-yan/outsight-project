"use client";

import { useCallback, useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

interface Reliability {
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

function kappaColor(k: number): string {
  if (k >= 0.8) return "#5DAD93";
  if (k >= 0.6) return "#4A90A4";
  if (k >= 0.4) return "#E1A055";
  return "#E17055";
}

function KappaCell({ k }: { k: number }) {
  return <span className="font-mono font-semibold" style={{ color: kappaColor(k) }}>{k.toFixed(3)}</span>;
}

export default function ReliabilityPage() {
  const [report, setReport] = useState<Reliability | null>(null);
  const [scope, setScope] = useState<"sample" | "all">("sample");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async (s: "sample" | "all") => {
    setBusy(true);
    try {
      const res = await fetch(`/api/coding/reliability?scope=${s}`);
      const json = await res.json();
      if (!res.ok) {
        setMsg(json.error ?? "计算失败");
        return;
      }
      setReport(json.data);
      setMsg("");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    load(scope);
  }, [scope, load]);

  const makeSample = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/coding/sampling", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ size: 200 }),
      });
      const json = await res.json();
      if (!res.ok) {
        setMsg(json.error ?? "抽样失败");
        return;
      }
      setMsg(`已抽取 ${json.total} 篇（${json.strata.length} 个分层），请把清单分给两名编码员独立编码`);
      setScope("sample");
      await load("sample");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 max-w-5xl">
      <div>
        <a href="/coding/ai" className="text-xs text-[#4A90A4] hover:underline">← 返回 AI 批量编码 / 复核</a>
        <h1 className="text-xl font-semibold text-[#2D3436] mt-1">编码信度</h1>
        <p className="text-xs text-[#7F8A93] mt-1">
          框架层 = 5 类单标签 Kappa；节点层 = 仅统计双方选中节点并集的二元 Kappa（不含未选节点稀释）；属性层 = 逐属性二元 Kappa。
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" className="h-8 text-xs bg-[#4A90A4] hover:bg-[#3D7D8F] text-white" onClick={makeSample} disabled={busy}>
          生成 200 篇分层抽样
        </Button>
        <div className="flex rounded-md overflow-hidden border border-[#E2E5E9] text-xs">
          {(["sample", "all"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setScope(s)}
              className={`px-3 py-1.5 ${scope === s ? "bg-[#4A90A4] text-white" : "bg-white text-[#7F8A93]"}`}
            >
              {s === "sample" ? "样本内" : "全量（有双编码的文章）"}
            </button>
          ))}
        </div>
        <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => load(scope)} disabled={busy}>
          {busy ? "计算中…" : "重新计算"}
        </Button>
        {msg && <span className="text-xs text-[#636E72]">{msg}</span>}
      </div>

      {report && (
        <>
          <p className="text-xs text-[#7F8A93]">
            口径：{report.scope === "sample" ? "抽样集" : "全量"} · 涉及文章 {report.articleCount} 篇
          </p>

          <Card className="border-[#E2E5E9]">
            <CardContent className="p-4 space-y-3">
              <h2 className="text-sm font-medium text-[#2D3436]">① 框架层（核心信度）</h2>
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-[#F0F2F5] text-[#7F8A93]">
                    <th className="text-left p-2">对比</th>
                    <th className="text-right p-2">Kappa</th>
                    <th className="text-right p-2">一致率</th>
                    <th className="text-right p-2">样本对</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-[#F0F2F5]">
                    <td className="p-2">人工 vs 人工</td>
                    <td className="p-2 text-right"><KappaCell k={report.frame.humanHuman.kappa} /></td>
                    <td className="p-2 text-right text-[#636E72]">{(report.frame.humanHuman.po * 100).toFixed(1)}%</td>
                    <td className="p-2 text-right text-[#636E72]">{report.frame.humanHuman.n}</td>
                  </tr>
                  <tr>
                    <td className="p-2">AI vs 人工</td>
                    <td className="p-2 text-right"><KappaCell k={report.frame.aiHuman.kappa} /></td>
                    <td className="p-2 text-right text-[#636E72]">{(report.frame.aiHuman.po * 100).toFixed(1)}%</td>
                    <td className="p-2 text-right text-[#636E72]">{report.frame.aiHuman.n}</td>
                  </tr>
                </tbody>
              </table>
              {Object.keys(report.frame.aiHuman.confusion).length > 0 && (
                <div>
                  <h3 className="text-xs font-medium text-[#2D3436] mb-1 mt-2">AI vs 人工 混淆矩阵（行=人工，列=AI）</h3>
                  <div className="overflow-x-auto">
                    <table className="text-[11px] border-collapse">
                      <thead>
                        <tr>
                          <th className="p-1 text-[#7F8A93]">人工＼AI</th>
                          {["1", "2", "3", "4", "5"].map((c) => (
                            <th key={c} className="p-1 text-[#7F8A93]">{c}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {["1", "2", "3", "4", "5"].map((h) => (
                          <tr key={h}>
                            <td className="p-1 text-[#7F8A93]">{h}</td>
                            {["1", "2", "3", "4", "5"].map((a) => {
                              const v = report.frame.aiHuman.confusion[h]?.[a] ?? 0;
                              return (
                                <td key={a} className={`p-1 text-center ${h === a && v > 0 ? "bg-[#5DAD93]/20 font-semibold" : v > 0 ? "bg-[#E17055]/10" : ""}`}>
                                  {v || ""}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-[#E2E5E9]">
            <CardContent className="p-4 space-y-2">
              <h2 className="text-sm font-medium text-[#2D3436]">② 节点层</h2>
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-[#F0F2F5] text-[#7F8A93]">
                    <th className="text-left p-2">对比</th>
                    <th className="text-right p-2">Kappa</th>
                    <th className="text-right p-2">Jaccard</th>
                    <th className="text-right p-2">共同选中</th>
                    <th className="text-right p-2">仅A / 仅B</th>
                    <th className="text-right p-2">并集规模</th>
                  </tr>
                </thead>
                <tbody>
                  {([["人工 vs 人工", report.nodes.humanHuman], ["AI vs 人工", report.nodes.aiHuman]] as const).map(([label, d]) => (
                    <tr key={label} className="border-b border-[#F0F2F5] last:border-0">
                      <td className="p-2">{label}</td>
                      <td className="p-2 text-right"><KappaCell k={d.kappa} /></td>
                      <td className="p-2 text-right text-[#636E72]">{d.jaccard.toFixed(3)}</td>
                      <td className="p-2 text-right text-[#636E72]">{d.matched}</td>
                      <td className="p-2 text-right text-[#636E72]">{d.onlyA} / {d.onlyB}</td>
                      <td className="p-2 text-right text-[#636E72]">{d.universe}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          <Card className="border-[#E2E5E9]">
            <CardContent className="p-4 space-y-3">
              <h2 className="text-sm font-medium text-[#2D3436]">③ 辅助属性层（逐属性 Kappa）</h2>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <h3 className="text-xs font-medium text-[#4A90A4] mb-1">人工 vs 人工</h3>
                  {report.attributes.humanHuman.length === 0 ? (
                    <p className="text-[11px] text-[#7F8A93]">暂无数据（需要两名编码员对同一批文章标注属性）</p>
                  ) : (
                    <table className="w-full text-[11px]">
                      <tbody>
                        {report.attributes.humanHuman.map((a) => (
                          <tr key={a.code} className="border-b border-[#F0F2F5] last:border-0">
                            <td className="py-1 pr-2 text-[#2D3436]">{a.code} {a.label}</td>
                            <td className="py-1 text-right"><KappaCell k={a.kappa} /></td>
                            <td className="py-1 text-right text-[#7F8A93] w-10">{a.n}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
                <div>
                  <h3 className="text-xs font-medium text-[#4A90A4] mb-1">AI vs 人工</h3>
                  {report.attributes.aiHuman.length === 0 ? (
                    <p className="text-[11px] text-[#7F8A93]">暂无数据</p>
                  ) : (
                    <table className="w-full text-[11px]">
                      <tbody>
                        {report.attributes.aiHuman.map((a) => (
                          <tr key={a.code} className="border-b border-[#F0F2F5] last:border-0">
                            <td className="py-1 pr-2 text-[#2D3436]">{a.code} {a.label}</td>
                            <td className="py-1 text-right"><KappaCell k={a.kappa} /></td>
                            <td className="py-1 text-right text-[#7F8A93] w-10">{a.n}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
