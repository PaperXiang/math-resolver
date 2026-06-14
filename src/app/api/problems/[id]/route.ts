import { deleteProblem, getProblem, updateProblem } from "@/lib/db";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const item = getProblem(id);

    if (!item) {
      return Response.json({ error: "题目不存在" }, { status: 404 });
    }

    return Response.json({ item });
  } catch (error) {
    const message = error instanceof Error ? error.message : "读取题目失败";
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const removed = deleteProblem(id);

    if (!removed) {
      return Response.json({ error: "题目不存在" }, { status: 404 });
    }

    return Response.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "删除题目失败";
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;

    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return Response.json({ error: "请求体必须是合法 JSON" }, { status: 400 });
    }

    if (!isRecord(payload)) {
      return Response.json({ error: "请求体必须是 JSON 对象" }, { status: 400 });
    }

    const patch: {
      starred?: boolean;
      tags?: string[];
      note?: string | null;
    } = {};

    if (typeof payload.starred === "boolean") {
      patch.starred = payload.starred;
    }
    if (Array.isArray(payload.tags)) {
      patch.tags = payload.tags.filter((t): t is string => typeof t === "string");
    }
    if (typeof payload.note === "string" || payload.note === null) {
      patch.note = payload.note;
    }

    const item = updateProblem(id, patch);

    if (!item) {
      return Response.json({ error: "题目不存在" }, { status: 404 });
    }

    return Response.json({ item });
  } catch (error) {
    const message = error instanceof Error ? error.message : "更新题目失败";
    return Response.json({ error: message }, { status: 500 });
  }
}
