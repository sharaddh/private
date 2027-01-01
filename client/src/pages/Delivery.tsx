import ProductLines from '../components/ProductLines';
import CollectionDateField from '../components/CollectionDateField';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Eye,
  PackageCheck,
  Search,
  Wallet,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import ListError from '../components/ListError';
import Modal from '../components/Modal';
import DateRangePicker from '../components/DateRangePicker';
import { useAuth } from '../context/AuthContext';
import { orderService } from '../services';
import { useTranslate } from '../context/TranslateContext';
import { useToast } from '../context/ToastContext';
import { shopDay, validCollectionDay, formatShopDate } from '../utils/date';
import { RecordList } from '../components/RecordList';
import OrderRecord from '../components/OrderRecord';
import {
  reference,
  stageLabels,
  orderContact,
  type OrderSummary as DeliveryOrder,
} from '../utils/orderStages';
import type { Order } from '../types';

type View = 'ready' | 'all' | 'delivered';
const stages = ['Ready', 'In Lab', 'Ordered', 'Draft'] as const;
const amount = (value: number) => '₹' + value.toLocaleString('en-IN');
const due = (o: Order) => o.billInfo?.pendingAmount ?? 0;
const pickup = (o: Order) => '/pickup?orderId=' + o._id + '&collect=true';
const control =
  'inline-flex items-center justify-center gap-2 min-h-10 px-2.5 sm:px-3 rounded-md border border-th-border bg-th-surface text-[13px] sm:text-sm font-semibold hover:bg-th-hover aria-pressed:bg-th-text aria-pressed:text-th-surface disabled:opacity-50';
const button =
  'inline-flex items-center justify-center gap-2 rounded-md h-10 px-3 text-sm font-semibold bg-th-elevated hover:bg-th-hover';
const primary =
  'inline-flex items-center justify-center gap-2 rounded-md min-h-10 px-3 text-sm font-semibold bg-[#1ed760] text-black hover:brightness-105 disabled:opacity-50 flex-1';
