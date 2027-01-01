import ProductLines from './ProductLines';
import type { ReactNode } from 'react';
import { Package } from 'lucide-react';
import { useTranslate } from '../context/TranslateContext';
import type { Order, OrderStatus } from '../types';
import { shopDay, formatDate, formatShopDate } from '../utils/date';
import {
  icons,
  colors,
  reference,
  stageLabels,
  STATUS_STEPS,
  orderContact,
  type OrderSummary,
} from '../utils/orderStages';
import OrderPrescription from './OrderPrescription';
import { RecordIdentity, RecordBalance } from './RecordList';

function OrderProgress({ order, labels }: { order: Order; labels: Record<OrderStatus, string> }) {
  const { uiT } = useTranslate();
  const stage = STATUS_STEPS.indexOf(order.status);
  if (stage < 0) return null;
  const fwd = order.forwardedCount || 0;
  const qty = order.quantity || 1;
  const next = STATUS_STEPS[stage + 1];
  return (
    <>
      <ol
        className="flex items-center w-full max-w-[164px]"
        aria-label={uiT('Order progress', 'ऑर्डर की प्रगति')}
      >
        {STATUS_STEPS.map((step, i) => {
          const Icon = icons[step];
          const progress = i <= stage ? 100 : i === stage + 1 ? (100 * fwd) / qty : 0;
          return (
            <li
              key={step}
              aria-current={stage === i ? 'step' : undefined}
              className={'flex items-center ' + (i ? 'flex-1' : '')}
            >
              {i > 0 && (
                <span className="h-0.5 mx-0.5 flex-1 bg-th-border">
                  <span
                    className="block h-full bg-[rgb(var(--accent-text))]"
                    style={{ width: progress + '%' }}
                  />
                </span>
              )}
              <span
                title={labels[step]}
                className={
                  i <= stage ? 'text-[rgb(var(--accent-text))]' : 'text-th-secondary opacity-60'
                }
              >
                <Icon size={18} aria-hidden="true" />
                <span className="sr-only">{labels[step]}</span>
              </span>
            </li>
          );
        })}
      </ol>
      {fwd > 0 && next && (
        <span className="sr-only">
          {fwd} / {qty} → {labels[next]}
        </span>
      )}
    </>
  );
}

export default function OrderRecord({
  order: o,
  onOpen,
  showProgress = false,
  delivery = false,
  fallback,
  children,
}: {
  order: OrderSummary;
  onOpen: () => void;
  showProgress?: boolean;
  delivery?: boolean;
  fallback?: { name: string; mobile?: string } | null;
  children: ReactNode;
}) {
  const { uiT } = useTranslate();
  const labels = stageLabels(uiT);
  const StatusIcon = icons[o.status] || Package;
  const { name, mobile } = orderContact(o);

  const delivered = o.status === 'Delivered';
  const date = delivered
    ? o.actualDeliveryDate
    : o.status === 'Cancelled'
      ? undefined
      : o.deliveryDate;
  const day = date && shopDay(0, new Date(date));
  const today = shopDay();
  const prominent = delivery || showProgress;
  const late = !delivered && day && day < today;
  const dateLine = date && (
    <time
      dateTime={date}
      className={
        'text-[13px] leading-snug ' +
        (late || (prominent && !delivered)
          ? 'font-semibold text-red-700 dark:text-red-300'
          : 'text-th-secondary')
      }
    >
      {delivered
        ? formatShopDate(date)
        : day === today
          ? uiT('Due today', 'आज डिलीवरी')
          : (late ? uiT('Overdue', 'देरी') : uiT('Due', 'डिलीवरी')) + ' ' + formatShopDate(date)}
    </time>
  );
  return (
    <article className="record-row" aria-label={reference(o)}>
      <RecordIdentity
        name={name || fallback?.name}
        mobile={mobile || fallback?.mobile}
        code={prominent ? undefined : reference(o)}
        onOpen={onOpen}
      >
        {showProgress && o.createdAt && (
          <span className="text-xs text-th-secondary">
            {uiT('Placed', 'दर्ज')} {formatDate(o.createdAt)}
          </span>
        )}
        {delivery && dateLine}
      </RecordIdentity>
      <div className="record-items space-y-1.5 leading-snug">
        <ProductLines
          order={o}
          quantity={
            showProgress || (delivery && (o.quantity || 1) === 1) ? undefined : o.quantity || 1
          }
          fallback={uiT('Order items', 'ऑर्डर आइटम')}
        />
        {showProgress && o.prescription && <OrderPrescription rx={o.prescription} compact />}
      </div>
      {!delivery && (
        <div className="record-state">
          <span
            className={
              'inline-flex gap-1.5 items-center rounded-md font-semibold ' +
              (prominent ? 'text-[15px] px-2.5 py-1.5 ' : 'text-[13px] px-2 py-1 ') +
              colors[o.status]
            }
          >
            <StatusIcon size={prominent ? 19 : 15} aria-hidden="true" />
            {labels[o.status] || o.status}
          </span>
          {showProgress && <OrderProgress order={o} labels={labels} />}
          {dateLine}
        </div>
      )}
      {!showProgress && (
        <RecordBalance
          due={o.billInfo?.pendingAmount}
          total={o.billInfo?.totalAmount}
          billNumber={delivery ? undefined : o.billInfo?.billNumber}
        />
      )}
      <div className="record-actions">{children}</div>
    </article>
  );
}
