import SendDocument from '../components/SendDocument';
import { displayLensType, displayBillItem } from '../utils/visit';
import ProductLines from '../components/ProductLines';
import VisitDialog, { type VisitPanel } from '../components/VisitDialog';
import {
  eyeForSave,
  billSummary,
  byVisitId,
  recordId as getVisitId,
  visitRecords,
  visitLabel,
} from '../utils/customerProfile';
import CustomerBanner from '../components/CustomerBanner';
import './customer-profile.css';
import ListError from '../components/ListError';
import { readScopedRows } from '../services/pages';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import api from '../api';
import PageSkeleton from '../components/PageSkeleton';
import OrderPrescription from '../components/OrderPrescription';
import { icons, colors, reference as ref } from '../utils/orderStages';
import { useAuth } from '../context/AuthContext';

import { useTranslate } from '../context/TranslateContext';
import { useToast } from '../context/ToastContext';
import {
  ArrowLeft,
  Phone,
  MapPin,
  Calendar,
  Receipt,
  Eye,
  Package,
  ShoppingCart,
  Edit3,
  Plus,
  Save,
  X,
  User,
  ChevronLeft,
  Repeat,
  ChevronRight,
  Glasses,
  Layers,
  Search,
  Download,
  TrendingUp,
  Stethoscope,
} from 'lucide-react';

import { todayStr, toDateKey } from '../utils/date';
import PrescriptionEditor from '../components/PrescriptionEditor';
import PrescriptionDetails from '../components/PrescriptionDetails';
import DiscountSummary from '../components/DiscountSummary';
import SmartSuggestInput from '../components/smart/SmartSuggestInput';
import { useCustomerFieldSuggestions } from '../hooks/useCustomerSuggestions';

