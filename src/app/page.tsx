"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ConstraintPanel from "@/components/ConstraintPanel";
import ResultDebugPanel from "@/components/ResultDebugPanel";
import Scene3DViewer from "@/components/Scene3DViewer";
import SolutionPanel from "@/components/SolutionPanel";
import UploadPanel from "@/components/UploadPanel";
import ValidationPanel from "@/components/ValidationPanel";
import type { ConditionBinding, SummaryItem, WorkflowResult } from "@/types/workflow";

type UploadResponse = {
  image_url?: string;
  error?: string;
};

type SolveResponse = {
  result?: WorkflowResult;
  raw_text?: string;
  error?: string;
};

const MVP_MODE = "solid_geometry_custom_viewer_v1";
const LOG_PREFIX = "[GeoMind]";

async function readJsonResponse<T extends Record<string, unknown>>(
  response: Response,
): Promise<T> {
  const payload = (await response.json()) as unknown;

  if (typeof payload === "object" && payload !== null && !Array.isArray(payload)) {
    return payload as T;
  }

  throw new Error("接口返回了无法识别的数据");
}

const STATUS_LABELS: Record<string, string> = {
  ok: "解析成功",
  error: "解析出错",
  need_confirm: "需要确认",
  unsupported_or_uncertain: "无法确定",
  processing: "解析中",
};

function getStatusBadgeClass(status?: string) {
  if (status === "ok") {
    return "rounded-md bg-[#d1fae5] px-2.5 py-0.5 text-xs font-semibold text-[#059669]";
  }

  if (status === "error") {
    return "rounded-md bg-[#fee2e2] px-2.5 py-0.5 text-xs font-semibold text-[#be123c]";
  }

  if (status === "need_confirm" || status === "unsupported_or_uncertain") {
    return "rounded-md bg-[#fef9c3] px-2.5 py-0.5 text-xs font-semibold text-[#9a3412]";
  }

  return "rounded-md bg-[#e0e7ff] px-2.5 py-0.5 text-xs font-semibold text-[#3730a3]";
}

/** 按 id 在 conditionBindings / highlightGroups 中查找高亮绑定 */
function findBinding(
  result: WorkflowResult | null,
  id: string | null,
): ConditionBinding | null {
  if (!result?.scene || !id) {
    return null;
  }

  return (
    (result.scene.conditionBindings ?? []).find((item) => item.id === id) ??
    (result.scene.highlightGroups ?? []).find((item) => item.id === id) ??
    null
  );
}

/** 按 id 在条件 / 目标列表中查找摘要项 */
function findSummaryItem(
  result: WorkflowResult | null,
  id: string | null,
): SummaryItem | null {
  if (!result?.constraints_summary || !id) {
    return null;
  }

  const summary = result.constraints_summary;
  const match = (items: SummaryItem[] | undefined, prefix: string) =>
    (items ?? []).find(
      (item, index) => (item.id ?? `${prefix}_${index}`) === id,
    ) ?? null;

  return (
    match(summary.condition_items, "condition") ??
    match(summary.target_items, "target")
  );
}

type HighlightAnnotation = {
  kind: "angle" | "length" | "perpendicular";
  valueText?: string;
};

