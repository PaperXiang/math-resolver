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

function readUrlFromRecord(record: Record<string, unknown>): string | null {
  const directKeys = ["src", "url", "image_url", "imageUrl", "fileUrl"];

  for (const key of directKeys) {
    const value = record[key];

    if (typeof value === "string" && value.trim()) {
      return value;
    }
  }

  const data = record.data;

  if (Array.isArray(data)) {
    return readUrlFromCfbedPayload(data);
  }

  if (isRecord(data)) {
    return readUrlFromRecord(data);
  }

  return null;
}

function readUrlFromCfbedPayload(payload: unknown): string | null {
  if (Array.isArray(payload)) {
    const [first] = payload;

    if (isRecord(first) && typeof first.src === "string" && first.src.trim()) {
      return first.src;
    }

    for (const item of payload) {
      if (isRecord(item)) {
        const url = readUrlFromRecord(item);

        if (url) {
          return url;
        }
      }
    }
  }

  if (isRecord(payload)) {
    return readUrlFromRecord(payload);
  }

  return null;
}

function normalizeCfbedUrl(imageUrl: string, uploadUrl: string): string {
  if (/^https?:\/\//i.test(imageUrl)) {
    return imageUrl;
  }

  const origin = new URL(uploadUrl).origin;

  if (imageUrl.startsWith("/")) {
    return `${origin}${imageUrl}`;
  }

  return `${origin}/${imageUrl}`;
}

export async function uploadToCfbed(file: File): Promise<string> {
  const uploadUrl = getRequiredEnv("CFBED_UPLOAD_URL");
  const authCode = getRequiredEnv("CFBED_AUTH_CODE");
  const uploadChannel = getRequiredEnv("CFBED_UPLOAD_CHANNEL");

  const url = new URL(uploadUrl);
  url.searchParams.set("authCode", authCode);
  url.searchParams.set("uploadChannel", uploadChannel);
  url.searchParams.set("returnFormat", "full");

  const formData = new FormData();
  formData.append("file", file, file.name);

  let response: Response;

  try {
    response = await fetch(url.toString(), {
      method: "POST",
      body: formData,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "未知网络错误";
    throw new Error(`图床上传请求失败：${message}`);
  }

  const responseText = await response.text();

  if (!response.ok) {
    throw new Error(
      `图床上传失败：HTTP ${response.status}${responseText ? ` - ${responseText}` : ""}`,
    );
  }

  let payload: unknown;

  try {
    payload = JSON.parse(responseText);
  } catch {
    throw new Error("图床返回结果不是合法 JSON");
  }

  const imageUrl = readUrlFromCfbedPayload(payload);

  if (!imageUrl) {
    throw new Error("图床返回结果中未找到图片地址");
  }

  return normalizeCfbedUrl(imageUrl, uploadUrl);
}
