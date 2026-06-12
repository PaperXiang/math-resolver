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
    <section className="rounded-xl border border-[#e5e3df] bg-white">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-4 text-sm font-semibold text-[#37352f] [&::-webkit-details-marker]:hidden">
          <span className="rounded-md bg-[#f0eeec] px-2 py-0.5 font-mono text-[11px] text-[#787671]">
            DEBUG
          </span>
          Workflow v2 原始数据
          <span className="ml-auto text-xs text-[#787671] transition-transform group-open:rotate-180">
            ▾
          </span>
        </summary>
        <div className="space-y-3 border-t border-[#ede9e4] p-5">
          {sections.map((section) => (
            <details
              key={section.title}
              className="group/inner rounded-lg border border-[#ede9e4]"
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
