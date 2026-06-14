import type { ConstraintsSummary, SummaryItem, WorkflowResult } from "@/types/workflow";

/** 几何体类型 → 中文 */
const SOLID_LABELS: Record<string, string> = {
  right_triangular_prism: "直三棱柱",
  regular_triangular_prism: "正三棱柱",
  triangular_prism: "三棱柱",
  quadrangular_prism: "四棱柱",
  rectangular_prism: "长方体",
  cuboid: "长方体",
  cube: "正方体",
  triangular_pyramid: "三棱锥",
  quadrangular_pyramid: "四棱锥",
  regular_quadrangular_pyramid: "正四棱锥",
  pyramid: "棱锥",
  frustum: "棱台",
  cone: "圆锥",
  cylinder: "圆柱",
  sphere: "球",
};

/** 语义类型 → 中文（按本项目题目语境，parallel_plane 视为线面平行） */
const SEMANTIC_LABELS: Record<string, string> = {
  parallel: "平行",
  parallel_line: "线线平行",
  parallel_plane: "线面平行",
  line_plane_parallel: "线面平行",
  plane_parallel: "面面平行",
  perpendicular: "垂直",
  line_plane_perpendicular: "线面垂直",
  plane_perpendicular: "面面垂直",
  distance: "距离",
  distance_line_plane: "线面距离",
  distance_point_plane: "点面距离",
  angle: "角度",
  angle_line_plane: "线面角",
  line_plane_angle: "线面角",
  dihedral_angle: "二面角",
  line_angle: "异面直线所成角",
  volume: "体积",
  area: "面积",
  midpoint: "中点",
  length: "长度",
  ratio: "比例",
};

const SUBSCRIPTS = "₀₁₂₃₄₅₆₇₈₉";

export function solidLabel(type?: string | null): string | null {
  if (!type) {
    return null;
  }
  return SOLID_LABELS[type] ?? null;
}

/** 截断题干预览：去掉裸 LaTeX 记号，把下标转成 Unicode，避免显示 $...$ */
export function sanitizePreview(text: string, maxLength = 40): string {
  const cleaned = text
    .replace(/\$\$?/g, "")
    .replace(/\\[a-zA-Z]+\s?/g, "")
    .replace(/[{}]/g, "")
    .replace(/([A-Za-z])_(\d)/g, (_, ch: string, d: string) => ch + SUBSCRIPTS[Number(d)])
    .replace(/([A-Za-z])(\d)/g, (_, ch: string, d: string) => ch + SUBSCRIPTS[Number(d)])
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength)}…` : cleaned;
}

function uniqueLabels(items?: SummaryItem[]): string[] {
  const labels: string[] = [];
  (items ?? []).forEach((item) => {
    const label = item.type ? SEMANTIC_LABELS[item.type] : undefined;
    if (label && !labels.includes(label)) {
      labels.push(label);
    }
  });
  return labels;
}

/** 根据 constraints_summary 自动生成概括标题 */
function generateTitle(summary?: ConstraintsSummary): string {
  const solid = solidLabel(summary?.solid?.type);
  const targetLabels = uniqueLabels(summary?.target_items);
  const conditionLabels = uniqueLabels(summary?.condition_items);
  const focus = targetLabels.length ? targetLabels : conditionLabels;

  if (solid && focus.length) {
    return `${solid}中的${focus.slice(0, 3).join("与")}`;
  }
  if (solid) {
    return `${solid}几何题`;
  }
  if (focus.length) {
    return focus.slice(0, 3).join("与");
  }
  return "";
}

/** 概括标签：几何体 + 条件 / 目标语义，去重保序 */
export function buildTags(summary?: ConstraintsSummary): string[] {
  const tags: string[] = [];
  const solid = solidLabel(summary?.solid?.type);
  if (solid) {
    tags.push(solid);
  }
  [...uniqueLabels(summary?.condition_items), ...uniqueLabels(summary?.target_items)].forEach(
    (label) => {
      if (!tags.includes(label)) {
        tags.push(label);
      }
    },
  );
  return tags;
}

/**
 * 生成题目概括标题。优先级：
 * result.title → result.problem_meta.title → 由 constraints_summary 生成 → 题干预览兜底。
 */
export function summarizeProblem(
  result: WorkflowResult | null | undefined,
): { title: string; tags: string[] } {
  const tags = buildTags(result?.constraints_summary);

  const explicit = typeof result?.title === "string" ? result.title.trim() : "";
  if (explicit) {
    return { title: explicit, tags };
  }

  const metaTitle =
    typeof result?.problem_meta?.title === "string"
      ? (result.problem_meta.title as string).trim()
      : "";
  if (metaTitle) {
    return { title: metaTitle, tags };
  }

  const generated = generateTitle(result?.constraints_summary);
  if (generated) {
    return { title: generated, tags };
  }

  const rawOcr =
    typeof result?.constraints_meta?.raw_ocr === "string"
      ? (result.constraints_meta.raw_ocr as string)
      : "";
  const preview = sanitizePreview(
    result?.constraints_summary?.problem_latex || rawOcr || "",
  );
  return { title: preview || "几何题目", tags };
}
