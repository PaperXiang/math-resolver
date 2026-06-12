import katex from "katex";

type MathTextProps = {
  /** 待渲染文本；mixed 模式下支持 $...$、$$...$$、\(...\)、\[...\] 公式片段 */
  children?: string | null;
  /** math：整段按 LaTeX 渲染；mixed：中英文与公式混排（默认） */
  mode?: "math" | "mixed";
  className?: string;
};

function renderKatex(latex: string, displayMode: boolean): string {
  return katex.renderToString(latex, {
    throwOnError: false,
    displayMode,
    strict: "ignore",
    output: "html",
  });
}

/** 把混排文本拆成 文本 / 公式 片段 */
function splitMixed(text: string): Array<{ math: boolean; display: boolean; value: string }> {
  const pattern = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$|\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;
  const parts: Array<{ math: boolean; display: boolean; value: string }> = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ math: false, display: false, value: text.slice(lastIndex, match.index) });
    }
    const display = match[1] !== undefined || match[4] !== undefined;
    parts.push({
      math: true,
      display,
      value: match[1] ?? match[2] ?? match[3] ?? match[4] ?? "",
    });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    parts.push({ math: false, display: false, value: text.slice(lastIndex) });
  }

  return parts;
}

export default function MathText({ children, mode = "mixed", className }: MathTextProps) {
  const text = children ?? "";

  if (!text.trim()) {
    return null;
  }

  if (mode === "math") {
    return (
      <span
        className={className}
        dangerouslySetInnerHTML={{ __html: renderKatex(text, false) }}
      />
    );
  }

  const parts = splitMixed(text);

  return (
    <span className={className}>
      {parts.map((part, index) =>
        part.math ? (
          <span
            key={index}
            dangerouslySetInnerHTML={{ __html: renderKatex(part.value, part.display) }}
          />
        ) : (
          <span key={index}>{part.value}</span>
        ),
      )}
    </span>
  );
}
