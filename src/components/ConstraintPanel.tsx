import MathText from "@/components/MathText";
import type { ConstraintsSummary, SummaryItem } from "@/types/workflow";

type ConstraintPanelProps = {
  summary?: ConstraintsSummary;
  /** 当前被选中（高亮）的条件 / 目标 id */
  selectedId?: string | null;
  /** 点击条件或目标时触发，用于联动 3D 高亮 */
  onSelectItem?: (id: string) => void;
};

const TYPE_LABELS: Record<string, string> = {
  midpoint: "中点",
  angle: "角度",
  length: "长度",
  distance: "距离",
  volume: "体积",
  area: "面积",
  perpendicular: "垂直",
  parallel: "平行",
  parallel_line: "线线平行",
  parallel_plane: "面面平行",
  plane_parallel: "面面平行",
  line_plane_parallel: "线面平行",
  plane_perpendicular: "面面垂直",
  line_plane_perpendicular: "线面垂直",
  line_plane_angle: "线面角",
  angle_line_plane: "线面角",
  distance_line_plane: "线面距离",
  distance_point_plane: "点面距离",
  distance_point_line: "点线距离",
  distance_line_line: "线线距离",
  dihedral_angle: "二面角",
  line_angle: "异面直线所成角",
  angle_line_line: "异面直线所成角",
  prove_parallel_plane: "证面面平行",
  prove_line_plane_parallel: "证线面平行",
  prove_perpendicular: "证垂直",
  ratio: "比例",
  point_on_segment: "点在线段上",
};

/** 角度类条件读取度数值 */
function readDegree(item: SummaryItem): string | null {
  const value = item.value_degree ?? item.degree ?? item.value;
  if (typeof value === "number" && Number.isFinite(value)) {
    return `${value}°`;
  }
  if (typeof value === "string" && value.trim()) {
    return value.includes("°") ? value : `${value}°`;
  }
  return null;
}

/** 复杂语义类型：不直接显示程序式 latex，改用中文说明 */
const COMPLEX_TYPES = new Set([
  "angle_line_plane",
  "distance_line_plane",
  "line_plane_angle",
  "line_plane_distance",
]);

