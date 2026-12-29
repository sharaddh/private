import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { useTranslate } from '../context/TranslateContext';
import PageSkeleton from '../components/PageSkeleton';
import Modal from '../components/Modal';
import {
  Eye,
  Phone,
  Glasses,
  Layers,
  CalendarDays,
  CalendarClock,
  Search,
  ArrowRight,
  Undo2,
  Check,
  Package,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  ShoppingBag,
  FlaskConical,
  FileText,
  Ban,
  Truck,
  ReceiptText,
  X,
} from 'lucide-react';
import DateRangePicker from '../components/DateRangePicker';
import { orderService } from '../services';
import { useVisibilityPolling } from '../hooks';
import { compactRx } from '../utils/rx';
import type { Order, OrderStatus } from '../types';

const STATUS_STEPS: readonly OrderStatus[] = [
  'Draft',
  'Ordered',
  'In Lab',
  'Ready',
  'Delivered',
] as const;

const PAGE_SIZE = 50;

const VALID_NEXT: Record<OrderStatus, OrderStatus | undefined> = {
  Draft: 'Ordered',
  Ordered: 'In Lab',
  'In Lab': 'Ready',
  Ready: undefined,
  Delivered: undefined,
  Cancelled: undefined,
};

interface OrderCard extends Order {
  frame?: string;
  lens?: string;
  billInfo?: NonNullable<Order['billInfo']> & { billNumber?: string };
  accessories?: string[];
}

const icons = {
  Draft: FileText,
  Ordered: ShoppingBag,
  'In Lab': FlaskConical,
  Ready: Package,
  Delivered: Check,
  Cancelled: Ban,
};
const colors = {
  Draft: 'bg-th-elevated text-th-secondary',
  Ordered: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  'In Lab': 'bg-violet-500/10 text-violet-700 dark:text-violet-300',
  Ready: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  Delivered: 'bg-th-elevated text-th-secondary',
  Cancelled: 'bg-red-500/10 text-red-700 dark:text-red-300',
};
const iconBtn =
  'inline-flex items-center justify-center h-10 w-10 shrink-0 rounded-lg bg-th-elevated hover:bg-th-hover text-th-secondary hover:text-th-text disabled:opacity-40';
const primary =
  'flex items-center justify-center gap-2 rounded-lg px-3 h-10 bg-[#1ed760] text-black font-semibold text-sm hover:brightness-105 disabled:opacity-50';
