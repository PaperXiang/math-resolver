import type { WorkflowResult } from "@/types/workflow";

type ResultDebugPanelProps = {
  result?: WorkflowResult | null;
  /** drawer：用于底部抽屉，直接展开分区列表，不带外层折叠 */
  variant?: "inline" | "drawer";
};

type DebugSection = {
  title: string;
  value: unknown;
};

function JsonBlock({ value }: { value: unknown }) {
  return (
    <pre className="max-h-80 overflow-auto rounded-lg bg-[#0f172a] p-4 text-xs leading-5 text-[#c7d2fe]">
      {JSON.stringify(value ?? null, null, 2)}
    </pre>
  );
}

function buildSections(result: WorkflowResult): DebugSection[] {
  return [
    { title: "constraints_meta", value: result.constraints_meta },
    { title: "constraints_summary", value: result.constraints_summary },
    { title: "validation", value: result.validation },
    { title: "geometry", value: result.geometry },
    { title: "scene", value: result.scene },
    { title: "solution", value: result.solution },
  ];
}

function SectionList({ sections }: { sections: DebugSection[] }) {
  return (
    <div className="space-y-2.5">
      {sections.map((section) => (
        <details
          key={section.title}
          className="group/inner rounded-lg border border-[#e2e8f0] bg-white"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#64748b] [&::-webkit-details-marker]:hidden">
            {section.title}
            <span className="text-[#94a3b8] transition-transform group-open/inner:rotate-180">
              ▾
            </span>
          </summary>
          <div className="px-3 pb-3">
            <JsonBlock value={section.value} />
          </div>
        </details>
      ))}
    </div>
  );
}

export default function ResultDebugPanel({
  result,
  variant = "inline",
}: ResultDebugPanelProps) {
  if (!result) {
    return null;
  }

  const sections = buildSections(result);

  if (variant === "drawer") {
    return <SectionList sections={sections} />;
  }

  return (
    <section className="rounded-xl border border-dashed border-[#e2e8f0] bg-[#f8fafc]">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-xs font-medium text-[#64748b] transition-colors hover:text-[#334155] [&::-webkit-details-marker]:hidden">
          <span className="rounded bg-[#f1f5f9] px-1.5 py-0.5 font-mono text-[10px] text-[#94a3b8]">
            DEBUG
          </span>
          Workflow 原始数据（开发调试用）
          <span className="ml-auto text-[#94a3b8] transition-transform group-open:rotate-180">
            ▾
          </span>
        </summary>
        <div className="border-t border-dashed border-[#e2e8f0] p-4">
          <SectionList sections={sections} />
        </div>
      </details>
    </section>
  );
}
