import DirectorySearch from '../components/DirectorySearch';
import { shopDay } from '../utils/date';
import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { useTranslate } from '../context/TranslateContext';
import PageSkeleton from '../components/PageSkeleton';
import Modal from '../components/Modal';
import { Eye, Undo2, Split, Package, Loader2, Minus, Plus, RefreshCw, Truck } from 'lucide-react';
import DateRangePicker from '../components/DateRangePicker';
import { orderService } from '../services';
import { useVisibilityPolling } from '../hooks';
import { RecordList } from '../components/RecordList';
import OrderRecord from '../components/OrderRecord';
import {
  icons,
  reference,
  STATUS_STEPS,
  stageLabels,
  orderContact,
  type OrderSummary as OrderCard,
} from '../utils/orderStages';
import type { OrderStatus } from '../types';

const PAGE_SIZE = 50;

const VALID_NEXT: Record<OrderStatus, 'Ordered' | 'In Lab' | 'Ready' | undefined> = {
  Draft: 'Ordered',
  Ordered: 'In Lab',
  'In Lab': 'Ready',
  Ready: undefined,
  Delivered: undefined,
  Cancelled: undefined,
};

const iconBtn =
  'inline-flex items-center justify-center h-10 w-10 shrink-0 rounded-lg bg-th-elevated hover:bg-th-hover text-th-secondary hover:text-th-text disabled:opacity-40';
const primary =
  'flex items-center justify-center gap-2 rounded-lg px-3 h-10 bg-th-text text-th-surface font-semibold text-sm hover:brightness-105 disabled:opacity-50';
