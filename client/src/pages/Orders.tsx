import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { useTranslate } from '../context/TranslateContext';
import PageSkeleton from '../components/PageSkeleton';
import ShineCard from '../components/ShineCard';
import {
  Eye,
  Package,
  Glasses,
  FlaskConical,
  Circle,
  ArrowUpRight,
  Loader2,
  Minus,
  Plus,
  Check,
  Clock,
  CalendarDays,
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
  accessories?: string[];
}

function DotProgress({
  status,
  forwardedCount,
  quantity,
}: {
  status: OrderStatus;
  forwardedCount?: number;
  quantity?: number;
}) {
  const currentIdx = STATUS_STEPS.indexOf(status);
  const qty = quantity || 1;
  const fwd = forwardedCount || 0;
  const pct = fwd > 0 && fwd < qty ? fwd / qty : 0;
  return (
    <div className="flex items-center gap-1 px-1">
      {STATUS_STEPS.slice(0, 4).map((step, i) => (
        <div key={step} className="flex items-center flex-1 last:flex-none">
          <div
            className={`w-5 h-5 rounded-full flex items-center justify-center text-[14px] font-bold transition-all duration-300 ${
              i < currentIdx
                ? 'bg-[#1ed760] text-black'
                : i === currentIdx
                  ? 'ring-2 ring-[#1ed760]/50 bg-[#1ed760] text-black'
                  : 'bg-th-elevated text-th-secondary'
            }`}
          >
            {i < currentIdx ? '\u2713' : i + 1}
          </div>
          {i < 3 && (
            <div
              className={`flex-1 h-0.5 mx-1 rounded transition-all duration-300 relative overflow-hidden ${
                i < currentIdx ? 'bg-[#1ed760]' : 'bg-th-elevated'
              }`}
            >
              {i === currentIdx && pct > 0 && (
                <div
                  className="absolute inset-0 bg-[#1ed760] transition-all duration-500"
                  style={{ width: `${pct * 100}%` }}
                />
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

const STATUS_THEME: Record<OrderStatus, { dot: string; badge: string }> = {
  Draft: { dot: 'bg-[#b3b3b3]', badge: 'bg-th-elevated text-th-secondary' },
  Ordered: { dot: 'bg-[#af2896]', badge: 'bg-[#af2896]/20 text-[#e854c7]' },
  'In Lab': { dot: 'bg-[#e8115b]', badge: 'bg-[#e8115b]/20 text-[#ff6b8a]' },
  Ready: { dot: 'bg-[#509bf5]', badge: 'bg-[#509bf5]/20 text-[#82b6ff]' },
  Delivered: { dot: 'bg-[#1ed760]', badge: 'bg-[#1ed760]/20 text-[#1ed760]' },
  Cancelled: { dot: 'bg-[#b3b3b3]', badge: 'bg-th-elevated text-th-secondary' },
};

const LENS_STATUS: Record<string, { dot: string; badge: string }> = {
  pending: { dot: 'bg-[#b3b3b3]', badge: 'bg-th-elevated text-th-secondary' },
  stock: { dot: 'bg-[#1ed760]', badge: 'bg-[#1ed760]/10 text-[#1ed760]' },
  buy: { dot: 'bg-[#509bf5]', badge: 'bg-[#509bf5]/10 text-[#82b6ff]' },
  order: { dot: 'bg-[#af2896]', badge: 'bg-[#af2896]/10 text-[#e854c7]' },
};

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
  const { isStaff } = useAuth();
  const { uiT } = useTranslate();
  const [filter, setFilter] = useState<string>('all');
  const pending = React.useRef(new Set<string>());
  const [statusLoading, setStatusLoading] = useState(new Set<string>());
  const listRequest = React.useRef(0);
  const countsRequest = React.useRef(0);
  const [advanceModal, setAdvanceModal] = useState<{
    order: OrderCard;
    nextStatus: OrderStatus;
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

  const fetchOrders = useCallback(async () => {
    const params: Record<string, string | number> = { page, limit: PAGE_SIZE };
    if (filter !== 'all') params.status = filter;
    if (!showAll) {
      params.startDate = startDate;
      params.endDate = endDate;
    }
    const request = ++listRequest.current;
    const res = await orderService.listFiltered(params);
    if (request !== listRequest.current) return;
    if (res.success && res.data) {
      setList(res.data.data as OrderCard[]);
      setTotal(res.data.total ?? res.data.data.length);
      setPages(res.data.pages ?? 1);
    }
  }, [startDate, endDate, showAll, filter, page]);

  const fetchCounts = useCallback(async () => {
    const params: { startDate?: string; endDate?: string } = {};
    if (!showAll) {
      params.startDate = startDate;
      params.endDate = endDate;
    }
    const request = ++countsRequest.current;
    const res = await orderService.statusCounts(params);
    if (request !== countsRequest.current) return;
    if (res.success && res.data) setCounts(res.data);
  }, [startDate, endDate, showAll]);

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
    advQty: number
  ): Promise<void> {
    const qty = order.quantity || 1;
    if (advQty <= 0 || pending.current.has(order._id)) return;
    pending.current.add(order._id);
    setStatusLoading(new Set(pending.current));
    try {
      const res = await orderService.advanceStatus(order._id, nextStatus, advQty, {
        expectedStatus: order.status,
        expectedForwardedCount: order.forwardedCount || 0,
      });
      if (!res.success || !res.data) {
        toast.error(res.message || 'Failed to update status');
        return;
      }
      const { order: saved, partial, forwardedCount } = res.data;
      setList((prev) =>
        prev.map((o) => (o._id === order._id ? { ...o, status: saved.status, forwardedCount } : o))
      );
      toast.success(
        partial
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

  function openAdvanceModal(order: OrderCard): void {
    const next = VALID_NEXT[order.status];
    if (!next) return;
    const remaining = (order.quantity || 1) - (order.forwardedCount || 0);
    if (remaining <= 1) {
      doAdvance(order, next, 1);
      return;
    }
    setAdvanceQty(remaining);
    setAdvanceModal({ order, nextStatus: next });
  }

  async function confirmAdvance(): Promise<void> {
    if (!advanceModal) return;
    const { order, nextStatus } = advanceModal;
    const remaining = (order.quantity || 1) - (order.forwardedCount || 0);
    const advQty = Math.min(advanceQty, remaining);
    setAdvanceModal(null);
    await doAdvance(order, nextStatus, advQty);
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

  // Orders are already filtered/paginated server-side for the active tab.
  const filteredList = list;
  const allCount = Object.values(counts).reduce((sum, n) => sum + (n || 0), 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-th-text tracking-tight">
            {uiT('Orders', 'ऑर्डर')}
          </h1>
          <p className="text-sm text-th-secondary mt-1">Orders generated from visits.</p>
        </div>
      </div>

      {/* Status filter */}
      <div className="flex gap-2 flex-wrap">
        {[
          { key: 'all', label: uiT('All', 'सभी'), count: allCount },
          {
            key: 'Draft',
            label: uiT('Draft', 'ड्राफ्ट'),
            count: counts.Draft || 0,
          },
          {
            key: 'Ordered',
            label: uiT('Ordered', 'ऑर्डर किया'),
            count: counts.Ordered || 0,
          },
          {
            key: 'In Lab',
            label: uiT('In Lab', 'लैब में'),
            count: counts['In Lab'] || 0,
          },
          {
            key: 'Ready',
            label: uiT('Ready', 'तैयार'),
            count: counts.Ready || 0,
          },
          {
            key: 'Delivered',
            label: uiT('Delivered', 'डिलीवर हो गया'),
            count: counts.Delivered || 0,
          },
        ].map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => {
              setPage(1);
              setFilter(f.key);
            }}
            aria-pressed={filter === f.key}
            aria-label={`Show ${f.label} orders (${f.count})`}
            className={`px-4 py-2 rounded-lg text-xs font-semibold uppercase tracking-wider whitespace-nowrap transition-all duration-150 inline-flex items-center gap-2 ${
              filter === f.key
                ? 'bg-[#1ed760] text-black'
                : 'bg-th-elevated text-th-secondary hover:bg-th-hover hover:text-th-text'
            }`}
          >
            {f.label}
            <span
              className={`min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-bold inline-flex items-center justify-center leading-none ${
                filter === f.key ? 'bg-black/20 text-black' : 'bg-th-surface text-th-secondary'
              }`}
            >
              {f.count}
            </span>
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <DateRangePicker
          startDate={startDate}
          endDate={endDate}
          onChange={(s: string, e: string) => {
            setPage(1);
            setStartDate(s);
            setEndDate(e);
            setShowAll(false);
          }}
          count={total}
          label="order"
        />
        <button
          onClick={() => {
            setPage(1);
            setShowAll(!showAll);
          }}
          aria-label={showAll ? 'Show filtered orders by date' : 'Show all orders across dates'}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold uppercase tracking-wider transition-all duration-150 ${
            showAll
              ? 'bg-[#1ed760] text-black'
              : 'text-th-secondary bg-th-elevated hover:bg-th-hover hover:text-th-text'
          }`}
        >
          {uiT('All Dates', 'सभी तारीख')}
        </button>
      </div>

      {/* Orders grid */}
      {filteredList.length === 0 ? (
        <div className="bg-th-surface rounded-lg text-center py-16">
          <Package size={40} className="mx-auto text-[#535353] mb-3" />
          <p className="text-th-secondary text-sm">
            {uiT('No orders found', 'कोई ऑर्डर नहीं मिला')}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredList.map((o) => {
            const theme = STATUS_THEME[o.status] || STATUS_THEME.Draft;
            const pending = o.billInfo?.pendingAmount || 0;
            const total = o.billInfo?.totalAmount || 0;
            const qty = o.quantity || 1;

            let dlBadge = '';
            let dlOverdue = false;
            if (o.deliveryDate) {
              const d = new Date(o.deliveryDate);
              const today = new Date(todayStr());
              const diff = Math.round((d.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
              if (diff < 0) {
                dlOverdue = true;
                dlBadge = `${Math.abs(diff)}d ${uiT('late', 'पार')}`;
              } else if (diff === 0) dlBadge = uiT('Today', 'आज');
              else if (diff === 1) dlBadge = uiT('Tomorrow', 'कल');
            }

            const rx = o.prescription;
            const rRx = rx?.rightEye
              ? compactRx(
                  rx.rightEye.dv as Record<string, unknown> | undefined,
                  rx.rightEye.nv as Record<string, unknown> | undefined
                )
              : null;
            const lRx = rx?.leftEye
              ? compactRx(
                  rx.leftEye.dv as Record<string, unknown> | undefined,
                  rx.leftEye.nv as Record<string, unknown> | undefined
                )
              : null;
            const rStatus = o.rightLensStatus || 'pending';
            const lStatus = o.leftLensStatus || 'pending';

            const viewOrder = () => {
              const cid = typeof o.customerId === 'object' ? o.customerId?._id : o.customerId;
              navigate(`/customers/${cid}?visitId=${o.visitId || ''}`);
            };

            const goPickup = () => {
              navigate(`/pickup?orderId=${o._id}`);
            };

            return (
              <ShineCard
                key={o._id}
                className="group bg-th-surface rounded-2xl overflow-hidden hover:bg-th-hover shadow-lg border border-th-border transition-all"
              >
                <div className="p-4 pb-3">
                  {/* Header */}
                  <div className="flex items-center gap-2.5 mb-3">
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center text-base font-bold flex-shrink-0 ${theme.badge}`}
                    >
                      {customerName(o).charAt(0)?.toUpperCase() || '?'}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-bold text-th-text truncate leading-tight">
                        {customerName(o)}
                      </p>
                      {customerMobile(o) && (
                        <p className="text-[13px] text-th-secondary truncate">
                          {customerMobile(o)}
                        </p>
                      )}
                    </div>
                    <span
                      className={`text-[12px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-lg ${theme.badge} flex-shrink-0`}
                    >
                      {o.status}
                    </span>
                  </div>

                  {/* Prescription + lens status */}
                  <div className="grid grid-cols-2 gap-2 mb-2">
                    <div className="bg-th-elevated rounded-lg px-3 py-1.5">
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#82b6ff]">
                          {uiT('R', 'दाएं')}
                        </span>
                        {rStatus !== 'pending' && (
                          <span
                            className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${(LENS_STATUS[rStatus] || LENS_STATUS.pending).badge}`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${(LENS_STATUS[rStatus] || LENS_STATUS.pending).dot}`}
                            />{' '}
                            {rStatus}
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-bold text-th-text truncate">
                        {rRx || uiT('plain', 'plain')}
                      </p>
                    </div>
                    <div className="bg-th-elevated rounded-lg px-3 py-1.5">
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#ff6b8a]">
                          {uiT('L', 'बाएं')}
                        </span>
                        {lStatus !== 'pending' && (
                          <span
                            className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${(LENS_STATUS[lStatus] || LENS_STATUS.pending).badge}`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${(LENS_STATUS[lStatus] || LENS_STATUS.pending).dot}`}
                            />{' '}
                            {lStatus}
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-bold text-th-text truncate">
                        {lRx || uiT('plain', 'plain')}
                      </p>
                    </div>
                  </div>

                  {/* Order items */}
                  <div className="flex flex-wrap gap-1 mb-2.5">
                    {o.frameBrand ? (
                      <span className="inline-flex items-center gap-1 text-[13px] bg-th-elevated px-1.5 py-0.5 rounded-md text-th-secondary font-medium truncate max-w-full">
                        <Glasses size={12} className="text-th-secondary flex-shrink-0" />{' '}
                        {o.frameBrand}
                        {o.frameModel ? ` ${o.frameModel}` : ''}
                      </span>
                    ) : o.frame ? (
                      <span className="inline-flex items-center gap-1 text-[13px] bg-th-elevated px-1.5 py-0.5 rounded-md text-th-secondary font-medium truncate max-w-full">
                        <Glasses size={12} className="text-th-secondary flex-shrink-0" /> {o.frame}
                      </span>
                    ) : null}
                    {o.lensBrand && (
                      <span className="inline-flex items-center gap-1 text-[13px] bg-th-elevated px-1.5 py-0.5 rounded-md text-th-secondary font-medium truncate max-w-full">
                        <Eye size={12} className="text-th-secondary flex-shrink-0" /> {o.lensBrand}
                        {o.lensType ? ` \u00B7 ${o.lensType}` : ''}
                      </span>
                    )}
                    {(o.accessories || []).map((a: string, i: number) => {
                      const lower = a.toLowerCase();
                      const accIcon =
                        lower.includes('clean') || lower.includes('solution') ? (
                          <FlaskConical size={12} className="text-[#1ed760] flex-shrink-0" />
                        ) : lower.includes('contact') || lower.includes('lens') ? (
                          <Circle size={12} className="text-[#e8115b] flex-shrink-0" />
                        ) : (
                          <Package size={12} className="text-th-secondary flex-shrink-0" />
                        );
                      return (
                        <span
                          key={a || i}
                          className="inline-flex items-center gap-1 text-[13px] bg-th-elevated px-1.5 py-0.5 rounded-md text-th-secondary font-medium truncate max-w-full"
                        >
                          {accIcon} {a}
                        </span>
                      );
                    })}
                  </div>

                  {/* Meta */}
                  <div className="flex items-center gap-1.5 flex-wrap text-[13px] text-th-secondary">
                    {o.deliveryDate ? (
                      <span
                        className={`inline-flex items-center gap-1 ${dlOverdue ? 'text-[#e8115b] font-semibold' : ''}`}
                      >
                        <Clock size={12} className="flex-shrink-0" />{' '}
                        {new Date(o.deliveryDate).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                        })}
                        {dlBadge && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${dlOverdue ? 'bg-[#e8115b]/10 text-[#e8115b]' : 'bg-[#1ed760]/10 text-[#1ed760]'}`}
                          >
                            {dlBadge}
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        <Clock size={12} /> {'\u2014'}
                      </span>
                    )}
                    <span className="text-th-muted">{'\u00B7'}</span>
                    <span className="inline-flex items-center gap-1">
                      <CalendarDays size={12} />{' '}
                      {o.createdAt
                        ? new Date(o.createdAt).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                          })
                        : '\u2014'}
                    </span>
                    <span className="text-th-muted">{'\u00B7'}</span>
                    <span>
                      {qty} {uiT('pair', 'जोड़ी')}
                    </span>
                    {pending > 0 ? (
                      <span className="ml-auto inline-flex items-center gap-1 text-[13px] font-bold text-[#e8115b] bg-[#e8115b]/10 px-1.5 py-0.5 rounded">
                        {uiT('Due', 'बकाया')} ₹{pending.toLocaleString()}
                      </span>
                    ) : total > 0 ? (
                      <span className="ml-auto text-[14px] font-bold text-th-text">
                        ₹{total.toLocaleString()}
                      </span>
                    ) : null}
                  </div>
                </div>

                {/* Progress bar */}
                {VALID_NEXT[o.status] && (
                  <div className="px-4 pb-2">
                    <DotProgress
                      status={o.status}
                      forwardedCount={o.forwardedCount}
                      quantity={o.quantity}
                    />
                  </div>
                )}
                {/* Partial progress indicator */}
                {(o.forwardedCount || 0) > 0 && (o.forwardedCount || 0) < (o.quantity || 1) && (
                  <div className="px-4 pb-2">
                    <span className="text-[13px] font-medium text-[#e8115b] bg-[#e8115b]/10 px-2 py-0.5 rounded-lg">
                      {o.forwardedCount} of {o.quantity} pair(s) advanced to{' '}
                      {VALID_NEXT[o.status] || 'next'}
                    </span>
                  </div>
                )}
                {/* Actions */}
                <div className="px-4 pb-4 pt-0">
                  <div className="flex items-center gap-2 pt-3 border-t border-th-hover">
                    <button
                      type="button"
                      onClick={viewOrder}
                      aria-label={`View order for ${customerName(o)}`}
                      className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-semibold text-black bg-[#1ed760] hover:bg-[#1fdf64] active:scale-95 transition-all duration-150"
                    >
                      <Eye size={16} /> View
                    </button>
                    {!isStaff && VALID_NEXT[o.status] ? (
                      <button
                        type="button"
                        disabled={statusLoading.has(o._id)}
                        onClick={() => openAdvanceModal(o)}
                        aria-label={`Advance order to ${VALID_NEXT[o.status]}`}
                        className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-sm font-semibold text-[#1ed760] bg-[#1ed760]/10 hover:bg-[#1ed760]/20 active:scale-95 transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {statusLoading.has(o._id) ? (
                          <Loader2 size={16} className="animate-spin" />
                        ) : (
                          <ArrowUpRight size={16} />
                        )}
                        {VALID_NEXT[o.status]}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={o.status === 'Ready' ? goPickup : viewOrder}
                        aria-label={
                          o.status === 'Ready'
                            ? `Open pickup for ${customerName(o)}`
                            : `Open customer page for ${customerName(o)}`
                        }
                        className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-sm font-semibold text-th-secondary bg-th-elevated hover:bg-th-hover active:scale-95 transition-all duration-150"
                      >
                        <ArrowUpRight size={16} />
                      </button>
                    )}
                  </div>
                </div>
              </ShineCard>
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

      {/* Advance quantity modal */}
      {advanceModal && (
        <div
          className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 animate-fade-in p-4"
          onClick={() => setAdvanceModal(null)}
        >
          <div
            className="bg-th-surface rounded-lg p-6 max-w-sm w-full animate-scale-in shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-10 bg-[#1ed760]/10 rounded-sm flex items-center justify-center mx-auto mb-3">
              <ArrowUpRight size={20} className="text-[#1ed760]" />
            </div>
            <h3 className="text-base font-bold text-th-text text-center mb-1">
              Mark as &quot;{advanceModal.nextStatus}&quot;
            </h3>
            <p className="text-xs text-th-secondary text-center mb-4">
              {advanceModal.order.quantity && advanceModal.order.quantity > 1
                ? `How many of ${advanceModal.order.quantity} pair(s) to advance?`
                : `Advance this order to &quot;${advanceModal.nextStatus}&quot;?`}
            </p>
            {advanceModal.order.quantity && advanceModal.order.quantity > 1 && (
              <div className="flex items-center justify-center gap-3 mb-4">
                <button
                  onClick={() => setAdvanceQty(Math.max(1, advanceQty - 1))}
                  aria-label="Decrease quantity"
                  className="w-9 h-9 rounded-full bg-th-elevated flex items-center justify-center hover:bg-th-hover transition-colors"
                >
                  <Minus size={16} className="text-th-secondary" />
                </button>
                <span className="text-xl font-bold text-th-text w-10 text-center">
                  {advanceQty}
                </span>
                <button
                  onClick={() =>
                    setAdvanceQty(
                      Math.min(
                        (advanceModal.order.quantity || 1) -
                          (advanceModal.order.forwardedCount || 0),
                        advanceQty + 1
                      )
                    )
                  }
                  aria-label="Increase quantity"
                  className="w-9 h-9 rounded-full bg-th-elevated flex items-center justify-center hover:bg-th-hover transition-colors"
                >
                  <Plus size={16} className="text-th-secondary" />
                </button>
              </div>
            )}
            {(advanceModal.order.forwardedCount || 0) > 0 && (
              <p className="text-xs text-[#e8115b] text-center mb-2">
                {advanceModal.order.forwardedCount} of {advanceModal.order.quantity} already
                advanced. Remaining:{' '}
                {(advanceModal.order.quantity || 1) - (advanceModal.order.forwardedCount || 0)}
              </p>
            )}
            <div className="space-y-1.5">
              <button
                onClick={confirmAdvance}
                disabled={statusLoading.has(advanceModal.order._id)}
                aria-label={`Confirm advance ${advanceQty} pair(s) to ${advanceModal.nextStatus}`}
                className="w-full bg-[#1ed760] text-black rounded-lg flex items-center justify-center gap-2 py-2.5 text-sm font-semibold hover:bg-[#1fdf64] disabled:opacity-50 transition-all duration-150"
              >
                {statusLoading.has(advanceModal.order._id) ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Check size={16} />
                )}
                {advanceModal.order.quantity &&
                advanceQty <
                  (advanceModal.order.quantity || 1) - (advanceModal.order.forwardedCount || 0)
                  ? `Advance ${advanceQty} of ${advanceModal.order.quantity} pair(s)`
                  : `Mark All as ${advanceModal.nextStatus}`}
              </button>
              <button
                onClick={() => setAdvanceModal(null)}
                disabled={statusLoading.has(advanceModal.order._id)}
                aria-label="Cancel advance"
                className="w-full bg-th-elevated text-th-secondary rounded-lg py-2.5 text-sm font-semibold hover:bg-th-hover transition-all duration-150 disabled:opacity-50"
              >
                {uiT('Cancel', 'रद्द करें')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
