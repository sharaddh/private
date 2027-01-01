import { useTranslate } from '../context/TranslateContext';
import { shopDay, validCollectionDay, formatShopDate } from '../utils/date';
import { useId } from 'react';

type Props = {
  value: string;
  onChange: (day: string) => void;
  delivery?: boolean;
  collecting?: boolean;
  disabled?: boolean;
};
export default function CollectionDateField({
  value,
  onChange,
  delivery = false,
  collecting = true,
  disabled,
}: Props) {
  const { uiT } = useTranslate();
  const id = useId();
  const valid = validCollectionDay(value);
  const today = shopDay();
  const yesterday = shopDay(-1);
  return (
    <fieldset disabled={disabled} className="space-y-1.5 min-w-0 text-sm">
      <label className="block font-semibold" htmlFor={id}>
        {delivery
          ? uiT('Actual delivery date', 'वास्तविक डिलीवरी की तारीख')
          : uiT('Collection date', 'भुगतान की तारीख')}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          type="date"
          className="flex-1 min-w-[130px] max-w-full bg-th-elevated border border-th-border rounded-md h-11 px-2 text-th-text"
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required
          max={today}
          aria-invalid={!valid}
          aria-describedby={id + '-hint'}
        />
        <button
          type="button"
          className="px-3 h-11 bg-th-elevated text-th-text font-medium rounded-md hover:bg-th-hover"
          onClick={() => onChange(value === today ? yesterday : today)}
        >
          {value === today ? uiT('Yesterday', 'बीता कल') : uiT('Today', 'आज')}
        </button>
      </div>
      <p
        id={id + '-hint'}
        className={'text-xs ' + (valid ? 'text-th-secondary' : 'text-red-600 dark:text-red-300')}
        aria-live="polite"
      >
        {!valid
          ? uiT('Choose today or an earlier date.', 'आज या उससे पहले की तारीख चुनें।')
          : collecting
            ? uiT('Counts toward collection for ', 'इस दिन का संग्रह · ') + formatShopDate(value)
            : null}
      </p>
    </fieldset>
  );
}
