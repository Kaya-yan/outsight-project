"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

interface Session {
  article: { id: string; title: string; media: string | null; publish_date: string | null; status: string };
  frames: Array<{ id: string; code: string; label: string; description: string | null }>;
  nodes: Array<{ id: string; code: string; label: string; description: string | null; level: number; parentCode: string | null }>;
  attributes: Record<string, Array<{ id: string; code: string; label: string; definition: string | null }>>;
  chosen: { frameNodeId: string | null; nodeIds: string[]; attributeIds: string[]; issuePrimaryIds: string[] };
}

const GROUP_LABELS: Record<string, string> = {
  issue: "议题领域（可多选，可标主要）",
  source: "信息来源（可多选）",
  evaluation: "评价方式（可多选）",
  strategy: "话语呈现策略（可多选）",
};

export default function ManualCodingPage() {
  const params = useParams<{ id: string }>();
  const articleId = params?.id as string;

  const [session, setSession] = useState<Session | null>(null);
  const [frameId, setFrameId] = useState<string | null>(null);
  const [nodeIds, setNodeIds] = useState<Set<string>>(new Set());
  const [attrIds, setAttrIds] = useState<Set<string>>(new Set());
  const [primaryIds, setPrimaryIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (chosenFrame?: string | null) => {
    try {
      const qs = chosenFrame ? `?articleId=${articleId}` : `?articleId=${articleId}`;
      const res = await fetch(`/api/coding/manual${qs}`);
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "加载失败");
        return;
      }
      const s: Session = json.data;
      setSession(s);
      setFrameId((prev) => chosenFrame ?? prev ?? s.chosen.frameNodeId);
      setNodeIds(new Set(s.chosen.nodeIds));
      setAttrIds(new Set(s.chosen.attributeIds));
      setPrimaryIds(new Set(s.chosen.issuePrimaryIds));
    } finally {
      setLoading(false);
    }
  }, [articleId]);

  useEffect(() => {
    if (articleId) load();
  }, [articleId, load]);

  const chooseFrame = (id: string) => {
    setFrameId(id);
    // 切换框架后清空节点选择（候选树由下方按框架编号过滤）
    setNodeIds(new Set());
  };

  // 本地按框架过滤：需要 lft/rgt，这里用 code 前缀兜底（如 2.4.x 属于 2）
  const frameCode = session?.frames.find((f) => f.id === frameId)?.code;
  const visibleNodes = (session?.nodes ?? []).filter((n) => {
    if (!frameCode) return false;
    const root = frameCode.split(".")[0];
    return n.code.split(".")[0] === root;
  });
  const l2 = visibleNodes.filter((n) => n.level === 2);
  const l3ByParent = new Map<string, typeof visibleNodes>();
  for (const n of visibleNodes.filter((x) => x.level === 3)) {
    const key = n.parentCode ?? n.code.split(".").slice(0, 2).join(".");
    if (!l3ByParent.has(key)) l3ByParent.set(key, []);
    l3ByParent.get(key)!.push(n);
  }

  const toggle = (set: Set<string>, id: string): Set<string> => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };

  const save = async () => {
    if (!frameId) return setError("请先选择主框架");
    const hasL2 = visibleNodes.some((n) => n.level === 2 && nodeIds.has(n.id));
    if (!hasL2) return setError("请至少选择一个二级节点");
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/coding/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          articleId,
          frameNodeId: frameId,
          nodeIds: [...nodeIds],
          attributeIds: [...attrIds],
          issuePrimaryIds: [...primaryIds],
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "保存失败");
        return;
      }
      alert(`已保存：${json.savedNodes} 个节点、${json.savedAttributes} 项属性`);
      await load(frameId);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="text-sm text-[#7F8A93]">加载中…</div>;
  if (!session) return <div className="text-sm text-[#E17055]">{error || "加载失败"}</div>;

  return (
    <div className="space-y-4 max-w-4xl">
      <div>
        <a href="/coding/ai" className="text-xs text-[#4A90A4] hover:underline">← 返回 AI 批量编码 / 复核</a>
        <h1 className="text-lg font-semibold text-[#2D3436] mt-1">{session.article.title}</h1>
        <p className="text-xs text-[#7F8A93]">
          {session.article.media ?? "-"} · {session.article.publish_date ?? "-"} · 当前状态：{session.article.status}
        </p>
      </div>

      {/* 步骤 1：主框架 */}
      <Card className="border-[#E2E5E9]">
        <CardContent className="p-4 space-y-3">
          <h2 className="text-sm font-medium text-[#4A90A4]">① 选择主框架（只能选一个）</h2>
          <div className="grid grid-cols-1 gap-2">
            {session.frames.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => chooseFrame(f.id)}
                className={`text-left rounded-md border p-3 transition-colors ${
                  frameId === f.id ? "border-[#4A90A4] bg-[#4A90A4]/5" : "border-[#E2E5E9] hover:border-[#4A90A4]/50"
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] text-white ${frameId === f.id ? "bg-[#4A90A4]" : "bg-[#C9D3D8]"}`}>
                    {f.code}
                  </span>
                  <span className="text-sm font-medium text-[#2D3436]">{f.label}</span>
                </div>
                {f.description && <p className="text-[11px] text-[#7F8A93] mt-1 line-clamp-3">{f.description}</p>}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* 步骤 2：节点 */}
      <Card className="border-[#E2E5E9]">
        <CardContent className="p-4 space-y-3">
          <h2 className="text-sm font-medium text-[#4A90A4]">② 选择节点（须属于所选框架；二级至少选 1 个）</h2>
          {!frameId ? (
            <p className="text-xs text-[#7F8A93]">请先选择主框架</p>
          ) : visibleNodes.length === 0 ? (
            <p className="text-xs text-[#7F8A93]">该框架暂无可选节点（请确认 0014 种子已执行）</p>
          ) : (
            <div className="space-y-3">
              {l2.map((p) => (
                <div key={p.id} className="border border-[#F0F2F5] rounded-md p-2">
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={nodeIds.has(p.id)}
                      onChange={() => setNodeIds(toggle(nodeIds, p.id))}
                    />
                    <span>
                      <span className="text-sm text-[#2D3436]">{p.code} {p.label}</span>
                      {p.description && <span className="block text-[11px] text-[#7F8A93]">{p.description}</span>}
                    </span>
                  </label>
                  {(l3ByParent.get(p.code) ?? []).length > 0 && (
                    <div className="ml-6 mt-1 space-y-1">
                      {(l3ByParent.get(p.code) ?? []).map((k) => (
                        <label key={k.id} className="flex items-start gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            className="mt-0.5"
                            checked={nodeIds.has(k.id)}
                            onChange={() => setNodeIds(toggle(nodeIds, k.id))}
                          />
                          <span>
                            <span className="text-xs text-[#2D3436]">{k.code} {k.label}</span>
                            {k.description && <span className="block text-[11px] text-[#7F8A93]">{k.description}</span>}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 步骤 3：辅助属性 */}
      <Card className="border-[#E2E5E9]">
        <CardContent className="p-4 space-y-4">
          <h2 className="text-sm font-medium text-[#4A90A4]">③ 辅助属性（可多选）</h2>
          {(["issue", "source", "evaluation", "strategy"] as const).map((g) => (
            <div key={g}>
              <h3 className="text-xs font-medium text-[#2D3436] mb-1">{GROUP_LABELS[g]}</h3>
              <div className="flex flex-wrap gap-2">
                {(session.attributes[g] ?? []).map((a) => {
                  const checked = attrIds.has(a.id);
                  return (
                    <span key={a.id} className="inline-flex items-center gap-1">
                      <label
                        title={a.definition ?? ""}
                        className={`cursor-pointer rounded-full border px-2 py-1 text-[11px] ${
                          checked ? "border-[#5DAD93] bg-[#5DAD93]/10 text-[#217a5e]" : "border-[#E2E5E9] text-[#636E72]"
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="mr-1 align-middle"
                          checked={checked}
                          onChange={() => setAttrIds(toggle(attrIds, a.id))}
                        />
                        {a.code} {a.label}
                      </label>
                      {g === "issue" && checked && (
                        <label className="text-[10px] text-[#E17055] cursor-pointer">
                          <input
                            type="checkbox"
                            className="mr-0.5 align-middle"
                            checked={primaryIds.has(a.id)}
                            onChange={() => setPrimaryIds(toggle(primaryIds, a.id))}
                          />
                          主要
                        </label>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {error && <p className="text-xs text-[#E17055]">{error}</p>}

      <div className="flex items-center gap-3">
        <Button onClick={save} disabled={saving} className="bg-[#4A90A4] hover:bg-[#3D7D8F] text-white">
          {saving ? "保存中…" : "保存人工编码"}
        </Button>
        <span className="text-[11px] text-[#7F8A93]">保存后会同时写入节点标注，供信度计算与统计使用。</span>
      </div>
    </div>
  );
}
