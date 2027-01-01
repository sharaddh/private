import { useId } from 'react';
import { Tag, X } from 'lucide-react';
import { useTranslate } from '../context/TranslateContext';
import { visitCurrency as money } from '../utils/visit';
import { previewDiscount, type DiscountDraft } from '../utils/pickupDiscount';

export default function PickupDiscount({
  base,
  draft,
  onChange,
  onApply,
  saving,
}: {
  base: number;
  draft: DiscountDraft;
  onChange: (draft: DiscountDraft) => void;
  onApply?: () => void;
  saving?: boolean;
}) {
  const { uiT } = useTranslate();
  const id = useId();
  const label = uiT('Pickup discount', 'पिकअप छूट');
  const { mode, text } = draft;
  const { error, saved, total } = previewDiscount(base, draft);
  const percent = mode === 'percent';
  const valid = saved > 0;
  return (
    <div className="space-y-2 text-sm">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="flex items-center gap-2 font-semibold">
          <Tag size={16} className="text-th-secondary" aria-hidden="true" />
          {label}
        </label>
        {onApply && text ? (
          <button
            type="button"
            aria-label={uiT('Clear discount', 'छूट हटाएँ')}
            className="flex gap-1 items-center text-xs font-semibold text-th-secondary hover:text-th-text -my-2 py-2"
            onClick={() => onChange({ mode, text: '' })}
          >
            <X size={14} />
            {uiT('Clear', 'हटाएँ')}
          </button>
        ) : (
          <span className="text-xs text-th-secondary">
            {onApply ? uiT('On balance', 'बकाया पर') : uiT('Subtotal', 'उप-कुल')} · {money(base)}
          </span>
        )}
      </div>
      <div className="flex gap-2 items-center">
        <div
          role="group"
          aria-label={uiT('Discount type', 'छूट का प्रकार')}
          className="flex rounded-lg bg-th-elevated p-1"
        >
          {(['amount', 'percent'] as const).map((m) => (
            <button
              type="button"
              key={m}
              aria-label={m === 'amount' ? uiT('Rupees', 'रुपये') : uiT('Percent', 'प्रतिशत')}
              aria-pressed={mode === m}
              onClick={() => {
                if (mode !== m) onChange({ mode: m, text: '' });
                document.getElementById(id)?.focus();
              }}
              className="h-9 w-10 text-base rounded-md font-semibold text-th-secondary aria-pressed:bg-th-text aria-pressed:text-th-base transition-colors"
            >
              {m === 'amount' ? '₹' : '%'}
            </button>
          ))}
        </div>
        <div
          className={
            'flex items-center h-11 flex-1 min-w-0 rounded-lg border bg-th-base focus-within:ring-1 focus-within:ring-current ' +
            (error ? 'border-red-500' : 'border-th-border')
          }
        >
          <span className="pl-2.5 text-th-secondary" aria-hidden="true">
            {percent ? '%' : '₹'}
          </span>
          <input
            id={id}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            maxLength={12}
            value={text}
            aria-invalid={!!error}
            aria-describedby={id + '-preview'}
            className="min-w-0 flex-1 bg-transparent px-1.5 text-base font-semibold outline-none"
            onChange={(e) => onChange({ mode, text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onChange({ mode, text: '' });
            }}
          />
          {!onApply && text && (
            <button
              type="button"
              aria-label={uiT('Clear discount', 'छूट हटाएँ')}
              className="h-10 px-2 text-th-secondary hover:text-th-text"
              onClick={() => onChange({ mode, text: '' })}
            >
              <X size={16} />
            </button>
          )}
        </div>
        {onApply && (
          <button
            type="button"
            disabled={!valid || saving}
            onClick={onApply}
            className="h-11 rounded-lg px-3 font-semibold bg-[#1ed760] text-black disabled:bg-th-elevated disabled:text-th-secondary"
          >
            {saving ? uiT('Saving…', 'सहेज रहे हैं…') : uiT('Apply', 'लागू करें')}
          </button>
        )}
      </div>
      <div id={id + '-preview'} aria-live="polite" className="empty:hidden">
        {error ? (
          <p className="text-sm text-red-700 dark:text-red-400">
            {error === 'format'
              ? uiT(
                  'Enter a number with up to two decimal places.',
                  'दो दशमलव तक की संख्या दर्ज करें।'
                )
              : error === 'limit'
                ? uiT('Maximum discount', 'अधिकतम छूट') + ' ' + (percent ? '100%' : money(base))
                : uiT('Discount must be at least ₹0.01.', 'छूट कम से कम ₹0.01 होनी चाहिए।')}
          </p>
        ) : valid ? (
          <div className="flex flex-wrap items-center justify-between gap-1 tabular-nums">
            <span className="text-th-accent font-semibold">
              {uiT('Discount', 'छूट')} −{money(saved)}
            </span>
            <span>
              {onApply ? uiT('New balance', 'नया बकाया') : uiT('Bill total', 'कुल बिल')}{' '}
              <strong>{money(total)}</strong>
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