export default function Delivery() {
  const { currentBranchId } = useAuth();
  const [params] = useSearchParams();
  const target = params.get('order') || undefined;
  return <DeliveryList key={JSON.stringify([currentBranchId, target])} target={target} />;
}
function DeliveryList({ target }: { target?: string }) {
  const { uiT } = useTranslate();
  const navigate = useNavigate();
  const toast = useToast();
  const [filters] = useSearchParams();
  const [view, setView] = useState<View>(
    filters.get('view') === 'delivered'
      ? 'delivered'
      : filters.get('view') === 'all'
        ? 'all'
        : 'ready'
  );
  const [stage, setStage] = useState('all');
  const [period, setPeriod] = useState(
    filters.get('period') === 'today' ? 'today' : filters.get('period') === 'late' ? 'late' : 'all'
  );
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [range, setRange] = useState<[string, string] | null>();
  const [selected, setSelected] = useState<DeliveryOrder | null>(null);
  const [actualDate, setActualDate] = useState(() => shopDay());
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [rows, setRows] = useState<DeliveryOrder[]>([]);
  const [attempt, setAttempt] = useState(0);
  const retry = () => setAttempt((n) => n + 1);
  const past = view === 'delivered';
  const today = shopDay();
  const chosen = range === undefined ? (search ? null : [today, today]) : range;
  const startDate = past
    ? chosen?.[0]
    : period === 'today'
      ? today
      : period === 'upcoming'
        ? shopDay(1)
        : undefined;
  const endDate = past
    ? chosen?.[1]
    : period === 'today'
      ? today
      : period === 'late'
        ? shopDay(-1)
        : undefined;
  const status = past
    ? 'Delivered'
    : view === 'ready'
      ? 'Ready'
      : stage === 'all'
        ? stages.join(',')
        : stage;
  const dateField = past ? 'actualDeliveryDate' : 'deliveryDate';
  const pending = loading || input.trim() !== search;

  useEffect(() => {
    const timer = setTimeout(
      () => {
        setSearch(input.trim());
        setPage(1);
      },
      input ? 250 : 0
    );
    return () => clearTimeout(timer);
  }, [input]);
  useEffect(() => {
    if (target) return;
    let active = true;
    setCounts({});
    orderService
      .statusCounts({ search, view: 'delivery' })
      .then((res) => {
        if (active && res.success && res.data) setCounts(res.data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [target, search, attempt]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    orderService
      .listFiltered({
        view: 'delivery',
        orderId: target,
        search,
        status,
        startDate,
        endDate,
        dateField,
        page,
        limit: 25,
      })
      .then((res) => {
        if (!active) return;
        if (!res.success || !res.data || !Array.isArray(res.data.data)) throw new Error();
        const result = res.data;
        const last = Math.max(1, result.pages);
        if (page > last) {
          setPage(last);
          return;
        }
        setPages(last);
        setTotal(result.total);
        setRows(result.data);
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [target, search, status, startDate, endDate, dateField, page, attempt]);
  const linked = target ? rows.find((o) => o._id === target && o.status === 'Ready') : undefined;
  const confirm = linked && !due(linked) ? linked : selected;
  function closeConfirm() {
    setSelected(null);
    setActualDate(shopDay());
    if (target) navigate('/delivery', { replace: true });
  }
  useEffect(() => {
    if (!target || loading || failed) return;
    if (linked) {
      if (due(linked) > 0) navigate(pickup(linked), { replace: true });
      return;
    }
    navigate('/delivery', { replace: true });
    toast.error(uiT('Order is no longer ready for pickup', 'ऑर्डर पिकअप के लिए तैयार नहीं है'));
  }, [target, loading, failed, linked, navigate, toast, uiT]);
  function reset() {
    setPage(1);
    setInput('');
    setSearch('');
    setPeriod('all');
    setStage('all');
    setRange(undefined);
  }
  async function deliver(o: DeliveryOrder) {
    if (saving || !validCollectionDay(actualDate)) return;
    setSaving(true);
    try {
      const result = await orderService.markDelivered(o._id, actualDate);
      if (!result.success) {
        toast.error(result.message || uiT('Delivery failed', 'डिलीवरी विफल'));
        return;
      }
      toast.success(uiT('Order delivered', 'ऑर्डर डिलीवर हो गया'));
      closeConfirm();
      retry();
    } catch {
      toast.error(
        uiT(
          'Could not confirm delivery. Refresh to check the order.',
          'डिलीवरी की पुष्टि नहीं हुई। ऑर्डर रीफ़्रेश करें।'
        )
      );
    } finally {
      setSaving(false);
    }
  }
  const labels = stageLabels(uiT);
  const tabs = [
    ['ready', labels.Ready, counts.Ready || 0],
    ['all', uiT('All open', 'सभी खुले'), stages.reduce((n, s) => n + (counts[s] || 0), 0)],
    ['delivered', labels.Delivered, null],
  ] as const;
  const periods = [
    ['all', uiT('All', 'सभी')],
    ['today', uiT('Today', 'आज')],
    ['late', uiT('Overdue', 'समय पार')],
    ['upcoming', uiT('Upcoming', 'आगामी')],
  ];
  const dateLabel = !chosen
    ? uiT('All dates', 'सभी तारीख')
    : startDate === today && endDate === today
      ? uiT('Today', 'आज')
      : startDate === endDate
        ? formatShopDate(startDate!)
        : startDate + ' – ' + endDate;
  const filtered = !!input || stage !== 'all' || period !== 'all' || (past && range !== undefined);
  return (
    <div className="text-th-text">
      <div className="pb-6 pt-2 space-y-4">
        <header className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight mr-auto">
            {uiT('Delivery', 'डिलीवरी')}{' '}
            {!pending && !failed && (
              <span className="text-base text-th-secondary font-medium">{total}</span>
            )}
          </h1>
          <div className="flex items-center bg-th-surface border border-th-border rounded-lg h-11 px-3 gap-2 min-w-0 basis-full order-last md:order-none md:flex-1 md:max-w-[480px] focus-within:border-[var(--focus-ring)]">
            <Search size={18} className="text-th-secondary shrink-0" />
            <input
              type="search"
              aria-label={uiT('Search deliveries', 'डिलीवरी खोजें')}
              placeholder={uiT(
                'Name, phone, order, bill or brand',
                'नाम, फ़ोन, ऑर्डर, बिल या ब्रांड'
              )}
              className="bg-transparent flex-1 min-w-0 outline-none text-sm [&::-webkit-search-cancel-button]:hidden"
              value={input}
              maxLength={100}
              onChange={(e) => setInput(e.target.value)}
            />
            {input && (
              <button aria-label={uiT('Clear search', 'खोज हटाएं')} onClick={() => setInput('')}>
                <X size={17} />
              </button>
            )}
          </div>
          <button
            className={control}
            disabled={loading}
            aria-label={uiT('Refresh deliveries', 'डिलीवरी रीफ़्रेश करें')}
            onClick={retry}
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        </header>
        <div className="flex flex-wrap items-center gap-2">
          {tabs.map(([key, title, count]) => (
            <button
              key={key}
              className={control}
              aria-pressed={view === key}
              onClick={() => {
                setView(key);
                setPage(1);
                setStage('all');
                setPeriod('all');
              }}
            >
              {title}
              {count !== null && Object.keys(counts).length > 0 && (
                <span className="text-xs opacity-75">{count}</span>
              )}
            </button>
          ))}
          <div className="flex flex-wrap gap-1.5 items-center lg:ml-auto">
            {past ? (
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
            ) : (
              <>
                {periods.map(([key, label]) => (
                  <button
                    key={key}
                    className="min-h-10 px-1.5 sm:px-2.5 text-xs sm:text-[13px] font-semibold rounded-md text-th-secondary hover:bg-th-hover aria-pressed:bg-th-surface aria-pressed:text-th-text aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-th-border"
                    aria-pressed={period === key}
                    onClick={() => {
                      setPeriod(key);
                      setPage(1);
                    }}
                  >
                    {label}
                  </button>
                ))}
                {view === 'all' && (
                  <select
                    className={control}
                    value={stage}
                    aria-label={uiT('Order stage', 'ऑर्डर चरण')}
                    onChange={(e) => {
                      setStage(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="all">{uiT('All stages', 'सभी चरण')}</option>
                    {stages.map((s) => (
                      <option key={s} value={s}>
                        {labels[s]}
                      </option>
                    ))}
                  </select>
                )}
              </>
            )}
            {filtered && (
              <button
                onClick={reset}
                className="text-sm font-semibold px-2 min-h-10 text-th-accent"
              >
                {uiT('Reset', 'रीसेट')}
              </button>
            )}
          </div>
        </div>
        {failed ? (
          <ListError retry={retry} />
        ) : pending ? (
          <p role="status">{uiT('Loading orders…', 'लोड हो रहा है…')}</p>
        ) : !rows.length ? (
          <div className="text-center py-12 text-th-secondary bg-th-surface rounded-lg">
            <PackageCheck className="mx-auto mb-2" />
            {filtered
              ? uiT('No matching orders', 'कोई मिलान नहीं')
              : past
                ? uiT('No deliveries in this period', 'इस अवधि में कोई डिलीवरी नहीं')
                : view === 'ready'
                  ? uiT('No orders ready for pickup', 'पिकअप के लिए कोई ऑर्डर तैयार नहीं')
                  : uiT('No open orders', 'कोई खुला ऑर्डर नहीं')}
            {filtered && (
              <button className="block mx-auto underline mt-2" onClick={reset}>
                {uiT('Clear filters', 'फ़िल्टर हटाएं')}
              </button>
            )}
          </div>
        ) : (
          <RecordList mode="delivery">
            {rows.map((o) => {
              const customerId =
                typeof o.customerId === 'string' ? o.customerId : o.customerId?._id;
              const open = () =>
                navigate(
                  '/customers/' +
                    customerId +
                    '?visitId=' +
                    (o.visitId || '') +
                    '&orderId=' +
                    encodeURIComponent(o._id)
                );
              const balance = due(o);
              const actionable = o.status === 'Ready' || (past && balance > 0);
              const viewLabel = uiT('View customer', 'ग्राहक देखें');
              return (
                <OrderRecord delivery key={o._id} order={o} onOpen={open}>
                  {!actionable && (
                    <button
                      className="record-action"
                      aria-label={viewLabel}
                      title={viewLabel}
                      onClick={open}
                    >
                      <Eye size={17} />
                      {uiT('View customer', 'ग्राहक देखें')}
                    </button>
                  )}
                  {actionable && (
                    <button
                      className="record-action primary"
                      onClick={() => {
                        if (balance > 0) return navigate(pickup(o));
                        setActualDate(shopDay());
                        setSelected(o);
                      }}
                    >
                      {balance > 0 ? (
                        <>
                          <Wallet size={16} />
                          {past
                            ? uiT('Collect', 'भुगतान लें')
                            : uiT('Deliver & collect', 'डिलीवर और एकत्र')}
                        </>
                      ) : (
                        <>
                          <PackageCheck size={17} />
                          {uiT('Deliver', 'डिलीवर')}
                        </>
                      )}
                    </button>
                  )}
                </OrderRecord>
              );
            })}
          </RecordList>
        )}
        {!failed && pages > 1 && (
          <div className="flex gap-4 items-center justify-center">
            <button
              className={control}
              disabled={pending || page === 1}
              aria-label={uiT('Previous page', 'पिछला पृष्ठ')}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft size={18} />
            </button>
            <span className="text-sm">
              {page} / {pages}
            </span>
            <button
              className={control}
              disabled={pending || page === pages}
              aria-label={uiT('Next page', 'अगला पृष्ठ')}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        )}
      </div>
      <Modal
        open={!!confirm}
        onClose={() => !saving && closeConfirm()}
        title={uiT('Confirm delivery', 'डिलीवरी की पुष्टि करें')}
        size="sm"
      >
        {confirm && (
          <div className="space-y-3 text-sm text-th-text">
            <div className="bg-th-elevated rounded-md p-3 space-y-1">
              <strong>
                {[orderContact(confirm).name, orderContact(confirm).mobile]
                  .filter(Boolean)
                  .join(' · ')}
              </strong>
              <p>{reference(confirm)}</p>
              <ProductLines order={confirm} />
              <p>
                {confirm.billInfo
                  ? amount(confirm.billInfo.totalAmount) + ' · ' + uiT('Paid', 'भुगतान हुआ')
                  : uiT('No linked bill', 'बिल नहीं जुड़ा है')}
              </p>
            </div>
            <CollectionDateField
              value={actualDate}
              onChange={setActualDate}
              delivery
              collecting={false}
              disabled={saving}
            />
            <div className="flex gap-2">
              <button className={button} disabled={saving} onClick={() => closeConfirm()}>
                {uiT('Cancel', 'रद्द करें')}
              </button>
              <button
                className={primary}
                disabled={saving || !validCollectionDay(actualDate)}
                onClick={() => deliver(confirm)}
              >
                <PackageCheck size={17} />
                {uiT('Deliver', 'डिलीवर')}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
