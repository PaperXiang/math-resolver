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
    return "rounded-md bg-[#d9f3e1] px-3 py-1 text-xs font-semibold text-[#1aae39]";
  }

  if (status === "error") {
    return "rounded-md bg-[#fde0ec] px-3 py-1 text-xs font-semibold text-[#a02e6d]";
  }

  if (status === "need_confirm" || status === "unsupported_or_uncertain") {
    return "rounded-md bg-[#fef7d6] px-3 py-1 text-xs font-semibold text-[#793400]";
  }

  return "rounded-md bg-[#e6e0f5] px-3 py-1 text-xs font-semibold text-[#391c57]";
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

  const highlightBinding = useMemo(
    () => findBinding(result, selectedItemId),
    [result, selectedItemId],
  );
  const highlightAnnotation = useMemo(
    () => deriveAnnotation(findSummaryItem(result, selectedItemId)),
    [result, selectedItemId],
  );

  return (
    <main className="flex min-h-screen flex-col bg-[#f4f4f7] text-[#1a1a1a]">
      {/* ===== Header：工作台顶栏 ===== */}
      <header className="sticky top-0 z-20 border-b border-[#1a2a52] bg-[#0a1530] text-white">
        <div className="mx-auto flex h-14 w-full max-w-[1600px] items-center gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#5645d4] to-[#7b3ff2] text-sm font-bold shadow-[0_2px_8px_rgba(86,69,212,0.5)]">
              G
            </span>
            <div className="leading-tight">
              <span className="block text-[15px] font-semibold tracking-tight">
                GeoMind
              </span>
              <span className="hidden text-[10px] font-medium text-[#7d87a8] sm:block">
                空间几何智能解题工作台
              </span>
            </div>
          </div>
          <div className="ml-auto flex min-w-0 items-center gap-3">
            {problemTitle ? (
              <span
                className="hidden max-w-[460px] truncate text-[13px] text-[#a4abc4] md:inline"
                title={result?.constraints_summary?.problem_latex}
              >
                {problemTitle}
              </span>
            ) : null}
            <span className={getStatusBadgeClass(result?.status)}>
              {statusLabel}
            </span>
          </div>
        </div>
      </header>

      {/* ===== Workbench：移动端单列，lg 两栏，xl 三栏 ===== */}
      <div className="mx-auto grid w-full max-w-[1600px] flex-1 gap-5 px-4 py-5 sm:px-6 lg:grid-cols-[340px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)_400px]">
        {/* ---- ① 输入区（左上）---- */}
        <div className="min-w-0 max-lg:order-1 lg:col-start-1 lg:row-start-1">
          <UploadPanel
            file={file}
            previewUrl={previewUrl}
            loading={loading}
            onFileChange={handleFileChange}
            onSubmit={handleSubmit}
          />
        </div>

        {/* ---- ② 画布区（中央主视觉）---- */}
        <section className="min-w-0 space-y-4 max-lg:order-2 lg:col-start-2 lg:row-start-1 xl:row-span-2">
          {/* 状态条：轻量，不抢主视觉 */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[#e5e3df] bg-white px-4 py-2.5">
            <span className={getStatusBadgeClass(result?.status)}>
              {result?.status || (loading ? "processing" : "idle")}
            </span>
            <span className="hidden rounded-md bg-[#f0eeec] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#787671] sm:inline">
              {result?.mvp || MVP_MODE}
            </span>
            <p className="min-w-0 flex-1 truncate text-[13px] leading-6 text-[#5d5b54]" title={result?.message}>
              {result?.message ||
                (loading
                  ? "正在上传图片并调用 Bailian Workflow..."
                  : "上传题目图片并点击开始解析")}
            </p>
            {loading ? (
              <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-[#d6b6f6] border-t-[#5645d4]" />
            ) : null}
          </div>

          {/* 错误 / 校验提示 */}
          {error ? (
            <div className="flex items-start gap-3 rounded-xl border border-[#f3b3b3] bg-[#fff7f7] p-4 text-sm leading-6 text-[#e03131]">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#e03131] text-[11px] font-bold text-white">
                !
              </span>
              {error}
            </div>
          ) : null}

          {statusNotOk ? (
            <div className="space-y-3 rounded-xl border border-[#f3b3b3] bg-[#fff7f7] p-4 text-sm leading-6">
              <p className="font-semibold text-[#e03131]">
                {result?.message || "Workflow 返回非 ok 状态，已阻止图形渲染。"}
              </p>
              {constraintErrors.length ? (
                <ul className="space-y-1.5 text-[#e03131]">
                  {constraintErrors.map((item, index) => (
                    <li key={`${item}-${index}`} className="rounded-md bg-white px-3 py-2">
                      {item}
                    </li>
                  ))}
                </ul>
              ) : null}
              {uncertainty.length ? (
                <ul className="space-y-1.5 text-[#793400]">
                  {uncertainty.map((item, index) => (
                    <li key={`${item}-${index}`} className="rounded-md bg-[#fef7d6] px-3 py-2">
                      {item}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {validationFailed && !statusNotOk ? (
            <div className="rounded-xl border border-[#f5d75e] bg-[#fef7d6] p-4 text-sm leading-6 text-[#793400]">
              几何建模未通过校验，因此没有渲染错误图形。请检查题目条件。
            </div>
          ) : null}

          {/* 3D 画布 */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
              <h2 className="text-sm font-semibold uppercase tracking-[0.06em] text-[#787671]">
                3D 几何画布
              </h2>
              {highlightBinding ? (
                <span className="rounded-md bg-[#e6e0f5] px-2 py-1 text-xs font-semibold text-[#391c57]">
                  高亮：{highlightBinding.id}
                  {highlightBinding.points?.length
                    ? ` · ${highlightBinding.points.join("、")}`
                    : ""}
                </span>
              ) : null}
            </div>
            <Scene3DViewer
              scene={result?.scene}
              status={result?.status}
              validation={result?.validation}
              message={result?.message}
              highlightBinding={highlightBinding}
              highlightAnnotation={highlightAnnotation}
              onClearHighlight={() => setSelectedItemId(null)}
            />
          </div>
        </section>

        {/* ---- ③ 题目信息区（左下）---- */}
        <div className="min-w-0 space-y-5 max-lg:order-3 lg:col-start-1 lg:row-start-2 xl:sticky xl:top-[72px] xl:max-h-[calc(100vh-92px)] xl:self-start xl:overflow-y-auto xl:pr-0.5">
          <ConstraintPanel
            summary={result?.constraints_summary}
            selectedId={selectedItemId}
            onSelectItem={(id) =>
              setSelectedItemId((current) => (current === id ? null : id))
            }
          />
          <ValidationPanel validation={result?.validation} />
        </div>

        {/* ---- ④ 解析区（右栏 / lg 时画布下方）---- */}
        <section className="min-w-0 space-y-2 max-lg:order-4 lg:col-start-2 lg:row-start-2 xl:sticky xl:top-[72px] xl:col-start-3 xl:row-span-2 xl:row-start-1 xl:max-h-[calc(100vh-92px)] xl:self-start xl:overflow-y-auto xl:pr-0.5">
          <h2 className="px-0.5 text-sm font-semibold uppercase tracking-[0.06em] text-[#787671]">
            解题解析
          </h2>
          <SolutionPanel solution={result?.solution} />
        </section>

        {/* ---- ⑤ Debug（底部全宽，默认折叠弱化）---- */}
        <div className="max-lg:order-5 lg:col-span-2 xl:col-span-3">
          <ResultDebugPanel result={result} />
        </div>
      </div>

      <footer className="border-t border-[#e5e3df] py-5 text-center text-xs text-[#a4a097]">
        GeoMind MVP · Custom 3D Viewer · Bailian Workflow
      </footer>
    </main>
  );
}