/** 根据条件类型推导 3D 标注：角度弧线 / 长度标签 / 垂直符号 */
function deriveAnnotation(item: SummaryItem | null): HighlightAnnotation | null {
  if (!item?.type) {
    return null;
  }

  const type = item.type;
  const readValue = (): string | undefined => {
    const value = item.value_degree ?? item.degree ?? item.value;
    if (typeof value === "number" && Number.isFinite(value)) {
      return `${value}`;
    }
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
    return undefined;
  };

  if (type.includes("angle")) {
    const value = readValue();
    return {
      kind: "angle",
      valueText: value ? (value.includes("°") ? value : `${value}°`) : undefined,
    };
  }

  if (type === "length" || type === "distance") {
    return { kind: "length", valueText: readValue() };
  }

  if (type.includes("perpendicular")) {
    return { kind: "perpendicular" };
  }

  return null;
}

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<WorkflowResult | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [leftTab, setLeftTab] = useState<"conditions" | "validation">("conditions");
  const [showDebug, setShowDebug] = useState(false);
  const previewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const handleFileChange = (selectedFile: File | null) => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }

    setFile(selectedFile);

    if (!selectedFile) {
      setPreviewUrl(null);
      console.info(`${LOG_PREFIX} 已清空题目图片`);
      return;
    }

    const nextPreviewUrl = URL.createObjectURL(selectedFile);
    previewUrlRef.current = nextPreviewUrl;
    setPreviewUrl(nextPreviewUrl);
    console.info(`${LOG_PREFIX} 已选择题目图片`, {
      name: selectedFile.name,
      size: selectedFile.size,
      type: selectedFile.type,
    });
  };

  const handleSubmit = async (
    selectedFile: File,
    questionText: string,
    userHint: string,
  ) => {
    const traceId =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}`;
    const startedAt = performance.now();

    setLoading(true);
    setError(null);
    setResult(null);
    setSelectedItemId(null);
    setShowUploadModal(false);
    console.info(`${LOG_PREFIX} 开始解析流程`, {
      traceId,
      fileName: selectedFile.name,
      fileSize: selectedFile.size,
      fileType: selectedFile.type,
      mvp_mode: MVP_MODE,
    });

    try {
      const uploadFormData = new FormData();
      uploadFormData.append("file", selectedFile);

      console.info(`${LOG_PREFIX} 开始上传图片到图床`, { traceId });
      const uploadResponse = await fetch("/api/upload", {
        method: "POST",
        body: uploadFormData,
      });
      const uploadPayload = await readJsonResponse<UploadResponse>(uploadResponse);
      console.info(`${LOG_PREFIX} 图床上传接口返回`, {
        traceId,
        status: uploadResponse.status,
        ok: uploadResponse.ok,
        image_url: uploadPayload.image_url,
        error: uploadPayload.error,
      });

      if (!uploadResponse.ok || !uploadPayload.image_url) {
        throw new Error(uploadPayload.error || "图片上传失败");
      }

      console.info(`${LOG_PREFIX} 图片上传完成，开始调用 Bailian Workflow`, {
        traceId,
        image_url: uploadPayload.image_url,
      });
      const solveResponse = await fetch("/api/solve", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          image_url: uploadPayload.image_url,
          question_text: questionText || "无补充题干",
          user_hint: userHint || "无额外提示",
          mvp_mode: MVP_MODE,
        }),
      });
      const solvePayload = await readJsonResponse<SolveResponse>(solveResponse);
      console.info(`${LOG_PREFIX} Bailian Workflow 接口返回`, {
        traceId,
        status: solveResponse.status,
        ok: solveResponse.ok,
        resultStatus: solvePayload.result?.status,
        message: solvePayload.result?.message,
        valid: solvePayload.result?.validation?.valid,
        scenePoints: solvePayload.result?.scene?.points?.length ?? 0,
        sceneSegments: solvePayload.result?.scene?.segments?.length ?? 0,
        steps: solvePayload.result?.solution?.steps?.length ?? 0,
        rawTextLength: solvePayload.raw_text?.length ?? 0,
      });

      if (!solveResponse.ok || !solvePayload.result) {
        throw new Error(solvePayload.error || "Bailian Workflow 解析失败");
      }

      setResult(solvePayload.result);
      setShowUploadModal(false);
      console.info(`${LOG_PREFIX} 解析流程完成`, {
        traceId,
        elapsedMs: Math.round(performance.now() - startedAt),
      });
    } catch (submitError) {
      const message =
        submitError instanceof Error ? submitError.message : "解析流程失败";

      setError(message);
      console.error(`${LOG_PREFIX} 解析流程失败`, {
        traceId,
        elapsedMs: Math.round(performance.now() - startedAt),
        message,
      });
    } finally {
      setLoading(false);
    }
  };

  const statusNotOk = Boolean(result && result.status !== "ok");
  const validationFailed = result?.validation?.valid === false;
  const statusKey = result?.status || (loading ? "processing" : "");
  const statusLabel = STATUS_LABELS[statusKey] || statusKey || "等待解析";
  const problemTitle =
    result?.constraints_summary?.problem_latex?.split("\n")[0]?.slice(0, 60) || null;
  const uncertainty = result?.constraints_summary?.uncertainty ?? [];
  const constraintErrors = result?.validation?.constraint_errors ?? [];
  const hasResult = Boolean(result);

  const highlightBinding = useMemo(
    () => findBinding(result, selectedItemId),
    [result, selectedItemId],
  );
  const highlightAnnotation = useMemo(
    () => deriveAnnotation(findSummaryItem(result, selectedItemId)),
    [result, selectedItemId],
  );

  const uploadPanel = (
    <UploadPanel
      file={file}
      previewUrl={previewUrl}
      loading={loading}
      onFileChange={handleFileChange}
      onSubmit={handleSubmit}
    />
  );

  return (
    <main className="flex min-h-screen flex-col bg-[#f1f5f9] pb-10 text-[#0f172a]">
      {/* ===== Header：轻量顶栏 ===== */}
      <header className="sticky top-0 z-30 border-b border-[#e2e8f0] bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-[1680px] items-center gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#4f46e5] text-sm font-bold text-white">
              G
            </span>
            <div className="leading-tight">
              <span className="block text-[15px] font-semibold tracking-tight">
                GeoMind
              </span>
              <span className="hidden text-[10px] font-medium text-[#94a3b8] sm:block">
                空间几何智能解题工作台
              </span>
            </div>
          </div>
          {problemTitle ? (
            <span
              className="hidden min-w-0 max-w-[420px] truncate text-[13px] text-[#64748b] md:inline"
              title={result?.constraints_summary?.problem_latex}
            >
              {problemTitle}
            </span>
          ) : null}
          <div className="ml-auto flex items-center gap-2.5">
            <span className={getStatusBadgeClass(result?.status)}>{statusLabel}</span>
            {hasResult || loading ? (
              <button
                type="button"
                onClick={() => setShowUploadModal(true)}
                disabled={loading}
                className="rounded-lg bg-[#4f46e5] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#4338ca] disabled:bg-[#e2e8f0] disabled:text-[#94a3b8]"
              >
                上传新题
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {/* ===== Workbench 三栏 ===== */}
      <div className="mx-auto grid w-full max-w-[1680px] flex-1 gap-4 px-4 py-4 sm:px-6 lg:grid-cols-[300px_minmax(0,1fr)_390px] lg:items-start">
        {/* ---- 左栏：题目信息（条件 | 校验 Tab）---- */}
        <aside className="order-2 min-w-0 lg:order-1 lg:sticky lg:top-[72px] lg:flex lg:max-h-[calc(100vh-120px)] lg:flex-col">
          <div className="flex h-full min-h-0 flex-col rounded-xl border border-[#e2e8f0] bg-white">
            <div className="flex shrink-0 gap-1 border-b border-[#e2e8f0] p-2">
              <button
                type="button"
                onClick={() => setLeftTab("conditions")}
                className={
                  leftTab === "conditions"
                    ? "flex-1 rounded-lg bg-[#e0e7ff] px-3 py-1.5 text-xs font-semibold text-[#3730a3]"
                    : "flex-1 rounded-lg px-3 py-1.5 text-xs font-medium text-[#64748b] transition-colors hover:bg-[#f1f5f9]"
                }
              >
                题目条件
              </button>
              <button
                type="button"
                onClick={() => setLeftTab("validation")}
                className={
                  leftTab === "validation"
                    ? "flex-1 rounded-lg bg-[#e0e7ff] px-3 py-1.5 text-xs font-semibold text-[#3730a3]"
                    : "flex-1 rounded-lg px-3 py-1.5 text-xs font-medium text-[#64748b] transition-colors hover:bg-[#f1f5f9]"
                }
              >
                几何校验
                {validationFailed ? (
                  <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-[#dc2626]" />
                ) : null}
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {leftTab === "conditions" ? (
                <ConstraintPanel
                  summary={result?.constraints_summary}
                  selectedId={selectedItemId}
                  onSelectItem={(id) =>
                    setSelectedItemId((current) => (current === id ? null : id))
                  }
                />
              ) : (
                <ValidationPanel validation={result?.validation} />
              )}
            </div>
          </div>
        </aside>

        {/* ---- 中栏：3D 画布（主视觉）---- */}
        <section className="order-1 flex min-w-0 flex-col gap-3 lg:order-2 lg:sticky lg:top-[72px] lg:h-[calc(100vh-120px)]">
          {/* 错误 / 校验提示（仅出错时出现） */}
          {error ? (
            <div className="flex shrink-0 items-start gap-3 rounded-xl border border-[#fecaca] bg-[#fef2f2] p-3.5 text-sm leading-6 text-[#dc2626]">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#dc2626] text-[11px] font-bold text-white">
                !
              </span>
              {error}
            </div>
          ) : null}

          {statusNotOk ? (
            <div className="shrink-0 space-y-2 rounded-xl border border-[#fecaca] bg-[#fef2f2] p-3.5 text-sm leading-6">
              <p className="font-semibold text-[#dc2626]">
                {result?.message || "Workflow 返回非 ok 状态，已阻止图形渲染。"}
              </p>
              {constraintErrors.length ? (
                <ul className="space-y-1.5 text-[#dc2626]">
                  {constraintErrors.map((item, index) => (
                    <li key={`${item}-${index}`} className="rounded-md bg-white px-3 py-2">
                      {item}
                    </li>
                  ))}
                </ul>
              ) : null}
              {uncertainty.length ? (
                <ul className="space-y-1.5 text-[#9a3412]">
                  {uncertainty.map((item, index) => (
                    <li key={`${item}-${index}`} className="rounded-md bg-[#fef9c3] px-3 py-2">
                      {item}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {validationFailed && !statusNotOk ? (
            <div className="shrink-0 rounded-xl border border-[#fde68a] bg-[#fef9c3] px-3.5 py-2.5 text-sm leading-6 text-[#9a3412]">
              几何建模未通过校验，已阻止错误图形渲染。详情见左侧「几何校验」。
            </div>
          ) : null}

          {/* 画布 / 首次上传引导 / 解析等待 */}
          <div className="h-[60vh] min-h-[420px] flex-1 lg:h-auto lg:min-h-0">
            {loading ? (
              <div className="flex h-full min-h-[360px] flex-col items-center justify-center gap-4 rounded-2xl border border-[#e2e8f0] bg-white shadow-[0_4px_24px_rgba(15,23,42,0.06)]">
                <span className="h-10 w-10 animate-spin rounded-full border-[3px] border-[#c7d2fe] border-t-[#4f46e5]" />
                <div className="space-y-1 text-center">
                  <p className="text-sm font-semibold text-[#334155]">正在解析题目...</p>
                  <p className="text-xs text-[#94a3b8]">
                    上传图片 → 调用 Bailian Workflow → 生成 3D 场景，约需十几秒
                  </p>
                </div>
              </div>
            ) : !hasResult ? (
              <div className="mx-auto h-full max-w-xl overflow-y-auto py-1">
                {uploadPanel}
              </div>
            ) : (
              <Scene3DViewer
                scene={result?.scene}
                status={result?.status}
                validation={result?.validation}
                message={result?.message}
                highlightBinding={highlightBinding}
                highlightAnnotation={highlightAnnotation}
                onClearHighlight={() => setSelectedItemId(null)}
              />
            )}
          </div>

          {/* 高亮联动提示条 */}
          {highlightBinding ? (
            <div className="flex shrink-0 items-center gap-2 rounded-lg border border-[#c7d2fe] bg-[#e0e7ff]/60 px-3 py-1.5 text-xs font-medium text-[#3730a3]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#4f46e5]" />
              正在高亮：{highlightBinding.id}
              {highlightBinding.points?.length
                ? ` · ${highlightBinding.points.join("、")}`
                : ""}
              <button
                type="button"
                onClick={() => setSelectedItemId(null)}
                className="ml-auto rounded px-1.5 py-0.5 text-[#4f46e5] transition-colors hover:bg-white"
              >
                取消 ✕
              </button>
            </div>
          ) : null}
        </section>

        {/* ---- 右栏：解题解析 ---- */}
        <section className="order-3 min-w-0 lg:sticky lg:top-[72px] lg:max-h-[calc(100vh-120px)] lg:overflow-y-auto lg:pr-0.5">
          <SolutionPanel solution={result?.solution} />
        </section>
      </div>

      {/* ===== 底部状态栏 ===== */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#e2e8f0] bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-9 w-full max-w-[1680px] items-center gap-3 px-4 text-xs sm:px-6">
          {loading ? (
            <span className="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-[#c7d2fe] border-t-[#4f46e5]" />
          ) : (
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                result?.status === "ok"
                  ? "bg-[#059669]"
                  : result?.status
                    ? "bg-[#dc2626]"
                    : "bg-[#cbd5e1]"
              }`}
            />
          )}
          <p className="min-w-0 flex-1 truncate text-[#64748b]" title={result?.message}>
            {result?.message ||
              (loading
                ? "正在上传图片并调用 Bailian Workflow..."
                : "上传题目图片并点击开始解析")}
          </p>
          <span className="hidden font-mono text-[10px] text-[#94a3b8] sm:inline">
            {result?.mvp || MVP_MODE}
          </span>
          {hasResult ? (
            <button
              type="button"
              onClick={() => setShowDebug((value) => !value)}
              className={
                showDebug
                  ? "rounded bg-[#e0e7ff] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#3730a3]"
                  : "rounded px-2 py-0.5 font-mono text-[10px] font-semibold text-[#94a3b8] transition-colors hover:bg-[#f1f5f9] hover:text-[#475569]"
              }
            >
              DEBUG
            </button>
          ) : null}
        </div>
      </div>

      {/* ===== Debug 抽屉 ===== */}
      {showDebug && result ? (
        <div className="fixed inset-x-0 bottom-9 z-20 border-t border-[#e2e8f0] bg-[#f8fafc] shadow-[0_-8px_24px_rgba(15,23,42,0.08)]">
          <div className="mx-auto w-full max-w-[1680px] px-4 sm:px-6">
            <div className="flex items-center justify-between py-2.5">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#64748b]">
                Workflow 原始数据
              </p>
              <button
                type="button"
                onClick={() => setShowDebug(false)}
                className="rounded px-2 py-0.5 text-xs text-[#64748b] transition-colors hover:bg-[#f1f5f9]"
              >
                收起 ✕
              </button>
            </div>
            <div className="max-h-[42vh] overflow-y-auto pb-4">
              <ResultDebugPanel result={result} variant="drawer" />
            </div>
          </div>
        </div>
      ) : null}

      {/* ===== 上传新题弹层 ===== */}
      {showUploadModal ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-[#0f172a]/40 p-4 backdrop-blur-sm"
          onClick={(event) => {
            if (event.target === event.currentTarget && !loading) {
              setShowUploadModal(false);
            }
          }}
        >
          <div className="relative flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
            <button
              type="button"
              onClick={() => setShowUploadModal(false)}
              disabled={loading}
              className="absolute right-3 top-3 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-white/80 text-[#64748b] transition-colors hover:bg-[#f1f5f9]"
            >
              ✕
            </button>
            <div className="min-h-0 flex-1 overflow-y-auto">{uploadPanel}</div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
