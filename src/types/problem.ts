import type { WorkflowResult } from "@/types/workflow";

/** 列表页用的轻量元数据（不含 result_json） */
export type ProblemSummary = {
  id: string;
  created_at: string;
  title: string | null;
  image_url: string | null;
  status: string | null;
  valid: number | null;
  solid_type: string | null;
  starred: number;
  tags: string[] | null;
  note: string | null;
};

/** 完整记录：元数据 + 解析整包，用于重新打开恢复 3D / 条件 / 解析 */
export type ProblemRecord = ProblemSummary & {
  question_text: string | null;
  user_hint: string | null;
  problem_latex: string | null;
  result: WorkflowResult;
};

/** 创建一条记录时前端提交的负载 */
export type CreateProblemInput = {
  image_url?: string | null;
  question_text?: string | null;
  user_hint?: string | null;
  result: WorkflowResult;
};

/** PATCH 可更新的字段（收藏 / 标签 / 笔记） */
export type UpdateProblemInput = {
  starred?: boolean;
  tags?: string[];
  note?: string | null;
};
