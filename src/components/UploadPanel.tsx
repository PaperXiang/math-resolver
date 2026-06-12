"use client";

import { useRef, useState } from "react";

type UploadPanelProps = {
  file: File | null;
  previewUrl: string | null;
  loading: boolean;
  onFileChange: (file: File | null) => void;
  onSubmit: (file: File, questionText: string, userHint: string) => void | Promise<void>;
};

const LOG_PREFIX = "[GeoMind]";

export default function UploadPanel({
  file,
  previewUrl,
  loading,
  onFileChange,
  onSubmit,
}: UploadPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [questionText, setQuestionText] = useState("无补充题干");
  const [userHint, setUserHint] = useState("无额外提示");
  const [localError, setLocalError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const acceptFile = (selectedFile: File | null) => {
    if (selectedFile && !selectedFile.type.startsWith("image/")) {
      setLocalError("仅支持图片文件");
      return;
    }
    setLocalError(null);
    onFileChange(selectedFile);
  };

  const handleSubmit = async () => {
    if (!file) {
      setLocalError("请先上传题目图片");
      console.info(`${LOG_PREFIX} 未选择图片，解析流程未启动`);
      return;
    }

    setLocalError(null);
    console.info(`${LOG_PREFIX} 用户点击开始解析`);
    await onSubmit(file, questionText, userHint);
  };

  return (
    <section className="space-y-5 rounded-xl border border-[#e5e3df] bg-white p-5">
      <div className="space-y-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#7b3ff2]">
          Upload
        </p>
        <h2 className="text-lg font-semibold text-[#1a1a1a]">上传几何题目</h2>
        <p className="text-sm leading-6 text-[#5d5b54]">
          支持题目截图或照片，可直接拖拽到下方区域。
        </p>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          acceptFile(event.target.files?.[0] ?? null);
        }}
      />

      {/* 拖拽 / 点击上传区，兼预览 */}
      <button
        type="button"
        disabled={loading}
        onClick={() => fileInputRef.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          acceptFile(event.dataTransfer.files?.[0] ?? null);
        }}
        className={
          dragging
            ? "w-full overflow-hidden rounded-xl border-2 border-dashed border-[#5645d4] bg-[#e6e0f5]/50 transition-colors"
            : previewUrl
              ? "w-full overflow-hidden rounded-xl border border-[#e5e3df] bg-[#fafaf9] transition-colors hover:border-[#c8c4be]"
              : "w-full overflow-hidden rounded-xl border-2 border-dashed border-[#c8c4be] bg-[#fafaf9] transition-colors hover:border-[#5645d4] hover:bg-[#e6e0f5]/30"
        }
      >
        {previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={previewUrl}
            alt="题目图片预览"
            className="max-h-[320px] w-full object-contain"
          />
        ) : (
          <div className="flex min-h-[180px] flex-col items-center justify-center gap-2 px-6 text-center text-sm text-[#787671]">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#e6e0f5] text-lg">
              📷
            </span>
            <p className="font-medium text-[#37352f]">点击选择或拖拽图片到这里</p>
            <p className="text-xs">PNG / JPG · 建议清晰完整的题目截图</p>
          </div>
        )}
      </button>

      {file ? (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-[#f6f5f4] px-3 py-2 text-xs text-[#5d5b54]">
          <span className="truncate" title={file.name}>
            {file.name} · {Math.ceil(file.size / 1024)} KB
          </span>
          <button
            type="button"
            disabled={loading}
            onClick={() => acceptFile(null)}
            className="shrink-0 font-medium text-[#e03131] hover:underline"
          >
            移除
          </button>
        </div>
      ) : null}

      <label className="block space-y-2">
        <span className="text-sm font-medium text-[#37352f]">补充题干</span>
        <textarea
          value={questionText}
          onChange={(event) => setQuestionText(event.target.value)}
          className="min-h-20 w-full resize-y rounded-lg border border-[#c8c4be] bg-white px-3 py-2.5 text-sm leading-6 text-[#1a1a1a] outline-none transition-colors focus:border-[#5645d4] focus:ring-2 focus:ring-[#d6b6f6]"
          disabled={loading}
        />
      </label>

      <label className="block space-y-2">
        <span className="text-sm font-medium text-[#37352f]">额外提示</span>
        <textarea
          value={userHint}
          onChange={(event) => setUserHint(event.target.value)}
          className="min-h-16 w-full resize-y rounded-lg border border-[#c8c4be] bg-white px-3 py-2.5 text-sm leading-6 text-[#1a1a1a] outline-none transition-colors focus:border-[#5645d4] focus:ring-2 focus:ring-[#d6b6f6]"
          disabled={loading}
        />
      </label>

      {localError ? (
        <p className="rounded-lg bg-[#fde0ec] px-3 py-2 text-sm text-[#a02e6d]">
          {localError}
        </p>
      ) : null}

      <button
        type="button"
        onClick={handleSubmit}
        disabled={loading}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#5645d4] px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-[#4534b3] disabled:bg-[#e5e3df] disabled:text-[#bbb8b1]"
      >
        {loading ? (
          <>
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            解析中...
          </>
        ) : (
          "开始解析"
        )}
      </button>
    </section>
  );
}
