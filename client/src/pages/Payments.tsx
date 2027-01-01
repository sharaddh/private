import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Banknote,
  Smartphone,
  CreditCard,
  Landmark,
  Shield,
  Receipt,
  RefreshCw,
  Search,
  X,
  ChevronLeft,
  ChevronRight,
  Wallet,
  ArrowUpDown,
} from 'lucide-react';
import ListError from '../components/ListError';
import { useScopedList } from '../hooks/useScopedList';
import DateRangePicker from '../components/DateRangePicker';
import { visitCurrency as currency } from '../utils/visit';
import { shopDay, formatShopDate } from '../utils/date';
import { useTranslate } from '../context/TranslateContext';
import { useAuth } from '../context/AuthContext';
import type { Payment } from '../types';
import { filterPayments, paymentRow, type PaymentSort } from '../utils/paymentList';
import { CANONICAL_PAYMENT_MODES } from '../constants/paymentModes';
import './bills.css';
import './payments.css';

const size = 20;
const icons: Record<string, typeof Wallet> = {
  Cash: Banknote,
  UPI: Smartphone,
  Card: CreditCard,
  'Bank Transfer': Landmark,
  Insurance: Shield,
};
export default function Payments() {
  const { currentBranchId } = useAuth();
  return <PaymentDirectory key={currentBranchId} />;
}
function PaymentDirectory() {
  const { uiT } = useTranslate();
  const today = shopDay();
  const [range, setRange] = useState({ startDate: today, endDate: today });
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState('');
  const [sort, setSort] = useState<PaymentSort>('newest');
  const [page, setPage] = useState(1);
  const { list, loading, failed, retry } = useScopedList<Payment>('/api/payments', range);
  const rows = useMemo(() => list.map(paymentRow), [list]);
  const { matches, total, totals } = useMemo(
    () => filterPayments(rows, query, mode, sort),
    [rows, query, mode, sort]
  );
  const modes = [...new Set([...CANONICAL_PAYMENT_MODES, ...totals.keys(), mode])].filter(
    (m) => m && (totals.has(m) || m === mode)
  );
  const singleMethod = !mode && modes.length === 1;
  const pages = Math.max(1, Math.ceil(matches.length / size));
  const current = Math.min(page, pages);
  const start = (current - 1) * size;
  const { startDate, endDate } = range;
  const dateLabel =
    startDate === endDate
      ? startDate === today
        ? uiT('Today', 'आज')
        : startDate === shopDay(-1)
          ? uiT('Yesterday', 'कल')
          : formatShopDate(startDate)
      : formatShopDate(startDate) + ' – ' + formatShopDate(endDate);
  const labels: Record<string, string> = {
    Cash: uiT('Cash', 'नकद'),
    Card: uiT('Card', 'कार्ड'),
    'Bank Transfer': uiT('Bank transfer', 'बैंक ट्रांसफ़र'),
    Insurance: uiT('Insurance', 'बीमा'),
  };
  function choose(value: string) {
    setMode(value);
    setPage(1);
  }
  function search(value: string) {
    setQuery(value);
    setPage(1);
  }
  const sorts = {
    newest: uiT('Newest first', 'नए पहले'),
    oldest: uiT('Oldest first', 'पुराने पहले'),
    highest: uiT('Highest amount', 'अधिक राशि'),
    lowest: uiT('Lowest amount', 'कम राशि'),
    customer: uiT('Customer A–Z', 'ग्राहक A–Z'),
    customerDesc: uiT('Customer Z–A', 'ग्राहक Z–A'),
    mode: uiT('Method A–Z', 'माध्यम A–Z'),
    modeDesc: uiT('Method Z–A', 'माध्यम Z–A'),
    notes: uiT('Notes A–Z', 'नोट्स A–Z'),
    notesDesc: uiT('Notes Z–A', 'नोट्स Z–A'),
  };
  return (
    <div className="bill-directory space-y-4 pb-6 pt-2 text-th-text">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-bold tracking-tight">{uiT('Payments', 'भुगतान')}</h1>
        <div className="bill-search bill-control">
          <Search size={17} className="shrink-0 text-th-secondary" />
          <input
            type="search"
            aria-label={uiT('Search payments', 'भुगतान खोजें')}
            placeholder={uiT('Name, phone, bill, amount or note', 'नाम, फोन, बिल, राशि या नोट')}
            className="min-w-0 flex-1 bg-transparent outline-none font-normal"
            maxLength={100}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {query && (
            <button aria-label={uiT('Clear search', 'खोज हटाएँ')} onClick={() => search('')}>
              <X size={17} />
            </button>
          )}
        </div>
        <DateRangePicker
          label={dateLabel}
          {...range}
          onChange={(startDate, endDate) => {
            setRange({ startDate, endDate });
            setPage(1);
          }}
        />
        <button
          className="bill-control"
          aria-label={uiT('Refresh payments', 'भुगतान रीफ़्रेश करें')}
          onClick={retry}
          disabled={loading}
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>
      {failed ? (
        <ListError retry={retry} />
      ) : loading ? (
        <div role="status" className="text-sm text-th-secondary">
          {uiT('Loading payments…', 'भुगतान लोड हो रहे हैं…')}
        </div>
      ) : (
        <>
          <div
            className="payment-methods"
            role="group"
            aria-label={uiT('Filter by payment method', 'भुगतान माध्यम चुनें')}
          >
            {(singleMethod ? [''] : ['', ...modes]).map((m) => {
              const Icon = icons[m] || Wallet;
              return (
                <button
                  key={m}
                  aria-pressed={mode === m}
                  onClick={() => choose(mode === m ? '' : m)}
                >
                  <span>
                    <Icon size={16} />
                    {m
                      ? labels[m] || m
                      : singleMethod
                        ? (labels[modes[0]] || modes[0]) +
                          ' · ' +
                          uiT('Total collected', 'कुल प्राप्त')
                        : uiT('Total collected', 'कुल प्राप्त')}
                  </span>
                  <strong>
                    {currency(
                      m
                        ? totals.get(m) || 0
                        : mode
                          ? [...totals.values()].reduce((s, v) => s + v, 0)
                          : total
                    )}
                  </strong>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="mr-auto text-sm tabular-nums" aria-live="polite">
              <span className="text-th-secondary">
                {matches.length} {uiT(matches.length === 1 ? 'payment' : 'payments', 'भुगतान')}
              </span>
            </div>
            {(mode || query) && (
              <button
                className="text-sm font-semibold text-th-secondary hover:text-th-text py-2"
                onClick={() => {
                  choose('');
                  search('');
                }}
              >
                {uiT('Clear filters', 'फ़िल्टर हटाएँ')}
              </button>
            )}
            <label className="bill-control">
              <ArrowUpDown size={15} />
              <select
                aria-label={uiT('Sort payments', 'भुगतान क्रम')}
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value as PaymentSort);
                  setPage(1);
                }}
                className="bg-th-surface text-th-text"
              >
                {Object.entries(sorts).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!matches.length ? (
            <p className="p-6 text-center text-sm text-th-secondary rounded-lg border border-th-border">
              {mode || query
                ? uiT('No matching payments', 'कोई मिलान नहीं')
                : uiT('No payments in this period', 'इस अवधि में कोई भुगतान नहीं')}
            </p>
          ) : (
            <div>
              {matches
                .slice(start, start + size)
                .map(({ payment: p, name, mobile, customerId, bill, mode: m, date }) => {
                  const Icon = icons[m] || Wallet;
                  return (
                    <article key={p._id} className="payment-row">
                      <div className="payment-person">
                        {customerId ? (
                          <Link
                            className="font-semibold hover:underline"
                            to={'/customers/' + encodeURIComponent(customerId)}
                          >
                            {name}
                          </Link>
                        ) : (
                          name
                        )}
                        {mobile && <p className="text-th-secondary text-[13px]">{mobile}</p>}
                      </div>
                      <div className="payment-reference">
                        {p.billId && (
                          <Link
                            className="inline-flex gap-1.5 items-center font-medium hover:underline"
                            to={'/bills?' + new URLSearchParams({ billId: p.billId, customerId })}
                          >
                            <Receipt size={15} className="text-th-secondary shrink-0" />
                            {bill || uiT('Open bill', 'बिल खोलें')}
                          </Link>
                        )}
                        <time
                          className="block text-th-secondary text-[13px]"
                          dateTime={p.paymentDate}
                        >
                          {date}
                        </time>
                      </div>
                      <span className="payment-mode">
                        <Icon size={16} className="shrink-0 text-th-secondary" />
                        {labels[m] || m}
                      </span>
                      <strong className="payment-amount text-base">{currency(p.amount)}</strong>
                      {p.notes?.trim() && (
                        <p className="payment-notes text-th-secondary text-[13px]">{p.notes}</p>
                      )}
                    </article>
                  );
                })}
            </div>
          )}
          {pages > 1 && (
            <div className="flex gap-3 items-center justify-center text-sm">
              <button
                className="bill-control"
                aria-label={uiT('Previous page', 'पिछला पृष्ठ')}
                disabled={current === 1}
                onClick={() => setPage(current - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              {current} / {pages}
              <button
                className="bill-control"
                aria-label={uiT('Next page', 'अगला पृष्ठ')}
                disabled={current === pages}
                onClick={() => setPage(current + 1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
