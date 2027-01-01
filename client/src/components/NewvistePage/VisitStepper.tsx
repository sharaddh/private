import { Check } from 'lucide-react';

interface Step {
  key: string;
  label: string;
  icon: any;
}

interface Props {
  compact?: boolean;
  steps: Step[];
  currentIdx: number;
  setStep: (key: string) => void;
}

export default function VisitStepper({ compact, steps, currentIdx, setStep }: Props) {
  return (
    <nav
      className={
        compact
          ? 'flex items-center gap-1'
          : 'mb-4 flex gap-1 rounded-lg p-1 border border-th-border bg-th-surface'
      }
    >
      {steps.map(({ key, icon: Icon, label }, i) => (
        <button
          type="button"
          key={key}
          disabled={i > currentIdx}
          aria-current={i === currentIdx ? 'step' : undefined}
          onClick={() => setStep(key)}
          className={
            (compact
              ? 'flex items-center justify-center gap-2 rounded-md h-11 w-9 sm:w-auto sm:px-4 text-sm font-semibold '
              : 'min-w-0 flex flex-1 items-center justify-center gap-1.5 rounded-md min-h-11 py-2 flex-col sm:flex-row text-[11px] sm:text-sm font-semibold ') +
            (i === currentIdx
              ? 'bg-th-elevated text-th-text'
              : i < currentIdx
                ? 'text-emerald-700 dark:text-emerald-300 hover:bg-th-elevated'
                : 'text-th-secondary')
          }
        >
          {i < currentIdx ? <Check size={16} /> : <Icon size={16} />}{' '}
          <span className={compact ? 'sr-only sm:not-sr-only' : undefined}>{label}</span>
        </button>
      ))}
    </nav>
  );
}
