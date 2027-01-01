import { ChevronLeft, ChevronRight, Save } from 'lucide-react';
import { visitCurrency } from '../../utils/visit';
import { useTranslate } from '../../context/TranslateContext';
interface Props {
  currentIdx: number;
  step: string;
  setStep: (key: string) => void;
  stepKeys: string[];
  saveTransaction: () => void;
  saving: boolean;
  canNext?: boolean;
  nextHint?: string;
  amount?: number;
  count?: number;
  direct?: boolean;
  onExit?: () => void;
}
export default function BottomNav({
  currentIdx,
  setStep,
  stepKeys,
  saveTransaction,
  saving,
  canNext = true,
  nextHint,
  amount,
  count,
  direct,
  onExit,
}: Props) {
  const { uiT } = useTranslate();
  const last = currentIdx === stepKeys.length - 1;
  const btn =
    'inline-flex items-center justify-center rounded-md min-h-11 px-3 sm:px-5 gap-1.5 text-sm font-semibold disabled:opacity-50';
  return (
    <div className="sticky bottom-0 z-20 bg-th-base border-t border-th-border">
      {nextHint && (
        <p
          role="alert"
          className="text-sm text-center px-3 pt-2 font-medium text-red-600 dark:text-red-400"
        >
          {nextHint}
        </p>
      )}
      <div className="max-w-6xl mx-auto px-2 sm:px-4 flex items-center justify-between py-2.5 gap-2">
        <button
          className={btn + ' bg-th-elevated'}
          disabled={(!currentIdx && !onExit) || saving}
          onClick={() => (currentIdx ? setStep(stepKeys[currentIdx - 1]) : onExit?.())}
        >
          <ChevronLeft size={16} />
          {uiT('Back', 'पीछे')}
        </button>
        <div className="text-center text-xs text-th-secondary">
          {count ? (
            <>
              <span className="hidden sm:inline">
                {count} {uiT(count === 1 ? 'item' : 'items', 'आइटम')} ·{' '}
              </span>
              {amount == null
                ? uiT('Check pricing', 'मूल्य जाँचें')
                : amount < 0
                  ? uiT('Overpaid', 'अधिक भुगतान')
                  : uiT('Due', 'बकाया')}{' '}
              <strong className="block sm:inline text-th-text text-sm">
                {amount != null && visitCurrency(Math.abs(amount))}
              </strong>
            </>
          ) : (
            currentIdx + 1 + ' / ' + stepKeys.length
          )}
        </div>
        <button
          className={
            btn +
            (direct
              ? ' bg-[var(--text-base)] text-[var(--bg-surface)]'
              : ' bg-[#1ed760] text-black')
          }
          disabled={saving || !canNext}
          onClick={last ? saveTransaction : () => setStep(stepKeys[currentIdx + 1])}
        >
          {last ? (
            <>
              <Save size={16} />
              {saving
                ? uiT('Saving…', 'सहेज रहे हैं…')
                : direct
                  ? uiT('Save sale', 'बिक्री सहेजें')
                  : uiT('Save Visit', 'विज़िट सहेजें')}
            </>
          ) : (
            <>
              {direct ? uiT('Review sale', 'बिक्री जाँचें') : uiT('Next', 'अगला')}
              <ChevronRight size={16} />
            </>
          )}
        </button>
      </div>
    </div>
  );
}
