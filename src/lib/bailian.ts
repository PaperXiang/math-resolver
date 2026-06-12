import type { WorkflowResult } from "@/types/workflow";

export type BailianWorkflowParams = {
  image_url: string;
  question_text: string;
  user_hint: string;
  mvp_mode: string;
};

type WorkflowResultWithRawText = WorkflowResult & {
  raw_text?: string;
};

function getRequiredEnv(name: string): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(`缺少环境变量 ${name}`);
  }

  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isWorkflowResult(value: unknown): value is WorkflowResult {
  if (!isRecord(value)) {
    return false;
  }

  return typeof value.status === "string" && typeof value.message === "string";
}

function readOutputText(payload: unknown): unknown {
  if (!isRecord(payload)) {
    return undefined;
  }

  const output = payload.output;

  if (!isRecord(output)) {
    return undefined;
  }

  return output.text;
}

function normalizeParsedPayload(payload: unknown): WorkflowResult {
  if (isRecord(payload) && isWorkflowResult(payload.result)) {
    return payload.result;
  }

  if (isWorkflowResult(payload)) {
    return payload;
  }

  return {
    status: "error",
    message: "百炼返回 JSON 缺少合法的 result 结构",
    solution: {
      overview: JSON.stringify(payload, null, 2),
      steps: [],
    },
  };
}

function buildInvalidJsonResult(rawText: string): WorkflowResultWithRawText {
  return {
    status: "error",
    message: "百炼返回结果不是合法 JSON",
    solution: {
      overview: rawText,
      steps: [],
    },
    raw_text: rawText,
  };
}

function parsePossibleJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function readNestedMessage(value: unknown): string | null {
  if (!isRecord(value)) {
    return null;
  }

  const message = value.message;

  if (typeof message === "string" && message.trim()) {
    const nested = parsePossibleJson(message);
    const nestedMessage = readNestedMessage(nested);

    return nestedMessage ?? message;
  }

  const error = value.error;

  if (isRecord(error)) {
    return readNestedMessage(error);
  }

  const errorInfo = value.errorInfo;

  if (typeof errorInfo === "string" && errorInfo.trim()) {
    const marker = "Qwen API call failed:";
    const markerIndex = errorInfo.indexOf(marker);

    if (markerIndex >= 0) {
      const nestedText = errorInfo.slice(markerIndex + marker.length).trim();
      const nested = parsePossibleJson(nestedText);
      const nestedMessage = readNestedMessage(nested);

      if (nestedMessage) {
        return nestedMessage;
      }
    }

    return errorInfo;
  }

  return null;
}

function buildBailianHttpErrorResult(
  status: number,
  responseText: string,
): WorkflowResultWithRawText {
  const parsed = parsePossibleJson(responseText);
  const message = readNestedMessage(parsed) ?? responseText;

  return {
    status: "error",
    message: `百炼请求失败：HTTP ${status} - ${message}`,
    solution: {
      overview: responseText,
      steps: [],
    },
    raw_text: responseText,
  };
}

export async function callBailianWorkflow(
  params: BailianWorkflowParams,
): Promise<WorkflowResultWithRawText> {
  const apiKey = getRequiredEnv("DASHSCOPE_API_KEY");
  const appId = getRequiredEnv("BAILIAN_APP_ID");

  let response: Response;

  try {
    response = await fetch(
      `https://dashscope.aliyuncs.com/api/v1/apps/${appId}/completion`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          input: {
            prompt: "请解析这道高中立体几何题，并返回结构化结果。",
            biz_params: {
              image_url: params.image_url,
              question_text: params.question_text,
              user_hint: params.user_hint,
              mvp_mode: params.mvp_mode,
            },
          },
          parameters: {},
          debug: {},
        }),
      },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "未知网络错误";
    throw new Error(`百炼请求失败：${message}`);
  }

  const responseText = await response.text();

  if (!response.ok) {
    return buildBailianHttpErrorResult(response.status, responseText);
  }

  let apiPayload: unknown;

  try {
    apiPayload = JSON.parse(responseText);
  } catch {
    return buildInvalidJsonResult(responseText);
  }

  const outputText = readOutputText(apiPayload);

  if (typeof outputText === "string") {
    try {
      return normalizeParsedPayload(JSON.parse(outputText));
    } catch {
      return buildInvalidJsonResult(outputText);
    }
  }

  if (isRecord(outputText)) {
    return normalizeParsedPayload(outputText);
  }

  return normalizeParsedPayload(apiPayload);
}
