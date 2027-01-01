import { useFormCatalog } from '../hooks/useFormCatalog';
import {
  priceVisit,
  isHardcoat,
  layerCount,
  lensForVisit,
  optionsFor,
  lensLabel,
  money,
} from '../utils/visit';
import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import api from '../api';
import { useToast } from '../context/ToastContext';
import { useTranslate } from '../context/TranslateContext';
import PageSkeleton from '../components/PageSkeleton';
import Modal from '../components/Modal';
import CameraScanner from '../components/CameraScanner';
import { cleanEyeSet } from '../utils/rx';
import { useAuth } from '../context/AuthContext';
import OrderPrescription from '../components/OrderPrescription';
import {
  visitCart,
  stockLines,
  repeatProducts,
  type SavedOrder,
  type Frame,
  type Lens,
  type Accessory,
  type ManualItem,
} from '../utils/visitCart';
import type { Prescription, Customer, InventoryItem } from '../types';
import { formatDate, todayStr, shopDay, validCollectionDay } from '../utils/date';
import { ScanLine, Activity, ShoppingCart, CreditCard, CheckCircle } from 'lucide-react';
import PageHeader from '../components/NewvistePage/PageHeader';
import VisitStepper from '../components/NewvistePage/VisitStepper';
import VisitTypeSection from '../components/NewvistePage/VisitTypeSection';
import PrescriptionPanel from '../components/NewvistePage/PrescriptionPanel';
import OrderItems, { SuggestionNotice } from '../components/NewvistePage/OrderItems';
import BillingPanel from '../components/NewvistePage/BillingPanel';
import PaymentPanel from '../components/NewvistePage/PaymentPanel';
import {
  buildPaymentPayload,
  singleRow,
  splitTotal,
  type SplitRow,
} from '../utils/splitAllocation';
import ConfirmationDashboard from '../components/NewvistePage/ConfirmationDashboard';
import BottomNav from '../components/NewvistePage/BottomNav';