export default function Orders() {
  const toast = useToast();
  const navigate = useNavigate();
  const { user } = useAuth();
  const canManage = user?.role === 'owner';
  const [params] = useSearchParams();
  const initialSearch = params.get('search')?.slice(0, 100).trim() || '';
  const [input, setInput] = useState(initialSearch);
  const [search, setSearch] = useState(initialSearch);
  const targetId = params.get('orderId');
  const query = targetId && search === reference({ _id: targetId }) ? 'ORD-' + targetId : search;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { uiT } = useTranslate();
  const [filter, setFilter] = useState<string>(
    STATUS_STEPS.find((status) => status === params.get('status')) || 'all'
  );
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
  const [startDate, setStartDate] = useState<string>(shopDay());
  const [endDate, setEndDate] = useState<string>(shopDay());
  const [showAll, setShowAll] = useState<boolean>(params.get('dates') === 'all');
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
    if (query) params.search = query;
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
  }, [startDate, endDate, across, query, filter, page, uiT]);

  const fetchCounts = useCallback(async () => {
    const params: { startDate?: string; endDate?: string; search?: string } = {};
    if (query) params.search = query;
    if (!across) {
      params.startDate = startDate;
      params.endDate = endDate;
    }
    const request = ++countsRequest.current;
    const res = await orderService.statusCounts(params).catch(() => null);
    if (request !== countsRequest.current) return;
    setCounts(res?.success && res.data ? res.data : {});
  }, [startDate, endDate, across, query]);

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

  function move(order: OrderCard, back = false, split = false) {
    const fwd = order.forwardedCount || 0;
    const nextStatus = back
      ? fwd
        ? order.status
        : STATUS_STEPS[STATUS_STEPS.indexOf(order.status) - 1]
      : VALID_NEXT[order.status];
    if (!nextStatus) return;
    const max = back ? fwd || 1 : (order.quantity || 1) - fwd;
    if (!split) {
      void doAdvance(order, nextStatus, max, back);
      return;
    }
    setAdvanceQty(1);
    setAdvanceModal({ order, nextStatus, back, max });
  }
  const labels = { ...stageLabels(uiT), all: uiT('All', 'सभी') };
  const advanceLabels = {
    Ordered: uiT('Place order', 'ऑर्डर करें'),
    'In Lab': uiT('Send to lab', 'लैब भेजें'),
    Ready: uiT('Mark ready', 'तैयार करें'),
  };
  if (loading) return <PageSkeleton page="orders" />;
  const allCount = Object.values(counts).reduce((a, b) => a + b, 0);
  const modal = advanceModal;
  const reset = () => {
    setPage(1);
    setInput('');
    setSearch('');
    setCustomDates(false);
    setShowAll(true);
    setFilter('all');
  };
  return (
    <div className="space-y-4 pb-6 pt-2 text-th-text">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">
          {uiT('Orders', 'ऑर्डर')}{' '}
          <span className="text-th-secondary text-base font-medium">{total}</span>
        </h1>
        <DateRangePicker
          className="md:order-last"
          label={
            across
              ? uiT('All dates', 'सभी तारीख')
              : startDate === shopDay() && endDate === shopDay()
                ? uiT('Today', 'आज')
                : startDate === endDate
                  ? startDate
                  : startDate + ' – ' + endDate
          }
          startDate={across ? '' : startDate}
          endDate={across ? '' : endDate}
          onChange={(a, b) => {
            setPage(1);
            setCustomDates(true);
            setStartDate(a);
            setEndDate(b);
            setShowAll(false);
          }}
          onAll={() => {
            setPage(1);
            setCustomDates(false);
            setShowAll(true);
          }}
        />
        <div className="flex gap-2 items-center w-full md:w-auto md:flex-1 md:max-w-xl md:ml-auto">
          <DirectorySearch
            label={uiT('Search orders', 'ऑर्डर खोजें')}
            placeholder={uiT('Name, phone or order ID', 'नाम, फोन या ऑर्डर')}
            value={input}
            busy={busy || search !== input.trim()}
            onChange={(value) => setInput(value.slice(0, 100))}
          />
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
      <div className="flex flex-wrap gap-1.5">
        {(['all', ...STATUS_STEPS, 'Cancelled'] as const).map((key) => (
          <button
            key={key}
            aria-pressed={filter === key}
            onClick={() => {
              setFilter(key);
              setPage(1);
            }}
            className="flex items-center gap-2 bg-th-surface border border-th-border rounded-lg py-2 px-3 text-sm font-semibold text-th-secondary hover:text-th-text aria-pressed:bg-th-text aria-pressed:text-th-surface aria-pressed:hover:text-th-surface"
          >
            {labels[key]}
            <span className="opacity-75 text-xs tabular-nums">
              {key === 'all' ? allCount : counts[key] || 0}
            </span>
          </button>
        ))}
      </div>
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
        <RecordList mode="orders" busy={busy}>
          {list.map((o) => {
            const fwd = o.forwardedCount || 0;
            const cid = typeof o.customerId === 'object' ? o.customerId?._id : o.customerId;
            const view = () =>
              navigate(
                '/customers/' +
                  cid +
                  '?visitId=' +
                  (o.visitId || '') +
                  '&orderId=' +
                  encodeURIComponent(o._id)
              );
            const next = VALID_NEXT[o.status],
              stage = STATUS_STEPS.indexOf(o.status),
              active = stage >= 0 && stage < 4;
            const NextIcon = next && icons[next];
            const back = fwd
              ? uiT('Undo forwarded pairs', 'जोड़ी वापस लें')
              : uiT('Back to ', 'वापस जाएँ ') + labels[STATUS_STEPS[stage - 1]];
            const locked = statusLoading.has(o._id) || busy || search !== input.trim();
            return (
              <OrderRecord key={o._id} order={o} onOpen={view} showProgress>
                {canManage && active && next && ((o.quantity || 1) - fwd > 1 || fwd > 1) && (
                  <div className="flex gap-1 basis-full justify-end">
                    {([true, false] as const).map((undo) => {
                      const count = undo ? fwd : (o.quantity || 1) - fwd;
                      return count > 1 ? (
                        <button
                          key={String(undo)}
                          className="flex gap-1 items-center text-xs text-th-secondary hover:underline py-1"
                          disabled={locked}
                          onClick={() => move(o, undo, true)}
                        >
                          <Split size={13} />
                          {undo
                            ? uiT('Undo some', 'कुछ वापस लें')
                            : uiT('Move some', 'कुछ आगे बढ़ाएं')}
                        </button>
                      ) : null;
                    })}
                  </div>
                )}
                {canManage && active && (stage > 0 || fwd > 0) && (
                  <button
                    disabled={locked}
                    onClick={() => move(o, true)}
                    className="record-icon"
                    title={back}
                    aria-label={back}
                  >
                    <Undo2 size={17} />
                  </button>
                )}
                {canManage && next ? (
                  <button
                    disabled={locked}
                    className={next === 'Ordered' ? 'record-icon' : 'record-action primary'}
                    aria-label={advanceLabels[next]}
                    title={advanceLabels[next]}
                    onClick={() => move(o)}
                  >
                    {statusLoading.has(o._id) ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      NextIcon && <NextIcon size={17} />
                    )}
                    {next !== 'Ordered' && advanceLabels[next]}
                  </button>
                ) : o.status === 'Ready' ? (
                  <button
                    className="record-action primary"
                    onClick={() => navigate('/pickup?orderId=' + o._id)}
                  >
                    <Truck size={17} />
                    {uiT('Pickup', 'पिकअप')}
                  </button>
                ) : (
                  <button onClick={view} className="record-action">
                    <Eye size={17} />
                    {uiT('View order', 'ऑर्डर देखें')}
                  </button>
                )}
              </OrderRecord>
            );
          })}
        </RecordList>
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
          title={uiT('Choose pairs', 'जोड़ी चुनें')}
          onClose={() => setAdvanceModal(null)}
          size="sm"
        >
          <p className="text-sm text-th-secondary">
            {orderContact(modal.order).name || '—'} · {reference(modal.order)}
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
              {modal.back ? uiT('Undo', 'वापस लें') : uiT('Move', 'आगे बढ़ाएं')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
