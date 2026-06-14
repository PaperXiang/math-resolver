"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ConstraintPanel from "@/components/ConstraintPanel";
import HistoryDrawer from "@/components/HistoryDrawer";
import ResultDebugPanel from "@/components/ResultDebugPanel";
import Scene3DViewer from "@/components/Scene3DViewer";
import SolutionPanel from "@/components/SolutionPanel";
import UploadPanel from "@/components/UploadPanel";
import ValidationPanel from "@/components/ValidationPanel";
import { getProblem, saveProblem } from "@/lib/history";
import { summarizeProblem } from "@/lib/title";
import type {
  ConditionBinding,
  CoordinateSystem,
  ScenePayload,
  SummaryItem,
  WorkflowResult,
} from "@/types/workflow";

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

/** mvp 内部标识 → 展示文案（仅前端展示层，不影响请求参数） */
const MVP_DISPLAY_LABELS: Record<string, string> = {
  solid_geometry_custom_viewer_v1: "GeoMind · 空间几何智能体演示版",
};

function mvpDisplayLabel(mvp?: string): string {
  return (mvp && MVP_DISPLAY_LABELS[mvp]) || "GeoMind";
}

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

/** 读取后端建系信息：优先 scene.geometry.coordinate_system，其次 geometry.coordinate_system */
function resolveCoordinateSystem(
  result: WorkflowResult | null,
): CoordinateSystem | null {
  if (!result) {
    return null;
  }
  const sceneGeometry = (
    result.scene as { geometry?: { coordinate_system?: unknown } } | undefined
  )?.geometry;
  const fromScene = sceneGeometry?.coordinate_system;
  const fromGeometry = (
    result.geometry as { coordinate_system?: unknown } | undefined
  )?.coordinate_system;
  const candidate = fromScene ?? fromGeometry;
  if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
    return candidate as CoordinateSystem;
  }
  return null;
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

/* ===== 高亮兜底推断：后端 binding 不完整时，从 line / plane / point / raw_text / latex 推断 ===== */

/** 规范化点名：unicode 下标→数字、去下划线与空格、统一大写 */
function canonicalName(text: string): string {
  const subscripts = "₀₁₂₃₄₅₆₇₈₉";
  return text
    .replace(/[₀-₉]/g, (ch) => `${subscripts.indexOf(ch)}`)
    .replace(/[_\s]/g, "")
    .toUpperCase();
}

type PointMatcher = {
  canonicalToId: Map<string, string>;
  /** 按长度降序，保证 "A1" 先于 "A" 匹配 */
  canonicals: string[];
};

function buildPointMatcher(scene: ScenePayload): PointMatcher {
  const canonicalToId = new Map<string, string>();
  (scene.points ?? []).forEach((point) => {
    canonicalToId.set(canonicalName(point.id), point.id);
  });
  const canonicals = Array.from(canonicalToId.keys()).sort(
    (a, b) => b.length - a.length,
  );
  return { canonicalToId, canonicals };
}

/** 从任意字符串里按"已知点 id"贪婪提取点（保序，可能重复） */
function extractPointIds(text: string, matcher: PointMatcher): string[] {
  const norm = canonicalName(text);
  const found: string[] = [];
  let i = 0;
  while (i < norm.length) {
    let matched: string | null = null;
    for (const candidate of matcher.canonicals) {
      if (candidate && norm.startsWith(candidate, i)) {
        matched = candidate;
        break;
      }
    }
    if (matched) {
      const id = matcher.canonicalToId.get(matched);
      if (id) {
        found.push(id);
      }
      i += matched.length;
    } else {
      i += 1;
    }
  }
  return found;
}

/** 找一个顶点集合完全出现在给定点集中的面（顶点最多者优先） */
function findFaceByPoints(scene: ScenePayload, pointIds: string[]): string | null {
  const set = new Set(pointIds);
  let bestId: string | null = null;
  let bestLen = 0;
  (scene.faces ?? []).forEach((face) => {
    const verts = face.vertices ?? [];
    if (verts.length >= 3 && verts.every((v) => set.has(v)) && verts.length > bestLen) {
      bestId = face.id;
      bestLen = verts.length;
    }
  });
  return bestId;
}

function findSegmentByPoints(
  scene: ScenePayload,
  a: string,
  b: string,
): string | null {
  const seg = (scene.segments ?? []).find(
    (s) => (s.from === a && s.to === b) || (s.from === b && s.to === a),
  );
  return seg?.id ?? null;
}

