import type {
  CreateProblemInput,
  ProblemRecord,
  ProblemSummary,
  UpdateProblemInput,
} from "@/types/problem";

const LOG_PREFIX = "[GeoMind:history]";

/** 保存一条解析结果；失败只告警不抛出，避免阻塞主流程 */
export async function saveProblem(
  input: CreateProblemInput,
): Promise<ProblemSummary | null> {
  try {
    const response = await fetch("/api/problems", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!response.ok) {
      console.warn(`${LOG_PREFIX} 保存失败`, response.status);
      return null;
    }
    const payload = (await response.json()) as { item?: ProblemSummary };
    return payload.item ?? null;
  } catch (error) {
    console.warn(`${LOG_PREFIX} 保存异常`, error);
    return null;
  }
}

export async function listProblems(params?: {
  starred?: boolean;
  q?: string;
}): Promise<ProblemSummary[]> {
  try {
    const search = new URLSearchParams();
    if (params?.starred) {
      search.set("starred", "1");
    }
    if (params?.q?.trim()) {
      search.set("q", params.q.trim());
    }
    const query = search.toString();
    const response = await fetch(`/api/problems${query ? `?${query}` : ""}`);
    if (!response.ok) {
      return [];
    }
    const payload = (await response.json()) as { items?: ProblemSummary[] };
    return payload.items ?? [];
  } catch (error) {
    console.warn(`${LOG_PREFIX} 列表读取异常`, error);
    return [];
  }
}

export async function getProblem(id: string): Promise<ProblemRecord | null> {
  try {
    const response = await fetch(`/api/problems/${id}`);
    if (!response.ok) {
      return null;
    }
    const payload = (await response.json()) as { item?: ProblemRecord };
    return payload.item ?? null;
  } catch (error) {
    console.warn(`${LOG_PREFIX} 详情读取异常`, error);
    return null;
  }
}

export async function deleteProblem(id: string): Promise<boolean> {
  try {
    const response = await fetch(`/api/problems/${id}`, { method: "DELETE" });
    return response.ok;
  } catch (error) {
    console.warn(`${LOG_PREFIX} 删除异常`, error);
    return false;
  }
}

export async function updateProblem(
  id: string,
  patch: UpdateProblemInput,
): Promise<ProblemSummary | null> {
  try {
    const response = await fetch(`/api/problems/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!response.ok) {
      return null;
    }
    const payload = (await response.json()) as { item?: ProblemSummary };
    return payload.item ?? null;
  } catch (error) {
    console.warn(`${LOG_PREFIX} 更新异常`, error);
    return null;
  }
}
