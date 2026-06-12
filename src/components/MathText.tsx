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

/** 判断片段是否像 LaTeX：含 TeX 命令或上下标结构 */
function looksLikeLatex(text: string): boolean {
  return /\\[a-zA-Z]+|[_^]\{?[A-Za-z0-9]/.test(text);
}

type Part = { math: boolean; display: boolean; value: string };

/**
 * 把混排文本拆成 文本 / 公式 片段。
 * 显式定界符：$$...$$、$...$、\(...\)、\[...\]。
 * 兼容后端丢失反斜杠的裸 [ ... ] 与 ( ... )：仅当内容像 LaTeX 时按公式处理。
 */
function splitMixed(text: string): Part[] {
  const pattern =
    /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$|\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]|\[([\s\S]+?)\]|\(([^()\n]+?)\)/g;
  const parts: Part[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    const explicitMath = match[1] ?? match[2] ?? match[3] ?? match[4];
    const bareCandidate = match[5] ?? match[6];

    // 裸括号内容不像 LaTeX 时按普通文本处理
    if (
      explicitMath === undefined &&
      bareCandidate !== undefined &&
      !looksLikeLatex(bareCandidate)
    ) {
      continue;
    }

    if (match.index > lastIndex) {
      parts.push({ math: false, display: false, value: text.slice(lastIndex, match.index) });
    }

    const display =
      match[1] !== undefined || match[4] !== undefined || match[5] !== undefined;
    parts.push({
      math: true,
      display,
      value: (explicitMath ?? bareCandidate ?? "").trim(),
    });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    parts.push({ math: false, display: false, value: text.slice(lastIndex) });
  }

  // 整段没有任何定界符但本身就是 LaTeX（如 "FG \parallel A_1B_1"）
  if (parts.length === 1 && !parts[0].math && looksLikeLatex(parts[0].value)) {
    return [{ math: true, display: false, value: parts[0].value.trim() }];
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
