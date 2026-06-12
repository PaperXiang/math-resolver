import type { ValidationPayload } from "@/types/workflow";

type ValidationPanelProps = {
  validation?: ValidationPayload;
};

export default function ValidationPanel({ validation }: ValidationPanelProps) {
  if (!validation) {
    return (
      <section className="rounded-xl border border-dashed border-[#c8c4be] bg-[#fafaf9] p-6 text-sm text-[#787671]">
        暂无几何校验结果
      </section>
    );
  }

  const isValid = validation.valid === true;
  const isInvalid = validation.valid === false;
  const constraintErrors = validation.constraint_errors ?? [];
  const validationReport = validation.validation_report ?? [];

  return (
    <section className="space-y-5 rounded-xl border border-[#e5e3df] bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#7b3ff2]">
            Validation
          </p>
          <h2 className="text-lg font-semibold text-[#1a1a1a]">几何校验结果</h2>
        </div>
        <span
          className={
            isValid
              ? "rounded-md bg-[#d9f3e1] px-3 py-1 text-xs font-semibold text-[#1aae39]"
              : isInvalid
                ? "rounded-md bg-[#fde0ec] px-3 py-1 text-xs font-semibold text-[#a02e6d]"
                : "rounded-md bg-[#f6f5f4] px-3 py-1 text-xs font-semibold text-[#5d5b54]"
          }
        >
          {validation.status || "unknown"}
        </span>
      </div>

      <div
        className={
          isValid
            ? "rounded-lg border border-[#d9f3e1] bg-[#f5fbf7] p-4 text-[#1aae39]"
            : isInvalid
              ? "rounded-lg border border-[#f3b3b3] bg-[#fff7f7] p-4 text-[#e03131]"
              : "rounded-lg border border-[#ede9e4] bg-[#fafaf9] p-4 text-[#5d5b54]"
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
          <h3 className="text-base font-semibold text-[#1a1a1a]">约束错误</h3>
          <ul className="space-y-2 text-sm leading-6 text-[#e03131]">
            {constraintErrors.map((item, index) => (
              <li key={`${item}-${index}`} className="rounded-md bg-[#fff7f7] px-3 py-2">
                {item}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {validationReport.length ? (
        <div className="space-y-2">
          <h3 className="text-base font-semibold text-[#1a1a1a]">校验报告</h3>
          <ul className="space-y-2 text-sm leading-6 text-[#37352f]">
            {validationReport.map((item, index) => (
              <li key={`${item}-${index}`} className="rounded-md bg-[#fafaf9] px-3 py-2">
                {item}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