/** 从条件项推断"直线 + 平面"高亮目标 */
function inferLinePlaneTargets(
  item: SummaryItem,
  scene: ScenePayload,
): { points: string[]; segments: string[]; faces: string[] } | null {
  const matcher = buildPointMatcher(scene);
  const lineStr = typeof item.line === "string" ? item.line : "";
  const planeStr = typeof item.plane === "string" ? item.plane : "";
  const pointStr = typeof item.point === "string" ? item.point : "";
  const allText = `${item.raw_text ?? ""} ${item.latex ?? ""}`;

  // 平面：优先用显式 plane 字段，否则从题面文本里找完整出现的面
  let faceId: string | null = null;
  if (planeStr) {
    faceId = findFaceByPoints(scene, extractPointIds(planeStr, matcher));
  }
  if (!faceId) {
    faceId = findFaceByPoints(scene, extractPointIds(allText, matcher));
  }

  // 直线：优先用显式 line 字段对应的线段
  let segId: string | null = null;
  const lineIds = lineStr ? extractPointIds(lineStr, matcher) : [];
  if (lineIds.length >= 2) {
    // 显式给了直线：仅取精确匹配的线段，找不到就只保留端点，不猜其它边
    segId = findSegmentByPoints(scene, lineIds[0], lineIds[1]);
  } else {
    // 无显式直线：从题面文本里挑一条两端点都出现、且不完全落在平面内的线段
    const textIds = new Set(extractPointIds(allText, matcher));
    const faceVerts = new Set<string>(
      faceId ? ((scene.faces ?? []).find((f) => f.id === faceId)?.vertices ?? []) : [],
    );
    let fallback: string | null = null;
    for (const seg of scene.segments ?? []) {
      if (textIds.has(seg.from) && textIds.has(seg.to)) {
        const insidePlane = faceVerts.has(seg.from) && faceVerts.has(seg.to);
        if (!insidePlane) {
          segId = seg.id;
          break;
        }
        if (!fallback) {
          fallback = seg.id;
        }
      }
    }
    if (!segId) {
      segId = fallback;
    }
  }

  const points: string[] = [];
  if (lineIds.length >= 2) {
    points.push(lineIds[0], lineIds[1]);
  }
  if (pointStr) {
    const ptIds = extractPointIds(pointStr, matcher);
    if (ptIds[0]) {
      points.push(ptIds[0]);
    }
  }

  if (!segId && !faceId && points.length === 0) {
    return null;
  }
  return {
    points,
    segments: segId ? [segId] : [],
    faces: faceId ? [faceId] : [],
  };
}

/**
 * 解析高亮绑定：优先用后端 binding；
 * 线面类条件若 binding 缺少线段/面，则用前端推断补全。
 */
function resolveBinding(
  result: WorkflowResult | null,
  id: string | null,
): ConditionBinding | null {
  const base = findBinding(result, id);
  const item = findSummaryItem(result, id);
  const scene = result?.scene;
  if (!scene || !item) {
    return base;
  }

  const type = item.type ?? "";
  const isLinePlane =
    type.includes("line_plane") ||
    type === "distance_line_plane" ||
    type === "angle_line_plane";

  const baseSegments = base?.segments?.length ?? 0;
  const baseFaces = base?.faces?.length ?? 0;
  const basePoints = base?.points?.length ?? 0;

  if (isLinePlane) {
    // 线面类需要"线段 + 面"齐全才算完整
    if (base && baseSegments > 0 && baseFaces > 0) {
      return base;
    }
  } else if (base && baseSegments + baseFaces + basePoints > 0) {
    return base;
  }

  if (!isLinePlane) {
    return base;
  }

  const inferred = inferLinePlaneTargets(item, scene);
  if (!inferred) {
    return base;
  }

  const merge = (a?: string[], b?: string[]) =>
    Array.from(new Set([...(a ?? []), ...(b ?? [])]));
  return {
    id: base?.id ?? id ?? "inferred",
    source: base?.source,
    type: base?.type ?? type,
    points: merge(base?.points, inferred.points),
    segments: merge(base?.segments, inferred.segments),
    faces: merge(base?.faces, inferred.faces),
  };
}

type HighlightAnnotation = {
  kind:
    | "angle"
    | "length"
    | "perpendicular"
    | "region"
    | "line_plane_angle"
    | "line_plane_distance";
  valueText?: string;
};

