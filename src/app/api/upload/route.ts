import { uploadToCfbed } from "@/lib/cfbed";

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return Response.json({ error: "请使用字段名 file 上传图片文件" }, { status: 400 });
    }

    if (!file.type.startsWith("image/")) {
      return Response.json({ error: "仅支持上传图片文件" }, { status: 400 });
    }

    const imageUrl = await uploadToCfbed(file);

    return Response.json({ image_url: imageUrl });
  } catch (error) {
    const message = error instanceof Error ? error.message : "上传失败";

    return Response.json({ error: message }, { status: 500 });
  }
}
