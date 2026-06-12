import type { ValidationPayload } from "@/types/workflow";

type ValidationPanelProps = {
  validation?: ValidationPayload;
};

export default function ValidationPanel({ validation }: ValidationPanelProps) {
  if (!validation) {
    return (
      <section className="rounded-xl border border-dashed border-[#cbd5e1] bg-[#f8fafc] p-6 text-sm text-[#64748b]">
        解析完成后，这里会显示几何校验结果
      </section>
    );
  }

  const isValid = validation.valid === true;
  const isInvalid = validation.valid === false;
  const constraintErrors = validation.constraint_errors ?? [];
  const validationReport = validation.validation_report ?? [];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-[#0f172a]">校验状态</h3>
        <span
          className={
            isValid
              ? "rounded-md bg-[#d1fae5] px-2.5 py-0.5 text-xs font-semibold text-[#059669]"
              : isInvalid
                ? "rounded-md bg-[#fee2e2] px-2.5 py-0.5 text-xs font-semibold text-[#be123c]"
                : "rounded-md bg-[#f1f5f9] px-2.5 py-0.5 text-xs font-semibold text-[#475569]"
          }
        >
          {validation.status || "unknown"}
        </span>
      </div>

      <div
        className={
          isValid
            ? "rounded-lg border border-[#d1fae5] bg-[#ecfdf5] p-3.5 text-[#059669]"
            : isInvalid
              ? "rounded-lg border border-[#fecaca] bg-[#fef2f2] p-3.5 text-[#dc2626]"
              : "rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-3.5 text-[#475569]"
        }
      >
        <p className="flex items-center gap-2 text-sm font-semibold">
          <span>{isValid ? "✓" : isInvalid ? "✕" : "•"}</span>
          {isValid
            ? "几何约束校验通过"
            : isInvalid
              ? "几何约束校验失败"
              : "几何约束校验状态未知"}
        </p>
      </div>

      {constraintErrors.length ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-[#0f172a]">约束错误</h3>
          <ul className="space-y-2 text-sm leading-6 text-[#dc2626]">
            {constraintErrors.map((item, index) => (
              <li key={`${item}-${index}`} className="rounded-md bg-[#fef2f2] px-3 py-2">
                {item}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {validationReport.length ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-[#0f172a]">校验报告</h3>
          <ul className="space-y-2 text-sm leading-6 text-[#334155]">
            {validationReport.map((item, index) => (
              <li key={`${item}-${index}`} className="rounded-md bg-[#f8fafc] px-3 py-2">
                {item}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