const blankRx = () => ({
  rightEye: { dv: {}, nv: {}, pc: {} },
  leftEye: { dv: {}, nv: {}, pc: {} },
  pdRight: '',
  pdLeft: '',
  pd: '',
  notes: '',
  problems: '',
});
export default function CustomerNewVisit() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { currentBranchId, user } = useAuth();
  const repeat = params.get('repeat') || '';
  const [reset, setReset] = useState(0);
  return (
    <VisitCheckout
      key={[id, repeat, currentBranchId, user?._id, reset].join(':')}
      id={id}
      repeat={repeat}
      restart={() => setReset((n) => n + 1)}
    />
  );
}
export function VisitCheckout({
  id,
  direct = false,
  onExit,
  onSaleSaved,
  repeat = '',
  restart,
}: {
  id?: string;
  direct?: boolean;
  onExit?: () => void;
  onSaleSaved?: (
    bill: Pick<import('../types').Bill, '_id' | 'totalAmount' | 'pendingAmount' | 'billNumber'>
  ) => void;
  repeat?: string;
  restart?: () => void;
}) {
  const { currentBranchId, user } = useAuth();
  const draftKey =
    id && user && currentBranchId
      ? 'visitDraft:v2:' + currentBranchId + ':' + user._id + ':' + id + ':' + repeat
      : '';
  const [previous, setPrevious] = useState<Prescription & { createdAt?: string }>();
  const [restored, setRestored] = useState(false);
  const [problem, setProblem] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const changed = useRef(false);
  const anchor = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const toast = useToast();
  const { uiT } = useTranslate();

  const [customer, setCustomer] = useState<Partial<Customer> | null>(
    direct ? { name: uiT('Walk-in customer', 'बिना पंजीकरण') } : null
  );
  const [loading, setLoading] = useState(!direct);
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState(direct ? 'billing' : 'service');
  const formOptions = useFormCatalog(step === 'order');

  const [visitType, setVisitType] = useState(direct ? 'direct_sell' : 'new');
  const [visitDate, setVisitDate] = useState(() => shopDay());
  const [visitDoctor, setVisitDoctor] = useState('');
  const [visitRemarks, setVisitRemarks] = useState('');

  const [usePrescription, setUsePrescription] = useState(false);
  const [prescription, setPrescription] = useState(blankRx);
  const [undoRx, setUndoRx] = useState<ReturnType<typeof blankRx>>();
  const [discard, setDiscard] = useState(false);
  const [frames, setOrderFrames] = useState<Frame[]>([]);
  const [lenses, setOrderLenses] = useState<Lens[]>([]);
  const [accessories, setOrderAccessories] = useState<Accessory[]>([]);
  const [manualItems, setManualItems] = useState<ManualItem[]>([]);
  // Tender rows are the source of truth for the payment; `advancePaid` and
  // `paymentMode` are derived from them.
  const [splits, setSplits] = useState<SplitRow[]>(singleRow());
  const [discountPercent, setDiscountPercent] = useState(0);
  const [discountAmount, setDiscountAmount] = useState(0);
  const [discountType, setDiscountType] = useState<'percent' | 'amount'>(
    direct ? 'amount' : 'percent'
  );
  const [ayushmanSpecs, setAyushmanSpecs] = useState(false);
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');

  const [suggestions, setSuggestions] = useState<InventoryItem[]>([]);
  const [suggestionsFor, setSuggestionsFor] = useState<{ type: 'frame'; idx: number } | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout>>();
  const searchRequest = useRef(0);
  const [scanCode, setScanCode] = useState('');
  const [scanning, setScanning] = useState(false);
  const scanRequest = useRef(0);
  const [scanModal, setScanModal] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const savingRef = useRef(false);

  const isServiceType = direct || visitType === 'service' || visitType === 'other';
  const orderFrames =
    isServiceType || ['new_lens', 'contact_lens'].includes(visitType) ? [] : frames;
  const orderLenses =
    isServiceType || visitType === 'frame_change'
      ? []
      : lenses.map((l) => lensForVisit(l, visitType));
  const orderAccessories = isServiceType ? [] : accessories;
  const hasOrder = Boolean(orderFrames.length || orderLenses.length || orderAccessories.length);
  const hasRx =
    !isServiceType &&
    usePrescription &&
    Boolean(
      prescription.pd ||
      prescription.notes.trim() ||
      prescription.problems.trim() ||
      [prescription.rightEye, prescription.leftEye].some((e) =>
        [e.dv, e.nv].some((r) =>
          Object.entries(r).some(([k, v]) => k !== 'auto' && v != null && String(v).trim())
        )
      )
    );
  const billItems = visitCart(orderFrames, orderLenses, orderAccessories, manualItems);
  const stock = stockLines(billItems);
  const steps = [
    {
      key: 'service',
      label: uiT('Visit & Rx', 'विज़िट व जाँच'),
      icon: Activity,
      desc: uiT('Visit type', 'विज़िट प्रकार'),
    },
    ...(!isServiceType
      ? [
          {
            key: 'order',
            label: uiT('Order', 'ऑर्डर'),
            icon: ShoppingCart,
            desc: uiT('Frame & lens', 'फ्रेम और लेंस'),
          },
        ]
      : []),
    {
      key: 'billing',
      label: uiT('Billing', 'बिलिंग'),
      icon: CreditCard,
      desc: uiT('Items & pricing', 'आइटम और मूल्य'),
    },
    {
      key: 'confirmation',
      label: uiT('Confirm', 'पुष्टि'),
      icon: CheckCircle,
      desc: uiT('Review & save', 'समीक्षा और सहेजें'),
    },
  ].filter((s) => !direct || s.key !== 'service');
  useEffect(() => {
    let active = true;
    if (!id) return;
    async function load() {
      try {
        const [c, rx, o] = await Promise.all([
          api.get<Customer>('/api/customers/' + id),
          api
            .get<(Prescription & { createdAt: string })[]>(
              '/api/prescriptions?customerId=' + id + '&limit=1'
            )
            .catch(() => null),
          repeat ? api.get<SavedOrder>('/api/orders/' + encodeURIComponent(repeat)) : null,
        ]);
        if (!active) return;
        if (!c.success || !c.data) throw Error();
        if (rx?.success) setPrevious(rx.data?.[0]);
        if (repeat) {
          const order = o?.data;
          if (
            !o?.success ||
            !order ||
            order.status === 'Cancelled' ||
            (typeof order.customerId === 'string' ? order.customerId : order.customerId._id) !== id
          )
            throw Error();
          const copy = repeatProducts(order);
          setVisitType(copy.type);
          setOrderFrames(copy.frames);
          setOrderLenses(copy.lenses);
          setOrderAccessories(copy.accessories);
        }
        setCustomer(c.data);
        try {
          const saved = draftKey && sessionStorage.getItem(draftKey);
          if (saved) {
            const d = JSON.parse(saved);
            setRestored(true);
            changed.current = true;
            setAyushmanSpecs(Boolean(d.ayushmanSpecs && c.data.isAyushman));
            if (['order', 'service', 'billing', 'confirmation'].includes(d.step)) setStep(d.step);
            if (d.visitType) setVisitType(d.visitType);
            if (d.visitDate) setVisitDate(d.visitDate);
            if (d.visitDoctor !== undefined) setVisitDoctor(d.visitDoctor);
            if (d.visitRemarks !== undefined) setVisitRemarks(d.visitRemarks);
            if (d.usePrescription !== undefined) setUsePrescription(d.usePrescription);
            if (d.prescription) setPrescription(d.prescription);
            if (d.orderFrames) setOrderFrames(d.orderFrames);
            if (d.orderLenses) setOrderLenses(d.orderLenses);
            if (d.orderAccessories) setOrderAccessories(d.orderAccessories);
            if (d.manualItems) setManualItems(d.manualItems);
            if (d.splits?.length) setSplits(d.splits);
            if (d.discountPercent !== undefined) setDiscountPercent(d.discountPercent);
            if (d.discountAmount !== undefined) setDiscountAmount(d.discountAmount);
            if (d.discountType) setDiscountType(d.discountType);
            if (d.deliveryAddress !== undefined) setDeliveryAddress(d.deliveryAddress);
            if (d.deliveryDate !== undefined) setDeliveryDate(d.deliveryDate);
          }
        } catch {
          /* Storage can be disabled. */
        }
      } catch {
        if (active) setLoadFailed(true);
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [id, draftKey, repeat]);
  useEffect(() => {
    if (!draftKey || loading || !customer || !changed.current || savingRef.current) return;
    const data = {
      step,
      visitType,
      visitDate,
      visitDoctor,
      visitRemarks,
      usePrescription,
      prescription,
      orderFrames: frames,
      orderLenses: lenses,
      orderAccessories: accessories,
      manualItems,
      splits,
      discountPercent,
      discountAmount,
      discountType,
      deliveryAddress,
      deliveryDate,
      ayushmanSpecs,
    };
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(data));
    } catch {
      /* Optional recovery. */
    }
  }, [
    draftKey,
    loading,
    customer,
    step,
    visitType,
    visitDate,
    visitDoctor,
    visitRemarks,
    usePrescription,
    prescription,
    frames,
    lenses,
    accessories,
    manualItems,
    splits,
    discountPercent,
    discountAmount,
    discountType,
    deliveryAddress,
    deliveryDate,
    ayushmanSpecs,
  ]);
  function clearDraft() {
    try {
      if (draftKey) sessionStorage.removeItem(draftKey);
    } catch {
      /* Optional recovery. */
    }
    changed.current = false;
  }
  function copyRx() {
    if (!previous) return;
    setUndoRx(prescription);
    const eye = (e: Prescription['rightEye']) => ({ dv: { ...e?.dv }, nv: { ...e?.nv }, pc: {} });
    setPrescription((p) => ({
      ...p,
      rightEye: eye(previous.rightEye),
      leftEye: eye(previous.leftEye),
      pd: previous.pd || '',
      pdRight: previous.pdRight || '',
      pdLeft: previous.pdLeft || '',
    }));
    setUsePrescription(true);
    toast.success(
      uiT('Previous readings copied. Check both eyes.', 'पिछले माप भरे गए। दोनों आँखें जाँचें।')
    );
  }
  function updateFrame(i: number, field: string, value: any) {
    setOrderFrames((prev) => prev.map((f, idx) => (idx === i ? { ...f, [field]: value } : f)));
  }

  function removeFrame(i: number) {
    setOrderFrames((prev) => prev.filter((_, idx) => idx !== i));
  }

  function updateLens(i: number, field: string, value: any) {
    setOrderLenses((prev) =>
      prev.map((l, idx) => {
        if (idx !== i) return l;
        if (field === 'coating' && isHardcoat(value))
          return { ...l, coating: value, layers: undefined };
        return { ...l, [field]: value };
      })
    );
  }

  function removeLens(i: number) {
    setOrderLenses((prev) => prev.filter((_, idx) => idx !== i));
  }

  function updateAccessory(i: number, field: string, value: any) {
    setOrderAccessories((prev) => prev.map((a, idx) => (idx === i ? { ...a, [field]: value } : a)));
  }

  function removeAccessory(i: number) {
    setOrderAccessories((prev) => prev.filter((_, idx) => idx !== i));
  }

  function updateBillItem(i: number, field: string, value: any) {
    const { source, index } = billItems[i];
    if (source === 'frame') return updateFrame(index, field, value);
    if (source === 'lens') return updateLens(index, field, value);
    if (source === 'accessory') return updateAccessory(index, field, value);
    setManualItems((items) =>
      items.map((item, j) => (j === index ? { ...item, [field]: value } : item))
    );
  }
  function removeBillItem(i: number) {
    const { source, index } = billItems[i];
    if (source === 'frame') return removeFrame(index);
    if (source === 'lens') return removeLens(index);
    if (source === 'accessory') return removeAccessory(index);
    if (direct && manualItems.length === 1) {
      setSplits(singleRow());
      setDiscountAmount(0);
      setDiscountPercent(0);
    }
    setManualItems((items) => items.filter((_, j) => j !== index));
  }
  const schemeUsed = customer?.ayushmanUsedYear === Number(todayStr().slice(0, 4));
  const canApplyScheme = customer?.isAyushman && customer.abhaNumber && !schemeUsed;
  function calcAyushmanDiscount() {
    if (!ayushmanSpecs || !canApplyScheme || isServiceType) return 0;
    const eligible = billItems
      .filter((i) => i.source === 'frame' || i.source === 'lens')
      .reduce((sum, i) => sum + i.price * i.qty, 0);
    return money(eligible * 0.5);
  }

  const overall = {
    mode: discountType,
    value: discountType === 'percent' ? discountPercent : discountAmount,
  };
  const pricing = priceVisit(billItems, overall, calcAyushmanDiscount());

  function check(key: string) {
    if (key === 'service') {
      if (!visitDate) return uiT('Choose a visit date.', 'विज़िट की तारीख भरें।');
      if (!isServiceType) {
        if ((prescription.pdRight || prescription.pdLeft) && !prescription.pd)
          return uiT(
            'Enter both PD values or clear both to enter a total.',
            'दोनों PD भरें या दोनों हटाकर कुल भरें।'
          );
        if (prescription.pd && !(Number(prescription.pd) > 0))
          return uiT('Check total PD.', 'कुल PD जाँचें।');
        try {
          cleanEyeSet(prescription.rightEye);
          cleanEyeSet(prescription.leftEye);
        } catch (e) {
          return (e as Error).message;
        }
      }
    }
    if (key === 'order') {
      if (
        [...orderFrames, ...orderLenses, ...orderAccessories].some(
          (item) => !Number.isFinite(item.price) || item.price < 0
        )
      )
        return uiT('Prices cannot be negative.', 'मूल्य ऋणात्मक नहीं हो सकता।');
      if (
        visitType === 'contact_lens' &&
        (!orderLenses.length || orderLenses.some((l) => !l.expiry || l.expiry < todayStr()))
      )
        return uiT(
          'Enter a current or future expiry date for every contact lens.',
          'हर कॉन्टैक्ट लेंस की समाप्ति तिथि भरें।'
        );
      if (orderFrames.some((f) => ![f.sku, f.brand, f.model].some((v) => v?.trim())))
        return uiT(
          'Enter a frame brand, model or SKU, or remove the empty frame.',
          'फ्रेम ब्रांड, मॉडल या SKU भरें या खाली फ्रेम हटाएँ।'
        );
      if (orderLenses.some((l) => l.layers?.trim() && !layerCount(l.layers)))
        return uiT(
          'Enter a layer count such as 2 or 10L, or leave it blank.',
          'लेयर की संख्या जैसे 2 या 10L भरें या खाली छोड़ें।'
        );
      if (
        orderLenses.some(
          (l) =>
            !(
              l.sku.trim() ||
              l.brand.trim() ||
              l.design ||
              l.features.length ||
              l.coating.trim() ||
              l.index.trim()
            )
        )
      )
        return uiT(
          'Enter the lens brand, design or SKU, or remove the empty lens.',
          'लेंस का विवरण भरें या खाली लेंस हटाएँ।'
        );
      if (orderAccessories.some((a) => !a.name.trim()))
        return uiT(
          'Enter an accessory name or remove the row.',
          'एक्सेसरी का नाम भरें या पंक्ति हटाएँ।'
        );
      if (!hasOrder && !hasRx && !manualItems.length)
        return uiT(
          'Add a product or go back to enter a prescription or choose Service.',
          'उत्पाद जोड़ें या पीछे जाकर जाँच या सेवा चुनें।'
        );
    }
    if (key === 'billing') {
      if (direct && !validCollectionDay(visitDate))
        return uiT('Choose today or an earlier sale date.', 'आज या पहले की बिक्री तारीख चुनें।');
      if (direct && pricing.subtotal <= 0)
        return uiT('Add an item with a price to make a sale.', 'कीमत के साथ आइटम जोड़ें।');
      if (manualItems.some((m) => !m.description.trim()))
        return uiT(
          'Name each bill item or remove the empty row.',
          'हर आइटम का नाम भरें या खाली पंक्ति हटाएँ।'
        );
      if (pricing.invalid || splits.some((r) => !Number.isFinite(r.amount) || r.amount < 0))
        return uiT('Check quantities, prices and discount limits.', 'मात्रा, मूल्य और छूट जाँचें।');
      const short = stock.find((s) => s.available != null && s.quantity > s.available);
      if (short)
        return short.sku + ' · ' + uiT('Available stock', 'उपलब्ध स्टॉक') + ' ' + short.available;
      if (splitTotal(splits) > 0 && !validCollectionDay(visitDate))
        return uiT(
          'Choose today or an earlier visit date to record payment.',
          'भुगतान के लिए आज या उससे पहले की विज़िट तारीख चुनें।'
        );
      if (money(splitTotal(splits)) > pricing.total)
        return uiT('Payment exceeds the total. Reduce the payment.', 'भुगतान बिल से अधिक है।');
      if (hasOrder && deliveryDate && deliveryDate < visitDate)
        return uiT('Delivery cannot precede the visit.', 'डिलीवरी विज़िट से पहले नहीं हो सकती।');
    }
    return '';
  }
  function goStep(next: string, focusId?: string) {
    if (savingRef.current) return false;
    const keys = steps.map((s) => s.key);
    const forward = keys.indexOf(next) > keys.indexOf(step) || next === step;
    const issue =
      forward &&
      keys
        .slice(0, keys.indexOf(next))
        .map((key) => ({ key, error: check(key) }))
        .find((v) => v.error);
    setProblem(issue ? issue.error : '');
    const target = issue ? issue.key : next;
    if (target !== step) {
      setStep(target);
      requestAnimationFrame(() => {
        const focusTarget = focusId && !issue ? document.getElementById(focusId) : null;
        if (focusTarget) {
          focusTarget.focus({ preventScroll: true });
          focusTarget.scrollIntoView({ block: 'start', behavior: 'instant' });
        } else anchor.current?.scrollIntoView({ block: 'start' });
      });
    }
    return !issue;
  }
  async function saveTransaction() {
    if (savingRef.current || !goStep('confirmation')) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const payload: any = { customerId: id };

      // Always create a visit record
      payload.visit = { visitType: visitType || 'new' };
      if (visitDate) payload.visit.visitDate = visitDate;
      if (visitDoctor) payload.visit.doctorName = visitDoctor;
      if (visitRemarks) payload.visit.remarks = visitRemarks;

      if (hasRx) {
        const rxRight = cleanEyeSet(prescription.rightEye);
        const rxLeft = cleanEyeSet(prescription.leftEye);
        payload.prescription = {
          rightEye: rxRight,
          leftEye: rxLeft,
          pd: prescription.pd || undefined,
          pdRight: prescription.pdRight || undefined,
          pdLeft: prescription.pdLeft || undefined,
          notes: prescription.notes || undefined,
          problems: prescription.problems || undefined,
        };
      }

      if (hasOrder) {
        const firstFrame = orderFrames[0] || { sku: '', brand: '', model: '', color: '', price: 0 };
        const firstLens = orderLenses[0] || {
          sku: '',
          brand: '',
          features: [],
          index: '',
          price: 0,
          coating: '',
        };
        // Retry unsaved values at checkout, including products entered via scan or repeat.
        payload.options = optionsFor(orderFrames, orderLenses, orderAccessories).filter(
          ({ field, value }) => !formOptions.hasOption(field, value)
        );
        payload.order = {
          quantity: orderFrames[0]?.qty ?? orderLenses[0]?.qty ?? 1,
          extraFrames: orderFrames.slice(1).map(({ sku, brand, model, color, price, qty }) => ({
            sku,
            brand,
            model,
            color,
            price,
            qty,
          })),
          accessoryDetails: orderAccessories.map(({ name, price, qty }) => ({ name, price, qty })),
          frame: firstFrame.sku || undefined,
          frameBrand: firstFrame.brand || undefined,
          frameModel: firstFrame.model || undefined,
          frameColor: firstFrame.color || undefined,
          framePrice: firstFrame.price || 0,
          lens: firstLens.sku || undefined,
          lensBrand: firstLens.brand || undefined,
          lensType: orderLenses.length ? lensLabel(firstLens) : undefined,
          lensDetails: orderLenses.map((l) => ({
            sku: l.sku,
            price: l.price,
            qty: l.qty ?? 1,
            brand: l.brand || '',
            features: l.features,
            coating: l.coating || '',
            layers: layerCount(l.layers) || undefined,
            index: l.index || '',
            eye: l.eye || 'Both',
            design: l.design || '',
            expiry: visitType === 'contact_lens' ? l.expiry : undefined,
          })),
          lensIndex: firstLens.index || undefined,
          lensPrice: firstLens.price || 0,
          coating: firstLens.coating || undefined,
          accessories: orderAccessories.map((a) => a.name).filter(Boolean),
          deliveryDate: deliveryDate || undefined,
        };
        if (visitType === 'frame_change') {
          delete payload.order.lens;
          delete payload.order.lensBrand;
          delete payload.order.lensType;
          delete payload.order.lensIndex;
          delete payload.order.lensPrice;
          delete payload.order.coating;
        }
        if (visitType === 'new_lens' || visitType === 'contact_lens') {
          delete payload.order.frame;
          delete payload.order.frameBrand;
          delete payload.order.frameModel;
          delete payload.order.frameColor;
          delete payload.order.framePrice;
        }
        if (visitType === 'contact_lens') delete payload.order.coating;
      }

      const stockList = stock.map(({ sku, quantity }) => ({ sku, quantity }));
      if (payload.order) payload.order.stockItems = stockList;
      else if (stockList.length) payload.stockItems = stockList;
      const validItems = billItems;
      if (validItems.length > 0) {
        payload.bill = {
          overall,
          items: validItems.map((i) => ({
            description: i.description,
            quantity: i.qty || 1,
            unitPrice: i.price,
            offer: i.offer,
          })),
          subtotal: pricing.subtotal,
          discount: pricing.discount,
          totalAmount: pricing.total,
          advancePaid,
          pendingAmount: money(pricing.total - advancePaid),
          ...(calcAyushmanDiscount() > 0
            ? { ayushmanApplied: true, ayushmanDiscount: calcAyushmanDiscount() }
            : {}),
        };
        // Legacy `amount` always carries the split total; `splits` only goes on
        // the wire for a genuine two-mode tender.
        payload.payment = buildPaymentPayload({
          rows: advancePaid > 0 ? splits.filter((r) => r.amount > 0) : splits,
          amountField: 'amount',
          modeField: 'mode',
        });
      }

      if (hasOrder && deliveryAddress.trim())
        payload.delivery = {
          address: deliveryAddress,
          expectedDeliveryDate: deliveryDate || undefined,
        };

      const res = await api.post('/api/workspace/transaction', payload);
      if (res.success) {
        toast.success(
          direct ? uiT('Sale saved', 'बिक्री सहेजी गई') : uiT('Visit saved', 'विज़िट सहेजी गई')
        );
        clearDraft();
        const resData = res.data as any;
        if (direct && onSaleSaved && resData?.bill?._id) return onSaleSaved(resData.bill);
        if (onExit) return onExit();
        navigate('/customers/' + id + '?visitId=' + (resData?.visit?._id || ''), { replace: true });
      } else {
        toast.error(res.message || 'Failed to save');
        savingRef.current = false;
        setSaving(false);
      }
    } catch (e: any) {
      toast.error(e.message || 'Something went wrong');
      savingRef.current = false;
      setSaving(false);
    }
  }

  useEffect(
    () => () => {
      clearTimeout(searchTimer.current);
      searchRequest.current++;
      scanRequest.current++;
    },
    [step]
  );
  function searchInventory(q: string, type: 'frame', idx: number) {
    clearTimeout(searchTimer.current);
    const ticket = ++searchRequest.current;
    setSuggestions([]);
    setSuggestionsFor(null);
    if (q.trim().length < 2) return;
    searchTimer.current = setTimeout(async () => {
      const res = await api
        .get<InventoryItem[]>('/api/inventory?q=' + encodeURIComponent(q.trim()))
        .catch(() => null);
      if (ticket !== searchRequest.current || !res?.success) return;
      setSuggestions((res.data || []).slice(0, 12));
      setSuggestionsFor({ type, idx });
    }, 230);
  }
  async function scan(code: string) {
    if (!code.trim()) return;
    const ticket = ++scanRequest.current;
    setCameraActive(false);
    setScanModal(true);
    setScanCode(code.trim());
    setScanning(true);
    try {
      const res = await api.get<{ item: (Frame & { sellingPrice?: number }) | null }>(
        '/api/inventory/exists?sku=' + encodeURIComponent(code.trim())
      );
      if (ticket !== scanRequest.current) return;
      const item = res.data?.item;
      if (!res.success || !item || item.sku.toLowerCase() !== code.trim().toLowerCase())
        return toast.error(uiT('No matching SKU at this branch.', 'इस शाखा में SKU नहीं मिला।'));
      if ((item.quantity ?? 0) <= 0) return toast.error(uiT('Out of stock', 'स्टॉक नहीं है'));
      setOrderFrames((prev) => [
        ...prev,
        {
          sku: item.sku,
          brand: item.brand || '',
          model: item.model || '',
          color: item.color || '',
          price: item.sellingPrice || 0,
          quantity: item.quantity,
        },
      ]);
      setScanModal(false);
      setScanCode('');
    } catch {
      toast.error(uiT('Unable to check stock. Try again.', 'स्टॉक जाँच विफल। फिर कोशिश करें।'));
    } finally {
      if (ticket === scanRequest.current) setScanning(false);
    }
  }
  if (loading) return <PageSkeleton page="customerdetail" />;
  if (!customer || loadFailed)
    return (
      <div className="p-6 space-y-3">
        <p>
          {uiT(
            'Unable to load this visit. Check the customer and branch.',
            'ग्राहक और शाखा जाँचें।'
          )}
        </p>
        <button onClick={restart} className="underline">
          {uiT('Try again', 'फिर कोशिश करें')}
        </button>
      </div>
    );
  const stepKeys = steps.map((s) => s.key);
  const currentIdx = stepKeys.indexOf(step);
  const finalTotal = Math.max(0, pricing.total);
  const advancePaid = money(splitTotal(splits));
  function leaveSale() {
    if (step === 'confirmation') {
      goStep('billing');
      return;
    }
    if (billItems.length) setDiscard(true);
    else onExit?.();
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      ref={anchor}
      onChangeCapture={() => {
        changed.current = true;
        setProblem('');
      }}
      onClickCapture={(e) => {
        if (savingRef.current) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        changed.current = true;
        setProblem('');
      }}
      className="bg-th-base [&_input]:scroll-my-24 [&_select]:scroll-my-24"
    >
      <SuggestionNotice saved={formOptions.saved} />
      <PageHeader
        customer={customer}
        id={id!}
        navigate={direct ? leaveSale : navigate}
        visitType={visitType}
        loading={loading}
        saving={saving}
      >
        {direct && <VisitStepper compact steps={steps} currentIdx={currentIdx} setStep={goStep} />}
      </PageHeader>

      <div className="max-w-6xl mx-auto py-3 space-y-3">
        {!direct && <VisitStepper steps={steps} currentIdx={currentIdx} setStep={goStep} />}

        {restored && (
          <div className="rounded-md p-3 flex items-center justify-between text-sm bg-th-elevated">
            {uiT('Draft restored', 'ड्राफ़्ट बहाल किया गया')}
            <button className="font-semibold underline" onClick={() => setDiscard(true)}>
              {uiT('Discard draft', 'ड्राफ़्ट हटाएँ')}
            </button>
          </div>
        )}
        {repeat && step === 'service' && (
          <p className="text-sm text-th-secondary">
            {uiT(
              'Products copied. Check the prescription, current prices and expiry dates.',
              'उत्पाद कॉपी हुए। पावर, मूल्य व तारीख जाँचें।'
            )}
          </p>
        )}
        <div key={step} className="space-y-3">
          {step === 'service' && (
            <VisitTypeSection
              key="service"
              visitType={visitType}
              setVisitType={setVisitType}
              visitDate={visitDate}
              setVisitDate={setVisitDate}
              visitDoctor={visitDoctor}
              setVisitDoctor={setVisitDoctor}
              visitRemarks={visitRemarks}
              setVisitRemarks={setVisitRemarks}
            />
          )}

          {step === 'service' && !isServiceType && (
            <>
              {previous && (
                <div className="rounded-lg bg-th-surface border border-th-border text-sm p-3">
                  <div className="flex gap-3 justify-between items-start">
                    <details className="flex-1 min-w-0">
                      <summary className="cursor-pointer font-semibold">
                        {uiT('Previous Rx', 'पिछला पर्चा')} ·{' '}
                        {previous.createdAt && formatDate(previous.createdAt)}
                      </summary>
                      <div className="mt-2">
                        <OrderPrescription rx={previous} />
                      </div>
                    </details>
                    <button className="text-th-accent font-semibold" onClick={copyRx}>
                      {uiT('Use last Rx', 'पिछले माप भरें')}
                    </button>
                  </div>
                </div>
              )}
              <div className="flex items-center gap-3 text-sm min-h-7">
                <h2
                  id="visit-prescription"
                  tabIndex={-1}
                  className="mr-auto scroll-mt-24 font-semibold text-th-text"
                >
                  {uiT('Prescription', 'पर्चा')}
                </h2>
                {undoRx && (
                  <button
                    className="font-medium text-th-accent"
                    onClick={() => {
                      setPrescription(undoRx);
                      setUsePrescription(true);
                      setUndoRx(undefined);
                    }}
                  >
                    {uiT('Undo Rx change', 'पिछला पर्चा वापस लाएँ')}
                  </button>
                )}
                <button
                  type="button"
                  disabled={!hasRx}
                  className="text-xs sm:text-sm text-th-secondary hover:underline disabled:opacity-50 disabled:no-underline"
                  onClick={() => {
                    setUndoRx(prescription);
                    setPrescription(blankRx());
                    setUsePrescription(false);
                  }}
                >
                  {uiT('Clear prescription', 'पर्चा हटाएँ')}
                </button>
              </div>
              <PrescriptionPanel
                key="prescription"
                usePrescription={usePrescription && !isServiceType}
                setUsePrescription={setUsePrescription}
                prescription={prescription}
                setPrescription={(next) => {
                  setUndoRx(undefined);
                  setPrescription(next);
                }}
              />
              {hasRx && !hasOrder && !manualItems.length && visitType !== 'contact_lens' && (
                <button
                  className="text-sm py-2 text-th-accent font-semibold"
                  onClick={() => goStep('confirmation')}
                >
                  {uiT('Review prescription only', 'केवल पर्चा जाँचें')} →
                </button>
              )}
            </>
          )}

          {step === 'order' && (
            <>
              {!hasOrder && hasRx && visitType !== 'contact_lens' && (
                <div className="bg-th-surface rounded-md p-3 text-sm">
                  {uiT(
                    'Prescription only? Continue without adding products. No lab order will be created.',
                    'केवल पर्चा सहेजने के लिए बिना उत्पाद जोड़े आगे बढ़ें।'
                  )}
                </div>
              )}
              <OrderItems
                visitType={visitType}
                key="order"
                formOptions={formOptions}
                orderFrames={orderFrames}
                setOrderFrames={setOrderFrames}
                updateFrame={updateFrame}
                removeFrame={removeFrame}
                orderLenses={orderLenses}
                setOrderLenses={setOrderLenses}
                updateLens={updateLens}
                removeLens={removeLens}
                orderAccessories={orderAccessories}
                setOrderAccessories={setOrderAccessories}
                updateAccessory={updateAccessory}
                removeAccessory={removeAccessory}
                onScan={() => setScanModal(true)}
                searchInventory={searchInventory}
                suggestions={suggestions}
                suggestionsFor={suggestionsFor}
              />
            </>
          )}

          {step === 'billing' && (
            <BillingPanel
              key="billing"
              direct={direct}
              billItems={billItems}
              setBillItems={setManualItems}
              updateBillItem={updateBillItem}
              removeBillItem={removeBillItem}
              pricing={pricing}
              stock={stock}
            />
          )}

          {step === 'billing' && (
            <>
              {customer.isAyushman && hasOrder && !canApplyScheme && (
                <p className="text-sm text-th-secondary">
                  {schemeUsed
                    ? uiT('Ayushman already used this year', 'आयुष्मान का उपयोग इस साल हो चुका है')
                    : uiT(
                        'Add the ABHA number to the profile to apply Ayushman.',
                        'आयुष्मान के लिए प्रोफ़ाइल में ABHA नंबर जोड़ें।'
                      )}
                </p>
              )}
              {canApplyScheme && (orderFrames.length > 0 || orderLenses.length > 0) && (
                <label className="flex items-center gap-3 p-3 text-sm bg-th-surface rounded-md">
                  <input
                    type="checkbox"
                    checked={ayushmanSpecs}
                    onChange={(e) => setAyushmanSpecs(e.target.checked)}
                  />
                  {uiT('Ayushman · 50% on frames and lenses', 'आयुष्मान · फ्रेम और लेंस पर 50%')}
                  {ayushmanSpecs && ' · −₹' + calcAyushmanDiscount()}
                </label>
              )}
              {hasOrder && customer.address && (
                <button
                  className="text-th-accent text-sm font-medium"
                  onClick={() => setDeliveryAddress(customer.address || '')}
                >
                  {uiT('Use saved delivery address', 'सहेजे गए पते का उपयोग करें')} ·{' '}
                  {customer.address}
                </button>
              )}
              {(!direct || billItems.length > 0) && (
                <PaymentPanel
                  direct={direct}
                  setVisitDate={setVisitDate}
                  visitDate={visitDate}
                  hideDelivery={!hasOrder}
                  key="payment"
                  discountType={discountType}
                  setDiscountType={setDiscountType}
                  discountPercent={discountPercent}
                  setDiscountPercent={setDiscountPercent}
                  discountAmount={discountAmount}
                  setDiscountAmount={setDiscountAmount}
                  pricing={pricing}
                  billItems={billItems}
                  splits={splits}
                  setSplits={setSplits}
                  deliveryAddress={deliveryAddress}
                  setDeliveryAddress={setDeliveryAddress}
                  deliveryDate={deliveryDate}
                  setDeliveryDate={setDeliveryDate}
                />
              )}
            </>
          )}

          {direct && step === 'confirmation' && finalTotal > advancePaid && (
            <p
              role="status"
              className="p-3 rounded-md border border-th-border text-th-warning text-sm"
            >
              {uiT(
                'This walk-in sale has an unpaid balance. Check the payment before saving.',
                'इस बिक्री में बकाया है। सहेजने से पहले भुगतान जाँचें।'
              )}
            </p>
          )}
          {step === 'confirmation' && (
            <ConfirmationDashboard
              pricing={pricing}
              key="confirmation"
              visitType={visitType}
              visitDate={visitDate}
              visitDoctor={visitDoctor}
              visitRemarks={visitRemarks}
              usePrescription={hasRx}
              prescription={prescription}
              hasOrder={hasOrder}
              billItems={billItems}
              splits={splits}
              deliveryAddress={hasOrder ? deliveryAddress : ''}
              deliveryDate={hasOrder ? deliveryDate : ''}
              edit={(target) => {
                if (target === 'delivery') goStep('billing', 'visit-delivery-date');
                else if (target === 'prescription') goStep('service', 'visit-prescription');
                else goStep(target);
              }}
            />
          )}
        </div>
      </div>

      <BottomNav
        onExit={direct ? leaveSale : undefined}
        direct={direct}
        nextHint={problem}
        amount={pricing.invalid ? undefined : money(finalTotal - advancePaid)}
        count={billItems.length}
        currentIdx={currentIdx}
        step={step}
        setStep={goStep}
        stepKeys={stepKeys}
        saveTransaction={saveTransaction}
        saving={saving}
      />

      <Modal
        open={discard}
        title={
          direct
            ? uiT('Discard this sale?', 'बिक्री हटाएँ?')
            : uiT('Discard this draft?', 'ड्राफ़्ट हटाएँ?')
        }
        onClose={() => setDiscard(false)}
        size="sm"
      >
        <p className="text-sm">
          {direct
            ? uiT(
                'The items and payment entered for this sale will be cleared.',
                'इस बिक्री के आइटम और भुगतान हट जाएँगे।'
              )
            : uiT(
                'This clears the unsaved readings, items and payments for this visit.',
                'इस विज़िट के बिना सहेजे माप, आइटम और भुगतान हटेंगे।'
              )}
        </p>
        <div className="flex justify-end mt-4 gap-3 text-sm">
          <button onClick={() => setDiscard(false)}>{uiT('Keep editing', 'वापस जाएँ')}</button>
          <button
            className="px-3 py-2 bg-red-600 text-white rounded-md"
            onClick={() => {
              clearDraft();
              if (direct) onExit?.();
              else restart?.();
            }}
          >
            {uiT('Discard', 'हटाएँ')}
          </button>
        </div>
      </Modal>
      <Modal
        open={scanModal}
        onClose={() => {
          scanRequest.current++;
          setScanning(false);
          setScanModal(false);
        }}
        title={uiT('Scan frame', 'फ्रेम स्कैन करें')}
        size="sm"
      >
        <div className="space-y-3">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void scan(scanCode);
            }}
          >
            <input
              className="flex-1 min-w-0 p-3 bg-th-elevated rounded-md"
              placeholder="SKU or barcode"
              autoFocus
              disabled={scanning}
              value={scanCode}
              onChange={(e) => setScanCode(e.target.value)}
            />
            <button
              disabled={scanning || !scanCode.trim()}
              className="p-3 rounded-md bg-[#1ed760] text-black disabled:opacity-50"
            >
              {uiT('Find SKU', 'SKU खोजें')}
            </button>
          </form>
          <button
            disabled={scanning}
            onClick={() => {
              setScanModal(false);
              setCameraActive(true);
            }}
            className="w-full text-center py-2.5 text-xs font-semibold text-[#1ed760] border border-dashed border-th-border rounded-sm bg-[#1ed760]/10 transition-all flex items-center justify-center gap-1.5"
          >
            <ScanLine size={14} /> Use Camera
          </button>
        </div>
      </Modal>

      {cameraActive && <CameraScanner onScan={scan} onClose={() => setCameraActive(false)} />}
    </motion.div>
  );
}
