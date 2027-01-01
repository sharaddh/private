import { useTranslate } from '../context/TranslateContext';
export type DiscountEntry = {
  scope: 'visit' | 'pickup' | 'item' | 'scheme';
  label?: string;
  mode?: string;
  value?: number;
  amount: number;
};
export default function DiscountSummary({ entries }: { entries?: DiscountEntry[] | null }) {
  const { uiT } = useTranslate();
  if (!entries?.length) return null;
  const labels = {
    item: uiT('Item', 'आइटम'),
    visit: uiT('Visit discount', 'विज़िट छूट'),
    pickup: uiT('Pickup discount', 'पिकअप छूट'),
    scheme: uiT('Ayushman', 'आयुष्मान'),
  };
  return (
    <div className="space-y-1 py-1 text-xs text-th-secondary">
      {entries.map((d, i) => (
        <div className="flex justify-between gap-2" key={i}>
          <span>
            {d.label || labels[d.scope]} {d.mode === 'percent' ? '(' + d.value + '%)' : ''}
          </span>
          <strong>−₹{d.amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</strong>
        </div>
      ))}
    </div>
  );
}
