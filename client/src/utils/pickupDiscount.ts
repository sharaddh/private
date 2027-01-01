import { money, reduction, type Offer } from './visit';

export type DiscountDraft = { mode: Offer['mode']; text: string };
export const emptyDiscount: DiscountDraft = { mode: 'amount', text: '' };

export function previewDiscount(base: number, draft: DiscountDraft) {
  const value = Number(draft.text);
  const offer = { mode: draft.mode, value };
  const limit = draft.mode === 'percent' ? 100 : money(base);
  const amount = reduction(base, offer);
  const error = !draft.text
    ? null
    : !/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(draft.text)
      ? 'format'
      : value > limit
        ? 'limit'
        : amount <= 0
          ? 'small'
          : null;
  const saved = error ? 0 : amount;
  return { offer, error, saved, total: money(base - saved) };
}
