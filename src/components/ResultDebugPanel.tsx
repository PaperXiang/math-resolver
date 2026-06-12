import type { WorkflowResult } from "@/types/workflow";

type ResultDebugPanelProps = {
  result?: WorkflowResult | null;
};

type DebugSection = {
  title: string;
  value: unknown;
};

function JsonBlock({ value }: { value: unknown }) {
  return (
    <pre className="max-h-80 overflow-auto rounded-lg bg-[#070f24] p-4 text-xs leading-5 text-[#d6b6f6]">
      {JSON.stringify(value ?? null, null, 2)}
    </pre>
  );
}

export default function ResultDebugPanel({ result }: ResultDebugPanelProps) {
  if (!result) {
    return null;
  }

  const sections: DebugSection[] = [
    { title: "constraints_meta", value: result.constraints_meta },
    { title: "constraints_summary", value: result.constraints_summary },
    { title: "validation", value: result.validation },
    { title: "geometry", value: result.geometry },
    { title: "scene", value: result.scene },
    { title: "solution", value: result.solution },
  ];

  return (
    <section className="rounded-xl border border-dashed border-[#d9d6d0] bg-[#fafaf9]">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-xs font-medium text-[#787671] transition-colors hover:text-[#37352f] [&::-webkit-details-marker]:hidden">
          <span className="rounded bg-[#f0eeec] px-1.5 py-0.5 font-mono text-[10px] text-[#a4a097]">
            DEBUG
          </span>
          Workflow 原始数据（开发调试用）
          <span className="ml-auto text-[#a4a097] transition-transform group-open:rotate-180">
            ▾
          </span>
        </summary>
        <div className="space-y-3 border-t border-dashed border-[#d9d6d0] p-4">
          {sections.map((section) => (
            <details
              key={section.title}
              className="group/inner rounded-lg border border-[#ede9e4] bg-white"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2.5 text-xs font-semibold uppercase tracking-[0.08em] text-[#787671] [&::-webkit-details-marker]:hidden">
                {section.title}
                <span className="text-[#a4a097] transition-transform group-open/inner:rotate-180">
                  ▾
                </span>
              </summary>
              <div className="px-3 pb-3">
                <JsonBlock value={section.value} />
              </div>
            </details>
          ))}
        </div>
      </details>
    </section>
  );
}