/** 根据条件类型推导 3D 标注：角度弧线 / 长度标签 / 垂直符号 / 线面角 / 线面距离 */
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

  // 线面角：先于通用 angle 判定，给出专门的线面角可视化
  if (type === "angle_line_plane" || type === "line_plane_angle") {
    const value = readValue();
    return {
      kind: "line_plane_angle",
      valueText: value ? (value.includes("°") ? value : `${value}°`) : undefined,
    };
  }

  // 线面距离：先于通用 distance 判定
  if (type === "distance_line_plane" || type === "line_plane_distance") {
    return { kind: "line_plane_distance", valueText: readValue() };
  }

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

  if (type.includes("volume") || type.includes("area")) {
    return { kind: "region", valueText: readValue() };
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
  const [showDebug, setShowDebug] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const [activeProblemId, setActiveProblemId] = useState<string | null>(null);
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
    setActiveProblemId(null);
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

      // 自动入库（失败只告警，不阻塞主流程）
      const saved = await saveProblem({
        result: solvePayload.result,
        image_url: uploadPayload.image_url,
        question_text: questionText || "无补充题干",
        user_hint: userHint || "无额外提示",
      });
      if (saved) {
        setActiveProblemId(saved.id);
        setHistoryRefreshKey((value) => value + 1);
      }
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

  /** 从历史题库恢复一条记录：直接 setResult，无需重调百炼 */
  const handleRestore = async (id: string) => {
    const record = await getProblem(id);
    if (!record) {
      setError("题目读取失败，可能已被删除");
      return;
    }
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setFile(null);
    setPreviewUrl(null);
    setError(null);
    setResult(record.result);
    setSelectedItemId(null);
    setActiveProblemId(record.id);
    setShowHistory(false);
    console.info(`${LOG_PREFIX} 已从历史恢复题目`, { id });
  };

  const statusNotOk = Boolean(result && result.status !== "ok");
  const validationFailed = result?.validation?.valid === false;
  const statusKey = result?.status || (loading ? "processing" : "");
  const statusLabel = STATUS_LABELS[statusKey] || statusKey || "等待解析";
  // 概括标题：避免 Header 直接显示一长串原题干 / 裸 LaTeX
  const problemTitle = result ? summarizeProblem(result).title : null;
  const uncertainty = result?.constraints_summary?.uncertainty ?? [];
  const constraintErrors = result?.validation?.constraint_errors ?? [];
  const hasResult = Boolean(result);

  const highlightBinding = useMemo(
    () => resolveBinding(result, selectedItemId),
    [result, selectedItemId],
  );
  const highlightAnnotation = useMemo(
    () => deriveAnnotation(findSummaryItem(result, selectedItemId)),
    [result, selectedItemId],
  );
  const coordinateSystem = useMemo(
    () => resolveCoordinateSystem(result),
    [result],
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
              title={problemTitle}
            >
              {problemTitle}
            </span>
          ) : null}
          <div className="ml-auto flex items-center gap-2.5">
            <span className={getStatusBadgeClass(result?.status)}>{statusLabel}</span>
            <button
              type="button"
              onClick={() => setShowHistory(true)}
              className="rounded-lg border border-[#e2e8f0] px-3 py-1.5 text-xs font-semibold text-[#475569] transition-colors hover:border-[#4f46e5] hover:text-[#4f46e5]"
            >
              历史题库
            </button>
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
        {/* ---- 左栏：题目条件（校验仅失败时展示详情，正常只显示轻量徽章）---- */}
        <aside className="order-2 min-w-0 lg:order-1 lg:sticky lg:top-[72px] lg:flex lg:max-h-[calc(100vh-120px)] lg:flex-col">
          <div className="flex h-full min-h-0 flex-col rounded-xl border border-[#e2e8f0] bg-white">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#e2e8f0] px-4 py-2.5">
              <h2 className="text-sm font-semibold text-[#0f172a]">题目条件</h2>
              {result?.validation ? (
                validationFailed ? (
                  <span className="rounded-md bg-[#fee2e2] px-2 py-0.5 text-[11px] font-semibold text-[#be123c]">
                    ✕ 校验未通过
                  </span>
                ) : result.validation.valid === true ? (
                  <span className="rounded-md bg-[#d1fae5] px-2 py-0.5 text-[11px] font-semibold text-[#059669]">
                    ✓ 校验通过
                  </span>
                ) : null
              ) : null}
            </div>
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
              {validationFailed ? (
                <ValidationPanel validation={result?.validation} />
              ) : null}
              <ConstraintPanel
                summary={result?.constraints_summary}
                selectedId={selectedItemId}
                onSelectItem={(id) =>
                  setSelectedItemId((current) => (current === id ? null : id))
                }
              />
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
              几何建模未通过校验，已阻止错误图形渲染。详情见左侧校验错误。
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
                coordinateSystem={coordinateSystem}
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
          <span className="hidden text-[10px] text-[#94a3b8] sm:inline">
            {mvpDisplayLabel(result?.mvp)}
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

      {/* ===== 历史题库抽屉 ===== */}
      <HistoryDrawer
        open={showHistory}
        onClose={() => setShowHistory(false)}
        onRestore={handleRestore}
        activeId={activeProblemId}
        refreshKey={historyRefreshKey}
      />
    </main>
  );
}
