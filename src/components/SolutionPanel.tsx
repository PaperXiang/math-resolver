"use client";

import { useState } from "react";
import MathText from "@/components/MathText";
import type {
  SolutionMethod,
  SolutionMethodPolicy,
  SolutionPayload,
  SolutionStep,
} from "@/types/workflow";

type SolutionPanelProps = {
  solution?: SolutionPayload;
};

const validationWarningOverview =
  "当前几何建模未通过校验，不能生成可靠解题步骤。";

type NormalizedSolution = {
  overview: string;
  methodPolicy: SolutionMethodPolicy;
  methods: SolutionMethod[];
  steps: SolutionStep[];
  finalAnswer: string;
  commonMistakes: string[];
  visualizationTips: string[];
};

/** 容错规范化：后端缺字段 / 类型不符时全部回退为空值 */
function normalizeSolution(solution?: SolutionPayload | null): NormalizedSolution {
  const safe = solution ?? {};

  return {
    overview: typeof safe.overview === "string" ? safe.overview : "",
    methodPolicy: safe.method_policy ?? {},
    methods: Array.isArray(safe.methods) ? safe.methods : [],
    steps: Array.isArray(safe.steps) ? safe.steps : [],
    finalAnswer: typeof safe.final_answer === "string" ? safe.final_answer : "",
    commonMistakes: Array.isArray(safe.common_mistakes) ? safe.common_mistakes : [],
    visualizationTips: Array.isArray(safe.visualization_tips)
      ? safe.visualization_tips
      : [],
  };
}

function StepCard({
  index,
  title,
  content,
  expanded,
  onToggle,
}: {
  index: number;
  title: string;
  content?: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <article className="overflow-hidden rounded-lg border border-[#e2e8f0] bg-[#f8fafc]">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-white"
        aria-expanded={expanded}
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#4f46e5] text-xs font-semibold text-white">
          {index + 1}
        </span>
        <h4 className="flex-1 text-sm font-semibold text-[#0f172a]">
          <MathText>{title}</MathText>
        </h4>
        <span
          className={`text-xs text-[#64748b] transition-transform ${
            expanded ? "rotate-180" : ""
          }`}
        >
          ▾
        </span>
      </button>
      {expanded && content ? (
        <p className="whitespace-pre-wrap border-t border-[#e2e8f0] px-4 py-3 text-sm leading-7 text-[#334155]">
          <MathText>{content}</MathText>
        </p>
      ) : null}
    </article>
  );
}

function StepList({
  steps,
  keyPrefix,
  collapsedSteps,
  onToggleStep,
}: {
  steps: SolutionStep[];
  keyPrefix: string;
  collapsedSteps: Set<string>;
  onToggleStep: (key: string) => void;
}) {
  return (
    <div className="space-y-3">
      {steps.map((step, index) => {
        const stepKey = `${keyPrefix}-${index}`;
        return (
          <StepCard
            key={stepKey}
            index={index}
            title={step.title || `步骤 ${index + 1}`}
            content={step.content}
            expanded={!collapsedSteps.has(stepKey)}
            onToggle={() => onToggleStep(stepKey)}
          />
        );
      })}
    </div>
  );
}

