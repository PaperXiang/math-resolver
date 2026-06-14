"use client";

import { useEffect, useState } from "react";
import {
  deleteProblem as apiDeleteProblem,
  listProblems,
  updateProblem,
} from "@/lib/history";
import { sanitizePreview, solidLabel } from "@/lib/title";
import type { ProblemSummary } from "@/types/problem";

type HistoryDrawerProps = {
  open: boolean;
  onClose: () => void;
  /** 点击某条记录时恢复（父层负责拉取整包并 setResult） */
  onRestore: (id: string) => void;
  /** 当前已打开记录的 id，用于高亮 */
  activeId?: string | null;
  /** 父层每次保存成功后递增，触发列表刷新 */
  refreshKey?: number;
};

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const pad = (n: number) => `${n}`.padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function statusBadge(item: ProblemSummary) {
  if (item.status === "ok" && item.valid === 1) {
    return { label: "已解析", cls: "bg-[#d1fae5] text-[#059669]" };
  }
  if (item.valid === 0) {
    return { label: "校验失败", cls: "bg-[#fee2e2] text-[#be123c]" };
  }
  if (item.status === "error") {
    return { label: "出错", cls: "bg-[#fee2e2] text-[#be123c]" };
  }
  return { label: item.status || "未知", cls: "bg-[#f1f5f9] text-[#475569]" };
}

/** 兼容旧记录：若标题里残留裸 LaTeX（含 $），清洗为安全文本 */
function displayTitle(title: string | null): string {
  if (!title) {
    return "未命名题目";
  }
  return title.includes("$") ? sanitizePreview(title) || "未命名题目" : title;
}

export default function HistoryDrawer({
  open,
  onClose,
  onRestore,
  activeId = null,
  refreshKey = 0,
}: HistoryDrawerProps) {
  const [items, setItems] = useState<ProblemSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [onlyStarred, setOnlyStarred] = useState(false);
  /** 手动搜索通过递增此 token 触发重载（输入时不实时拉取） */
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      const list = await listProblems({
        starred: onlyStarred || undefined,
        q: query || undefined,
      });
      if (!cancelled) {
        setItems(list);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // query 为手动搜索项，仅在 reloadToken 变化时读取，故不入依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, refreshKey, reloadToken, onlyStarred]);

  const handleToggleStar = async (item: ProblemSummary) => {
    const next = item.starred ? 0 : 1;
    setItems((current) =>
      current.map((it) => (it.id === item.id ? { ...it, starred: next } : it)),
    );
    await updateProblem(item.id, { starred: next === 1 });
  };

  const handleDelete = async (item: ProblemSummary) => {
    if (!window.confirm(`确认删除「${item.title ?? "未命名题目"}」？`)) {
      return;
    }
    setItems((current) => current.filter((it) => it.id !== item.id));
    await apiDeleteProblem(item.id);
  };

  return (
    <>
      {/* 遮罩 */}
      <div
        className={`fixed inset-0 z-40 bg-[#0f172a]/30 backdrop-blur-sm transition-opacity ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={onClose}
      />

      {/* 抽屉 */}
      <aside
        className={`fixed inset-y-0 right-0 z-50 flex w-full max-w-[400px] flex-col border-l border-[#e2e8f0] bg-white shadow-2xl transition-transform duration-200 ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between border-b border-[#e2e8f0] px-5 py-3.5">
          <div>
            <h2 className="text-base font-semibold text-[#0f172a]">历史题库</h2>
            <p className="text-[11px] text-[#94a3b8]">点击任意题目可恢复 3D 图与解析</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#64748b] transition-colors hover:bg-[#f1f5f9]"
          >
            ✕
          </button>
        </div>

        {/* 搜索 + 过滤 */}
        <div className="space-y-2 border-b border-[#e2e8f0] px-5 py-3">
          <div className="flex items-center gap-2">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  setReloadToken((value) => value + 1);
                }
              }}
              placeholder="搜索题目 / 题干 / 笔记"
              className="min-w-0 flex-1 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-3 py-1.5 text-sm text-[#0f172a] outline-none transition-colors focus:border-[#4f46e5] focus:bg-white"
            />
            <button
              type="button"
              onClick={() => setReloadToken((value) => value + 1)}
              className="shrink-0 rounded-lg bg-[#4f46e5] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#4338ca]"
            >
              搜索
            </button>
          </div>
          <button
            type="button"
            onClick={() => setOnlyStarred((value) => !value)}
            className={
              onlyStarred
                ? "rounded-md bg-[#fef9c3] px-2.5 py-1 text-xs font-semibold text-[#9a3412]"
                : "rounded-md px-2.5 py-1 text-xs font-medium text-[#64748b] transition-colors hover:bg-[#f1f5f9]"
            }
          >
            ★ 仅看收藏
          </button>
        </div>

        {/* 列表 */}
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {loading ? (
            <div className="flex items-center justify-center py-12 text-sm text-[#94a3b8]">
              <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-[#c7d2fe] border-t-[#4f46e5]" />
              加载中...
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-[#94a3b8]">
              <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#f1f5f9] text-xl">
                📭
              </span>
              {query || onlyStarred ? "没有匹配的题目" : "还没有保存的题目"}
            </div>
          ) : (
            <ul className="space-y-2">
              {items.map((item) => {
                const badge = statusBadge(item);
                const active = item.id === activeId;
                return (
                  <li key={item.id}>
                    <div
                      className={
                        active
                          ? "rounded-xl border-2 border-[#4f46e5] bg-[#e0e7ff]/50 p-3"
                          : "rounded-xl border border-[#e2e8f0] bg-white p-3 transition-colors hover:border-[#c7d2fe] hover:bg-[#f8fafc]"
                      }
                    >
                      <div className="flex items-start gap-2.5">
                        {item.image_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.image_url}
                            alt=""
                            className="h-12 w-12 shrink-0 rounded-lg border border-[#e2e8f0] object-cover"
                          />
                        ) : (
                          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-[#f1f5f9] text-lg">
                            🧊
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => onRestore(item.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p
                            className="truncate text-sm font-medium text-[#0f172a]"
                            title={displayTitle(item.title)}
                          >
                            {displayTitle(item.title)}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                              {badge.label}
                            </span>
                            {item.solid_type ? (
                              <span className="rounded bg-[#e0e7ff] px-1.5 py-0.5 text-[10px] font-medium text-[#3730a3]">
                                {solidLabel(item.solid_type) ?? item.solid_type}
                              </span>
                            ) : null}
                            <span className="text-[10px] text-[#94a3b8]">
                              {formatTime(item.created_at)}
                            </span>
                          </div>
                        </button>
                      </div>
                      <div className="mt-2 flex items-center justify-end gap-1 border-t border-[#f1f5f9] pt-2">
                        <button
                          type="button"
                          onClick={() => handleToggleStar(item)}
                          title={item.starred ? "取消收藏" : "收藏"}
                          className={
                            item.starred
                              ? "rounded px-2 py-0.5 text-xs font-semibold text-[#d97706] transition-colors hover:bg-[#fef9c3]"
                              : "rounded px-2 py-0.5 text-xs text-[#94a3b8] transition-colors hover:bg-[#f1f5f9] hover:text-[#d97706]"
                          }
                        >
                          {item.starred ? "★ 已收藏" : "☆ 收藏"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(item)}
                          title="删除"
                          className="rounded px-2 py-0.5 text-xs text-[#94a3b8] transition-colors hover:bg-[#fef2f2] hover:text-[#dc2626]"
                        >
                          删除
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>
    </>
  );
}
