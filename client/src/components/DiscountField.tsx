import { type Offer, reduction } from '../utils/visit';
import { useTranslate } from '../context/TranslateContext';
export default function DiscountField({
  value,
  onChange,
  base,
  label,
}: {
  value?: Offer;
  onChange: (d: Offer) => void;
  base: number;
  label: string;
}) {
  const { uiT } = useTranslate();
  const mode = value?.mode || 'percent';
  const amount = reduction(base, value);
  return (
    <div className="flex gap-2 items-center flex-wrap text-xs text-th-secondary">
      <label className="inline-flex items-center gap-2">
        {label}
        <input
          type="number"
          min="0"
          step="0.01"
          placeholder="0"
          value={value?.value || ''}
          className="w-20 rounded-md border border-th-border bg-th-base px-2 py-2 text-th-text"
          onChange={(e) => onChange({ mode, value: Number(e.target.value) })}
        />
      </label>
      <select
        className="bg-th-base border border-th-border rounded-md p-2 text-th-text"
        aria-label={label + ' ' + uiT('type', 'प्रकार')}
        value={mode}
        onChange={(e) => onChange({ mode: e.target.value as Offer['mode'], value: 0 })}
      >
        <option value="percent">%</option>
        <option value="amount">₹</option>
      </select>
      {amount < 0 || amount > base ? (
        <span role="alert" className="text-red-500">
          {uiT('Check discount', 'छूट जाँचें')}
        </span>
      ) : (
        amount > 0 && (
          <span className="font-semibold text-th-text">−₹{amount.toLocaleString('en-IN')}</span>
        )
      )}
    </div>
  );
}