const sections = {
  visits: { icon: Calendar, tone: 'bg-sky-500/10 text-sky-700 dark:text-sky-300' },
  prescriptions: { icon: Eye, tone: 'bg-violet-500/10 text-violet-700 dark:text-violet-300' },
  orders: { icon: Package, tone: 'bg-amber-500/10 text-amber-800 dark:text-amber-300' },
  bills: { icon: Receipt, tone: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
};
function SectionTitle({
  kind,
  children,
  nested = false,
}: {
  kind: keyof typeof sections;
  children: React.ReactNode;
  nested?: boolean;
}) {
  const { icon: Icon, tone } = sections[kind];
  const Tag = nested ? 'h3' : 'h2';
  return (
    <Tag className="flex items-center gap-2.5 min-w-0 font-bold text-base tracking-tight text-th-text">
      <span className={'grid place-items-center shrink-0 w-8 h-8 rounded-lg ' + tone}>
        <Icon size={18} aria-hidden="true" />
      </span>
      {children}
    </Tag>
  );
}

const dateFormat = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const date = (value?: string) =>
  value && Number.isFinite(Date.parse(value)) ? dateFormat.format(new Date(value)) : '—';
const money = (n: number) =>
  Number.isFinite(n) ? '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '—';
const action =
  'inline-flex items-center justify-center gap-2 rounded-lg px-3 min-h-11 text-sm font-semibold border border-th-border hover:bg-th-hover';
const primary =
  'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 min-h-11 bg-[#1ed760] text-black text-sm font-semibold hover:brightness-105';
const link =
  'inline-flex items-center gap-1 text-sm font-medium min-h-10 text-emerald-700 dark:text-emerald-300 hover:underline';

const inputCls =
  'w-full bg-th-hover text-th-text placeholder-th-secondary px-3 py-2.5 rounded-md text-base outline-none focus:ring-1 focus:ring-[#1ed760] transition-shadow';
const labelCls = 'text-sm font-bold uppercase tracking-wider text-th-secondary mb-1 block';

export default function CustomerDetail() {
  const { id } = useParams();
  const { currentBranchId } = useAuth();
  return <CustomerProfile key={currentBranchId + ':' + id} />;
}

function CustomerProfile() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { uiT } = useTranslate();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [customer, setCustomer] = useState<any>(null);
  const [visits, setVisits] = useState<any[]>([]);
  const [prescriptions, setPrescriptions] = useState<any[]>([]);
  const [bills, setBills] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [tab, setTab] = useState<'overview' | 'visits' | 'prescriptions' | 'bills' | 'orders'>(
    () => {
      const key = searchParams.get('tab');
      return key === 'visits' || key === 'orders' || key === 'bills' || key === 'prescriptions'
        ? key
        : 'overview';
    }
  );
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<any>({});
  const [saving, setSaving] = useState(false);

  const [selectedVisit, setSelectedVisit] = useState<any>(null);
  const [editingVisit, setEditingVisit] = useState(false);
  const [editVisitForm, setEditVisitForm] = useState<any>({});
  const [savingVisit, setSavingVisit] = useState(false);

  const [editingRx, setEditingRx] = useState(false);
  const [editRxForm, setEditRxForm] = useState<any>({});
  const [savingRx, setSavingRx] = useState(false);
  const [editingOrder, setEditingOrder] = useState(false);
  const [editOrderForm, setEditOrderForm] = useState<any>({});
  const [savingOrder, setSavingOrder] = useState(false);
  const [editingBill, setEditingBill] = useState(false);
  const [editBillForm, setEditBillForm] = useState<any>({});
  const [savingBill, setSavingBill] = useState(false);
  const { options: nameSuggestions, reload: reloadNames } = useCustomerFieldSuggestions(
    'name',
    editing
  );
  const { options: citySuggestions, reload: reloadCities } = useCustomerFieldSuggestions(
    'city',
    editing
  );

  const tabBar = React.useRef<HTMLElement>(null);
  const [focusId, setFocusId] = useState('');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(25);
  const index = React.useMemo(
    () => ({ rx: byVisitId(prescriptions), orders: byVisitId(orders), bills: byVisitId(bills) }),
    [prescriptions, orders, bills]
  );
  const selectedIndex = visits.findIndex((v) => v._id === selectedVisit?._id);
  const selectedId = selectedVisit?._id;
  const visitOrders = index.orders.get(selectedId) || [];
  const visitBills = index.bills.get(selectedId) || [];
  const visitRx = index.rx.get(selectedId) || [];
  const linkedPrescription = visitRx.find((r) => r._id === focusId) || visitRx[0];
  const { order: linkedOrder, bill: linkedBill } = visitRecords(visitOrders, visitBills, focusId);
  const priorVisit =
    selectedIndex >= 0 ? visits.slice(selectedIndex + 1).find((v) => index.rx.has(v._id)) : null;
  const priorRx = priorVisit && index.rx.get(priorVisit._id)?.[0];
  const purpose = (v: any) =>
    v.visitType === 'new' && index.rx.has(v._id) && !index.orders.has(v._id)
      ? uiT('Prescription only', 'केवल पर्चा')
      : visitLabel(v.visitType, uiT);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    const { signal } = controller;
    setFailed(false);
    setCustomer(null);
    setSelectedVisit(null);
    setFocusId('');
    Promise.all([
      api.get<any>('/api/customers/' + encodeURIComponent(id)),
      ...['visits', 'prescriptions', 'bills', 'orders'].map((resource) =>
        readScopedRows<any>('/api/' + resource, { customerId: id }, signal)
      ),
    ])
      .then(([c, v, p, b, o]) => {
        if (signal.aborted) return;
        if (!c.success || !c.data) throw new Error();
        setCustomer(c.data);
        setEditForm(c.data);
        setVisits(v);
        setPrescriptions(p);
        setBills(b);
        setOrders(o);
      })
      .catch(() => {
        if (!signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [id, attempt]);

  useEffect(() => {
    const visitId = searchParams.get('visitId');
    if (!visitId || !customer) return;
    const match = visits.find((v) => v._id === visitId);
    if (match) openVisitDetail(match, searchParams.get('orderId') || '');
    else toast.error(uiT('Visit unavailable', 'विज़िट नहीं मिली'));
    setSearchParams({ tab: 'visits' }, { replace: true });
    setTab('visits');
  }, [customer, visits, searchParams, setSearchParams, toast, uiT]);
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (
        !selectedVisit &&
        e.key === 'Escape' &&
        !saving &&
        !savingRx &&
        !savingVisit &&
        !savingOrder &&
        !savingBill
      ) {
        setEditing(false);
      }
    }
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [selectedVisit, saving, savingRx, savingVisit, savingOrder, savingBill]);

  if (failed) return <ListError retry={() => setAttempt((n) => n + 1)} />;
  if (!customer) return <PageSkeleton page="customerdetail" />;

  function openEdit() {
    setEditForm({
      name: customer.name || '',
      email: customer.email || '',
      mobile: customer.mobile || '',
      alternateMobile: customer.alternateMobile || '',
      address: customer.address || '',
      city: customer.city || '',
      age: customer.age ?? '',
      gender: customer.gender || '',
      tags: customer.tags?.join(', ') || '',
    });
    setEditing(true);
  }

  async function handleEditSave() {
    if (!editForm.name?.trim() || !editForm.mobile?.trim())
      return toast.error(uiT('Enter a name and phone number', 'नाम और फ़ोन दर्ज करें'));
    if (
      editForm.age !== '' &&
      (!Number.isInteger(Number(editForm.age)) ||
        Number(editForm.age) < 0 ||
        Number(editForm.age) > 150)
    )
      return toast.error(uiT('Check age', 'आयु जाँचें'));
    setSaving(true);
    try {
      const payload = {
        name: editForm.name.trim(),
        email: editForm.email?.trim() || '',
        mobile: editForm.mobile?.trim() || '',
        alternateMobile: editForm.alternateMobile?.trim() || '',
        address: editForm.address?.trim() || '',
        city: editForm.city?.trim() || '',
        age: editForm.age !== '' ? Number(editForm.age) : null,
        gender: editForm.gender?.trim() || '',
        tags:
          typeof editForm.tags === 'string'
            ? editForm.tags
                .split(',')
                .map((t: string) => t.trim())
                .filter(Boolean)
            : editForm.tags || undefined,
      };
      const res = await api.put<any>(`/api/customers/${id}`, payload);
      if (res.success) {
        setCustomer(res.data);
        setEditing(false);
        void reloadNames();
        void reloadCities();
        toast.success(uiT('Profile updated', 'प्रोफ़ाइल अपडेट हो गई'));
      } else {
        toast.error(res.message || uiT('Failed to save', 'सहेजने में विफल'));
      }
    } catch (e: any) {
      toast.error(e.message || uiT('Something went wrong', 'कुछ गड़बड़ हो गई'));
    } finally {
      setSaving(false);
    }
  }

  async function handleVisitSave() {
    setSavingVisit(true);
    try {
      const payload = { ...editVisitForm };
      if (payload.visitType === 'direct_sell') delete payload.visitType;
      const res = await api.put<any>(`/api/visits/${selectedVisit._id}`, payload);
      if (res.success) {
        setSelectedVisit(res.data);
        setVisits((prev: any[]) =>
          prev
            .map((v: any) => (v._id === res.data._id ? res.data : v))
            .sort(
              (a, b) =>
                Date.parse(b.visitDate) - Date.parse(a.visitDate) ||
                Date.parse(b.createdAt) - Date.parse(a.createdAt)
            )
        );
        setEditingVisit(false);
        toast.success(uiT('Visit updated', 'विज़िट अपडेट हो गई'));
      } else {
        toast.error(res.message || uiT('Failed to save', 'सहेजने में विफल'));
      }
    } catch (e: any) {
      toast.error(e.message || uiT('Something went wrong', 'कुछ गड़बड़ हो गई'));
    } finally {
      setSavingVisit(false);
    }
  }

  function openVisitDetail(v: any, recordId = '') {
    setFocusId(recordId);
    setSelectedVisit(v);
    setEditVisitForm({
      visitDate: v.visitDate ? toDateKey(v.visitDate) : '',
      visitType: v.visitType || 'new',
      doctorName: v.doctorName || '',
      remarks: v.remarks || '',
    });
    setEditingVisit(false);

    setEditingRx(false);
    setEditingOrder(false);
    setEditingBill(false);
  }

  function openRxEdit() {
    const p = linkedPrescription;
    setEditRxForm({
      rightEye: p?.rightEye || {},
      leftEye: p?.leftEye || {},
      pdRight: p?.pdRight || '',
      pdLeft: p?.pdLeft || '',
      pd: p?.pd || '',
      problems: p?.problems || '',
      notes: p?.notes || '',
    });
    setEditingRx(true);
  }

  async function handleRxSave() {
    if (editRxForm.pd && !(Number(editRxForm.pd) > 0))
      return toast.error(uiT('Check total PD.', 'कुल PD जाँचें।'));
    if ((editRxForm.pdRight || editRxForm.pdLeft) && !editRxForm.pd)
      return toast.error(uiT('Enter both PD values', 'दोनों PD भरें'));
    setSavingRx(true);
    try {
      const payload: any = {
        rightEye: eyeForSave(editRxForm.rightEye),
        leftEye: eyeForSave(editRxForm.leftEye),
        pdRight: editRxForm.pdRight || '',
        pdLeft: editRxForm.pdLeft || '',
        pd: editRxForm.pd || '',
        problems: editRxForm.problems || '',
        notes: editRxForm.notes || '',
      };
      const res = await api.put<any>(`/api/prescriptions/${linkedPrescription._id}`, payload);
      if (res.success) {
        setPrescriptions((prev: any[]) =>
          prev.map((p: any) => (p._id === res.data._id ? res.data : p))
        );
        setEditingRx(false);
        toast.success(uiT('Prescription updated', 'प्रिस्क्रिप्शन अपडेट हो गई'));
      } else {
        toast.error(res.message || uiT('Failed to save', 'सहेजने में विफल'));
      }
    } catch (e: any) {
      toast.error(e.message || uiT('Something went wrong', 'कुछ गड़बड़ हो गई'));
    } finally {
      setSavingRx(false);
    }
  }

  function openOrderEdit() {
    const o = linkedOrder;
    setEditOrderForm({
      frame: o?.frame || '',
      frameBrand: o?.frameBrand || '',
      frameModel: o?.frameModel || '',
      frameColor: o?.frameColor || '',
      frameSize: o?.frameSize || '',
      framePrice: o?.framePrice ?? '',
      lens: o?.lens || '',
      lensBrand: o?.lensBrand || '',
      lensType: o?.lensType || '',
      lensIndex: o?.lensIndex || '',
      lensPrice: o?.lensPrice ?? '',
      coating: o?.coating || '',
      coatingPrice: o?.coatingPrice ?? '',
      accessories: o?.accessories?.join(', ') || '',
      quantity: o?.quantity ?? 1,
      deliveryDate: o?.deliveryDate ? toDateKey(o.deliveryDate) : '',

      labAssigned: o?.labAssigned || '',
      labExpectedDate: o?.labExpectedDate ? toDateKey(o.labExpectedDate) : '',
      labRemarks: o?.labRemarks || '',
    });
    setEditingOrder(true);
  }

  async function handleOrderSave() {
    setSavingOrder(true);
    try {
      const payload: any = {
        frame: editOrderForm.frame || '',
        frameBrand: editOrderForm.frameBrand || '',
        frameModel: editOrderForm.frameModel || '',
        frameColor: editOrderForm.frameColor || '',
        frameSize: editOrderForm.frameSize || '',
        framePrice: editOrderForm.framePrice !== '' ? Number(editOrderForm.framePrice) : undefined,
        lens: editOrderForm.lens || '',
        lensBrand: editOrderForm.lensBrand || '',
        lensType: editOrderForm.lensType || '',
        lensIndex: editOrderForm.lensIndex || '',
        lensPrice: editOrderForm.lensPrice !== '' ? Number(editOrderForm.lensPrice) : undefined,
        coating: editOrderForm.coating || '',
        coatingPrice:
          editOrderForm.coatingPrice !== '' ? Number(editOrderForm.coatingPrice) : undefined,
        accessories: editOrderForm.accessories
          ? editOrderForm.accessories
              .split(',')
              .map((s: string) => s.trim())
              .filter(Boolean)
          : [],
        quantity: Number(editOrderForm.quantity) || 1,
        deliveryDate: editOrderForm.deliveryDate || '',

        labAssigned: editOrderForm.labAssigned || '',
        labExpectedDate: editOrderForm.labExpectedDate || '',
        labRemarks: editOrderForm.labRemarks || '',
      };
      const res = await api.put<any>(`/api/orders/${linkedOrder._id}`, payload);
      if (res.success) {
        setOrders((prev: any[]) =>
          prev.map((o: any) => (o._id === res.data._id ? { ...o, ...res.data } : o))
        );
        setEditingOrder(false);
        toast.success(uiT('Order updated', 'ऑर्डर अपडेट हो गया'));
      } else {
        toast.error(res.message || uiT('Failed to save', 'सहेजने में विफल'));
      }
    } catch (e: any) {
      toast.error(e.message || uiT('Something went wrong', 'कुछ गड़बड़ हो गई'));
    } finally {
      setSavingOrder(false);
    }
  }

  function openBillEdit() {
    const b = linkedBill;
    setEditBillForm({
      items: b?.items?.map((it: any) => ({
        description: String(it.description || ''),
        quantity: String(it.quantity ?? ''),
        unitPrice: String(it.unitPrice ?? ''),
      })) || [{ description: '', quantity: '', unitPrice: '' }],
      discount: String(b?.discount ?? ''),
      tax: String(b?.tax ?? ''),
    });
    setEditingBill(true);
  }

  function addBillItem() {
    setEditBillForm((f: any) => ({
      ...f,
      items: [...(f.items || []), { description: '', quantity: '', unitPrice: '' }],
    }));
  }

  function removeBillItem(idx: number) {
    setEditBillForm((f: any) => ({
      ...f,
      items: f.items.filter((_: any, i: number) => i !== idx),
    }));
  }

  function updateBillItem(idx: number, field: string, value: any) {
    setEditBillForm((f: any) => {
      const items = [...f.items];
      items[idx] = { ...items[idx], [field]: value };
      return { ...f, items };
    });
  }

  async function handleBillSave() {
    setSavingBill(true);
    try {
      const items = (editBillForm.items || []).map((it: any) => ({
        description: it.description || 'Item',
        quantity: Number(it.quantity),
        unitPrice: Number(it.unitPrice) || 0,
      }));
      if (
        !items.length ||
        items.some(
          (it: { quantity: number; unitPrice: number }) =>
            !(Number.isInteger(it.quantity) && it.quantity > 0) || it.unitPrice < 0
        )
      )
        return toast.error(uiT('Check bill items', 'आइटम जाँचें'));
      const payload = {
        items,
        discount: Number(editBillForm.discount || 0),
        tax: Number(editBillForm.tax || 0),
      };
      const amount =
        items.reduce(
          (total: number, item: { quantity: number; unitPrice: number }) =>
            total + item.quantity * item.unitPrice,
          0
        ) -
        payload.discount +
        payload.tax;
      if (amount + 0.001 < linkedBill.advancePaid)
        return toast.error(
          uiT('Total cannot be below the amount already paid', 'कुल राशि भुगतान से कम नहीं हो सकती')
        );

      const res = await api.put<any>(`/api/bills/${linkedBill._id}`, payload);
      if (res.success) {
        setBills((prev: any[]) =>
          prev.map((b: any) => (b._id === res.data._id ? { ...b, ...res.data } : b))
        );
        setEditingBill(false);
        const custRes: any = await api.get(`/api/customers/${id}`);
        if (custRes.success) setCustomer(custRes.data);
        toast.success(uiT('Bill updated', 'बिल अपडेट हो गया'));
      } else {
        toast.error(res.message || uiT('Failed to save', 'सहेजने में विफल'));
      }
    } catch (e: any) {
      toast.error(e.message || uiT('Something went wrong', 'कुछ गड़बड़ हो गई'));
    } finally {
      setSavingBill(false);
    }
  }

  const panels: VisitPanel[] = [];
  const title = (kind: keyof typeof sections, text: string) => (
    <SectionTitle nested kind={kind}>
      {text}
    </SectionTitle>
  );
  const visitTitle = title('visits', uiT('Visit details', 'विज़िट विवरण'));
  const rxTitle = title('prescriptions', uiT('Prescription', 'प्रिस्क्रिप्शन'));
  const orderTitle = title('orders', uiT('Order', 'ऑर्डर'));
  const billTitle = title('bills', uiT('Bill', 'बिल'));
  if (linkedPrescription)
    panels.push({
      key: 'prescriptions',
      title: rxTitle,
      label: uiT('Rx', 'पर्चा'),
      edit: openRxEdit,
      content: (
        <>
          <div className="flex items-center justify-between gap-2 text-xs text-th-secondary">
            <span>{date(selectedVisit?.visitDate || linkedPrescription.createdAt)}</span>
            {linkedPrescription.pd && (
              <strong className="text-th-text">
                PD {linkedPrescription.pd}{' '}
                {linkedPrescription.pdRight &&
                  ' · OD ' + linkedPrescription.pdRight + ' / OS ' + linkedPrescription.pdLeft}
              </strong>
            )}
          </div>
          <OrderPrescription rx={linkedPrescription} embedded />
          <SendDocument kind="rx" id={linkedPrescription._id} />
          {priorRx && (
            <details className="text-xs text-th-secondary border-y border-th-border py-2">
              <summary className="cursor-pointer font-medium">
                {uiT('Compare previous Rx', 'पिछला पर्चा देखें')} · {date(priorVisit.visitDate)}
              </summary>
              <div className="pt-2 space-y-1 text-th-text">
                <OrderPrescription rx={priorRx} embedded />
                {priorRx.pd && <p>PD {priorRx.pd} mm</p>}
              </div>
            </details>
          )}
          {linkedPrescription.problems && (
            <p>
              <span className="text-th-secondary">{uiT('Problems', 'समस्या')} · </span>
              {linkedPrescription.problems}
            </p>
          )}
          {linkedPrescription.notes && (
            <p>
              <span className="text-th-secondary">{uiT('Notes', 'नोट्स')} · </span>
              {linkedPrescription.notes}
            </p>
          )}
        </>
      ),
    });
  if (linkedOrder) {
    const o = linkedOrder;
    const shipping = o.deliveries?.[0];
    const status = o.status as keyof typeof icons;
    const Status = icons[status] || Package;
    panels.push({
      key: 'orders',
      title: orderTitle,
      label: uiT('Order', 'ऑर्डर'),
      edit: openOrderEdit,
      content: (
        <>
          <div className="flex items-center gap-2 justify-between text-xs">
            <Link className="customer-record-link" to={orderUrl(o)}>
              {ref(o)}
            </Link>
            <span
              className={
                'flex gap-1.5 items-center px-2 py-1 rounded-md font-semibold ' + colors[status]
              }
            >
              <Status size={15} />
              {status}
            </span>
          </div>
          {[
            {
              icon: Glasses,
              label: uiT('Frame', 'फ्रेम'),
              text: [o.frameBrand, o.frameModel, o.frameColor, o.frameSize, o.frame]
                .filter(Boolean)
                .join(' · '),
              qty: o.quantity,
              price: o.framePrice,
              expiry: '',
            },
            ...(o.extraFrames || []).map((f: any) => ({
              icon: Glasses,
              label: uiT('Frame', 'फ्रेम'),
              text: [f.brand, f.model, f.color, f.sku].filter(Boolean).join(' · '),
              qty: f.qty,
              price: f.price,
              expiry: '',
            })),
            ...(o.lensDetails?.length ? o.lensDetails : [{}]).map((l: any, i: number) => ({
              icon: Layers,
              label: uiT('Lens', 'लेंस'),
              qty: l.qty,
              price: i ? l.price : o.lensPrice,
              expiry: l.expiry,
              text: [
                i ? l.brand : o.lensBrand,
                i
                  ? [
                      l.design,
                      l.eye === 'Right'
                        ? uiT('Right OD · half pair', 'दायाँ OD · आधा जोड़ा')
                        : l.eye === 'Left'
                          ? uiT('Left OS · half pair', 'बायाँ OS · आधा जोड़ा')
                          : '',
                      ...(l.features || []),
                      l.layers,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : displayLensType(o.lensType),
                i ? l.index : o.lensIndex,
                i ? l.coating : o.coating,
                i ? l.sku : o.lens,
              ]
                .filter(Boolean)
                .join(' · '),
            })),
            ...(o.accessories || []).map((a: string, i: number) => {
              const data = o.accessoryDetails?.[i]?.name === a ? o.accessoryDetails[i] : undefined;
              return {
                icon: ShoppingCart,
                label: uiT('Accessory', 'एक्सेसरी'),
                text: a,
                qty: data?.qty,
                price: data?.price,
                expiry: '',
              };
            }),
          ].map(({ icon: Icon, label, text, price, qty, expiry }, i) =>
            text || price > 0 ? (
              <div className="flex items-start gap-2" key={i}>
                <Icon size={17} className="shrink-0 mt-0.5 text-th-secondary" />
                <div className="flex-1">
                  <div className="text-xs text-th-secondary">
                    {label}
                    {qty > 1 && ' × ' + qty}
                  </div>
                  <strong className="font-semibold">{text || '—'}</strong>
                  {expiry && (
                    <div
                      className={
                        'text-xs mt-1 ' +
                        (expiry < todayStr() ? 'text-red-500' : 'text-th-secondary')
                      }
                    >
                      {expiry < todayStr() ? uiT('Expired', 'समाप्त') : uiT('Expires', 'समाप्ति')} ·{' '}
                      {date(expiry)}
                    </div>
                  )}
                </div>
                {price > 0 && <span>{money(price * (qty || 1))}</span>}
              </div>
            ) : null
          )}
          <dl className="space-y-1.5 empty:hidden border-t border-th-border pt-3">
            {[
              [uiT('Coating cost', 'कोटिंग लागत'), o.coatingPrice > 0 && money(o.coatingPrice)],
              [uiT('Lab', 'लैब'), o.labAssigned],
              [uiT('Lab due', 'लैब तिथि'), o.labExpectedDate && date(o.labExpectedDate)],
              [
                uiT('Delivery due', 'डिलीवरी तिथि'),
                (o.deliveryDate || shipping?.expectedDeliveryDate) &&
                  date(o.deliveryDate || shipping?.expectedDeliveryDate),
              ],
              [uiT('Delivery address', 'डिलीवरी पता'), shipping?.address],
              [uiT('Delivery status', 'डिलीवरी स्थिति'), shipping?.status],
              [
                uiT('Delivered', 'डिलीवर हुआ'),
                (o.actualDeliveryDate || shipping?.actualDeliveryDate) &&
                  date(o.actualDeliveryDate || shipping?.actualDeliveryDate),
              ],
              [uiT('Lab remarks', 'लैब टिप्पणी'), o.labRemarks],
            ].map(([label, value]) =>
              value ? (
                <div className="flex justify-between gap-3" key={label}>
                  <dt className="text-th-secondary shrink-0">{label}</dt>
                  <dd className="text-right font-medium">{value}</dd>
                </div>
              ) : null
            )}
          </dl>
          <div className="mt-auto flex flex-wrap justify-between items-center gap-x-3">
            {status === 'Ready' ? (
              <button className={primary} onClick={() => navigate('/pickup?orderId=' + o._id)}>
                {uiT('Open pickup', 'पिकअप खोलें')}
              </button>
            ) : (
              status !== 'Cancelled' && (
                <button
                  className={link}
                  onClick={() => navigate('/customers/' + id + '/create-visit?repeat=' + o._id)}
                >
                  <Repeat size={15} />
                  {uiT('Repeat order', 'फिर ऑर्डर करें')}
                </button>
              )
            )}
            <button className={link} onClick={() => navigate(orderUrl(o))}>
              {uiT('View order', 'ऑर्डर देखें')}
              <ChevronRight size={15} />
            </button>
          </div>
        </>
      ),
    });
  }
  if (linkedBill) {
    const bill = linkedBill,
      cancelled = bill.status === 'Cancelled';
    panels.push({
      key: 'bills',
      title: billTitle,
      label: uiT('Bill', 'बिल'),
      edit: cancelled ? undefined : openBillEdit,
      content: (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <Link className="customer-record-link" to={billUrl(bill)}>
              {bill.billNumber}
            </Link>
            {cancelled ? (
              uiT('Cancelled', 'रद्द')
            ) : (
              <div className="flex items-center gap-2">
                <SendDocument kind="bill" id={bill._id} />
                <button
                  onClick={() => download(bill)}
                  className="inline-flex gap-1 items-center hover:underline font-medium"
                >
                  <Download size={15} />
                  PDF
                </button>
              </div>
            )}
          </div>
          <ul className="divide-y divide-th-border [&_strong]:whitespace-nowrap">
            {bill.items?.map((it: any, i: number) => (
              <li key={i} className="flex justify-between items-start gap-2 py-1.5">
                <div>
                  {displayBillItem(it.description)}
                  {it.quantity != null && it.unitPrice != null && (
                    <div className="text-xs text-th-secondary">
                      {it.quantity} × {money(it.unitPrice)}
                    </div>
                  )}
                </div>
                <strong>{money(it.total ?? it.quantity * it.unitPrice)}</strong>
              </li>
            ))}
          </ul>
          <DiscountSummary entries={bill.discountDetails} />
          <dl className="border-t border-th-border pt-3 space-y-1.5 tabular-nums">
            {[
              [uiT('Subtotal', 'उप-योग'), bill.subtotal],
              [uiT('Total discounts', 'कुल छूट'), -bill.discount],
              [uiT('GST', 'जीएसटी'), bill.tax],
            ].map(([label, value]) =>
              value ? (
                <div className="flex justify-between text-th-secondary" key={label}>
                  <dt>{label}</dt>
                  <dd>{money(value)}</dd>
                </div>
              ) : null
            )}
            <div className="flex justify-between font-bold">
              <dt>{uiT('Total', 'कुल')}</dt>
              <dd>{money(bill.totalAmount)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>{uiT('Paid', 'भुगतान')}</dt>
              <dd>{money(bill.advancePaid || 0)}</dd>
            </div>
          </dl>
          {!!bill.payments?.length && (
            <details className="text-xs">
              <summary className="cursor-pointer font-medium">
                {uiT('Payment history', 'भुगतान इतिहास')} ({bill.payments.length})
              </summary>
              {bill.payments.map((p: any) => (
                <div className="flex justify-between gap-2 pt-2" key={p._id}>
                  <span className="text-th-secondary">
                    {date(p.paymentDate)} · {p.paymentMode}
                  </span>
                  <strong>{money(p.amount)}</strong>
                </div>
              ))}
            </details>
          )}
          {!cancelled && (
            <div className="flex items-center flex-wrap gap-2 justify-between mt-auto bg-th-elevated p-3 rounded-lg">
              <div>
                <div className="text-xs text-th-secondary">{uiT('Balance due', 'बकाया')}</div>
                <strong className="text-lg tabular-nums">{money(bill.pendingAmount || 0)}</strong>
              </div>
              {bill.pendingAmount > 0 && (
                <button className={primary} onClick={() => collect(bill)}>
                  {uiT('Collect', 'भुगतान लें')}
                </button>
              )}
            </div>
          )}
        </>
      ),
    });
  }
  const editor = !selectedVisit
    ? null
    : editingVisit
      ? {
          title: visitTitle,
          save: handleVisitSave,
          cancel: () => setEditingVisit(false),
          fields: (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="visit-date" className={labelCls}>
                    {uiT('Visit Date', 'विज़िट तिथि')}
                  </label>
                  <input
                    id="visit-date"
                    type="date"
                    required
                    className={inputCls}
                    value={editVisitForm.visitDate || ''}
                    onChange={(e) =>
                      setEditVisitForm({ ...editVisitForm, visitDate: e.target.value })
                    }
                  />
                </div>
                <div>
                  <label htmlFor="visit-type" className={labelCls}>
                    {uiT('Visit Type', 'विज़िट प्रकार')}
                  </label>
                  <select
                    id="visit-type"
                    className={inputCls}
                    value={editVisitForm.visitType || 'new'}
                    onChange={(e) =>
                      setEditVisitForm({ ...editVisitForm, visitType: e.target.value })
                    }
                  >
                    <option value="new">{uiT('New glasses', 'नया चश्मा')}</option>
                    {selectedVisit?.visitType === 'direct_sell' && (
                      <option value="direct_sell">{visitLabel('direct_sell', uiT)}</option>
                    )}
                    <option value="frame_change">{uiT('Frame Change', 'फ्रेम बदलाव')}</option>
                    <option value="new_lens">{uiT('New Lens', 'नया लेंस')}</option>
                    <option value="contact_lens">{uiT('Contact Lens', 'कॉन्टैक्ट लेंस')}</option>
                    <option value="service">{uiT('Service', 'सेवा')}</option>
                    <option value="other">{uiT('Other', 'अन्य')}</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="visit-doctor" className={labelCls}>
                  {uiT('Doctor Name', 'डॉक्टर का नाम')}
                </label>
                <input
                  id="visit-doctor"
                  className={inputCls}
                  value={editVisitForm.doctorName || ''}
                  onChange={(e) =>
                    setEditVisitForm({ ...editVisitForm, doctorName: e.target.value })
                  }
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="visit-remarks" className={labelCls}>
                  {uiT('Remarks', 'टिप्पणी')}
                </label>
                <textarea
                  id="visit-remarks"
                  className={inputCls}
                  rows={2}
                  value={editVisitForm.remarks || ''}
                  onChange={(e) => setEditVisitForm({ ...editVisitForm, remarks: e.target.value })}
                />
              </div>
            </div>
          ),
        }
      : editingRx
        ? {
            title: rxTitle,
            save: handleRxSave,
            cancel: () => setEditingRx(false),
            fields: (
              <div className="space-y-3">
                <PrescriptionEditor
                  rx={editRxForm}
                  onChange={(side, eye) => setEditRxForm({ ...editRxForm, [side]: eye })}
                />
                <PrescriptionDetails
                  value={editRxForm}
                  onChange={(patch) => setEditRxForm({ ...editRxForm, ...patch })}
                />
              </div>
            ),
          }
        : editingOrder
          ? {
              title: orderTitle,
              save: handleOrderSave,
              cancel: () => setEditingOrder(false),
              fields: (
                <div className="grid gap-3 md:grid-cols-3">
                  {[
                    {
                      label: uiT('Frame', 'फ्रेम'),
                      fields: [
                        ['frame', 'Frame', 'फ्रेम'],
                        ['frameBrand', 'Brand', 'ब्रांड'],
                        ['frameModel', 'Model', 'मॉडल'],
                        ['frameColor', 'Color', 'रंग'],
                        ['frameSize', 'Size', 'आकार'],
                        ['framePrice', 'Price ₹', 'मूल्य ₹', 'number'],
                        ['quantity', 'Quantity', 'मात्रा', 'number'],
                      ],
                    },
                    {
                      label: uiT('Lens', 'लेंस'),
                      fields: [
                        ['lens', 'Lens', 'लेंस'],
                        ['lensBrand', 'Brand', 'ब्रांड'],
                        ['lensType', 'Type', 'प्रकार'],
                        ['lensIndex', 'Index', 'इंडेक्स'],
                        ['lensPrice', 'Price ₹', 'मूल्य ₹', 'number'],
                        ['coating', 'Coating', 'कोटिंग'],
                        ['coatingPrice', 'Coating ₹', 'कोटिंग ₹', 'number'],
                      ],
                    },
                    {
                      label: uiT('Lab & delivery', 'लैब और डिलीवरी'),
                      fields: [
                        ['labAssigned', 'Lab', 'लैब'],
                        ['labExpectedDate', 'Lab due', 'लैब तिथि', 'date'],
                        ['deliveryDate', 'Delivery', 'डिलीवरी', 'date'],
                        ['accessories', 'Accessories', 'सहायक'],
                        ['labRemarks', 'Lab remarks', 'लैब टिप्पणी'],
                      ],
                    },
                  ].map((group) => (
                    <fieldset key={group.label} className="bg-th-elevated min-w-0 rounded-lg p-3">
                      <h4 className="font-bold mb-2 text-sm">{group.label}</h4>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                        {group.fields.map(([key, en, hi, type]) => (
                          <label
                            key={key}
                            className={
                              'min-w-0 ' +
                              (key === 'labRemarks' ||
                              key === 'accessories' ||
                              type === 'date' ||
                              key === 'labAssigned'
                                ? 'col-span-2'
                                : '')
                            }
                          >
                            <span className="text-xs text-th-secondary block mb-1">
                              {uiT(en, hi)}
                            </span>
                            <input
                              className="w-full min-w-0 h-9 rounded-md bg-th-surface border border-th-border px-2 text-sm focus:border-[#1ed760] outline-none"
                              type={type || 'text'}
                              min={type === 'number' ? (key === 'quantity' ? 1 : 0) : undefined}
                              step={type === 'number' && key !== 'quantity' ? '0.01' : undefined}
                              required={type === 'number'}
                              value={editOrderForm[key] ?? ''}
                              onChange={(e) =>
                                setEditOrderForm({ ...editOrderForm, [key]: e.target.value })
                              }
                            />
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  ))}
                </div>
              ),
            }
          : editingBill
            ? {
                title: billTitle,
                save: handleBillSave,
                cancel: () => setEditingBill(false),
                fields: (
                  <div className="space-y-3">
                    <div className="space-y-2">
                      {(editBillForm.items || []).map((it: any, idx: number) => (
                        <div key={idx} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                          <input
                            className={`${inputCls} min-w-0 basis-full sm:flex-1`}
                            placeholder={uiT('Item name', 'आइटम का नाम')}
                            aria-label={uiT('Item', 'आइटम')}
                            required
                            value={displayBillItem(it.description)}
                            onChange={(e) => updateBillItem(idx, 'description', e.target.value)}
                          />
                          <input
                            type="number"
                            inputMode="numeric"
                            className={`${inputCls} min-w-0 w-14 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
                            placeholder="Qty"
                            aria-label={uiT('Quantity', 'मात्रा')}
                            required
                            min="1"
                            value={it.quantity}
                            onChange={(e) => updateBillItem(idx, 'quantity', e.target.value)}
                          />
                          <input
                            type="number"
                            inputMode="numeric"
                            className={`${inputCls} min-w-0 w-20 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
                            placeholder={uiT('Price', 'मूल्य')}
                            aria-label={uiT('Price', 'मूल्य')}
                            required
                            min="0"
                            step="0.01"
                            value={it.unitPrice}
                            onChange={(e) => updateBillItem(idx, 'unitPrice', e.target.value)}
                          />
                          <span className="text-base font-semibold text-th-text w-20 text-right">
                            {money((Number(it.quantity) || 0) * (Number(it.unitPrice) || 0))}
                          </span>
                          {editBillForm.items.length > 1 && (
                            <button
                              type="button"
                              aria-label={uiT('Remove item', 'हटाएं')}
                              onClick={() => removeBillItem(idx)}
                              className="p-1 hover:bg-red-500/10 rounded text-red-400 transition-colors"
                            >
                              <X size={12} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={addBillItem}
                      className="flex items-center gap-1 text-sm font-semibold px-4 py-2 rounded-lg bg-th-hover text-th-secondary hover:text-th-text transition-colors"
                    >
                      <Plus size={11} /> {uiT('Add Item', 'आइटम जोड़ें')}
                    </button>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="visit-discount" className={labelCls}>
                          {uiT('Discount', 'छूट')}
                        </label>
                        <input
                          id="visit-discount"
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.01"
                          className={`${inputCls} [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
                          value={editBillForm.discount ?? ''}
                          onChange={(e) =>
                            setEditBillForm((f: any) => ({ ...f, discount: e.target.value }))
                          }
                        />
                      </div>
                      <div>
                        <label htmlFor="visit-gst" className={labelCls}>
                          {uiT('GST', 'जीएसटी')}
                        </label>
                        <input
                          id="visit-gst"
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.01"
                          className={`${inputCls} [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
                          value={editBillForm.tax ?? ''}
                          onChange={(e) =>
                            setEditBillForm((f: any) => ({ ...f, tax: e.target.value }))
                          }
                        />
                      </div>
                    </div>
                  </div>
                ),
              }
            : null;
  const tabs = [
    { key: 'overview', label: uiT('Overview', 'अवलोकन'), icon: User },
    {
      key: 'visits',
      label: `${uiT('Visits', 'विज़िट')} (${visits.length})`,
      icon: sections.visits.icon,
    },
    {
      key: 'prescriptions',
      label: `${uiT('Rx', 'प्रिस्क्रिप्शन')} (${prescriptions.length})`,
      icon: sections.prescriptions.icon,
    },
    { key: 'bills', label: `${uiT('Bills', 'बिल')} (${bills.length})`, icon: sections.bills.icon },
    {
      key: 'orders',
      label: `${uiT('Orders', 'ऑर्डर')} (${orders.length})`,
      icon: sections.orders.icon,
    },
  ] as const;

  const { due, billed, priority } = billSummary(bills);
  const unpaid = priority.filter((b) => b.status !== 'Cancelled' && b.pendingAmount > 0);
  const active = orders.filter((o) => !['Delivered', 'Cancelled'].includes(o.status));
  const overview = tab === 'overview';
  const query = search.trim().toLowerCase();
  const byVisit = new Map(visits.map((v) => [v._id, v]));
  const matching = (values: unknown[]) =>
    !query || values.filter(Boolean).join(' ').toLowerCase().includes(query);
  const create = () => navigate('/customers/' + id + '/create-visit');
  const collect = (bill: any) => navigate('/collect?billId=' + encodeURIComponent(bill._id));
  const visitLink = (item: any) => {
    const visit = byVisit.get(getVisitId(item.visitId));
    return (
      visit && (
        <button className={link} onClick={() => openVisitDetail(visit, item._id)}>
          {uiT('View visit', 'विज़िट देखें')} <ChevronRight size={15} />
        </button>
      )
    );
  };
  function orderUrl(order: { _id: string }) {
    return '/orders?' + new URLSearchParams({ search: ref(order), orderId: order._id });
  }
  function billUrl(bill: { _id: string }) {
    return '/bills?' + new URLSearchParams({ customerId: id!, billId: bill._id });
  }
  function showTab(key: typeof tab) {
    const bar = tabBar.current;
    if (bar && bar.getBoundingClientRect().top < 64) {
      bar.scrollIntoView({
        block: 'start',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth',
      });
    }
    setSearch('');
    setTab(key);
    setLimit(25);
    setSearchParams(key === 'overview' ? {} : { tab: key }, { replace: true });
  }
  async function download(bill: any) {
    try {
      const [{ downloadBillPdf }, { settingsService }] = await Promise.all([
        import('../utils/pdf'),
        import('../services'),
      ]);
      const res = await settingsService.get();
      if (!res.success) throw new Error();
      downloadBillPdf(bill, customer, res.data || {});
    } catch {
      toast.error(uiT('Could not download bill', 'बिल डाउनलोड नहीं हुआ'));
    }
  }
  const visitRows = visits.filter((v) =>
    matching([
      date(v.visitDate),
      toDateKey(v.visitDate),
      purpose(v),
      ...(index.orders.get(v._id) || []).flatMap((o) => [
        o.status,
        ref(o),
        o.frame,
        o.frameBrand,
        o.frameModel,
        o.lens,
        o.lensType,
        o.lensBrand,
        o.accessories?.join(' '),
      ]),
      ...(index.bills.get(v._id) || []).flatMap((b) => [
        b.billNumber,
        ...(b.items || []).map((i: any) => i.description),
      ]),
      ...(index.rx.get(v._id) || []).flatMap((r) => ['Rx', r.notes, r.problems]),
      v.doctorName,
      v.remarks,
    ])
  );
  const rxDate = (p: any) => byVisit.get(getVisitId(p.visitId))?.visitDate || p.createdAt;
  const rxRows = prescriptions
    .filter((p) => {
      const visit = byVisit.get(getVisitId(p.visitId));
      return matching([
        date(rxDate(p)),
        rxDate(p)?.slice(0, 10),
        visit?.doctorName,
        visit && purpose(visit),
        p.notes,
        p.problems,
        p.pd,
      ]);
    })
    .sort((a, b) => Date.parse(rxDate(b)) - Date.parse(rxDate(a)));
  const orderRows = (overview ? active : orders).filter((o) =>
    matching([
      ref(o),
      o.status,
      o.frame,
      o.frameBrand,
      o.frameModel,
      o.lensBrand,
      o.lensType,
      o.labAssigned,
      date(o.createdAt),
    ])
  );
  const billRows = (overview ? unpaid : bills).filter((b) =>
    matching([
      b.billNumber,
      b.status,
      date(b.createdAt),
      b.items?.map((i: any) => i.description).join(' '),
      b.totalAmount,
    ])
  );
  function section(
    key: Exclude<typeof tab, 'overview'>,
    heading: string,
    rows: any[],
    preview: number,
    render: (item: any) => React.ReactNode
  ) {
    if (!overview && key !== tab) return null;

    return (
      <section className={'customer-section customer-' + key}>
        <header className="customer-section-title">
          <SectionTitle kind={key}>{heading}</SectionTitle>
          {overview &&
          (rows.length > 0 ||
            (key === 'orders' && orders.length > 0) ||
            (key === 'bills' && bills.length > 0)) ? (
            <button
              aria-label={uiT('See all', 'सभी देखें') + ' · ' + heading}
              className="ml-auto min-h-10 inline-flex items-center justify-end gap-1 text-xs font-medium text-th-secondary hover:text-th-text shrink-0"
              onClick={() => showTab(key)}
            >
              {uiT('See all', 'सभी देखें')} <ChevronRight size={14} />
            </button>
          ) : (
            <span className="ml-auto text-sm tabular-nums text-th-secondary">{rows.length}</span>
          )}
        </header>
        {!rows.length ? (
          <div className="p-4 text-sm text-th-secondary">
            {query
              ? uiT('No matches', 'कोई परिणाम नहीं')
              : overview && key === 'orders'
                ? uiT('No open orders', 'कोई खुला ऑर्डर नहीं')
                : overview && key === 'bills'
                  ? uiT('No balance due', 'कोई बकाया नहीं')
                  : uiT('No records yet', 'अभी कोई रिकॉर्ड नहीं')}
          </div>
        ) : (
          <div className="customer-entries">
            {rows.slice(0, overview ? preview : limit).map((item) => (
              <div key={item._id} className="px-4 py-3 text-sm">
                {render(item)}
              </div>
            ))}
          </div>
        )}
        {!overview && rows.length > limit && (
          <button
            className={link + ' w-full justify-center'}
            onClick={() => setLimit((n) => n + 25)}
          >
            {uiT('Show more', 'और देखें')}
          </button>
        )}
      </section>
    );
  }

  return (
    <div className="customer-profile max-w-[1280px] mx-auto pb-12 text-th-text [overflow-wrap:anywhere]">
      <div className="flex justify-between items-center gap-2 py-3">
        <button
          className="text-th-secondary hover:text-th-text flex items-center gap-2 min-h-11 text-sm"
          onClick={() => navigate('/customers')}
        >
          <ArrowLeft size={17} />
          {uiT('Customers', 'ग्राहक')}
        </button>
        <div className="flex gap-2">
          <button
            className={action}
            onClick={openEdit}
            aria-label={uiT('Edit profile', 'प्रोफ़ाइल संपादित करें')}
          >
            <Edit3 size={16} />
            <span className="hidden sm:inline">
              {uiT('Edit profile', 'प्रोफ़ाइल संपादित करें')}
            </span>
          </button>
          <button className={primary} onClick={create}>
            <Plus size={18} />
            {uiT('New visit', 'नई विज़िट')}
          </button>
        </div>
      </div>
      <CustomerBanner
        customer={customer}
        due={due}
        onSelect={showTab}
        stats={[
          [uiT('Last visit', 'पिछली विज़िट'), date(visits[0]?.visitDate), 'visits'],
          [uiT('Active orders', 'सक्रिय ऑर्डर'), active.length, 'orders'],
          [uiT('Total billed', 'कुल बिल'), money(billed), 'bills'],
          [uiT('Balance due', 'बकाया'), money(due), 'bills'],
        ]}
      />
      <nav
        ref={tabBar}
        aria-label={uiT('Customer history', 'ग्राहक इतिहास')}
        className="customer-tabs"
      >
        <span
          aria-hidden="true"
          className="customer-tab-marker"
          style={{ transform: 'translateX(' + tabs.findIndex((t) => t.key === tab) * 100 + '%)' }}
        />
        {tabs.map(({ key, label, icon: Icon }) => (
          <button key={key} aria-pressed={tab === key} onClick={() => showTab(key)}>
            <Icon size={17} aria-hidden="true" />
            {key === 'prescriptions' ? 'Rx' : label.split(' (')[0]}
          </button>
        ))}
      </nav>
      <div key={tab} className="customer-panel">
        {!overview && (
          <div className="flex gap-2 items-center rounded-lg border border-th-border bg-th-surface px-3 mb-4 focus-within:border-[#1ed760]">
            <Search size={17} />
            <input
              type="search"
              aria-label={uiT('Search history', 'इतिहास खोजें')}
              placeholder={uiT('Search', 'खोजें') + ' ' + tabs.find((t) => t.key === tab)?.label}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setLimit(25);
              }}
              className="w-full h-11 bg-transparent text-sm outline-none"
            />
          </div>
        )}
        <div className={overview ? 'customer-overview' : 'customer-history'}>
          <div className="space-y-5 min-w-0">
            {section(
              'prescriptions',
              overview
                ? uiT('Latest prescription', 'नवीनतम प्रिस्क्रिप्शन')
                : uiT('Prescriptions', 'प्रिस्क्रिप्शन'),
              rxRows,
              1,
              (p) => {
                const visit = byVisit.get(getVisitId(p.visitId));
                const doctor = visit?.doctorName?.trim();
                return (
                  <div className="customer-rx">
                    <div className="flex flex-wrap gap-x-3 justify-between items-center">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                        <strong className="text-[15px]">{date(rxDate(p))}</strong>
                        {visit && (
                          <span className="text-th-secondary text-[13px]">{purpose(visit)}</span>
                        )}
                        {doctor && (
                          <span className="inline-flex min-w-0 items-center gap-1.5 text-[13px] font-medium">
                            <Stethoscope
                              size={15}
                              aria-hidden="true"
                              className="shrink-0 text-th-secondary"
                            />
                            <span className="[overflow-wrap:anywhere]">
                              <span className="sr-only">{uiT('Doctor', 'डॉक्टर')} </span>
                              {doctor}
                            </span>
                          </span>
                        )}
                      </div>
                      <div className="flex gap-3 items-center">
                        <SendDocument kind="rx" id={p._id} />
                        {visitLink(p)}
                      </div>
                    </div>
                    <OrderPrescription rx={p} embedded />
                    {(p.pd || p.pdRight || p.pdLeft || p.nearPD) && (
                      <div className="customer-pd">
                        {p.pd && (
                          <span>
                            PD <strong>{p.pd} mm</strong>
                          </span>
                        )}
                        {p.pdRight && (
                          <span>
                            {uiT('Right', 'दायाँ')} <strong>{p.pdRight}</strong>
                          </span>
                        )}
                        {p.pdLeft && (
                          <span>
                            {uiT('Left', 'बायाँ')} <strong>{p.pdLeft}</strong>
                          </span>
                        )}
                        {p.nearPD && (
                          <span>
                            {uiT('Near PD', 'पास का PD')} <strong>{p.nearPD}</strong>
                          </span>
                        )}
                      </div>
                    )}
                    {p.problems && (
                      <p>
                        <strong>{uiT('Problems', 'समस्या')}</strong> · {p.problems}
                      </p>
                    )}
                    {p.notes && (
                      <p>
                        <strong>{uiT('Notes', 'नोट्स')}</strong> · {p.notes}
                      </p>
                    )}
                  </div>
                );
              }
            )}
            {section(
              'visits',
              overview ? uiT('Recent visits', 'हाल की विज़िट') : uiT('Visits', 'विज़िट'),
              visitRows,
              4,
              (v) => {
                const linked = index.orders.get(v._id) || [],
                  invoices = index.bills.get(v._id) || [];
                const { order: o, bill: b } = visitRecords(linked, invoices);
                const rx = index.rx.get(v._id)?.[0];
                const due = invoices.reduce(
                  (n, b) => (b.status === 'Cancelled' ? n : n + (b.pendingAmount || 0)),
                  0
                );
                return (
                  <div className="customer-visit">
                    <span className="customer-visit-date">{date(v.visitDate)}</span>
                    <span className="customer-visit-main">
                      <span className="flex flex-wrap gap-2 items-center">
                        <button
                          className="customer-visit-open"
                          aria-label={purpose(v) + ' · ' + date(v.visitDate)}
                          onClick={() => openVisitDetail(v)}
                        >
                          <strong>{purpose(v)}</strong>
                        </button>
                        {rx && (
                          <span className={'customer-chip ' + sections.prescriptions.tone}>Rx</span>
                        )}
                      </span>
                      <ProductLines
                        order={o}
                        items={b?.items}
                        quantity={o?.quantity > 1 ? o.quantity : undefined}
                      />
                      {(linked.length > 0 || invoices.length > 0) && (
                        <span className="flex flex-wrap gap-x-4 gap-y-1">
                          {linked.map((order) => (
                            <Link
                              key={order._id}
                              className="customer-record-link"
                              to={orderUrl(order)}
                            >
                              {ref(order)}
                            </Link>
                          ))}
                          {invoices.map((bill) => (
                            <Link
                              key={bill._id}
                              className="customer-record-link"
                              to={billUrl(bill)}
                            >
                              {bill.billNumber || uiT('View bill', 'बिल देखें')}
                            </Link>
                          ))}
                        </span>
                      )}
                    </span>
                    <span className="customer-visit-amount">
                      {' '}
                      {o && (
                        <span
                          className={'customer-chip ' + colors[o.status as keyof typeof colors]}
                        >
                          {o.status}
                        </span>
                      )}
                      {invoices.length > 0 &&
                        (due > 0 ? (
                          <strong className="text-[rgb(var(--warning-text))]">
                            {money(due)} {uiT('due', 'बाकी')}
                          </strong>
                        ) : invoices.every((b) => b.status === 'Cancelled') ? (
                          uiT('Cancelled', 'रद्द')
                        ) : (
                          uiT('Paid', 'भुगतान हुआ')
                        ))}
                    </span>
                    <ChevronRight size={17} className="text-th-secondary" />
                  </div>
                );
              }
            )}
          </div>
          <div className="space-y-5 min-w-0">
            {section(
              'orders',
              overview ? uiT('Active orders', 'सक्रिय ऑर्डर') : uiT('Orders', 'ऑर्डर'),
              orderRows,
              3,
              (o) => {
                const Icon = icons[o.status as keyof typeof icons] || ShoppingCart;
                return (
                  <div className="space-y-1">
                    <div className="flex flex-wrap gap-2 items-center justify-between">
                      <Link className="customer-record-link" to={orderUrl(o)}>
                        {ref(o)}
                      </Link>
                      <strong
                        className={
                          'inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs ' +
                          colors[o.status as keyof typeof colors]
                        }
                      >
                        <Icon size={15} />
                        {o.status}
                      </strong>
                    </div>
                    <ProductLines order={o} quantity={o.quantity || 1} />
                    <p className="text-th-secondary text-xs">
                      {[
                        date(o.createdAt),
                        o.labAssigned,
                        o.deliveryDate && uiT('Delivery', 'डिलीवरी') + ' ' + date(o.deliveryDate),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      {visitLink(o)}
                      <button className={link + ' ml-auto'} onClick={() => navigate(orderUrl(o))}>
                        {uiT('View order', 'ऑर्डर देखें')}
                        <ChevronRight size={15} />
                      </button>
                    </div>
                  </div>
                );
              }
            )}
            {section(
              'bills',
              overview ? uiT('Unpaid bills', 'बकाया बिल') : uiT('Bills', 'बिल'),
              billRows,
              3,
              (b) => (
                <div>
                  <div className="flex justify-between gap-2 flex-wrap">
                    <Link className="customer-record-link" to={billUrl(b)}>
                      {b.billNumber}
                    </Link>
                    <strong>{money(b.totalAmount)}</strong>
                  </div>
                  <div className="flex justify-between text-xs text-th-secondary my-1 gap-2 flex-wrap">
                    <span>{date(b.createdAt)}</span>
                    {b.status === 'Cancelled' ? (
                      uiT('Cancelled', 'रद्द')
                    ) : b.pendingAmount > 0 ? (
                      <span className="text-amber-700 dark:text-amber-300">
                        {money(b.pendingAmount)} {uiT('due', 'बकाया')}
                      </span>
                    ) : (
                      uiT('Paid', 'भुगतान हुआ')
                    )}
                  </div>
                  <ProductLines items={b.items} />
                  <div className="flex items-center gap-3 flex-wrap mt-1">
                    {visitLink(b)}
                    {b.status !== 'Cancelled' && (
                      <>
                        <div className="ml-auto inline-flex shrink-0 items-center gap-2">
                          <SendDocument kind="bill" id={b._id} />
                          <button className={link} onClick={() => download(b)}>
                            <Download size={15} />
                            PDF
                          </button>
                        </div>
                        {b.pendingAmount > 0 && (
                          <button className={primary} onClick={() => collect(b)}>
                            {uiT('Collect', 'भुगतान लें')}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      </div>
      {/* ── Edit Profile Modal ── */}
      {editing &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
            onClick={() => setEditing(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={uiT('Edit profile', 'प्रोफ़ाइल संपादित करें')}
              className="bg-th-surface rounded-lg w-full max-w-2xl max-h-[90vh] flex flex-col shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex flex-wrap gap-2 items-center justify-between px-3 sm:px-6 py-4 border-b border-th-border">
                <h3 className="text-base font-bold text-th-text flex flex-wrap items-center gap-2">
                  <Edit3 size={15} className="text-[#1ed760]" />
                  {uiT('Edit Profile', 'प्रोफ़ाइल संपादित करें')}
                </h3>
                <button
                  onClick={() => setEditing(false)}
                  className="p-1.5 hover:bg-th-elevated rounded-full text-th-secondary hover:text-th-text transition-colors"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto scrollbar-none p-3 sm:p-6 space-y-4">
                <div className="bg-th-elevated rounded-lg p-4">
                  <h4 className="text-base font-bold text-th-text flex flex-wrap items-center gap-2 mb-3 pb-3 border-b border-th-border">
                    <User size={14} className="text-[#1ed760]" />{' '}
                    {uiT('Personal Info', 'व्यक्तिगत जानकारी')}
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className={labelCls}>{uiT('Name', 'नाम')} *</label>
                      <SmartSuggestInput
                        className={inputCls}
                        suggestions={nameSuggestions}
                        value={editForm.name || ''}
                        onChange={(value) => setEditForm({ ...editForm, name: value })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>{uiT('Age', 'आयु')}</label>
                      <input
                        type="number"
                        inputMode="numeric"
                        className={`${inputCls} [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
                        value={editForm.age ?? ''}
                        onChange={(e) => setEditForm({ ...editForm, age: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>{uiT('Gender', 'लिंग')}</label>
                      <select
                        className={inputCls}
                        value={editForm.gender || ''}
                        onChange={(e) => setEditForm({ ...editForm, gender: e.target.value })}
                      >
                        <option value="">{uiT('Select', 'चुनें')}</option>
                        <option value="Male">{uiT('Male', 'पुरुष')}</option>
                        <option value="Female">{uiT('Female', 'महिला')}</option>
                        <option value="Other">{uiT('Other', 'अन्य')}</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="bg-th-elevated rounded-lg p-4">
                  <h4 className="text-base font-bold text-th-text flex flex-wrap items-center gap-2 mb-3 pb-3 border-b border-th-border">
                    <Phone size={14} className="text-[#1ed760]" /> {uiT('Contact', 'संपर्क')}
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className={labelCls}>{uiT('Mobile', 'मोबाइल')} *</label>
                      <input
                        className={inputCls}
                        value={editForm.mobile || ''}
                        onChange={(e) => setEditForm({ ...editForm, mobile: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>{uiT('Alt Mobile', 'वैकल्पिक मोबाइल')}</label>
                      <input
                        className={inputCls}
                        value={editForm.alternateMobile || ''}
                        onChange={(e) =>
                          setEditForm({ ...editForm, alternateMobile: e.target.value })
                        }
                      />
                    </div>
                    <div>
                      <label className={labelCls}>{uiT('Email', 'ईमेल')}</label>
                      <input
                        type="email"
                        className={inputCls}
                        value={editForm.email || ''}
                        onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                      />
                    </div>
                  </div>
                </div>

                <div className="bg-th-elevated rounded-lg p-4">
                  <h4 className="text-base font-bold text-th-text flex flex-wrap items-center gap-2 mb-3 pb-3 border-b border-th-border">
                    <MapPin size={14} className="text-[#1ed760]" /> {uiT('Address', 'पता')}
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="md:col-span-2">
                      <label className={labelCls}>{uiT('Address', 'पता')}</label>
                      <textarea
                        className={inputCls}
                        rows={2}
                        value={editForm.address || ''}
                        onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>{uiT('City', 'शहर')}</label>
                      <SmartSuggestInput
                        className={inputCls}
                        suggestions={citySuggestions}
                        value={editForm.city || ''}
                        onChange={(value) => setEditForm({ ...editForm, city: value })}
                        showOnEmpty
                      />
                    </div>
                  </div>
                </div>

                <div className="bg-th-elevated rounded-lg p-4">
                  <h4 className="text-base font-bold text-th-text flex flex-wrap items-center gap-2 mb-3 pb-3 border-b border-th-border">
                    <TrendingUp size={14} className="text-[#1ed760]" /> {uiT('Tags', 'टैग')}
                  </h4>
                  <input
                    className={inputCls}
                    placeholder="tag1, tag2"
                    value={editForm.tags || ''}
                    onChange={(e) => setEditForm({ ...editForm, tags: e.target.value })}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 px-3 sm:px-6 py-4 border-t border-th-border">
                <button
                  onClick={() => setEditing(false)}
                  className="text-sm font-semibold px-5 py-2 rounded-lg bg-th-elevated text-th-secondary hover:bg-th-hover hover:text-th-text transition-colors"
                >
                  {uiT('Cancel', 'रद्द करें')}
                </button>
                <button
                  onClick={handleEditSave}
                  disabled={saving}
                  className="flex items-center gap-1.5 text-sm font-semibold px-5 py-2 rounded-lg bg-[#1ed760] text-black hover:bg-[#1ed760]/90 active:scale-95 transition-transform disabled:opacity-50"
                >
                  <Save size={13} /> {saving ? 'Saving...' : uiT('Save', 'सहेजें')}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {selectedVisit && (
        <VisitDialog
          key={selectedId}
          initialSection={
            focusId && linkedPrescription?._id === focusId
              ? 'prescriptions'
              : focusId && linkedBill?._id === focusId
                ? 'bills'
                : focusId && linkedOrder?._id === focusId
                  ? 'orders'
                  : undefined
          }
          heading={
            <>
              <div className="min-w-0">
                <h2 className="text-lg font-bold tracking-tight">{customer.name}</h2>
                <span className="text-xs text-th-secondary">
                  {[
                    customer.customerId,
                    customer.age && customer.age + ' ' + uiT('yrs', 'वर्ष'),
                    customer.city,
                  ]
                    .filter(Boolean)
                    .join(' · ')}{' '}
                  {customer.mobile && (
                    <>
                      {' '}
                      ·{' '}
                      <a href={'tel:' + customer.mobile} className="hover:underline">
                        {customer.mobile}
                      </a>
                    </>
                  )}
                </span>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm sm:border-l sm:border-th-border sm:pl-5">
                <span className="inline-flex items-center gap-2 font-semibold">
                  <Calendar size={16} />
                  {date(selectedVisit.visitDate)}
                </span>
                <span className="font-medium">{purpose(selectedVisit)}</span>
                {selectedVisit.doctorName && (
                  <span className="inline-flex items-center gap-2 text-th-secondary">
                    <Stethoscope size={16} />
                    {selectedVisit.doctorName}
                  </span>
                )}
              </div>
            </>
          }
          summary={
            <>
              {visits.length > 1 && (
                <div className="flex gap-1 mb-2 text-xs items-center justify-between text-th-secondary">
                  <button
                    disabled={selectedIndex >= visits.length - 1}
                    className="flex gap-1 items-center min-h-9 disabled:opacity-40"
                    onClick={() => openVisitDetail(visits[selectedIndex + 1])}
                  >
                    <ChevronLeft size={16} />
                    {uiT('Older visit', 'पुरानी विज़िट')}
                  </button>
                  <span>
                    {uiT('Visit', 'विज़िट')} {visits.length - selectedIndex} / {visits.length}
                  </span>
                  <button
                    disabled={selectedIndex <= 0}
                    className="flex gap-1 items-center min-h-9 disabled:opacity-40"
                    onClick={() => openVisitDetail(visits[selectedIndex - 1])}
                  >
                    {uiT('Newer visit', 'नई विज़िट')}
                    <ChevronRight size={16} />
                  </button>
                </div>
              )}
              {(visitBills.length > 1 || visitOrders.length > 1 || visitRx.length > 1) && (
                <select
                  className={inputCls + ' mb-2'}
                  aria-label={uiT('Linked records', 'जुड़े रिकॉर्ड')}
                  onChange={(e) => setFocusId(e.target.value)}
                  value={focusId}
                >
                  <option value="">{uiT('Linked records', 'जुड़े रिकॉर्ड')}</option>
                  {visitRx.map((p) => (
                    <option key={p._id} value={p._id}>
                      Rx · {date(p.createdAt)}
                    </option>
                  ))}
                  {visitOrders.map((o) => (
                    <option key={o._id} value={o._id}>
                      {ref(o)} · {o.status}
                    </option>
                  ))}
                  {visitBills.map((b) => (
                    <option key={b._id} value={b._id}>
                      {b.billNumber} · {money(b.totalAmount)}
                    </option>
                  ))}
                </select>
              )}
              {selectedVisit.remarks && (
                <p className="text-sm mb-3 whitespace-pre-line">
                  <span className="text-th-secondary">{uiT('Remarks', 'टिप्पणी')} · </span>
                  {selectedVisit.remarks}
                </p>
              )}
              {!panels.length && (
                <p className="text-th-secondary text-sm">
                  {uiT(
                    'No prescription, order or bill linked to this visit.',
                    'इस विज़िट से कोई प्रिस्क्रिप्शन, ऑर्डर या बिल नहीं जुड़ा है।'
                  )}
                </p>
              )}
            </>
          }
          panels={panels}
          editVisit={() => {
            openVisitDetail(selectedVisit, focusId);
            setEditingVisit(true);
          }}
          editor={editor}
          busy={savingVisit || savingOrder || savingRx || savingBill}
          close={() => setSelectedVisit(null)}
        />
      )}
    </div>
  );
}