const money = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
function reference(o: Order) {
  return 'ORD-' + o._id.replace(/-/g, '').slice(-8).toUpperCase();
}
function date(value: string) {
  return new Date(value).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: '2-digit',
  });
}
function todayStr(): string {
  const d = new Date();
  return (
    d.getFullYear() +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}

export default function Orders() {
  const toast = useToast();
  const navigate = useNavigate();
  const { user } = useAuth();
  const canManage = user?.role === 'owner';
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dates, setDates] = useState(false);
  const { uiT } = useTranslate();
  const [filter, setFilter] = useState<string>('all');
  const pending = React.useRef(new Set<string>());
  const [statusLoading, setStatusLoading] = useState(new Set<string>());
  const listRequest = React.useRef(0);
  const countsRequest = React.useRef(0);
  const [advanceModal, setAdvanceModal] = useState<{
    order: OrderCard;
    nextStatus: OrderStatus;
    back?: boolean;
    max: number;
  } | null>(null);
  const [advanceQty, setAdvanceQty] = useState<number>(1);
  const [startDate, setStartDate] = useState<string>(todayStr());
  const [endDate, setEndDate] = useState<string>(todayStr());
  const [showAll, setShowAll] = useState<boolean>(false);
  const [list, setList] = useState<OrderCard[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [page, setPage] = useState<number>(1);
  const [pages, setPages] = useState<number>(1);
  const [total, setTotal] = useState<number>(0);
  const [counts, setCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(input.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [input]);

  const [customDates, setCustomDates] = useState(false);
  const across = showAll || (!!search && !customDates);
  const fetchOrders = useCallback(async () => {
    const params: Record<string, string | number> = { page, limit: PAGE_SIZE };
    if (filter !== 'all') params.status = filter;
    if (search) params.search = search;
    if (!across) {
      params.startDate = startDate;
      params.endDate = endDate;
    }
    const request = ++listRequest.current;
    setBusy(true);
    const res = await orderService.listFiltered(params).catch(() => null);
    if (request !== listRequest.current) return;
    setBusy(false);
    setError(
      res?.success && res.data
        ? ''
        : uiT('Could not load orders. Retry', 'ऑर्डर लोड नहीं हुए। फिर प्रयास करें')
    );
    if (res?.success && res.data) {
      if (page > 1 && page > Math.max(1, res.data.pages || 1)) {
        setPage(Math.max(1, res.data.pages || 1));
        return;
      }
      setList(res.data.data as OrderCard[]);
      setTotal(res.data.total ?? res.data.data.length);
      setPages(res.data.pages ?? 1);
    }
  }, [startDate, endDate, across, search, filter, page, uiT]);

  const fetchCounts = useCallback(async () => {
    const params: { startDate?: string; endDate?: string; search?: string } = {};
    if (search) params.search = search;
    if (!across) {
      params.startDate = startDate;
      params.endDate = endDate;
    }
    const request = ++countsRequest.current;
    const res = await orderService.statusCounts(params).catch(() => null);
    if (request !== countsRequest.current) return;
    setCounts(res?.success && res.data ? res.data : {});
  }, [startDate, endDate, across, search]);

  const refresh = useCallback(() => {
    fetchOrders();
    fetchCounts();
  }, [fetchOrders, fetchCounts]);

  const latestRefresh = React.useRef(refresh);
  useEffect(() => {
    latestRefresh.current = refresh;
  }, [refresh]);

  useEffect(() => {
    fetchOrders().finally(() => setLoading(false));
  }, [fetchOrders]);

  useEffect(() => {
    fetchCounts();
  }, [fetchCounts]);

  useVisibilityPolling(refresh, 120000);

  useEffect(() => {
    const onFocus = () => refresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);

  async function doAdvance(
    order: OrderCard,
    nextStatus: OrderStatus,
    advQty: number,
    back = false
  ): Promise<void> {
    const qty = order.quantity || 1;
    if (advQty <= 0 || pending.current.has(order._id)) return;
    pending.current.add(order._id);
    setStatusLoading(new Set(pending.current));
    try {
      const res = back
        ? await orderService.stepBack(order._id, {
            expectedStatus: order.status,
            expectedForwardedCount: order.forwardedCount || 0,
            expectedUpdatedAt: order.updatedAt!,
            undoQuantity: order.forwardedCount ? advQty : undefined,
          })
        : await orderService.advanceStatus(order._id, nextStatus, advQty, {
            expectedStatus: order.status,
            expectedForwardedCount: order.forwardedCount || 0,
          });
      if (!res.success || !res.data) {
        toast.error(res.message || 'Failed to update status');
        return;
      }
      const { order: saved, partial, forwardedCount } = res.data;
      setList((prev) =>
        prev.map((o) =>
          o._id === order._id
            ? { ...o, updatedAt: saved.updatedAt, status: saved.status, forwardedCount }
            : o
        )
      );
      toast.success(
        back
          ? uiT('Stage corrected', 'चरण ठीक किया गया')
          : partial
            ? `${advQty} of ${qty} pair(s) moved to "${nextStatus}"`
            : `Order moved to "${saved.status}"`
      );
    } catch {
      toast.error('Could not confirm the change. Check the current stage before trying again.');
    } finally {
      pending.current.delete(order._id);
      setStatusLoading(new Set(pending.current));
      latestRefresh.current();
    }
  }

  function move(order: OrderCard, back = false) {
    const fwd = order.forwardedCount || 0;
    const nextStatus = back
      ? fwd
        ? order.status
        : STATUS_STEPS[STATUS_STEPS.indexOf(order.status) - 1]
      : VALID_NEXT[order.status];
    if (!nextStatus) return;
    const max = back ? fwd || 1 : (order.quantity || 1) - fwd;
    setAdvanceQty(max);
    setAdvanceModal({ order, nextStatus, back, max });
  }
  function customerName(o: OrderCard): string {
    if (typeof o.customer === 'object' && o.customer?.name) return o.customer.name;
    if (typeof o.customerId === 'object' && o.customerId?.name) return o.customerId.name;
    return '\u2014';
  }

  function customerMobile(o: OrderCard): string {
    if (typeof o.customer === 'object' && o.customer?.mobile) return o.customer.mobile;
    if (typeof o.customerId === 'object' && o.customerId?.mobile) return o.customerId.mobile;
    return '';
  }

  if (loading) return <PageSkeleton page="orders" />;

  const allCount = Object.values(counts).reduce((a, b) => a + b, 0);
  const labels = {
    Draft: uiT('Draft', 'ड्राफ्ट'),
    Ordered: uiT('Ordered', 'ऑर्डर किया'),
    'In Lab': uiT('In Lab', 'लैब में'),
    Ready: uiT('Ready', 'तैयार'),
    Delivered: uiT('Delivered', 'डिलीवर'),
    Cancelled: uiT('Cancelled', 'रद्द'),
    all: uiT('All', 'सभी'),
  };
  const modal = advanceModal;
  const reset = () => {
    setPage(1);
    setInput('');
    setSearch('');
    setCustomDates(false);
    setShowAll(true);
    setDates(false);
    setFilter('all');
  };
  return (
    <div className="space-y-4 pb-6 pt-2 text-th-text">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">
          {uiT('Orders', 'ऑर्डर')}{' '}
          <span className="text-th-secondary text-base font-medium">{total}</span>
        </h1>
        <div className="flex gap-2 items-center w-full sm:w-auto sm:flex-1 sm:max-w-xl">
          <div className="flex min-w-0 flex-1 items-center gap-2 px-3 h-11 rounded-lg border border-th-border bg-th-surface focus-within:border-[#1ed760]">
            <Search size={18} className="text-th-secondary shrink-0" />
            <input
              aria-label={uiT('Search orders', 'ऑर्डर खोजें')}
              className="min-w-0 w-full bg-transparent outline-none text-sm"
              placeholder={uiT(
                'Name, phone, order ID, bill or brand',
                'नाम, फ़ोन, ऑर्डर, बिल या ब्रांड'
              )}
              value={input}
              maxLength={100}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setInput('');
              }}
            />
            {input && (
              <button aria-label={uiT('Clear search', 'खोज हटाएं')} onClick={() => setInput('')}>
                <X size={17} />
              </button>
            )}
          </div>
          <button
            aria-label={uiT('Refresh orders', 'रीफ़्रेश करें')}
            title={uiT('Refresh', 'रीफ़्रेश करें')}
            className={iconBtn}
            onClick={refresh}
          >
            <RefreshCw size={16} className={busy ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(['all', ...STATUS_STEPS, 'Cancelled'] as const).map((key) => (
            <button
              key={key}
              aria-pressed={filter === key}
              onClick={() => {
                setFilter(key);
                setPage(1);
              }}
              className="flex items-center gap-2 bg-th-surface border border-th-border rounded-lg py-2 px-3 text-sm font-semibold text-th-secondary hover:text-th-text aria-pressed:bg-[#1ed760] aria-pressed:text-black"
            >
              {labels[key]}
              <span className="opacity-75 text-xs tabular-nums">
                {key === 'all' ? allCount : counts[key] || 0}
              </span>
            </button>
          ))}
        </div>
        <button
          aria-expanded={dates}
          className="flex items-center gap-2 text-sm font-semibold py-2 px-3 rounded-lg border border-th-border bg-th-surface"
          onClick={() => {
            if (dates) {
              setDates(false);
            } else {
              setDates(true);
            }
            setPage(1);
          }}
        >
          <CalendarDays size={16} />
          {across
            ? uiT('All dates', 'सभी तारीख')
            : startDate === todayStr() && endDate === todayStr()
              ? uiT('Today', 'आज')
              : startDate + ' – ' + endDate}
        </button>
      </div>
      {dates && (
        <div className="flex flex-wrap items-center gap-3 bg-th-surface rounded-xl p-3">
          <DateRangePicker
            startDate={startDate}
            endDate={endDate}
            onChange={(a, b) => {
              setPage(1);
              setCustomDates(true);
              setStartDate(a);
              setEndDate(b);
              setShowAll(false);
            }}
          />
          <button
            className="px-3 py-2 text-sm font-semibold rounded-lg bg-th-elevated"
            onClick={() => {
              setPage(1);
              setCustomDates(false);
              setShowAll(true);
              setDates(false);
            }}
          >
            {uiT('All dates', 'सभी तारीख')}
          </button>
        </div>
      )}
      {error ? (
        <button role="alert" className="p-4 rounded-lg bg-th-surface" onClick={refresh}>
          {error}
        </button>
      ) : !list.length ? (
        <div className="py-14 text-center rounded-xl bg-th-surface">
          <Package className="mx-auto text-th-secondary mb-3" />
          {uiT('No orders found', 'कोई ऑर्डर नहीं मिला')}
          <button onClick={reset} className="block mx-auto mt-3 text-sm font-semibold underline">
            {uiT('Show all orders', 'सभी ऑर्डर दिखाएं')}
          </button>
        </div>
      ) : (
        <div
          aria-busy={busy}
          className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(min(100%,310px),1fr))]"
        >
          {list.map((o) => {
            const name = customerName(o),
              phone = customerMobile(o),
              id = reference(o),
              qty = o.quantity || 1,
              fwd = o.forwardedCount || 0;
            const cid = typeof o.customerId === 'object' ? o.customerId?._id : o.customerId;
            const view = () => navigate('/customers/' + cid + '?visitId=' + (o.visitId || ''));
            const next = VALID_NEXT[o.status],
              stage = STATUS_STEPS.indexOf(o.status),
              active = stage >= 0 && stage < 4;
            const Icon = icons[o.status] || Package;
            const late = active && o.deliveryDate && o.deliveryDate.slice(0, 10) < todayStr();
            const frame = [o.frameBrand || o.frame, o.frameModel, o.frameColor, o.frameSize]
              .filter(Boolean)
              .join(' · ');
            const lens = [o.lensBrand || o.lens, o.lensType, o.lensIndex, o.coating]
              .filter(Boolean)
              .join(' · ');
            const due = o.billInfo?.pendingAmount;
            const back = fwd
              ? uiT('Undo forwarded pairs', 'जोड़ी वापस लें')
              : uiT('Back to ', 'वापस जाएँ ') + labels[STATUS_STEPS[stage - 1]];
            const locked = statusLoading.has(o._id) || busy || search !== input.trim();
            return (
              <article
                key={o._id}
                className="rounded-xl border border-th-border bg-th-surface p-4 flex flex-col gap-3 min-w-0 w-full max-w-[480px]"
              >
                <div className="flex items-start gap-2 justify-between">
                  <div className="min-w-0">
                    <button
                      onClick={view}
                      className="block text-left truncate max-w-full font-bold text-lg hover:underline"
                    >
                      {name}
                    </button>
                    {phone && (
                      <a
                        className="flex gap-1.5 items-center text-sm text-th-secondary hover:underline"
                        href={'tel:' + phone.replace(/[^+0-9]/g, '')}
                      >
                        <Phone size={13} />
                        {phone}
                      </a>
                    )}
                  </div>
                  <span
                    className={
                      'flex items-center gap-1.5 rounded-md py-1.5 px-2 text-xs font-semibold shrink-0 ' +
                      colors[o.status]
                    }
                  >
                    <Icon size={14} />
                    {labels[o.status]}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2 justify-between text-xs text-th-secondary">
                  <span className="font-mono">{id}</span>
                  <span className="flex items-center gap-1.5">
                    <CalendarDays size={14} />
                    {date(o.createdAt)}
                  </span>
                </div>
                {stage >= 0 && (
                  <div className="flex gap-1" aria-hidden="true">
                    {STATUS_STEPS.map((step, i) => (
                      <span
                        key={step}
                        className="flex-1 bg-th-elevated h-1 rounded-sm overflow-hidden"
                      >
                        <span
                          className="block h-full bg-[#1bb654]"
                          style={{
                            width:
                              i <= stage
                                ? '100%'
                                : i === stage + 1
                                  ? (100 * fwd) / qty + '%'
                                  : '0%',
                          }}
                        />
                      </span>
                    ))}
                  </div>
                )}
                <div className="space-y-2 text-sm [overflow-wrap:anywhere]">
                  <div className="flex gap-2 items-start">
                    <Glasses size={18} className="shrink-0 text-th-secondary" />
                    <span className="flex-1">
                      {frame || uiT('Frame unspecified', 'फ्रेम दर्ज नहीं')}
                    </span>
                    <b className="text-xs px-2 py-1 rounded-md bg-th-elevated">× {qty}</b>
                  </div>
                  {lens && (
                    <div className="flex gap-2 items-start">
                      <Layers size={16} className="shrink-0 text-th-secondary" />
                      {lens}
                    </div>
                  )}
                  {o.prescription ||
                  o.accessories?.length ||
                  o.rightLensStatus !== 'pending' ||
                  o.leftLensStatus !== 'pending' ? (
                    <details className="text-xs text-th-secondary">
                      <summary className="cursor-pointer py-1 font-semibold">
                        {uiT('Lens details & extras', 'लेंस और अन्य विवरण')}
                      </summary>
                      {(['rightEye', 'leftEye'] as const).map((eye, i) => {
                        const rx = o.prescription?.[eye];
                        return (
                          <p className="py-1" key={eye}>
                            {i ? 'L' : 'R'} · {compactRx(rx?.dv, rx?.nv) || '—'} ·{' '}
                            {(i ? o.leftLensStatus : o.rightLensStatus) || 'pending'}
                          </p>
                        );
                      })}
                      {o.accessories?.join(' · ')}
                    </details>
                  ) : null}
                </div>
                <div className="mt-auto space-y-2">
                  {fwd > 0 && (
                    <p className="text-xs font-semibold">
                      {fwd} / {qty} → {next ? labels[next] : labels.Delivered}
                    </p>
                  )}
                  {active && o.deliveryDate && (
                    <div
                      className={
                        'flex items-center gap-2 text-sm ' +
                        (late ? 'text-red-600 dark:text-red-300' : 'text-th-secondary')
                      }
                    >
                      <CalendarClock size={16} />
                      {late ? uiT('Overdue', 'देरी') : uiT('Due', 'डिलीवरी')} ·{' '}
                      {date(o.deliveryDate)}
                    </div>
                  )}
                  {o.billInfo && (
                    <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
                      <ReceiptText size={15} />
                      {o.billInfo.billNumber} {money.format(o.billInfo.totalAmount)}
                      <span
                        className={
                          'ml-auto ' +
                          (due
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-[rgb(var(--accent-text))]')
                        }
                      >
                        {due
                          ? money.format(due) + ' ' + uiT('due', 'बाकी')
                          : uiT('Paid', 'भुगतान हुआ')}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center gap-2 pt-3 border-t border-th-border">
                    <button
                      aria-label={uiT('View order', 'ऑर्डर देखें') + ' ' + id}
                      title={uiT('View order', 'ऑर्डर देखें')}
                      onClick={view}
                      className={iconBtn}
                    >
                      <Eye size={18} />
                    </button>
                    {canManage && active && (stage > 0 || fwd > 0) && (
                      <button
                        disabled={locked}
                        onClick={() => move(o, true)}
                        className={iconBtn}
                        title={back}
                        aria-label={back}
                      >
                        <Undo2 size={18} />
                      </button>
                    )}
                    {canManage && next ? (
                      <button
                        disabled={locked}
                        className={primary + ' flex-1'}
                        onClick={() => move(o)}
                      >
                        {locked ? (
                          <Loader2 size={16} className="animate-spin" />
                        ) : (
                          <ArrowRight size={17} />
                        )}
                        {labels[next]}
                      </button>
                    ) : o.status === 'Ready' ? (
                      <button
                        className={primary + ' flex-1'}
                        onClick={() => navigate('/pickup?orderId=' + o._id)}
                      >
                        <Truck size={17} />
                        {uiT('Pickup', 'पिकअप')}
                      </button>
                    ) : (
                      <button
                        onClick={view}
                        className="text-sm font-medium ml-auto hover:underline"
                      >
                        {uiT('Customer record', 'ग्राहक विवरण')} →
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1}
            className="px-3 py-1.5 rounded-lg text-[14px] font-bold bg-th-elevated text-th-secondary hover:bg-th-hover hover:text-th-text transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {uiT('Prev', 'पिछला')}
          </button>
          <span className="text-[14px] font-semibold text-th-secondary">
            {page} / {pages}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(pages, p + 1))}
            disabled={page >= pages}
            className="px-3 py-1.5 rounded-lg text-[14px] font-bold bg-th-elevated text-th-secondary hover:bg-th-hover hover:text-th-text transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {uiT('Next', 'अगला')}
          </button>
        </div>
      )}

      {modal && (
        <Modal
          open
          title={
            modal.back
              ? uiT('Correct stage', 'चरण ठीक करें')
              : uiT('Move order', 'ऑर्डर आगे बढ़ाएं')
          }
          onClose={() => setAdvanceModal(null)}
          size="sm"
        >
          <p className="text-sm text-th-secondary">
            {customerName(modal.order)} · {reference(modal.order)}
          </p>
          <p className="mt-3 font-bold">
            {modal.back && modal.order.forwardedCount
              ? uiT('Undo forwarded pairs', 'जोड़ी वापस लें')
              : labels[modal.order.status] + ' → ' + labels[modal.nextStatus]}
          </p>
          <p className="text-sm my-3 text-th-secondary">
            {modal.back
              ? uiT(
                  'Messages already sent cannot be recalled.',
                  'भेजे गए संदेश वापस नहीं लिए जा सकते।'
                )
              : uiT(
                  'Completing a stage may notify the customer.',
                  'चरण पूरा होने पर ग्राहक को संदेश मिल सकता है।'
                )}
          </p>
          {modal.max > 1 && (
            <div className="flex gap-4 items-center justify-center">
              <button
                className={iconBtn}
                disabled={advanceQty <= 1}
                aria-label="Minus"
                onClick={() => setAdvanceQty(advanceQty - 1)}
              >
                <Minus size={16} />
              </button>
              {advanceQty} / {modal.max}
              <button
                className={iconBtn}
                disabled={advanceQty >= modal.max}
                aria-label="Plus"
                onClick={() => setAdvanceQty(advanceQty + 1)}
              >
                <Plus size={16} />
              </button>
            </div>
          )}
          <div className="flex gap-3 mt-5">
            <button
              className="flex-1 rounded-lg bg-th-elevated text-sm"
              onClick={() => setAdvanceModal(null)}
            >
              {uiT('Cancel', 'रद्द')}
            </button>
            <button
              className={primary + ' flex-1'}
              onClick={() => {
                setAdvanceModal(null);
                void doAdvance(modal.order, modal.nextStatus, advanceQty, modal.back);
              }}
            >
              <Check size={16} />
              {uiT('Confirm', 'पुष्टि')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