function MethodCard({
  method,
  index,
  expanded,
  onToggle,
  collapsedSteps,
  onToggleStep,
}: {
  method: SolutionMethod;
  index: number;
  expanded: boolean;
  onToggle: () => void;
  collapsedSteps: Set<string>;
  onToggleStep: (key: string) => void;
}) {
  const steps = Array.isArray(method.steps) ? method.steps : [];
  const title = method.title || `方法 ${index + 1}`;

  return (
    <article className="overflow-hidden rounded-xl border border-[#e2e8f0] bg-white">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#f8fafc]"
        aria-expanded={expanded}
      >
        <span className="mt-0.5 rounded-md bg-[#e0e7ff] px-2 py-0.5 text-xs font-semibold text-[#3730a3]">
          方法 {index + 1}
        </span>
        <span className="flex-1 space-y-0.5">
          <span className="block text-sm font-semibold text-[#0f172a]">
            <MathText>{title}</MathText>
          </span>
          {method.suitability ? (
            <span className="block text-xs leading-5 text-[#64748b]">
              <MathText>{method.suitability}</MathText>
            </span>
          ) : null}
        </span>
        <span
          className={`mt-1 text-xs text-[#64748b] transition-transform ${
            expanded ? "rotate-180" : ""
          }`}
        >
          ▾
        </span>
      </button>

      {expanded ? (
        <div className="space-y-4 border-t border-[#e2e8f0] p-4">
          {steps.length ? (
            <StepList
              steps={steps}
              keyPrefix={`method-${index}`}
              collapsedSteps={collapsedSteps}
              onToggleStep={onToggleStep}
            />
          ) : (
            <p className="text-sm text-[#64748b]">该方法暂无步骤</p>
          )}

          {method.final_answer ? (
            <div className="rounded-lg border border-[#d1fae5] bg-[#ecfdf5] p-3.5">
              <h5 className="mb-1 text-sm font-semibold text-[#059669]">本方法答案</h5>
              <p className="whitespace-pre-wrap text-sm leading-7 text-[#334155]">
                <MathText>{method.final_answer}</MathText>
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function CollapsibleListSection({
  title,
  items,
  accentBorder,
  accentBg,
}: {
  title: string;
  items: string[];
  accentBorder: string;
  accentBg: string;
}) {
  return (
    <details className="group rounded-lg border border-[#e2e8f0]" open>
      <summary className="flex cursor-pointer list-none items-center justify-between px-3.5 py-2.5 text-base font-semibold text-[#0f172a] [&::-webkit-details-marker]:hidden">
        {title}
        <span className="text-xs text-[#64748b] transition-transform group-open:rotate-180">
          ▾
        </span>
      </summary>
      <ul className="space-y-2 px-3.5 pb-3.5 text-sm leading-7 text-[#334155]">
        {items.map((item, index) => (
          <li
            key={`${item}-${index}`}
            className="rounded-md px-3 py-2"
            style={{
              borderLeft: `4px solid ${accentBorder}`,
              backgroundColor: accentBg,
            }}
          >
            <MathText>{item}</MathText>
          </li>
        ))}
      </ul>
    </details>
  );
}

export default function SolutionPanel({ solution }: SolutionPanelProps) {
  const normalized = normalizeSolution(solution);
  const {
    overview,
    methodPolicy,
    methods,
    steps,
    finalAnswer,
    commonMistakes,
    visualizationTips,
  } = normalized;

  const [collapsedMethods, setCollapsedMethods] = useState<Set<number>>(new Set());
  const [collapsedSteps, setCollapsedSteps] = useState<Set<string>>(new Set());
  const [allCollapsed, setAllCollapsed] = useState(false);

  const multiMethodMode = methods.length > 0;
  const legacyStepsMode = !multiMethodMode && steps.length > 0;
  const hasContent = Boolean(
    overview ||
      multiMethodMode ||
      legacyStepsMode ||
      finalAnswer ||
      methodPolicy.reason ||
      commonMistakes.length ||
      visualizationTips.length,
  );

  if (!hasContent) {
    return (
      <div className="rounded-xl border border-dashed border-[#cbd5e1] bg-[#f8fafc] p-6 text-sm leading-6 text-[#64748b]">
        暂无解题步骤。请检查 SolutionExplainer 是否已生成 methods 或 steps。
      </div>
    );
  }

  const isValidationWarning = overview === validationWarningOverview;

  const toggleMethod = (index: number) => {
    setCollapsedMethods((current) => {
      const next = new Set(current);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  };

  const toggleStep = (key: string) => {
    setCollapsedSteps((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const toggleAll = () => {
    if (allCollapsed) {
      setCollapsedMethods(new Set());
      setCollapsedSteps(new Set());
      setAllCollapsed(false);
      return;
    }

    const nextSteps = new Set<string>();
    if (multiMethodMode) {
      setCollapsedMethods(new Set(methods.map((_, index) => index)));
      methods.forEach((method, methodIndex) => {
        (method.steps ?? []).forEach((_, stepIndex) => {
          nextSteps.add(`method-${methodIndex}-${stepIndex}`);
        });
      });
    } else {
      steps.forEach((_, index) => nextSteps.add(`legacy-${index}`));
    }
    setCollapsedSteps(nextSteps);
    setAllCollapsed(true);
  };

  return (
    <div className="space-y-5 rounded-xl border border-[#e2e8f0] bg-white p-5">
      {/* 思路概述 */}
      {overview ? (
        <section
          className={
            isValidationWarning
              ? "rounded-lg border border-[#fde68a] bg-[#fef9c3] p-4"
              : "space-y-2"
          }
        >
          <h3
            className={
              isValidationWarning
                ? "text-base font-semibold text-[#9a3412]"
                : "text-base font-semibold text-[#0f172a]"
            }
          >
            思路概述
          </h3>
          <p
            className={
              isValidationWarning
                ? "mt-2 whitespace-pre-wrap text-sm leading-7 text-[#9a3412]"
                : "whitespace-pre-wrap text-sm leading-7 text-[#334155]"
            }
          >
            <MathText>{overview}</MathText>
          </p>
        </section>
      ) : null}

      {/* 方法选择说明 */}
      {methodPolicy.reason ? (
        <section className="rounded-lg border border-[#cffafe] bg-[#cffafe]/40 p-4">
          <h3 className="mb-1 text-sm font-semibold text-[#0e7490]">方法选择说明</h3>
          <p className="whitespace-pre-wrap text-sm leading-7 text-[#334155]">
            <MathText>{methodPolicy.reason}</MathText>
          </p>
        </section>
      ) : null}

      {/* 解法区 */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-[#0f172a]">
            {multiMethodMode ? `解法（共 ${methods.length} 种）` : "推理步骤"}
          </h3>
          {multiMethodMode || legacyStepsMode ? (
            <button
              type="button"
              onClick={toggleAll}
              className="text-xs font-medium text-[#4f46e5] transition-colors hover:text-[#4338ca]"
            >
              {allCollapsed ? "全部展开" : "全部折叠"}
            </button>
          ) : null}
        </div>

        {multiMethodMode ? (
          <div className="space-y-4">
            {methods.map((method, index) => (
              <MethodCard
                key={method.id ?? `method-${index}`}
                method={method}
                index={index}
                expanded={!collapsedMethods.has(index)}
                onToggle={() => toggleMethod(index)}
                collapsedSteps={collapsedSteps}
                onToggleStep={toggleStep}
              />
            ))}
          </div>
        ) : legacyStepsMode ? (
          <StepList
            steps={steps}
            keyPrefix="legacy"
            collapsedSteps={collapsedSteps}
            onToggleStep={toggleStep}
          />
        ) : (
          <p className="rounded-lg border border-dashed border-[#cbd5e1] bg-[#f8fafc] p-4 text-sm text-[#64748b]">
            暂无解题步骤。请检查 SolutionExplainer 是否已生成 methods 或 steps。
          </p>
        )}
      </section>

      {/* 最终答案 */}
      {finalAnswer ? (
        <section className="rounded-lg border border-[#fde68a] bg-[#fef08a]/60 p-4 text-[#334155]">
          <h3 className="mb-2 text-base font-semibold">✅ 最终答案</h3>
          <p className="whitespace-pre-wrap text-sm leading-7">
            <MathText>{finalAnswer}</MathText>
          </p>
        </section>
      ) : null}

      {/* 常见误区 / 观察提示 */}
      {commonMistakes.length ? (
        <CollapsibleListSection
          title="常见误区"
          items={commonMistakes}
          accentBorder="#ea580c"
          accentBg="#ffedd5"
        />
      ) : null}

      {visualizationTips.length ? (
        <CollapsibleListSection
          title="观察提示"
          items={visualizationTips}
          accentBorder="#0891b2"
          accentBg="#cffafe"
        />
      ) : null}
    </div>
  );
}
