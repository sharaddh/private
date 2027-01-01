import type { ReactNode } from 'react';
import { ChevronRight, Phone } from 'lucide-react';
import { useTranslate } from '../context/TranslateContext';
import { visitCurrency } from '../utils/visit';
import './record-list.css';

export function RecordList({
  children,
  mode,
  busy,
}: {
  children: ReactNode;
  mode: 'orders' | 'delivery' | 'pickup' | 'customers';
  busy?: boolean;
}) {
  const { uiT } = useTranslate();
  const customers = mode === 'customers';
  return (
    <div className={'record-list records-' + mode} aria-busy={busy}>
      <div className="record-head text-xs font-semibold text-th-secondary" aria-hidden="true">
        <span>{uiT('Customer', 'ग्राहक')}</span>
        {!customers && (
          <span>
            {mode === 'orders' ? uiT('Items & Rx', 'सामान और पर्चा') : uiT('Items', 'सामान')}
          </span>
        )}
        {mode !== 'delivery' && mode !== 'pickup' && (
          <span>
            {customers ? uiT('Visits', 'विज़िट') : uiT('Status & delivery', 'स्थिति और डिलीवरी')}
          </span>
        )}
        {mode !== 'orders' && <span className="text-right">{uiT('Balance', 'बकाया')}</span>}
        <span className="text-right">{uiT('Actions', 'कार्रवाई')}</span>
      </div>
      {children}
    </div>
  );
}

export function RecordIdentity({
  name,
  mobile,
  code,
  onOpen,
  children,
}: {
  name?: string;
  mobile?: string;
  code?: string;
  onOpen: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="record-identity">
      <h2 className="text-base font-semibold leading-snug">
        <button type="button" className="record-open text-left hover:underline" onClick={onOpen}>
          {name || '—'}
          <ChevronRight className="inline ml-1 text-th-secondary" size={14} aria-hidden="true" />
        </button>
      </h2>
      {mobile && (
        <a
          className="inline-flex max-w-full gap-1.5 items-center text-sm tabular-nums text-th-secondary hover:text-th-text hover:underline"
          href={'tel:' + mobile.replace(/[^+0-9]/g, '')}
        >
          <Phone size={13} className="shrink-0" aria-hidden="true" />
          {mobile}
        </a>
      )}
      {code && <div className="text-xs text-th-secondary tabular-nums">{code}</div>}
      {children}
    </div>
  );
}

export function RecordBalance({
  due,
  total,
  billNumber,
  customer = false,
}: {
  due?: number;
  total?: number;
  billNumber?: string;
  customer?: boolean;
}) {
  const { uiT } = useTranslate();
  return (
    <div className="record-balance text-xs text-th-secondary tabular-nums">
      {due == null ? (
        <span>
          {customer
            ? uiT('No visits', 'कोई विज़िट नहीं')
            : uiT('No linked bill', 'बिल नहीं जुड़ा है')}
        </span>
      ) : (
        <strong
          className={
            'text-sm font-semibold ' +
            (due > 0 ? 'text-[rgb(var(--warning-text))]' : 'text-[rgb(var(--accent-text))]')
          }
        >
          {due > 0
            ? visitCurrency(due) + ' ' + uiT('due', 'बाकी')
            : customer
              ? uiT('Clear', 'चुकता')
              : uiT('Paid', 'भुगतान हुआ')}
        </strong>
      )}
      {total != null && (
        <span>
          {customer ? uiT('Spent', 'खर्च') : uiT('Total', 'कुल')} {visitCurrency(total)}
        </span>
      )}
      {billNumber && <span>{billNumber}</span>}
    </div>
  );
}
