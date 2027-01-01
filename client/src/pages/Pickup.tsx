import ProductLines from '../components/ProductLines';
import CollectionDateField from '../components/CollectionDateField';
import { shopDay, validCollectionDay, formatShopDate } from '../utils/date';
import OrderRecord from '../components/OrderRecord';
import { RecordList } from '../components/RecordList';
import DiscountSummary from '../components/DiscountSummary';
import PickupDiscount from '../components/PickupDiscount';
import { emptyDiscount, previewDiscount } from '../utils/pickupDiscount';
import { money as round, visitCurrency as money, displayBillItem } from '../utils/visit';
import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import api from '../api';
import { readScopedRows } from '../services/pages';
import { billService } from '../services';
import Modal from '../components/Modal';
import { reference } from '../utils/orderStages';
import { useAuth } from '../context/AuthContext';
import { usePickupOrders } from '../hooks/usePickupOrders';
import ListError from '../components/ListError';
import { useToast } from '../context/ToastContext';
import { useTranslate } from '../context/TranslateContext';
import {
  Search,
  Phone,
  Check,
  ChevronRight,
  ChevronLeft,
  Plus,
  Loader2,
  RefreshCw,
  X,
  User,
  FileText,
  Receipt,
} from 'lucide-react';
import type { Customer, Order, Bill } from '../types';
import SplitPaymentInput from '../components/SplitPaymentInput';
import { isCanonicalPaymentMode } from '../constants/paymentModes';
import {
  buildPaymentPayload,
  nonZeroRows,
  singleRow,
  splitTotal,
  type SplitRow,
} from '../utils/splitAllocation';

/**
 * Delivery collection has always offered only these three. Keeping the list
 * narrow is deliberate — it is a counter handover, not a full till.
 */
const DELIVERY_MODES = ['Cash', 'UPI', 'Card'] as const;

function ListLoading() {
  return (
    <div className="space-y-2" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-16 bg-th-elevated rounded-xl animate-pulse" />
      ))}
    </div>
  );
}

