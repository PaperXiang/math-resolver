/* ===== 新版 FinalPackager 输出结构 ===== */

export type ScenePoint = {
  id: string;
  label?: string;
  position: [number, number, number] | number[];
  role?: string;
  visible?: boolean;
  [key: string]: unknown;
};

export type SceneSegment = {
  id: string;
  from: string;
  to: string;
  role?: string;
  visible?: boolean;
  [key: string]: unknown;
};

export type SceneFace = {
  id: string;
  vertices: string[];
  role?: string;
  visible?: boolean;
  opacity?: number;
  [key: string]: unknown;
};

export type SceneLabel = {
  id?: string;
  target?: string;
  text?: string;
  [key: string]: unknown;
};

export type ConditionBinding = {
  id: string;
  source?: string;
  type?: string;
  points?: string[];
  segments?: string[];
  faces?: string[];
  [key: string]: unknown;
};

export type SceneCamera = {
  position?: number[];
  target?: number[];
  up?: number[];
  [key: string]: unknown;
};

/** 后端建系信息：原点与三轴方向（各为一对点 id，如 ["C","A"]） */
export type CoordinateSystem = {
  origin?: string;
  x_axis?: string[];
  y_axis?: string[];
  z_axis?: string[];
  [key: string]: unknown;
};

export type SceneStyle = {
  pointRadius?: number;
  lineWidth?: number;
  highlightLineWidth?: number;
  showFaces?: boolean;
  faceOpacity?: number;
  [key: string]: unknown;
};

export type ScenePayload = {
  points?: ScenePoint[];
  segments?: SceneSegment[];
  faces?: SceneFace[];
  labels?: SceneLabel[];
  conditionBindings?: ConditionBinding[];
  highlightGroups?: ConditionBinding[];
  camera?: SceneCamera;
  style?: SceneStyle;
  [key: string]: unknown;
};

export type SummaryItem = {
  id?: string;
  type?: string;
  raw_text?: string;
  latex?: string;
  [key: string]: unknown;
};

export type ConstraintsSummary = {
  problem_latex?: string;
  solid?: {
    type?: string;
    name_latex?: string;
    [key: string]: unknown;
  };
  condition_items?: SummaryItem[];
  target_items?: SummaryItem[];
  uncertainty?: string[];
  [key: string]: unknown;
};

export interface ValidationPayload {
  geometry?: Record<string, unknown>;
  status?: string;
  valid?: boolean;
  constraint_errors?: string[];
  validation_report?: string[];
  [key: string]: unknown;
}

export type SolutionStep = {
  title?: string;
  content?: string;
  [key: string]: unknown;
};

export type SolutionMethod = {
  id?: string;
  title?: string;
  suitability?: string;
  steps?: SolutionStep[];
  final_answer?: string;
  [key: string]: unknown;
};

export type SolutionMethodPolicy = {
  selected?: string[];
  reason?: string;
  [key: string]: unknown;
};

export type SolutionPayload = {
  overview?: string;
  method_policy?: SolutionMethodPolicy;
  methods?: SolutionMethod[];
  steps?: SolutionStep[];
  final_answer?: string;
  common_mistakes?: string[];
  visualization_tips?: string[];
  [key: string]: unknown;
};

export type WorkflowResult = {
  status:
    | "ok"
    | "need_confirm"
    | "error"
    | "unsupported_or_uncertain"
    | string;
  message: string;
  mvp?: string;
  /** 后端若直接给出题目概括标题 */
  title?: string;
  /** 后端题目元信息（可能含 title） */
  problem_meta?: Record<string, unknown>;
  need_user_confirm?: boolean;
  constraints_meta?: Record<string, unknown>;
  constraints_summary?: ConstraintsSummary;
  validation?: ValidationPayload;
  /** 调试 / 导出 / 二次计算用；主渲染优先使用 scene */
  geometry?: Record<string, unknown>;
  scene?: ScenePayload;
  solution?: SolutionPayload;
};

/** 渲染前置条件：status ok + 校验通过 + scene 结构完整 */
export function canRenderScene(result: WorkflowResult | null | undefined): boolean {
  return Boolean(
    result &&
      result.status === "ok" &&
      result.validation?.valid === true &&
      result.scene &&
      Array.isArray(result.scene.points) &&
      Array.isArray(result.scene.segments),
  );
}
