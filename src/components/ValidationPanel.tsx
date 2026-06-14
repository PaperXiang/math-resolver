import type { ValidationPayload } from "@/types/workflow";

type ValidationPanelProps = {
  validation?: ValidationPayload;
};

/**
 * 校验失败详情：仅在 validation.valid === false 时由主界面渲染。
 * 完整 validation_report 属于诊断信息，在 Debug 面板查看。
 */
export default function ValidationPanel({ validation }: ValidationPanelProps) {
  if (!validation) {
    return null;
  }

  const constraintErrors = validation.constraint_errors ?? [];

  return (
    <section className="space-y-3 rounded-lg border border-[#fecaca] bg-[#fef2f2] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold text-[#dc2626]">
          <span>✕</span>
          几何约束校验失败
        </p>
        <span className="rounded-md bg-[#fee2e2] px-2 py-0.5 text-[11px] font-semibold text-[#be123c]">
          {validation.status || "invalid"}
        </span>
      </div>

      {constraintErrors.length ? (
        <ul className="space-y-1.5 text-sm leading-6 text-[#dc2626]">
          {constraintErrors.map((item, index) => (
            <li key={`${item}-${index}`} className="rounded-md bg-white px-3 py-2">
              {item}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-[#9a3412]">
          未返回具体约束错误，完整诊断信息见底部 Debug 面板。
        </p>
      )}
    </section>
  );
}