export default function Pickup() {
  const { currentBranchId } = useAuth();
  const [params] = useSearchParams();
  return (
    <PickupCounter
      key={JSON.stringify([currentBranchId, params.get('orderId'), params.get('customerId')])}
    />
  );
}
function PickupCounter() {
  const { uiT } = useTranslate();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const globalToast = useToast();
  const [phone, setPhone] = useState<string>('');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);

  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [bill, setBill] = useState<Bill | null>(null);
  const [bills, setBills] = useState<Bill[]>([]);
  const [isLoading, setIsLoading] = useState(() =>
    Boolean(searchParams.get('orderId') || searchParams.get('customerId'))
  );
  // Tender rows are the source of truth for the collection; `collectAmount` and
  // `collectMode` below are derived from them.
  const [splits, setSplits] = useState<SplitRow[]>(singleRow());
  const [delivering, setDelivering] = useState<boolean>(false);
  const [message, setMessage] = useState<string>('');
  const [showCreateBill, setShowCreateBill] = useState<boolean>(false);
  const [billItems, setBillItems] = useState<{ description: string; qty: number; price: number }[]>(
    [{ description: '', qty: 1, price: 0 }]
  );
  const [newOffer, setNewOffer] = useState(emptyDiscount);
  const [collectionDate, setCollectionDate] = useState(() => shopDay());
  const [showConfirmDeliver, setShowConfirmDeliver] = useState<boolean>(false);
  const request = useRef(0);

  const billSubtotal = billItems.reduce((s, i) => s + i.qty * i.price, 0);
  const newPreview = previewDiscount(billSubtotal, newOffer);
  const { saved: billDiscount, total: billTotal } = newPreview;

  /** The most this screen can collect. Zero until a bill is attached. */
  const collectable = bill?.pendingAmount ?? 0;
  const collectAmount = splitTotal(splits);
  const [offer, setOffer] = useState(emptyDiscount);
  const preview = previewDiscount(collectable, offer);
  async function applyDiscount() {
    if (!bill || !bill.updatedAt || creating || !preview.saved) return;
    setCreating(true);
    try {
      const res = await api.put<Bill>('/api/bills/' + bill._id, {
        pickupOffer: { ...preview.offer, updatedAt: bill.updatedAt },
      });
      if (!res.success || !res.data) {
        setMessage(res.message || 'Reload the bill and retry');
        return;
      }
      const next = res.data;
      setBill(next);
      setBills((prev) => prev.map((b) => (b._id === next._id ? next : b)));
      setMessage('');
      // Keep partial collections and payment modes. Cap the last tender first.
      let available = next.pendingAmount;
      setSplits(
        splits.map((row) => {
          const amount = Math.min(available, Math.max(0, row.amount || 0));
          available = round(available - amount);
          return { ...row, amount };
        })
      );
      setOffer(emptyDiscount);
      globalToast.success(uiT('Pickup discount saved', 'पिकअप छूट सहेजी गई'));
    } catch {
      setMessage(uiT('Refresh to check the bill', 'बिल रीफ़्रेश करें'));
    } finally {
      setCreating(false);
    }
  }
  const [creating, setCreating] = useState(false);
  const delivered = selectedOrder?.status === 'Delivered';
  const invalid = splits.some((r) => !Number.isFinite(r.amount) || r.amount < 0);
  const remaining = Math.max(0, collectable - collectAmount);
  const overAllocated = collectAmount > collectable;

  const orderIdFromUrl = searchParams.get('orderId');
  const customerIdFromUrl = searchParams.get('customerId');

  const queue = usePickupOrders(phone, !selectedCustomer && !isLoading);
  // PickupCounter remounts when the branch or either link parameter changes.
  const [openInitialSelection] = useState(() => () => {
    if (orderIdFromUrl) loadOrderById(orderIdFromUrl);
    else if (customerIdFromUrl) loadSelection(customerIdFromUrl);
    return function cancelSelection() {
      request.current++;
    };
  });
  useEffect(openInitialSelection, [openInitialSelection]);

  function resetSelection() {
    request.current++;
    setSelectedCustomer(null);
    setSelectedOrder(null);
    setCustomers([]);
    setOrders([]);
    setBills([]);
    setBill(null);
    setMessage('');
    setShowCreateBill(false);
    setShowConfirmDeliver(false);
    setIsLoading(false);
  }

  async function searchCustomer() {
    const num = phone.trim();
    if (queue.loading || isLoading) return;
    if (!queue.failed && queue.total === 1 && queue.rows.length === 1)
      return pickReadyOrder(queue.rows[0]);

    if (num.length < 3) return;
    resetSelection();
    const version = request.current;
    setIsLoading(true);
    try {
      const res = await api.get<{ data: Customer[] }>(
        '/api/customers?' +
          (/^[+\d ()-]+$/.test(num)
            ? 'phone=' + encodeURIComponent(num.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, ''))
            : 'search=' + encodeURIComponent(num))
      );
      if (version !== request.current) return;
      if (!res.success || !res.data) throw new Error();
      setCustomers(res.data.data);
      if (!res.data.data.length && !ready.length)
        setMessage(uiT('No matching customers', 'कोई ग्राहक नहीं मिला'));
    } catch {
      if (version === request.current)
        setMessage(uiT('Search failed. Try again.', 'खोज विफल। फिर प्रयास करें।'));
    } finally {
      if (version === request.current) setIsLoading(false);
    }
  }

  function loadOrderById(id: string) {
    return loadSelection(undefined, id);
  }
  function pickReadyOrder(order: Order) {
    return loadOrderById(order._id);
  }
  function selectCustomer(customer: Customer) {
    return loadSelection(customer._id);
  }

  async function loadSelection(customerId?: string, orderId?: string) {
    resetSelection();
    const version = request.current;
    setIsLoading(true);
    try {
      let order: Order | undefined;
      if (orderId) {
        const res = await api.get<Order>('/api/orders/' + encodeURIComponent(orderId));
        if (!res.success || !res.data || !['Ready', 'Delivered'].includes(res.data.status))
          throw new Error();
        order = res.data;
        customerId =
          typeof order.customerId === 'object' ? order.customerId?._id : order.customerId;
      }
      if (!customerId || version !== request.current) throw new Error();
      const [customer, ready, rows] = await Promise.all([
        api.get<Customer>('/api/customers/' + encodeURIComponent(customerId)),
        readScopedRows<Order>('/api/orders', {
          customerId,
          status: 'Ready',
          view: 'delivery',
          dateField: 'deliveryDate',
        }),
        readScopedRows<Bill>('/api/bills', { customerId }),
      ]);
      if (version !== request.current) return;
      if (!customer.success || !customer.data || customer.data._id !== customerId)
        throw new Error();
      const active = rows.filter(
        (b) =>
          b.status === 'Active' &&
          (typeof b.customerId === 'object' ? b.customerId?._id : b.customerId) === customerId
      );
      setSelectedCustomer(customer.data);

      setOrders(ready);
      setBills(active);
      if (order) selectOrder(order, active);
      else if (ready.length === 1) selectOrder(ready[0], active);
      else if (!ready.length)
        setMessage(uiT('No orders ready for pickup', 'पिकअप के लिए कोई ऑर्डर तैयार नहीं'));
    } catch {
      if (version === request.current)
        setMessage(
          uiT(
            'Could not load this pickup. Check the order and try again.',
            'पिकअप लोड नहीं हुआ। ऑर्डर जाँच कर फिर प्रयास करें।'
          )
        );
    } finally {
      if (version === request.current) setIsLoading(false);
    }
  }

  function billForOrder(o: Order, pool: Bill[]) {
    return (
      pool.find((b) => b.orderId === o._id) ??
      pool.find((b) => !b.orderId && b.visitId === (o.visitId || o._id)) ??
      null
    );
  }

  function selectOrder(o: Order, pool = bills) {
    setOffer(emptyDiscount);
    setSelectedOrder(o);
    setMessage('');
    setShowCreateBill(false);
    setSplits(singleRow());
    const b = billForOrder(o, pool);
    setBill(b);
    if (!b) {
      const items: { description: string; qty: number; price: number }[] = [];
      const qty = o.quantity || 1;
      const frame = frameLabel(o);
      if (frame) items.push({ description: frame, qty, price: o.framePrice || 0 });
      if (o.lensBrand || o.lensType)
        items.push({
          description: [o.lensBrand, o.lensType].filter(Boolean).join(' '),
          qty,
          price: o.lensPrice || 0,
        });
      if (o.coating) items.push({ description: o.coating, qty, price: o.coatingPrice || 0 });
      o.accessories?.forEach((description) => items.push({ description, qty: 1, price: 0 }));
      if (!items.length) items.push({ description: '', qty: 1, price: 0 });
      setBillItems(items);
      setNewOffer(emptyDiscount);
    } else {
      setSplits(singleRow('Cash', b.pendingAmount > 0 ? b.pendingAmount : 0));
    }
  }
  function addBillItem() {
    setBillItems([...billItems, { description: '', qty: 1, price: 0 }]);
  }
  function updateBillItem(idx: number, field: string, value: string | number) {
    const updated = billItems.map((item, i) => (i === idx ? { ...item, [field]: value } : item));
    setBillItems(updated);
  }
  function removeBillItem(idx: number) {
    if (billItems.length <= 1) return;
    setBillItems(billItems.filter((_, i) => i !== idx));
  }

  async function handleCreateBill() {
    if (!selectedCustomer || !selectedOrder) return;
    if (creating) return;
    const items = billItems.filter((i) => i.description.trim() || i.price);
    if (
      items.some(
        (i) => !i.description.trim() || !Number.isInteger(i.qty) || i.qty < 1 || i.price < 0
      ) ||
      newPreview.error
    ) {
      setMessage(
        uiT(
          'Check item names, quantities, prices and discount.',
          'आइटम, मात्रा, मूल्य और छूट जाँचें।'
        )
      );
      return;
    }
    if (!items.length || billSubtotal <= 0) {
      setMessage(
        uiT(
          'Add at least one item with description and price',
          'कम से कम एक आइटम विवरण और मूल्य के साथ जोड़ें'
        )
      );
      return;
    }
    setCreating(true);
    try {
      const res = await billService.createWithItems({
        customerId: selectedCustomer._id,
        visitId: selectedOrder.visitId || undefined,
        orderId: selectedOrder._id,
        items: items.map((i) => ({
          description: i.description,
          quantity: i.qty,
          unitPrice: i.price,
        })),
        discount: billDiscount,
        pickupDiscount: billDiscount ? newPreview.offer : undefined,
        tax: 0,
        advancePaid: 0,
      });
      if (res.success && res.data) {
        setBill(res.data!);
        setSplits(singleRow('Cash', res.data!.pendingAmount || 0));
        setShowCreateBill(false);
        setMessage(
          `✓ ${uiT('Bill created', 'बिल बनाया गया')} ${uiT('successfully', 'सफलतापूर्वक')}`
        );
        setBills((prev) => [res.data!, ...prev.filter((b) => b._id !== res.data!._id)]);
        globalToast.success(uiT('Bill created', 'बिल बनाया गया'));
      } else {
        setMessage(res.message || uiT('Failed to create bill', 'बिल बनाने में विफल'));
      }
    } catch {
      setMessage(
        uiT(
          'Could not confirm bill creation. Reload before retrying.',
          'बिल की पुष्टि नहीं हुई। रीफ़्रेश करें।'
        )
      );
    } finally {
      setCreating(false);
    }
  }
  function openConfirmation() {
    setCollectionDate(shopDay());
    setShowConfirmDeliver(true);
  }
  async function handleDeliver() {
    if (
      !selectedOrder ||
      !bill ||
      !validCollectionDay(collectionDate) ||
      delivering ||
      invalid ||
      overAllocated ||
      (delivered && !collectAmount)
    )
      return;
    setDelivering(true);
    setMessage('');
    try {
      const payment =
        collectAmount > 0
          ? buildPaymentPayload({
              rows: nonZeroRows(splits),
              amountField: 'collectPayment',
              modeField: 'paymentMode',
              isModeAllowed: isCanonicalPaymentMode,
            })
          : {};
      const res = await api.patch(
        '/api/orders/' + selectedOrder._id + (delivered ? '/collect-payment' : '/status'),
        delivered
          ? { ...payment, collectionDate }
          : { status: 'Delivered', actualDeliveryDate: collectionDate, ...payment }
      );
      if (!res.success) {
        setMessage(res.message || uiT('Pickup failed', 'पिकअप विफल'));
        return;
      }
      globalToast.success(
        delivered
          ? uiT('Payment collected', 'भुगतान प्राप्त हुआ')
          : uiT('Order delivered', 'ऑर्डर डिलीवर हुआ')
      );
      if (delivered) await loadOrderById(selectedOrder._id);
      else {
        changeCustomer();
      }
    } catch {
      setMessage(uiT('Check the bill before retrying.', 'दोबारा प्रयास से पहले बिल जाँचें।'));
    } finally {
      setDelivering(false);
      setShowConfirmDeliver(false);
    }
  }
  function changeCustomer() {
    resetSelection();
    setPhone('');
    queue.filter('all');
    if (orderIdFromUrl || customerIdFromUrl) navigate('/pickup', { replace: true });
  }
  function frameLabel(o: Order & { frame?: string }) {
    return [o.frameBrand || o.frame, o.frameModel, o.frameColor, o.frameSize]
      .filter(Boolean)
      .join(' ');
  }
  const q = phone.trim();
  const ready = selectedCustomer ? orders.filter((o) => o._id !== selectedOrder?._id) : queue.rows;
  const periods = [
    ['all', uiT('All', 'सभी')],
    ['today', uiT('Today', 'आज')],
    ['late', uiT('Overdue', 'समय पार')],
    ['upcoming', uiT('Upcoming', 'आगामी')],
  ] as const;
  function updateSearch(value: string) {
    resetSelection();
    setPhone(value);
  }
  const action = delivered
    ? uiT('Collect payment', 'भुगतान लें')
    : collectAmount
      ? uiT('Deliver & collect', 'डिलीवर और एकत्र')
      : uiT('Mark delivered', 'डिलीवर करें');
  const placeholder = uiT('Name, phone, order or invoice', 'नाम, फोन, ऑर्डर या बिल');
  const secondary =
    'inline-flex items-center justify-center gap-2 px-3 h-10 rounded-md bg-th-elevated text-th-secondary hover:text-th-text text-sm font-semibold';
  const primary =
    'inline-flex items-center justify-center gap-2 px-3 min-h-11 rounded-md bg-[#1ed760] text-black font-semibold disabled:opacity-45 text-sm';
  const panel =
    'min-w-0 rounded-lg border border-th-border bg-th-surface p-3 sm:p-4 space-y-3 break-words';
  const error = message && !message.includes('✓') && (
    <p role="alert" className="text-sm text-red-500">
      {message}
    </p>
  );
  return (
    <div className="bg-th-base min-h-screen text-th-text">
      <fieldset disabled={creating || delivering} className="min-w-0 pb-6 pt-2 space-y-4">
        <header className="flex items-center flex-wrap gap-3">
          <h1 className="text-2xl font-bold tracking-tight mr-auto">
            {uiT('Pickup', 'पिकअप')}{' '}
            {!selectedCustomer && !queue.loading && !queue.failed && (
              <span className="text-base font-medium text-th-secondary">{queue.total}</span>
            )}
          </h1>
          {selectedCustomer ? (
            <button className={secondary} onClick={changeCustomer}>
              <X size={16} />
              {uiT('Change customer', 'ग्राहक बदलें')}
            </button>
          ) : (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  searchCustomer();
                }}
                className="flex gap-2 items-center order-last md:order-none basis-full md:flex-1 md:max-w-[480px] min-w-0 rounded-lg bg-th-surface border border-th-border h-11 px-3 focus-within:border-[var(--focus-ring)]"
              >
                <input
                  type="search"
                  className="min-w-0 flex-1 text-sm bg-transparent outline-none [&::-webkit-search-cancel-button]:hidden"
                  placeholder={placeholder}
                  aria-label={placeholder}
                  value={phone}
                  maxLength={100}
                  onChange={(e) => updateSearch(e.target.value)}
                />
                {phone && (
                  <button
                    type="button"
                    aria-label={uiT('Clear search', 'खोज हटाएं')}
                    onClick={() => updateSearch('')}
                  >
                    <X size={17} />
                  </button>
                )}
                <button
                  className="py-2 text-th-accent disabled:text-th-secondary"
                  disabled={isLoading || queue.loading || q.length < 3}
                  aria-label={uiT('Search customer', 'ग्राहक खोजें')}
                >
                  {isLoading ? (
                    <Loader2 className="animate-spin" size={18} />
                  ) : (
                    <Search size={18} />
                  )}
                </button>
              </form>
              <button
                className={secondary + ' border border-th-border'}
                onClick={queue.refresh}
                disabled={queue.loading || isLoading}
                aria-label={uiT('Refresh', 'रीफ़्रेश')}
              >
                <RefreshCw size={16} className={queue.loading ? 'animate-spin' : ''} />
              </button>
            </>
          )}
        </header>
        {!selectedCustomer && (
          <div className="flex items-center gap-1.5 flex-wrap">
            {periods.map(([key, label]) => (
              <button
                key={key}
                className="rounded-md px-2.5 sm:px-3 min-h-10 text-[13px] sm:text-sm font-semibold border border-th-border bg-th-surface aria-pressed:bg-th-text aria-pressed:text-th-surface"
                aria-pressed={queue.period === key}
                onClick={() => {
                  setCustomers([]);
                  setMessage('');
                  queue.filter(key);
                }}
              >
                {label}
              </button>
            ))}
            {(q || queue.period !== 'all') && (
              <button
                className="text-sm font-semibold text-th-accent px-2"
                onClick={() => {
                  updateSearch('');
                  queue.filter('all');
                }}
              >
                {uiT('Reset', 'रीसेट')}
              </button>
            )}
          </div>
        )}
        <div
          className={
            'grid gap-4 items-start ' +
            (selectedOrder ? 'lg:grid-cols-[minmax(300px,0.9fr)_minmax(0,1.1fr)]' : '')
          }
        >
          <section className="space-y-3 min-w-0 empty:hidden">
            {selectedCustomer && (
              <div className={panel}>
                <div className="flex items-start gap-2 justify-between">
                  <div>
                    <h2 className="font-bold text-lg">{selectedCustomer.name}</h2>
                    <a
                      className="inline-flex items-center gap-2 text-th-secondary text-sm"
                      href={'tel:' + selectedCustomer.mobile}
                    >
                      <Phone size={14} />
                      {selectedCustomer.mobile}
                    </a>
                  </div>
                  <button
                    className={secondary}
                    aria-label={uiT('View customer profile', 'प्रोफ़ाइल देखें')}
                    onClick={() => navigate('/customers/' + selectedCustomer._id)}
                  >
                    <User size={16} />
                  </button>
                </div>
                {selectedOrder && (
                  <div className="border-t border-th-border pt-3 space-y-2 text-sm">
                    <ProductLines
                      order={selectedOrder}
                      quantity={
                        (selectedOrder.quantity || 1) > 1 ? selectedOrder.quantity : undefined
                      }
                      fallback={uiT('Order items', 'ऑर्डर आइटम')}
                    />
                    {delivered ? (
                      <p className="text-th-secondary">{uiT('Delivered', 'डिलीवर')}</p>
                    ) : (
                      selectedOrder.deliveryDate && (
                        <p className="font-semibold text-red-700 dark:text-red-300">
                          {uiT('Due', 'तारीख')} · {formatShopDate(selectedOrder.deliveryDate)}
                        </p>
                      )
                    )}
                  </div>
                )}
              </div>
            )}
            {!selectedOrder && error}
            {!!customers.length && (
              <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-2">
                {customers.map((c) => (
                  <button
                    key={c._id}
                    className="flex items-center justify-between gap-3 text-left rounded-lg border border-th-border bg-th-surface p-3 hover:bg-th-hover"
                    onClick={() => selectCustomer(c)}
                  >
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      <strong className="text-sm font-semibold">{c.name}</strong>
                      <span className="block text-xs text-th-secondary mt-1">
                        {[c.mobile, c.customerId].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <ChevronRight className="shrink-0" size={16} />
                  </button>
                ))}
              </div>
            )}
          </section>
          {(!selectedOrder || orders.some((o) => o._id !== selectedOrder._id)) && (
            <section className="space-y-3 min-w-0 order-last lg:order-none lg:col-start-1">
              <h2 className="font-semibold text-sm">
                {selectedOrder
                  ? uiT('Other ready orders', 'अन्य तैयार ऑर्डर')
                  : uiT('Ready for pickup', 'पिकअप के लिए तैयार')}{' '}
                {selectedCustomer ? '· ' + ready.length : ''}
              </h2>
              {!selectedCustomer && (queue.loading || isLoading) ? (
                <ListLoading />
              ) : !selectedCustomer && queue.failed ? (
                <ListError retry={queue.refresh} />
              ) : !ready.length ? (
                <div className={panel}>
                  {q || queue.period !== 'all'
                    ? uiT('No matching ready orders', 'कोई मिलान नहीं')
                    : uiT('No orders ready for pickup', 'कोई ऑर्डर तैयार नहीं')}
                </div>
              ) : (
                <RecordList mode="pickup">
                  {ready.map((o) => {
                    const select = () => (selectedCustomer ? selectOrder(o) : pickReadyOrder(o));
                    return (
                      <OrderRecord
                        delivery
                        key={o._id}
                        order={
                          selectedCustomer
                            ? { ...o, billInfo: billForOrder(o, bills) ?? undefined }
                            : o
                        }
                        fallback={selectedCustomer}
                        onOpen={select}
                      >
                        <button className="record-action primary" onClick={select}>
                          {uiT('Select', 'चुनें')}
                          <ChevronRight size={16} />
                        </button>
                      </OrderRecord>
                    );
                  })}
                </RecordList>
              )}
              {!selectedCustomer && !queue.failed && !queue.loading && queue.pages > 1 && (
                <div className="flex gap-3 items-center justify-center">
                  <button
                    className={secondary}
                    aria-label={uiT('Previous page', 'पिछला पृष्ठ')}
                    disabled={queue.page <= 1}
                    onClick={() => queue.setPage(queue.page - 1)}
                  >
                    <ChevronLeft size={17} />
                  </button>
                  <span className="text-sm">
                    {queue.page} / {queue.pages}
                  </span>
                  <button
                    className={secondary}
                    aria-label={uiT('Next page', 'अगला पृष्ठ')}
                    disabled={queue.page >= queue.pages}
                    onClick={() => queue.setPage(queue.page + 1)}
                  >
                    <ChevronRight size={17} />
                  </button>
                </div>
              )}
            </section>
          )}
          {selectedOrder && (
            <section className={panel + ' lg:col-start-2 lg:row-start-1 lg:row-span-2'}>
              {bill ? (
                <div className="space-y-3 tabular-nums">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h3 className="font-semibold flex items-center gap-2">
                      <Receipt size={17} className="text-th-accent" />
                      {uiT('Bill summary', 'बिल सारांश')}
                    </h3>
                    <button
                      className="text-sm text-th-accent underline underline-offset-4"
                      onClick={() =>
                        navigate(
                          '/bills?' +
                            new URLSearchParams({
                              billId: bill._id,
                              customerId: selectedCustomer!._id,
                            })
                        )
                      }
                    >
                      {bill.billNumber}
                    </button>
                  </div>
                  <div className="divide-y divide-th-border text-sm">
                    {(bill.items ?? []).map((it, i) => (
                      <div key={i} className="flex items-baseline gap-3 justify-between py-2">
                        <span>
                          {displayBillItem(it.description)}
                          {it.quantity > 1 ? ' × ' + it.quantity : ''}
                        </span>
                        <span className="shrink-0">{money(it.quantity * it.unitPrice)}</span>
                      </div>
                    ))}
                    {(bill.discount > 0 || bill.tax > 0) && (
                      <div className="py-2 space-y-1 text-th-secondary">
                        <div className="flex justify-between">
                          <span>{uiT('Subtotal', 'उप-कुल')}</span>
                          {money(bill.subtotal)}
                        </div>
                        {bill.discount > 0 && (
                          <div className="flex justify-between">
                            <span>{uiT('Total discounts', 'कुल छूट')}</span>−{money(bill.discount)}
                          </div>
                        )}
                        <DiscountSummary entries={bill.discountDetails} />
                        {bill.tax > 0 && (
                          <div className="flex justify-between">
                            <span>{uiT('Tax', 'कर')}</span>
                            {money(bill.tax)}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex justify-between flex-wrap gap-2 rounded-lg bg-th-elevated px-3 py-3 text-xs text-th-secondary">
                    <span>
                      {uiT('Bill total', 'कुल बिल')}
                      <strong className="block text-base text-th-text">
                        {money(bill.totalAmount)}
                      </strong>
                    </span>
                    <span>
                      {uiT('Paid', 'भुगतान')}
                      <strong className="block text-base text-th-text">
                        {money(Math.max(0, bill.totalAmount - bill.pendingAmount))}
                      </strong>
                    </span>
                    <span>
                      {uiT('Balance due', 'बकाया')}
                      <strong
                        className={
                          'block text-base ' +
                          (collectable ? 'text-[rgb(var(--warning-text))]' : 'text-th-accent')
                        }
                      >
                        {money(collectable)}
                      </strong>
                    </span>
                  </div>
                  {bill.pendingAmount > 0 && (
                    <PickupDiscount
                      base={collectable}
                      draft={offer}
                      onChange={setOffer}
                      onApply={applyDiscount}
                      saving={creating}
                    />
                  )}
                  {bill.pendingAmount > 0 && (
                    <>
                      <hr className="border-th-border" />
                      <div className="pt-1">
                        <h3 className="text-sm font-semibold text-th-text mb-2">
                          {uiT('Collect Payment', 'भुगतान एकत्र करें')}
                        </h3>
                        <SplitPaymentInput
                          rows={splits}
                          onChange={setSplits}
                          collectable={collectable}
                          modes={DELIVERY_MODES}
                          variant="buttons"
                          disabled={delivering}
                          showMaxButton
                          amountLabel={uiT('Amount', 'राशि')}
                        />
                      </div>
                    </>
                  )}
                </div>
              ) : showCreateBill ? (
                <div className=" space-y-3">
                  <h3 className="text-sm font-semibold text-th-text flex items-center gap-1.5">
                    <FileText size={15} className="text-th-secondary" aria-hidden="true" />{' '}
                    {uiT('Create Bill', 'बिल बनाएं')}
                  </h3>
                  <p className="text-xs text-th-secondary">
                    {uiT(
                      'Items auto-filled from order. Adjust as needed.',
                      'आइटम ऑर्डर से स्वतः भरे गए। आवश्यकतानुसार समायोजित करें।'
                    )}
                  </p>
                  <div className="space-y-2">
                    {billItems.map((item, idx) => (
                      <div
                        key={idx}
                        className="flex gap-1 flex-wrap items-center border-b border-th-border pb-2"
                      >
                        <div className="w-full">
                          <input
                            className="input-field text-sm"
                            placeholder={uiT('Item description', 'आइटम विवरण')}
                            aria-label={uiT('Item description', 'आइटम विवरण')}
                            value={item.description}
                            onChange={(e) => updateBillItem(idx, 'description', e.target.value)}
                          />
                        </div>
                        <div className="w-14">
                          <span className="text-xs text-th-secondary">{uiT('Qty', 'मात्रा')}</span>
                          <input
                            type="number"
                            min="1"
                            className="input-field text-sm text-center"
                            placeholder={uiT('Qty', 'मात्रा')}
                            aria-label={uiT('Quantity', 'मात्रा')}
                            value={item.qty}
                            onChange={(e) => updateBillItem(idx, 'qty', Number(e.target.value))}
                          />
                        </div>
                        <div className="w-20">
                          <span className="text-xs text-th-secondary">
                            {uiT('Price (₹)', 'मूल्य (₹)')}
                          </span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            className="input-field text-sm text-right"
                            placeholder={uiT('Price', 'मूल्य')}
                            aria-label={uiT('Price', 'मूल्य')}
                            value={item.price}
                            onChange={(e) => updateBillItem(idx, 'price', Number(e.target.value))}
                          />
                        </div>
                        <div className="w-14 text-right pt-2.5 text-sm font-medium text-th-secondary">
                          ₹
                          {(item.qty * item.price).toLocaleString('en-IN', {
                            maximumFractionDigits: 2,
                          })}
                        </div>
                        <button
                          onClick={() => removeBillItem(idx)}
                          aria-label={uiT('Remove bill item', 'बिल आइटम हटाएं')}
                          className="p-2 hover:bg-[#e74c3c]/10 rounded-lg text-[#e74c3c]"
                        >
                          <X size={16} aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                    <button
                      onClick={addBillItem}
                      aria-label={uiT('Add bill item', 'बिल आइटम जोड़ें')}
                      className="flex items-center gap-1.5 text-sm text-[#1ed760] hover:text-[#1ed760]/80 font-medium"
                    >
                      <Plus size={14} aria-hidden="true" /> {uiT('Add Item', 'आइटम जोड़ें')}
                    </button>
                  </div>
                  <div className="space-y-2">
                    <PickupDiscount base={billSubtotal} draft={newOffer} onChange={setNewOffer} />
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button
                      disabled={creating || !!newPreview.error}
                      onClick={handleCreateBill}
                      aria-label={uiT('Create bill', 'बिल बनाएं')}
                      className={primary + ' flex-1 flex-wrap px-2'}
                    >
                      {uiT('Create bill', 'बिल बनाएं')} · {money(billTotal)}
                    </button>
                    <button
                      onClick={() => {
                        setShowCreateBill(false);
                        setNewOffer(emptyDiscount);
                      }}
                      aria-label={uiT('Cancel bill creation', 'बिल निर्माण रद्द करें')}
                      className="btn-secondary px-2 py-2 text-sm"
                    >
                      {uiT('Cancel', 'रद्द करें')}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-center py-6 space-y-3 bg-th-elevated rounded-lg">
                  <FileText size={32} className="mx-auto text-th-muted" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-medium text-th-secondary">
                      {uiT('No bill found for this order', 'इस ऑर्डर के लिए कोई बिल नहीं मिला')}
                    </p>
                    <p className="text-xs text-th-muted mt-0.5">
                      {uiT(
                        'Create a bill from the order items to proceed.',
                        'आगे बढ़ने के लिए ऑर्डर आइटम से बिल बनाएं।'
                      )}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setShowCreateBill(true);
                    }}
                    aria-label={uiT('Create bill from order', 'ऑर्डर से बिल बनाएं')}
                    className="btn-primary btn-sm flex items-center gap-1 mx-auto"
                  >
                    <Plus size={14} aria-hidden="true" /> {uiT('Create Bill', 'बिल बनाएं')}
                  </button>
                </div>
              )}

              {error}
              {bill && !(delivered && !collectable) && (
                <>
                  {invalid || overAllocated ? (
                    <p role="alert" className="text-sm text-red-500">
                      {uiT(
                        'Enter a valid amount within the balance.',
                        'बकाया के भीतर मान्य राशि भरें।'
                      )}
                    </p>
                  ) : (
                    remaining > 0 && (
                      <p className="text-sm font-semibold">
                        {uiT('Balance after pickup', 'शेष राशि')} · {money(remaining)}
                      </p>
                    )
                  )}
                  {offer.text && (
                    <p className="text-sm text-th-secondary">
                      {uiT(
                        'Apply or clear the discount before continuing.',
                        'पहले छूट लागू करें या हटाएँ।'
                      )}
                    </p>
                  )}
                  <button
                    className={primary + ' w-full'}
                    disabled={
                      !!offer.text ||
                      delivering ||
                      invalid ||
                      overAllocated ||
                      (delivered && !collectAmount)
                    }
                    onClick={openConfirmation}
                  >
                    <Check size={18} />
                    {action} {collectAmount > 0 && money(collectAmount)}
                  </button>
                </>
              )}
              {delivered && !collectable && <p>{uiT('Paid in full', 'पूरा भुगतान हुआ')}</p>}
            </section>
          )}
        </div>
      </fieldset>
      <Modal
        size="sm"
        open={showConfirmDeliver}
        onClose={() => !delivering && setShowConfirmDeliver(false)}
        title={action}
      >
        {selectedOrder && (
          <div className="space-y-3 text-sm text-th-text">
            <strong>
              {selectedCustomer?.name} · {bill?.billNumber}
            </strong>
            <p>
              {reference(selectedOrder)}
              <ProductLines order={selectedOrder} />
            </p>
            <CollectionDateField
              value={collectionDate}
              onChange={setCollectionDate}
              delivery={!delivered}
              collecting={collectAmount > 0}
              disabled={delivering}
            />
            {nonZeroRows(splits).map((r, i) => (
              <div key={i} className="flex justify-between font-semibold">
                <span>{r.mode}</span>
                {money(r.amount)}
              </div>
            ))}
            <p className="border-t border-th-border pt-3">
              {uiT('Balance after payment', 'शेष राशि')} · {money(remaining)}
            </p>
            <div className="flex gap-2">
              <button
                disabled={delivering}
                className={secondary}
                onClick={() => setShowConfirmDeliver(false)}
              >
                {uiT('Cancel', 'रद्द करें')}
              </button>
              <button
                disabled={delivering || !validCollectionDay(collectionDate)}
                className={primary + ' flex-1'}
                onClick={handleDeliver}
              >
                {delivering ? (
                  <Loader2 className="animate-spin" size={16} />
                ) : (
                  uiT('Confirm', 'पुष्टि करें')
                )}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
