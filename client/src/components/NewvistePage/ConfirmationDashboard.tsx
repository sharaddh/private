import { CalendarDays, Eye, Package, Pencil, Truck } from 'lucide-react';
import type { EyeDraft } from '../../utils/nearVision';
import { visitCurrency as cash, type VisitPricing } from '../../utils/visit';
import type { CartLine } from '../../utils/visitCart';
import type { SplitRow } from '../../utils/splitAllocation';
import { visitLabel } from '../../utils/customerProfile';
import { formatDate, formatShopDate } from '../../utils/date';
import { useTranslate } from '../../context/TranslateContext';
import OrderPrescription from '../OrderPrescription';
import BillSummary from './BillSummary';
import BillProductName from './BillProductName';

type Target = 'service' | 'order' | 'billing' | 'delivery' | 'prescription';
interface Props {
  edit: (target: Target) => void;
  visitType: string;
  visitDate: string;
  visitDoctor: string;
  visitRemarks: string;
  usePrescription: boolean;
  prescription: {
    pd: string;
    pdRight?: string;
    pdLeft?: string;
    problems: string;
    notes: string;
    rightEye: EyeDraft;
    leftEye: EyeDraft;
  };
  hasOrder: boolean;
  billItems: CartLine[];
  pricing: VisitPricing;
  splits: SplitRow[];
  deliveryAddress: string;
  deliveryDate: string;
}

const card =
  'min-w-0 rounded-lg border border-th-border bg-th-surface text-th-text text-sm [overflow-wrap:anywhere]';
const header = 'flex items-center gap-2 px-3 sm:px-4 min-h-12';
const heading = 'font-bold text-base';
const icon = 'shrink-0 text-th-accent';

function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="ml-auto -mr-1 flex items-center gap-1.5 px-2 min-h-10 shrink-0 rounded-md hover:bg-th-hover text-xs font-semibold text-th-secondary hover:text-th-text"
      onClick={onClick}
    >
      <Pencil aria-hidden size={14} />
      {label}
    </button>
  );
}

