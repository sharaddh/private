import { Banknote, Pencil } from 'lucide-react';
import { useTranslate } from '../../context/TranslateContext';
import { money, visitCurrency as cash, type VisitPricing } from '../../utils/visit';
import type { CartLine } from '../../utils/visitCart';
import { nonZeroRows, splitTotal, type SplitRow } from '../../utils/splitAllocation';
import BillProductName from './BillProductName';

interface Props {
  items: CartLine[];
  pricing: VisitPricing;
  payments: SplitRow[];
  edit?: () => void;
}

export default function BillSummary({ items, pricing, payments, edit }: Props) {
  const { uiT } = useTranslate();
  const paid = nonZeroRows(payments);
  const balance = money(pricing.total - splitTotal(paid));
  const heading = uiT('Summary', 'सारांश');
  const overallPercent = pricing.overall.mode === 'percent';
  const row = 'flex items-baseline justify-between gap-3';
  const muted = 'text-th-secondary';
  return (
    <section
      aria-label={heading}
      className="min-w-0 rounded-lg border border-th-border bg-th-surface text-th-text text-sm tabular-nums p-3 sm:p-4"
    >
      <div className="flex items-center gap-2 mb-3">
        <Banknote size={19} className="text-th-accent" aria-hidden />
        <h2 className="text-base font-bold">{heading}</h2>
        {edit && (
          <button
            type="button"
            className="ml-auto -my-2 -mr-1 inline-flex items-center gap-1.5 rounded-md px-2 min-h-10 text-xs font-semibold text-th-secondary hover:bg-th-hover hover:text-th-text"
            onClick={edit}
          >
            <Pencil size={14} aria-hidden />
            {uiT('Edit billing', 'बिलिंग बदलें')}
          </button>
        )}
      </div>
      {pricing.invalid ? (
        <p role="status" className={muted}>
          {uiT(
            'Check the item details and discounts to see the total.',
            'योग देखने के लिए आइटम और छूट जाँचें।'
          )}
        </p>
      ) : (
        <>
          <dl className="space-y-2">
            <div className={row}>
              <dt className={muted}>{uiT('Subtotal', 'उप-योग')}</dt>
              <dd className="font-medium">{cash(pricing.subtotal)}</dd>
            </div>
            {pricing.lines > 0 && (
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3">
                <dt className={muted}>{uiT('Item discounts', 'आइटम छूट')}</dt>
                <dd className="contents">
                  <span className="font-medium">{cash(pricing.lines)}</span>
                  <ul className="col-span-full mt-1.5 space-y-1.5 pl-3 border-l-2 border-th-border text-xs text-th-secondary">
                    {items.map((item, i) => {
                      const { discount } = pricing.rows[i];
                      if (!discount) return null;
                      return (
                        <li key={i} className={row}>
                          <span className="min-w-0">
                            <BillProductName item={item} compact />
                            <span className="whitespace-nowrap">
                              {' '}
                              ·{' '}
                              {item.offer?.mode === 'percent'
                                ? item.offer.value + '%'
                                : uiT('Flat', 'निश्चित')}
                            </span>
                          </span>
                          <span className="shrink-0">{cash(discount)}</span>
                        </li>
                      );
                    })}
                  </ul>
                </dd>
              </div>
            )}
            {pricing.scheme > 0 && (
              <div className={row}>
                <dt className={muted}>{uiT('Ayushman', 'आयुष्मान')}</dt>
                <dd className="font-medium">{cash(pricing.scheme)}</dd>
              </div>
            )}
            {pricing.visit > 0 && (
              <div className={row}>
                <dt className={muted}>
                  {uiT('Overall discount', 'पूरे बिल पर छूट')}
                  {overallPercent ? (
                    <span className="mt-0.5 block text-xs">
                      {uiT(
                        pricing.overall.value + '% of ' + cash(pricing.base),
                        cash(pricing.base) + ' का ' + pricing.overall.value + '%'
                      )}
                    </span>
                  ) : (
                    <span className="text-xs"> · {uiT('Flat', 'निश्चित')}</span>
                  )}
                </dt>
                <dd className="font-medium">{cash(pricing.visit)}</dd>
              </div>
            )}
            <div
              className={
                row +
                ' border-t border-th-border pt-2.5 font-semibold ' +
                (pricing.discount > 0 ? 'text-th-accent' : 'text-th-secondary')
              }
            >
              <dt>{uiT('Total discount', 'कुल छूट')}</dt>
              <dd>
                {pricing.discount > 0 ? '−' : ''}
                {cash(pricing.discount)}
              </dd>
            </div>
            <div className={row + ' font-bold'}>
              <dt>{uiT('Final total', 'अंतिम कुल')}</dt>
              <dd className="text-xl">{cash(pricing.total)}</dd>
            </div>
            {paid.length === 0 ? (
              <div className={row + ' ' + muted}>
                <dt>{uiT('Paid', 'भुगतान')}</dt>
                <dd>{cash(0)}</dd>
              </div>
            ) : (
              paid.map((payment, i) => (
                <div key={i} className={row}>
                  <dt className={muted}>
                    {uiT('Paid', 'भुगतान')} · {payment.mode}
                  </dt>
                  <dd className="font-medium">−{cash(payment.amount)}</dd>
                </div>
              ))
            )}
          </dl>
          <div
            className={
              row +
              ' flex-wrap mt-3 rounded-md px-3 py-2.5 font-semibold ' +
              (balance < 0
                ? 'bg-red-500/10 text-red-700 dark:text-red-400'
                : balance === 0
                  ? 'bg-th-accent/10 text-th-accent'
                  : 'bg-th-elevated')
            }
          >
            <span>
              {balance < 0
                ? uiT('Overpaid', 'अधिक भुगतान')
                : balance === 0
                  ? pricing.total === 0
                    ? uiT('Nothing due', 'कोई बकाया नहीं')
                    : uiT('Fully paid', 'पूरा भुगतान')
                  : uiT('Balance due', 'शेष देय')}
            </span>
            <strong className="text-lg">{cash(Math.abs(balance))}</strong>
          </div>
        </>
      )}
    </section>
  );
}
