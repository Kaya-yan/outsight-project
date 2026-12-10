"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { MEDIA_OUTLETS } from "@/lib/constants";

interface CodingStats {
  totalArticles: number;
  aiCoded: number;
  pendingAi: number;
  pendingReview: number;
  accepted: number;
  modified: number;
  rejected: number;
  byFrame: Record<string, number>;
}

interface PendingRow {
  id: string;
  title: string;
  media: string | null;
  publish_date: string | null;
}

interface ReviewRow {
  articleId: string;
  title: string;
  media: string | null;
  publishDate: string | null;
  frameCode: string;
  frameLabel: string;
  confidence: number | null;
  rationale: string;
}

interface FrameNode {
  id: string;
  code: string;
  label: string;
  description: string | null;
}

export default function AiCodingPage() {
  const [stats, setStats] = useState<CodingStats | null>(null);
  const [scope, setScope] = useState<"en" | "domestic" | "all">("en");
  const [media, setMedia] = useState("");
  const [concurrency, setConcurrency] = useState(3);
  const [running, setRunning] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [progress, setProgress] = useState({ ok: 0, fail: 0, review: 0 });
  const [logs, setLogs] = useState<string[]>([]);
  const stopRef = useRef(false);
  const failedRef = useRef<Set<string>>(new Set());

  const [queue, setQueue] = useState<ReviewRow[]>([]);
  const [queueMedia, setQueueMedia] = useState("");
  const [queueLoading, setQueueLoading] = useState(false);
  const [frames, setFrames] = useState<FrameNode[]>([]);
  const [modifyTarget, setModifyTarget] = useState<Record<string, string>>({});

  const pushLog = (msg: string) => {
    setLogs((prev) => [`${new Date().toLocaleTimeString("zh-CN", { hour12: false })} ${msg}`, ...prev].slice(0, 60));
  };

  const loadStats = useCallback(async () => {
    try {
      const res = await fetch(`/api/ai/coding/stats?scope=${scope}`);
      if (res.ok) {
        const json = await res.json();
        setStats(json.data);
      }
    } catch {
      /* ignore */
    }
  }, [scope]);

  const loadQueue = useCallback(async () => {
    setQueueLoading(true);
    try {
      const qs = new URLSearchParams({ limit: "20", scope });
      if (queueMedia) qs.set("media", queueMedia);
      const res = await fetch(`/api/ai/coding/review-queue?${qs}`);
      if (res.ok) {
        const json = await res.json();
        setQueue(json.data ?? []);
      }
    } finally {
      setQueueLoading(false);
    }
  }, [queueMedia, scope]);

  useEffect(() => {
    loadStats();
    fetch("/api/coding/frames")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setFrames(j?.data ?? []))
      .catch(() => {});
  }, [loadStats]);
  const processOne = async (article: PendingRow): Promise<"ok" | "fail" | "review"> => {
    try {
      const res = await fetch("/api/ai/coding/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ articleId: article.id }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        failedRef.current.add(article.id);
        pushLog(`❌ ${article.title.slice(0, 36)}：${json.error ?? res.statusText}`);
        return "fail";
      }
      const badge = json.reviewStatus === "pending" ? "⚠️待复核" : "✅";
      pushLog(`${badge} ${article.title.slice(0, 36)} → ${json.frameLabel} ${json.confidence != null ? `(${Math.round(json.confidence * 100)}%)` : ""}`);
      return json.reviewStatus === "pending" ? "review" : "ok";
    } catch (e) {
      failedRef.current.add(article.id);
      pushLog(`❌ ${article.title.slice(0, 36)}：${e instanceof Error ? e.message : "请求失败"}`);
      return "fail";
    }
  };

  const startBatch = async () => {
    if (running) return;
    stopRef.current = false;
    failedRef.current = new Set();
    setRunning(true);
    setPausing(false);
    setProgress({ ok: 0, fail: 0, review: 0 });
    let rounds = 0;

    try {
      while (!stopRef.current && rounds < 400) {
        rounds += 1;
        const qs = new URLSearchParams({ limit: String(concurrency * 3), scope });
        if (media) qs.set("media", media);
        const res = await fetch(`/api/ai/coding/pending?${qs}`);
        if (!res.ok) {
          pushLog("读取待编码清单失败，停止");
          break;
        }
        const json = await res.json();
        const rows: PendingRow[] = (json.data ?? []).filter((r: PendingRow) => !failedRef.current.has(r.id));
        if (rows.length === 0) {
          pushLog("✅ 没有可继续处理的文章（剩余均为失败项或已全部完成）");
          break;
        }
        const batch = rows.slice(0, concurrency);

        const results = await Promise.all(batch.map(processOne));
        setProgress((p) => ({
          ok: p.ok + results.filter((r) => r === "ok").length,
          fail: p.fail + results.filter((r) => r === "fail").length,
          review: p.review + results.filter((r) => r === "review").length,
        }));
        await loadStats();

        if (stopRef.current) {
          pushLog(`⏸ 已暂停（本轮 ${batch.length} 篇已处理完）`);
          break;
        }
      }
    } finally {
      setRunning(false);
      setPausing(false);
      await loadStats();
    }
  };

  const requestPause = () => {
    if (!running || pausing) return;
    stopRef.current = true;
    setPausing(true);
    pushLog("⏸ 已请求暂停：等待当前批次完成（最多并发数篇），不会丢失已处理结果…");
  };

  const reviewAction = async (row: ReviewRow, action: "accept" | "reject" | "modify") => {
    const body: Record<string, string> = { articleId: row.articleId, action };
    if (action === "modify") {
      const target = modifyTarget[row.articleId];
      if (!target) {
        alert("请先选择要改判的框架");
        return;
      }
      body.frameNodeId = target;
    }
    const res = await fetch("/api/coding/ai-result", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      alert(json.error ?? "操作失败");
      return;
    }
    setQueue((q) => q.filter((r) => r.articleId !== row.articleId));
    loadStats();
  };

  const pct = stats && stats.totalArticles > 0 ? Math.round((stats.aiCoded / stats.totalArticles) * 100) : 0;

  return (
    <div className="space-y-4 max-w-6xl">
      <div>
        <h1 className="text-xl font-semibold text-[#2D3436]">AI 批量编码</h1>
        <p className="text-xs text-[#7F8A93] mt-1">
          依据《涉华报道质性编码手册》两阶段编码：先定 5 类主框架，再选二三级节点与 4 类辅助属性。低置信度、混合/矛盾框架自动进入复核队列。
        </p>
        <p className="text-xs text-[#E17055] mt-1">
          注意：语料工作台只显示英文语料；国媒语料不会出现在那里，请在此切换「语料范围」查看与编码。
        </p>
      </div>

      {/* 统计 */}
      <div className="grid grid-cols-4 gap-3">
        {[
          { label: "语料总数", value: stats?.totalArticles ?? 0, color: "#2D3436" },
          { label: "已 AI 编码", value: stats?.aiCoded ?? 0, color: "#4A90A4" },
          { label: "待复核", value: stats?.pendingReview ?? 0, color: "#E17055" },
          { label: "完成度", value: `${pct}%`, color: "#5DAD93" },
        ].map((c) => (
          <Card key={c.label} className="border-[#E2E5E9]">
            <CardContent className="p-4 text-center">
              <p className="text-2xl font-mono font-semibold" style={{ color: c.color }}>{c.value}</p>
              <p className="text-xs text-[#7F8A93] mt-1">{c.label}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {stats && Object.keys(stats.byFrame).length > 0 && (
        <Card className="border-[#E2E5E9]">
          <CardContent className="p-4">
            <h3 className="text-sm font-medium text-[#2D3436] mb-3">框架分布（AI 判定）</h3>
            <div className="space-y-2">
              {Object.entries(stats.byFrame)
                .sort((a, b) => b[1] - a[1])
                .map(([label, n]) => (
                  <div key={label} className="flex items-center gap-3 text-xs">
                    <span className="w-32 text-[#2D3436]">{label}</span>
                    <div className="flex-1 h-2 bg-[#E2E5E9] rounded-full overflow-hidden">
                      <div className="h-full bg-[#4A90A4]" style={{ width: `${stats.aiCoded ? (n / stats.aiCoded) * 100 : 0}%` }} />
                    </div>
                    <span className="w-12 text-right text-[#7F8A93]">{n}</span>
                  </div>
                ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 批量 */}
      <Card className="border-[#E2E5E9]">
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-sm font-medium text-[#2D3436]">批量执行</h3>
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value as "en" | "domestic" | "all")}
              disabled={running}
              className="h-8 rounded-md border border-[#E2E5E9] bg-white px-2 text-xs"
              title="选择要编码的语料范围"
            >
              <option value="en">英文语料（外媒）</option>
              <option value="domestic">国媒语料</option>
              <option value="all">全部语料</option>
            </select>
            <select
              value={media}
              onChange={(e) => setMedia(e.target.value)}
              disabled={running}
              className="h-8 rounded-md border border-[#E2E5E9] bg-white px-2 text-xs"
            >
              <option value="">全部媒体</option>
              {MEDIA_OUTLETS.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
            <select
              value={concurrency}
              onChange={(e) => setConcurrency(Number(e.target.value))}
              disabled={running}
              className="h-8 rounded-md border border-[#E2E5E9] bg-white px-2 text-xs"
            >
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>并发 {n}</option>
              ))}
            </select>
            {running ? (
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={requestPause}
                disabled={pausing}
              >
                {pausing ? "正在暂停…" : "暂停"}
              </Button>
            ) : (
              <Button size="sm" className="h-8 text-xs bg-[#4A90A4] hover:bg-[#3D7D8F] text-white" onClick={startBatch} disabled={(stats?.pendingAi ?? 0) === 0}>
                开始批量编码
              </Button>
            )}
            <span className="text-xs text-[#7F8A93]">
              本轮：成功 {progress.ok} · 待复核 {progress.review} · 失败 {progress.fail}
            </span>
          </div>
          <div className="h-2 bg-[#E2E5E9] rounded-full overflow-hidden">
            <div className="h-full bg-[#5DAD93] transition-all" style={{ width: `${pct}%` }} />
          </div>
          <div className="bg-[#2D3436] text-[#dfe6e9] font-mono text-[11px] rounded-md p-3 h-48 overflow-y-auto whitespace-pre-wrap">
            {logs.length === 0 ? "等待开始…" : logs.join("\n")}
          </div>
          <p className="text-[11px] text-[#7F8A93]">
            说明：失败项会在本轮内自动跳过，不无限重试；修复问题后重新点击开始即可续跑。跑完一批后先抽查 5–10 篇，确认质量再全量执行。
          </p>
        </CardContent>
      </Card>

      {/* 复核队列 */}
      <Card className="border-[#E2E5E9]">
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-sm font-medium text-[#2D3436]">复核队列</h3>
            <select
              value={queueMedia}
              onChange={(e) => setQueueMedia(e.target.value)}
              className="h-8 rounded-md border border-[#E2E5E9] bg-white px-2 text-xs"
            >
              <option value="">全部媒体</option>
              {MEDIA_OUTLETS.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
            <Button variant="outline" size="sm" className="h-8 text-xs" onClick={loadQueue} disabled={queueLoading}>
              {queueLoading ? "加载中…" : "加载待复核"}
            </Button>
            <span className="text-xs text-[#7F8A93]">共 {queue.length} 篇</span>
          </div>

          {queue.length === 0 ? (
            <p className="text-xs text-[#7F8A93] py-4">暂无待复核项。低置信度（&lt;65%）、混合/矛盾框架、或校验有告警的结果会自动出现在这里。</p>
          ) : (
            <div className="divide-y divide-[#F0F2F5]">
              {queue.map((row) => (
                <div key={row.articleId} className="py-3 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm text-[#2D3436] truncate">{row.title}</p>
                      <p className="text-[11px] text-[#7F8A93] mt-0.5">
                        {row.media ?? "-"} · {row.publishDate ?? "-"} · AI：{row.frameCode} {row.frameLabel}
                        {row.confidence != null && ` · 置信度 ${Math.round(row.confidence * 100)}%`}
                      </p>
                      {row.rationale && <p className="text-xs text-[#636E72] mt-1 line-clamp-2">{row.rationale}</p>}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button size="sm" className="h-7 text-[11px] bg-[#5DAD93] hover:bg-[#4e9a82] text-white" onClick={() => reviewAction(row, "accept")}>
                        采纳
                      </Button>
                      <select
                        value={modifyTarget[row.articleId] ?? ""}
                        onChange={(e) => setModifyTarget((m) => ({ ...m, [row.articleId]: e.target.value }))}
                        className="h-7 rounded border border-[#E2E5E9] bg-white px-1 text-[11px]"
                      >
                        <option value="">改判为…</option>
                        {frames.map((f) => (
                          <option key={f.id} value={f.id}>{f.code} {f.label}</option>
                        ))}
                      </select>
                      <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => reviewAction(row, "modify")}>
                        改判
                      </Button>
                      <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => reviewAction(row, "reject")}>
                        转人工
                      </Button>
                      <a
                        href={`/coding/result/${row.articleId}`}
                        className="h-7 inline-flex items-center rounded-md border border-[#E2E5E9] px-2 text-[11px] text-[#636E72] hover:bg-[#F0F2F5]"
                      >
                        详情
                      </a>
                      <a
                        href={`/coding/manual/${row.articleId}`}
                        className="h-7 inline-flex items-center rounded-md border border-[#E2E5E9] px-2 text-[11px] text-[#4A90A4] hover:bg-[#F0F2F5]"
                      >
                        人工编码
                      </a>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
