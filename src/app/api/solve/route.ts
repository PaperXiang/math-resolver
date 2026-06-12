import { callBailianWorkflow } from "@/lib/bailian";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(
  record: Record<string, unknown>,
  key: string,
  fallback: string,
): string {
  const value = record[key];

  if (typeof value === "string" && value.trim()) {
    return value;
  }

  return fallback;
}

function readRawText(value: unknown): string | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const rawText = value.raw_text;

  return typeof rawText === "string" ? rawText : undefined;
}

export async function POST(request: Request) {
  try {
    let payload: unknown;

    try {
      payload = await request.json();
    } catch {
      return Response.json({ error: "请求体必须是合法 JSON" }, { status: 400 });
    }

    if (!isRecord(payload)) {
      return Response.json({ error: "请求体必须是 JSON 对象" }, { status: 400 });
    }

    const imageUrl = readString(payload, "image_url", "");

    if (!imageUrl) {
      return Response.json({ error: "缺少 image_url" }, { status: 400 });
    }

    const result = await callBailianWorkflow({
      image_url: imageUrl,
      question_text: readString(payload, "question_text", "无补充题干"),
      user_hint: readString(payload, "user_hint", "无额外提示"),
      mvp_mode: readString(payload, "mvp_mode", "solid_geometry_custom_viewer_v1"),
    });

    const rawText = readRawText(result);

    if (rawText) {
      return Response.json({ result, raw_text: rawText });
    }

    return Response.json({ result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "解析失败";

    return Response.json({ error: message }, { status: 500 });
  }
}
