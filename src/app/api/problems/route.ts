import { createProblem, listProblems } from "@/lib/db";
import type { WorkflowResult } from "@/types/workflow";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const starredParam = searchParams.get("starred");
    const q = searchParams.get("q");
    const starred = starredParam === "1" || starredParam === "true";

    const items = listProblems({
      starred: starred || undefined,
      q: q ?? undefined,
    });

    return Response.json({ items });
  } catch (error) {
    const message = error instanceof Error ? error.message : "读取题库失败";
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return Response.json({ error: "请求体必须是合法 JSON" }, { status: 400 });
    }

    if (!isRecord(payload) || !isRecord(payload.result)) {
      return Response.json({ error: "缺少 result 数据" }, { status: 400 });
    }

    const item = createProblem({
      result: payload.result as unknown as WorkflowResult,
      image_url: typeof payload.image_url === "string" ? payload.image_url : null,
      question_text:
        typeof payload.question_text === "string" ? payload.question_text : null,
      user_hint: typeof payload.user_hint === "string" ? payload.user_hint : null,
    });

    return Response.json({ item }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "保存题目失败";
    return Response.json({ error: message }, { status: 500 });
  }
}