/** 含工程化记号（dist(...)、plane ...、∠(...)）则视为程序式表达 */
const PROGRAM_STYLE = /dist\s*\(|angle\s*\(|∠\s*\(|\bplane\b/i;

/** 字母后数字 / 下划线数字 → Unicode 下标，如 A1 / A_1 → A₁ */
function toSubscript(text: string): string {
  const subs = "₀₁₂₃₄₅₆₇₈₉";
  return text
    .replace(/_(\d)/g, (_, d: string) => subs[Number(d)])
    .replace(/([A-Za-z])(\d)/g, (_, ch: string, d: string) => ch + subs[Number(d)]);
}

/** 复杂条件 / 目标的中文说明型副文本（避免暴露 dist(...) / plane(...)） */
function describeComplex(item: SummaryItem): string {
  const type = item.type ?? "";
  const isAngle = type.includes("angle");
  const isDistance = type.includes("distance");
  const degree = readDegree(item);

  let line = typeof item.line === "string" ? item.line : "";
  let plane = typeof item.plane === "string" ? item.plane : "";

  // 从 raw_text / latex 的程序式表达里抽取直线与平面名
  if (!line || !plane) {
    const source = `${item.raw_text ?? ""} ${item.latex ?? ""}`;
    const match = source.match(
      /(?:dist|angle|∠)\s*\(\s*([^,]+?)\s*,\s*(?:plane\s+|平面\s*)?([A-Za-z0-9_]+)\s*\)/i,
    );
    if (match) {
      line = line || match[1].trim();
      plane = plane || match[2].trim();
    }
  }

  line = line ? toSubscript(line) : "";
  plane = plane ? toSubscript(plane) : "";

  if (line && plane) {
    if (isDistance) {
      return `求 ${line} 到平面 ${plane} 的距离`;
    }
    return `直线 ${line} 与平面 ${plane} 的夹角${degree ? `为 ${degree}` : ""}`;
  }

  // raw_text 若本身就是自然语言则直接用
  const raw = typeof item.raw_text === "string" ? item.raw_text.trim() : "";
  if (raw && !PROGRAM_STYLE.test(raw)) {
    return toSubscript(raw);
  }

  // 兜底：中文类型标签（角度附带度数）
  const label =
    TYPE_LABELS[type] || (isDistance ? "线面距离" : isAngle ? "线面角" : "线面关系");
  return isAngle && degree ? `${label}（${degree}）` : label;
}

function ItemCard({
  item,
  index,
  kind,
  selected,
  onSelect,
}: {
  item: SummaryItem;
  index: number;
  kind: "condition" | "target";
  selected: boolean;
  onSelect?: (id: string) => void;
}) {
  const itemId = item.id ?? `${kind}_${index}`;
  const type = item.type || kind;
  const isTarget = kind === "target";
  const isAngle = type.includes("angle");
  const degree = isAngle ? readDegree(item) : null;
  const isComplex = COMPLEX_TYPES.has(type);
  const complexText = isComplex ? describeComplex(item) : "";

  return (
    <button
      type="button"
      onClick={() => onSelect?.(itemId)}
      title={isComplex ? complexText : item.raw_text || item.latex || type}
      className={
        selected
          ? "w-full rounded-lg border-2 border-[#4f46e5] bg-[#e0e7ff]/60 p-3.5 text-left transition-colors"
          : isTarget
            ? "w-full rounded-lg border border-[#ffedd5] border-l-4 border-l-[#ea580c] bg-[#fff7ed] p-3.5 text-left transition-colors hover:border-[#ea580c]/50 hover:bg-white"
            : "w-full rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-3.5 text-left transition-colors hover:border-[#cbd5e1] hover:bg-white"
      }
    >
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <span
          className={
            isTarget
              ? "rounded-md bg-[#ffedd5] px-2 py-0.5 text-xs font-semibold text-[#9a3412]"
              : "rounded-md bg-[#e0e7ff] px-2 py-0.5 text-xs font-semibold text-[#3730a3]"
          }
        >
          {TYPE_LABELS[type] || type}
        </span>
        <span className="text-xs text-[#64748b]">
          {isTarget ? "目标" : "条件"} {index + 1}
        </span>
        {degree ? (
          <span className="rounded-md bg-[#cffafe] px-2 py-0.5 text-xs font-semibold text-[#0e7490]">
            {degree}
          </span>
        ) : null}
        {selected ? (
          <span className="ml-auto rounded-md bg-[#4f46e5] px-2 py-0.5 text-[11px] font-semibold text-white">
            已高亮
          </span>
        ) : null}
      </div>
      {isComplex ? (
        // 复杂语义类型：只显示中文说明，不暴露程序式 latex
        <p className="text-sm font-medium leading-6 text-[#0f172a]">{complexText}</p>
      ) : (
        <>
          {item.raw_text ? (
            <p className="text-sm font-medium leading-6 text-[#0f172a]">
              <MathText>{item.raw_text}</MathText>
            </p>
          ) : null}
          {item.latex ? (
            <p className="mt-1 text-sm leading-6 text-[#475569]">
              <MathText mode="math">{item.latex}</MathText>
            </p>
          ) : null}
          {!item.raw_text && !item.latex ? (
            <p className="text-sm leading-6 text-[#64748b]">未提供描述</p>
          ) : null}
        </>
      )}
    </button>
  );
}

export default function ConstraintPanel({
  summary,
  selectedId = null,
  onSelectItem,
}: ConstraintPanelProps) {
  if (!summary) {
    return (
      <section className="rounded-xl border border-dashed border-[#cbd5e1] bg-[#f8fafc] p-6 text-sm text-[#64748b]">
        解析完成后，这里会显示题目条件与求解目标
      </section>
    );
  }

  const conditions = summary.condition_items ?? [];
  const targets = summary.target_items ?? [];
  const uncertainty = summary.uncertainty ?? [];

  return (
    <section className="space-y-5">
      {conditions.length || targets.length ? (
        <p className="text-xs text-[#64748b]">
          点击条件或目标，在 3D 图中高亮对应点、线、面
        </p>
      ) : null}

      {summary.problem_latex ? (
        <div className="rounded-lg bg-[#f1f5f9] p-4">
          <p className="mb-1 text-xs font-semibold text-[#64748b]">题干</p>
          <p className="whitespace-pre-wrap text-sm leading-7 text-[#334155]">
            <MathText>{summary.problem_latex}</MathText>
          </p>
        </div>
      ) : null}

      {summary.solid ? (
        <div className="grid gap-3 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-4 sm:grid-cols-2">
          <div>
            <p className="text-xs font-semibold text-[#64748b]">几何体类型</p>
            <p className="mt-1 text-sm font-semibold text-[#0f172a]">
              {summary.solid.type || "未识别"}
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold text-[#64748b]">名称</p>
            <p className="mt-1 text-sm font-semibold text-[#0f172a]">
              {summary.solid.name_latex ? (
                <MathText mode="math">{summary.solid.name_latex}</MathText>
              ) : (
                "未提供"
              )}
            </p>
          </div>
        </div>
      ) : null}

      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-[#0f172a]">已知条件</h3>
        {conditions.length ? (
          <div className="space-y-2.5">
            {conditions.map((item, index) => {
              const itemId = item.id ?? `condition_${index}`;
              return (
                <ItemCard
                  key={itemId}
                  item={item}
                  index={index}
                  kind="condition"
                  selected={selectedId === itemId}
                  onSelect={onSelectItem}
                />
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-[#64748b]">暂无条件列表</p>
        )}
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-[#0f172a]">目标问题</h3>
        {targets.length ? (
          <div className="space-y-2.5">
            {targets.map((item, index) => {
              const itemId = item.id ?? `target_${index}`;
              return (
                <ItemCard
                  key={itemId}
                  item={item}
                  index={index}
                  kind="target"
                  selected={selectedId === itemId}
                  onSelect={onSelectItem}
                />
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-[#64748b]">暂无求解目标</p>
        )}
      </div>

      {uncertainty.length ? (
        <div className="rounded-lg border border-[#fde68a] bg-[#fef9c3] p-4">
          <h3 className="mb-2 text-sm font-semibold text-[#9a3412]">不确定信息</h3>
          <ul className="list-inside list-disc space-y-1 text-sm leading-6 text-[#854d0e]">
            {uncertainty.map((item, index) => (
              <li key={`${item}-${index}`}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
