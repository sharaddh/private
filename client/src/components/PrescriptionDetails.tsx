import { Calculator, FileText, MessageSquareText } from 'lucide-react';
import { pdTotal } from '../utils/visit';
import { useTranslate } from '../context/TranslateContext';

type Details = { pd: string; pdRight?: string; pdLeft?: string; problems: string; notes: string };
const labelClass = 'flex min-w-0 flex-col gap-1.5 text-xs font-medium text-th-secondary';
const inputClass =
  'h-11 w-full min-w-0 rounded-md bg-th-elevated border border-th-border px-3 text-sm font-medium text-th-text placeholder-th-secondary outline-none focus:border-th-accent focus:ring-2 focus:ring-th-accent/20';

export default function PrescriptionDetails({
  value,
  onChange,
}: {
  value: Details;
  onChange: (patch: Partial<Details>) => void;
}) {
  const { uiT } = useTranslate();
  const split = !!(value.pdRight || value.pdLeft);
  const fields = [
    ['pdRight', uiT('Right PD', 'दायाँ PD')],
    ['pdLeft', uiT('Left PD', 'बायाँ PD')],
    ['pd', uiT('Total mm', 'कुल mm')],
  ] as const;
  return (
    <div className="grid min-w-0 gap-3 rounded-lg border border-th-border bg-th-surface p-3 sm:grid-cols-2 lg:grid-cols-[1.2fr_1fr_1fr]">
      <div className="grid min-w-0 grid-cols-3 items-end gap-2 sm:col-span-2 lg:col-span-1">
        {fields.map(([key, label]) => {
          const calculated = key === 'pd' && split;
          return (
            <label className={labelClass} key={key}>
              <span className="flex min-h-4 items-center gap-1">
                {label}
                {calculated && (
                  <Calculator className="shrink-0 text-th-accent" size={13} aria-hidden />
                )}
              </span>
              <input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                placeholder="—"
                value={value[key] ?? ''}
                readOnly={calculated}
                title={
                  calculated
                    ? uiT('Right PD + left PD in mm', 'दायाँ PD + बायाँ PD (mm)')
                    : undefined
                }
                className={
                  inputClass +
                  ' tabular-nums read-only:font-semibold read-only:text-th-accent read-only:bg-th-base'
                }
                onChange={(e) => {
                  const next = e.target.value;
                  if (key === 'pd') onChange({ pd: next });
                  else {
                    const right = key === 'pdRight' ? next : value.pdRight || '';
                    const left = key === 'pdLeft' ? next : value.pdLeft || '';
                    onChange({ [key]: next, pd: pdTotal(right, left) });
                  }
                }}
              />
            </label>
          );
        })}
      </div>
      {(
        [
          [
            'problems',
            uiT('Problems', 'समस्याएँ'),
            uiT('e.g. headaches or blurred vision', 'जैसे सिरदर्द या धुंधला दिखना'),
            MessageSquareText,
          ],
          [
            'notes',
            uiT('Additional notes', 'अतिरिक्त नोट्स'),
            uiT('Add a note for this visit', 'विज़िट के लिए नोट जोड़ें'),
            FileText,
          ],
        ] as const
      ).map(([key, label, hint, Icon]) => (
        <label key={key} className={labelClass}>
          <span className="flex min-h-4 items-center gap-1.5">
            <Icon aria-hidden size={14} />
            {label}
          </span>
          <input
            id={'visit-rx-' + key}
            value={value[key] ?? ''}
            placeholder={hint}
            className={inputClass}
            onChange={(e) => onChange({ [key]: e.target.value })}
          />
        </label>
      ))}
    </div>
  );
}