function ReviewItems({
  billItems,
  pricing,
  hasOrder,
  deliveryAddress,
  deliveryDate,
  edit,
}: Pick<
  Props,
  'billItems' | 'pricing' | 'hasOrder' | 'deliveryAddress' | 'deliveryDate' | 'edit'
>) {
  const { uiT } = useTranslate();
  const title = hasOrder ? uiT('Order items', 'ऑर्डर आइटम') : uiT('Bill items', 'बिल आइटम');
  return (
    <section className={card} aria-label={title}>
      <header className={header}>
        <Package size={18} className={icon} aria-hidden />
        <h2 className={heading}>{title}</h2>
        <span className="text-th-secondary">{billItems.length}</span>
        <EditButton
          label={hasOrder ? uiT('Edit order', 'ऑर्डर बदलें') : uiT('Edit items', 'आइटम बदलें')}
          onClick={() => edit(hasOrder ? 'order' : 'billing')}
        />
      </header>
      <table aria-label={title} className="w-full table-fixed text-left text-sm tabular-nums">
        <thead className="bg-th-elevated text-xs text-th-secondary">
          <tr className="border-y border-th-border [&_th]:py-2 [&_th]:font-semibold">
            <th scope="col" className="pl-3 sm:pl-4">
              {uiT('Item', 'आइटम')}
            </th>
            <th scope="col" className="hidden xl:table-cell text-right w-28">
              {uiT('Qty × price', 'मात्रा × मूल्य')}
            </th>
            <th scope="col" className="hidden xl:table-cell text-right w-28">
              {uiT('Discount', 'छूट')}
            </th>
            <th scope="col" className="w-[104px] xl:w-32 pr-3 sm:pr-4 text-right">
              {uiT('Net amount', 'शुद्ध राशि')}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-th-border">
          {billItems.map((item, i) => {
            const { discount, total } = pricing.rows[i];
            const rate =
              item.offer?.mode === 'percent' ? item.offer.value + '%' : uiT('Flat', 'निश्चित');
            const units = item.qty + ' × ' + cash(item.price);
            return (
              <tr key={item.source + '-' + item.index} className="align-top [&_td]:py-2.5">
                <th scope="row" className="text-left font-normal py-2.5 pl-3 sm:pl-4 pr-1">
                  <BillProductName item={item} />
                  <span className="block xl:hidden mt-1 text-xs text-th-secondary">{units}</span>
                </th>
                <td className="hidden xl:table-cell text-right">{units}</td>
                <td className="hidden xl:table-cell text-right">
                  {discount > 0 ? (
                    <>
                      <span>−{cash(discount)}</span>
                      <span className="block mt-0.5 text-xs text-th-secondary">{rate}</span>
                    </>
                  ) : (
                    <span className="text-th-secondary">—</span>
                  )}
                </td>
                <td className="pr-3 sm:pr-4 text-right">
                  <strong>{cash(total)}</strong>
                  {discount > 0 && (
                    <span className="block xl:hidden mt-1 text-xs text-th-accent">
                      −{cash(discount)} ({rate})
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {pricing.lines > 0 && (
        <div className="flex justify-between items-baseline gap-2 border-t border-th-border py-2.5 px-3 sm:px-4">
          <span className="text-th-secondary">
            {uiT('After item discounts', 'आइटम छूट के बाद')}
          </span>
          <strong className="tabular-nums">{cash(pricing.afterItems)}</strong>
        </div>
      )}
      {hasOrder && (
        <div className={header + ' border-t border-th-border py-1'}>
          <Truck size={17} className="shrink-0 text-th-secondary" aria-hidden />
          <div className="min-w-0 py-1">
            <p>
              <span className="font-medium">{uiT('Delivery', 'डिलीवरी')}</span>
              <span className="text-th-secondary">
                {' '}
                · {deliveryDate ? formatDate(deliveryDate) : uiT('No date set', 'तारीख तय नहीं')}
              </span>
            </p>
            {deliveryAddress && (
              <p className="mt-1 text-th-secondary whitespace-pre-line">{deliveryAddress}</p>
            )}
          </div>
          <EditButton
            label={
              deliveryDate || deliveryAddress
                ? uiT('Edit delivery', 'डिलीवरी बदलें')
                : uiT('Set delivery', 'डिलीवरी तय करें')
            }
            onClick={() => edit('delivery')}
          />
        </div>
      )}
    </section>
  );
}

export default function ConfirmationDashboard(props: Props) {
  const {
    visitType,
    visitDate,
    visitDoctor,
    visitRemarks,
    usePrescription,
    prescription: rx,
    billItems,
    pricing,
    splits,
    edit,
  } = props;
  const { uiT } = useTranslate();
  const direct = visitType === 'direct_sell';
  const billed = billItems.length > 0;
  const purpose =
    !billed && usePrescription
      ? uiT('Prescription only', 'केवल पर्चा')
      : visitLabel(visitType, uiT);
  return (
    <div
      className={
        'grid items-start gap-3 ' +
        (billed ? 'md:grid-cols-[minmax(0,1fr)_minmax(18rem,34%)]' : '') +
        (billed && usePrescription ? ' md:grid-rows-[auto_1fr]' : '')
      }
    >
      <div className="min-w-0 space-y-3">
        <section className={card}>
          <div className={header}>
            <CalendarDays size={17} className={icon} aria-hidden />
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2">
              <h2 className="font-semibold">{purpose}</h2>
              <span className="text-th-secondary">{formatShopDate(visitDate)}</span>
              {visitDoctor && <span>{visitDoctor}</span>}
            </div>
            {!direct && (
              <EditButton
                label={uiT('Edit visit', 'विज़िट बदलें')}
                onClick={() => edit('service')}
              />
            )}
          </div>
          {visitRemarks && (
            <p className="whitespace-pre-line text-th-secondary px-3 sm:px-4 pb-3">
              {visitRemarks}
            </p>
          )}
        </section>
        {billed && <ReviewItems {...props} />}
      </div>
      {billed && (
        <div
          className={
            'min-w-0 md:row-start-1 md:col-start-2 ' + (usePrescription ? 'md:row-span-2' : '')
          }
        >
          {splits.some((row) => row.amount > 0) && visitDate && (
            <p className="text-sm text-th-secondary mb-2">
              {uiT('Collection date', 'संग्रह की तारीख')} ·{' '}
              <strong className="text-th-text">{formatShopDate(visitDate)}</strong>
            </p>
          )}
          <BillSummary
            items={billItems}
            pricing={pricing}
            payments={splits}
            edit={() => edit('billing')}
          />
        </div>
      )}
      {usePrescription && (
        <section className={card} aria-label={uiT('Prescription', 'पर्चा')}>
          <header className={header}>
            <Eye size={18} className={icon} aria-hidden />
            <h2 className={heading}>{uiT('Prescription', 'पर्चा')}</h2>
            <EditButton
              label={uiT('Edit prescription', 'पर्चा बदलें')}
              onClick={() => edit('prescription')}
            />
          </header>
          <div className="px-3 sm:px-4 pb-3 space-y-2.5">
            <OrderPrescription rx={rx} embedded />
            {rx.pd && (
              <div className="flex items-baseline flex-wrap gap-x-4 gap-y-1 tabular-nums">
                <span className="font-semibold">PD {rx.pd} mm</span>
                {rx.pdRight && rx.pdLeft && (
                  <span className="text-th-secondary">
                    OD {rx.pdRight} mm · OS {rx.pdLeft} mm
                  </span>
                )}
              </div>
            )}
            {(rx.problems || rx.notes) && (
              <dl className="grid gap-2 sm:grid-cols-2 border-t border-th-border pt-2 whitespace-pre-line">
                {rx.problems && (
                  <div>
                    <dt className="text-xs text-th-secondary mb-0.5">
                      {uiT('Problems', 'समस्याएँ')}
                    </dt>
                    <dd>{rx.problems}</dd>
                  </div>
                )}
                {rx.notes && (
                  <div>
                    <dt className="text-xs text-th-secondary mb-0.5">
                      {uiT('Additional notes', 'अतिरिक्त नोट्स')}
                    </dt>
                    <dd>{rx.notes}</dd>
                  </div>
                )}
              </dl>
            )}
          </div>
        </section>
      )}
      {!billed && (
        <p className="text-sm text-th-secondary">
          {uiT(
            'This visit will be saved without an order or bill.',
            'यह विज़िट बिना ऑर्डर और बिल के सहेजी जाएगी।'
          )}
        </p>
      )}
    </div>
  );
}
