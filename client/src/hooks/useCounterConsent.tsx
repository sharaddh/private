import { useState } from 'react';
import { useTranslate } from '../context/TranslateContext';

// Bind the choice to both the person and the number shown at the counter.
export function useCounterConsent(mobile?: string | null, customerId?: string) {
  const { uiT } = useTranslate();
  const phone = mobile?.trim() || '';
  const identity = JSON.stringify([customerId, phone]);
  const [choice, setChoice] = useState({ identity, checked: false });
  if (choice.identity !== identity) setChoice({ identity, checked: false });
  const checked = !!phone && choice.identity === identity && choice.checked;
  const field = phone ? (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg bg-th-hover px-4 py-3 text-sm text-th-text">
      <input
        type="checkbox"
        className="mt-0.5 h-5 w-5 shrink-0 accent-[#1ed760]"
        checked={checked}
        onChange={(event) => setChoice({ identity, checked: event.target.checked })}
      />
      <span>
        <span className="block font-semibold">
          {uiT(
            'Customer agreed to WhatsApp order and payment updates',
            'ग्राहक ने WhatsApp पर ऑर्डर और भुगतान की जानकारी लेने की अनुमति दी है'
          )}
          {' · '}
          {phone}
        </span>
        <span className="mt-1 block text-xs text-th-secondary">
          {uiT(
            'Optional. Check only after asking the customer. Leave unchecked to keep their current preferences.',
            'वैकल्पिक। ग्राहक से पूछकर ही चुनें। खाली छोड़ने पर मौजूदा अनुमति नहीं बदलेगी।'
          )}
        </span>
      </span>
    </label>
  ) : null;
  return { field, mobile: checked ? phone : undefined };
}
