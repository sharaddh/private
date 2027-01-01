import BalanceReminder from '../components/BalanceReminder';
import DiscountSummary from '../components/DiscountSummary';
import SendDocument from '../components/SendDocument';
import { Link, useSearchParams } from 'react-router-dom';
import ListError from '../components/ListError';
import './bills.css';
import { printText } from '../utils/printText';
import { useState, useEffect } from 'react';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { useTranslate } from '../context/TranslateContext';
import {
  Printer,
  FileText as PdfIcon,
  Trash2,
  Search,
  X,
  RefreshCw,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { downloadBillPdf, generateThermalReceipt } from '../utils/pdf';
import DateRangePicker from '../components/DateRangePicker';
import { displayBillItem, visitCurrency } from '../utils/visit';
import { shopDay, formatShopDate } from '../utils/date';
import { billService, settingsService } from '../services';
import type { Bill, ShopSettings } from '../types';

type ResolvedCustomer = { name?: string; mobile?: string; address?: string } | null;

export default function Bills() {
  const { currentBranchId } = useAuth();
  const [params, setParams] = useSearchParams();
  const billId = params.get('billId') || undefined;
  const customerId = billId ? params.get('customerId') || undefined : undefined;
  return (
    <BillDirectory
      key={JSON.stringify([currentBranchId, billId, customerId])}
      billId={billId}
      customerId={customerId}
      clearSelection={() => setParams({}, { replace: true })}
    />
  );
}
function BillDirectory({
  billId,
  customerId,
  clearSelection,
}: {
  billId?: string;
  customerId?: string;
  clearSelection: () => void;
}) {
  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const [term, setTerm] = useState('');
  const [search, setSearch] = useState('');
  const [params] = useSearchParams();
  const dueOnly = !billId && ['due', 'delivered-due'].includes(params.get('payment') || '');
  const [payment, setPayment] = useState(dueOnly ? params.get('payment')! : 'all');
  const [sort, setSort] = useState(payment === 'delivered-due' ? 'due' : 'newest');
  const [range, setRange] = useState<[string, string] | null | undefined>(
    dueOnly ? null : undefined
  );
  const today = shopDay();
  const selected = range === undefined ? (search ? null : [today, today]) : range;
  const startDate = selected?.[0],
    endDate = selected?.[1];
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [list, setList] = useState<Bill[]>([]);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const refresh = () => setAttempt((n) => n + 1);
  const toast = useToast();

  const { uiT } = useTranslate();
  const filters = [
    ['all', uiT('All', 'सभी')],
    ['due', uiT('Balance due', 'बकाया')],
    ['delivered-due', uiT('Delivered, still due', 'डिलीवरी के बाद बकाया')],
    ['paid', uiT('Paid', 'भुगतान हुआ')],
    ['cancelled', uiT('Cancelled', 'रद्द')],
  ];
  const sorts = [
    ['newest', uiT('Newest first', 'नवीनतम पहले')],
    ['oldest', uiT('Oldest first', 'पुराने पहले')],
    ['due', uiT('Highest due', 'सबसे अधिक बकाया')],
    ['total', uiT('Highest total', 'सबसे अधिक कुल')],
    ['subtotal', uiT('Highest subtotal', 'सबसे अधिक उप-कुल')],
    ['name', uiT('Customer A–Z', 'ग्राहक A–Z')],
    ['number', uiT('Bill number', 'बिल नंबर')],
  ];
  function reset() {
    setTerm('');
    setSearch('');
    setPayment('all');
    setSort('newest');
    setRange(undefined);
    setPage(1);
  }
  useEffect(() => {
    const timer = setTimeout(
      () => {
        setSearch(term.trim());
        setPage(1);
      },
      term ? 250 : 0
    );
    return () => clearTimeout(timer);
  }, [term]);
  useEffect(() => {
    let active = true;
    setBusy(true);
    setFailed(false);
    billService
      .listFiltered(
        billId
          ? { billId, customerId, page: 1, limit: 1 }
          : { page, limit: 25, search, payment, sort, startDate, endDate }
      )
      .then((res) => {
        if (!active) return;
        if (!res.success || !res.data || !Array.isArray(res.data.data)) throw new Error();
        const result = res.data;
        const count = Math.max(1, result.pages || 1);
        if (page > count) {
          setPage(count);
          return;
        }
        setList(billId ? result.data.filter((row) => row._id === billId) : result.data);
        setTotal(result.total);
        setPages(count);
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [billId, customerId, page, search, payment, sort, startDate, endDate, attempt]);
  useEffect(() => {
    settingsService
      .get()
      .then((d) => {
        if (d.success) setSettings(d.data || null);
      })
      .catch(() => toast.error(uiT('Could not load receipt settings', 'रसीद सेटिंग लोड नहीं हुई')));
  }, []);
  function handleThermalPrint(bill: Bill) {
    const customer = resolveCustomer(bill) || {};
    const receipt = generateThermalReceipt(bill, customer, settings || {});
    const w = window.open('', '_blank');
    if (!w) {
      toast.error(
        uiT('Allow pop-ups to print the receipt.', 'प्रिंट करने के लिए पॉप-अप की अनुमति दें।')
      );
      return;
    }
    w.document.write(`<!DOCTYPE html>
<html><head><title>Thermal Receipt - ${printText(bill.billNumber)}</title>
<style>
  @page { size: 80mm auto; margin: 0; }
  body { font-family: 'Courier New', monospace; font-size: 16px; line-height: 1.3;
         margin: 0; padding: 4mm; width: 72mm; color: #000; background: #fff;
         white-space: pre-wrap; }
  @media print { body { margin: 0; padding: 2mm; } }
</style></head><body>${printText(receipt).replace(/\n/g, '<br>')}
</body></html>`);
    w.onload = () => w.print();
    w.document.close();
  }

  function handleDownloadPdf(bill: Bill) {
    const customer = resolveCustomer(bill) || {};
    downloadBillPdf(bill, customer, settings || {});
  }

  async function handleDelete(bill: Bill) {
    if (
      !confirm(
        uiT('Delete this bill permanently?', 'यह बिल हमेशा के लिए हटाएँ?') + ' ' + bill.billNumber
      )
    )
      return;
    try {
      const res = await billService.remove(bill._id);
      if (!res.success) {
        toast.error(res.message || uiT('Could not delete bill', 'बिल हटाया नहीं गया'));
        return;
      }
      toast.success(uiT('Bill deleted', 'बिल हटाया गया'));
      refresh();
    } catch {
      toast.error(uiT('Could not delete bill', 'बिल हटाया नहीं गया'));
    }
  }
  const loading = busy || search !== term.trim();
  const dateLabel = !selected
    ? uiT('All dates', 'सभी तारीख')
    : startDate === today && endDate === today
      ? uiT('Today', 'आज')
      : startDate === endDate
        ? startDate
        : startDate + ' – ' + endDate;
  return (
    <div className="bill-directory space-y-4 pb-6 pt-2 text-th-text">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold tracking-tight mr-auto">
          {uiT('Bills', 'बिल')}{' '}
          {!billId && !loading && !failed && (
            <span className="text-base text-th-secondary font-medium">{total}</span>
          )}
        </h1>
        {billId ? (
          <button className="bill-control" onClick={clearSelection}>
            <ChevronLeft size={16} />
            {uiT('Browse bills', 'सभी बिल')}
          </button>
        ) : (
          <>
            <div className="bill-search bill-control">
              <Search size={18} className="text-th-secondary shrink-0" />
              <input
                type="search"
                aria-label={uiT('Search bills', 'बिल खोजें')}
                placeholder={uiT('Bill number, customer name or phone', 'बिल नंबर, नाम या फ़ोन')}
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                maxLength={100}
                className="min-w-0 flex-1 bg-transparent outline-none font-normal"
              />
              {term && (
                <button aria-label={uiT('Clear search', 'खोज हटाएं')} onClick={() => setTerm('')}>
                  <X size={17} />
                </button>
              )}
            </div>
            <DateRangePicker
              label={dateLabel || ''}
              startDate={startDate || ''}
              endDate={endDate || ''}
              onChange={(s, e) => {
                setRange([s, e]);
                setPage(1);
              }}
              onAll={() => {
                setRange(null);
                setPage(1);
              }}
            />
          </>
        )}
        <button
          className="bill-control"
          onClick={refresh}
          aria-label={uiT('Refresh bills', 'बिल रीफ़्रेश करें')}
        >
          <RefreshCw size={16} className={busy ? 'animate-spin' : ''} />
        </button>
      </div>
      {!billId && (
        <div className="flex flex-wrap items-center gap-2">
          {filters.map(([value, label]) => (
            <button
              key={value}
              className="bill-control"
              aria-pressed={payment === value}
              onClick={() => {
                if (value === 'delivered-due' && range === undefined) setRange(null);
                setPayment(value);
                setPage(1);
              }}
            >
              {label}
            </button>
          ))}
          <select
            className="bill-control sm:ml-auto"
            value={sort}
            aria-label={uiT('Sort bills', 'बिल क्रम')}
            onChange={(e) => {
              setSort(e.target.value);
              setPage(1);
            }}
          >
            {sorts.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          {(term || range !== undefined || sort !== 'newest' || payment !== 'all') && (
            <button className="px-2 text-sm font-semibold text-th-accent" onClick={reset}>
              {uiT('Reset', 'रीसेट')}
            </button>
          )}
        </div>
      )}
      <div aria-busy={loading} className="bill-cards">
        {failed ? (
          <ListError retry={refresh} />
        ) : loading ? (
          <p className="py-10 text-center text-th-secondary" role="status">
            {uiT('Finding bills…', 'बिल खोज रहे हैं…')}
          </p>
        ) : !list.length ? (
          <div className="bill-card p-8 text-center">
            <strong>
              {billId
                ? uiT('Bill unavailable', 'बिल उपलब्ध नहीं है')
                : uiT('No matching bills', 'कोई बिल नहीं मिला')}
            </strong>
            {!billId && (
              <button
                className="block mx-auto mt-3 text-sm text-th-accent font-semibold"
                onClick={() => {
                  reset();
                  setRange(null);
                }}
              >
                {uiT('Show all bills', 'सभी बिल देखें')}
              </button>
            )}
          </div>
        ) : (
          list.map((row) => (
            <BillCard
              key={row._id}
              row={row}
              deliveredDue={payment === 'delivered-due'}
              onDownload={handleDownloadPdf}
              onPrint={handleThermalPrint}
              onDelete={handleDelete}
            />
          ))
        )}
      </div>
      {!billId && !failed && pages > 1 && (
        <div className="flex justify-center items-center gap-4">
          <button
            className="bill-control"
            aria-label={uiT('Previous page', 'पिछला पृष्ठ')}
            disabled={loading || page <= 1}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft size={18} />
          </button>
          <span className="text-sm">
            {page} / {pages}
          </span>
          <button
            className="bill-control"
            aria-label={uiT('Next page', 'अगला पृष्ठ')}
            disabled={loading || page >= pages}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      )}
    </div>
  );
}

function resolveCustomer(bill: Bill): ResolvedCustomer {
  return (
    bill.customer ||
    (typeof bill.customerId === 'object' && bill.customerId ? bill.customerId : null)
  );
}

function BillCard({
  row,
  deliveredDue,
  onDownload,
  onPrint,
  onDelete,
}: {
  row: Bill;
  deliveredDue: boolean;
  onDownload: (bill: Bill) => void;
  onPrint: (bill: Bill) => void;
  onDelete: (bill: Bill) => void;
}) {
  const { uiT } = useTranslate();
  const { isStaff } = useAuth();

  const customer = resolveCustomer(row);
  const cid = typeof row.customerId === 'string' ? row.customerId : row.customerId?._id;
  const cancelled = row.status === 'Cancelled';
  const due = !cancelled && row.pendingAmount > 0;
  const paid = Math.max(0, row.totalAmount - row.pendingAmount);
  return (
    <article className="bill-card" aria-label={row.billNumber}>
      <div className="bill-summary">
        <div className="bill-customer">
          {cid ? (
            <Link
              className="font-semibold hover:underline inline-flex items-center gap-1"
              to={'/customers/' + encodeURIComponent(cid)}
            >
              {customer?.name || uiT('View customer', 'ग्राहक देखें')}
              <ChevronRight size={14} />
            </Link>
          ) : (
            <strong>{customer?.name || '—'}</strong>
          )}
          {customer?.mobile && (
            <a
              href={'tel:' + customer.mobile.replace(/[^+0-9]/g, '')}
              className="block text-sm text-th-secondary hover:underline"
            >
              {customer.mobile}
            </a>
          )}
        </div>
        <div className="bill-number">
          <strong className="text-sm">{row.billNumber}</strong>
          <time dateTime={row.createdAt} className="block text-[13px] text-th-secondary">
            {formatShopDate(row.createdAt)}
          </time>
        </div>
        <div className="bill-money">
          <div>
            <strong className="text-base">{visitCurrency(row.totalAmount)}</strong>
            {due && (
              <span className="block text-[13px] text-th-secondary">
                {uiT('Paid', 'भुगतान')} {visitCurrency(paid)}
              </span>
            )}
          </div>
          {due ? (
            <Link className="bill-due" to={'/collect?billId=' + encodeURIComponent(row._id)}>
              {visitCurrency(row.pendingAmount)} {uiT('due', 'बकाया')}
              <ChevronRight size={15} />
            </Link>
          ) : (
            <span
              className={
                cancelled ? 'text-th-secondary font-semibold' : 'text-th-accent font-semibold'
              }
            >
              {cancelled ? uiT('Cancelled', 'रद्द') : uiT('Paid', 'भुगतान हुआ')}
            </span>
          )}
        </div>
        <div className="bill-actions">
          {deliveredDue && due && !isStaff && (
            <BalanceReminder id={row._id} number={row.billNumber} />
          )}
          <div className="inline-flex items-center gap-1">
            {!cancelled && <SendDocument kind="bill" id={row._id} />}
            <button
              className="bill-icon"
              title={uiT('Download PDF', 'PDF डाउनलोड करें')}
              aria-label="Download PDF"
              onClick={() => onDownload(row)}
            >
              <PdfIcon size={18} />
            </button>
          </div>
          <button
            className="bill-icon"
            title={uiT('Thermal receipt', 'थर्मल रसीद')}
            aria-label="Thermal print"
            onClick={() => onPrint(row)}
          >
            <Printer size={18} />
          </button>
          {!isStaff && (
            <button
              className="bill-icon hover:text-red-600"
              title={uiT('Delete bill', 'बिल हटाएं')}
              aria-label="Delete bill"
              onClick={() => onDelete(row)}
            >
              <Trash2 size={16} />
            </button>
          )}
        </div>
      </div>
      <details className="bill-details">
        <summary>
          <ChevronDown size={15} />
          {uiT('Bill details', 'बिल विवरण')}
        </summary>
        {row.items?.map((item, i) => (
          <div key={i}>
            <span>{displayBillItem(item.description)}</span>
            <span>
              {item.quantity} × {visitCurrency(item.unitPrice)}
            </span>
          </div>
        ))}
        <div>
          <span>{uiT('Subtotal', 'उप-कुल')}</span>
          <strong>{visitCurrency(row.subtotal)}</strong>
        </div>
        {row.discount > 0 && (
          <div>
            <span>{uiT('Discount', 'छूट')}</span>
            <span>−{visitCurrency(row.discount)}</span>
          </div>
        )}
        {!!row.discountDetails?.length && (
          <section>
            <DiscountSummary entries={row.discountDetails} />
          </section>
        )}
        {row.tax > 0 && (
          <div>
            <span>{uiT('Tax', 'कर')}</span>
            <span>{visitCurrency(row.tax)}</span>
          </div>
        )}
        <div>
          <strong>{uiT('Total', 'कुल')}</strong>
          <strong>{visitCurrency(row.totalAmount)}</strong>
        </div>
      </details>
    </article>
  );
}
