import { customerLookup } from '../utils/customerLookup';
import './workspace.css';
import ProductLines from '../components/ProductLines';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  UserPlus,
  Search,
  ReceiptIndianRupee,
  X,
  Repeat,
  ChevronRight,
  ArrowRight,
  Tag,
  Loader2,
  ArrowLeft,
  FileText,
} from 'lucide-react';
import api from '../api';
import { useToast } from '../context/ToastContext';
import { useTranslate } from '../context/TranslateContext';
import { useAuth } from '../context/AuthContext';
import SmartSuggestInput from '../components/smart/SmartSuggestInput';
import { useCustomerFieldSuggestions } from '../hooks/useCustomerSuggestions';
import { suggestName, visitCurrency } from '../utils/visit';
import { formatDate } from '../utils/date';
import OrderPrescription from '../components/OrderPrescription';
import { VisitCheckout } from './CustomerNewVisit';
import type { Customer, Order, Prescription } from '../types';
type Summary = Customer & {
  lastOrder?: Order;
  recentOrders: Order[];
  lastPrescription?: Prescription & { createdAt?: string };
  visitCount: number;
  totalBilled: number;
};
const button =
  'inline-flex justify-center gap-2 items-center rounded-md min-h-11 px-3 font-semibold text-sm bg-th-elevated hover:bg-th-hover';
const primary = button + ' !bg-[#1ed760] text-black hover:brightness-105';
const panel = 'bg-th-surface border border-th-border rounded-lg p-4';
const amount = (n = 0) => '₹' + n.toLocaleString('en-IN');
export default function Workspace() {
  const { currentBranchId, user } = useAuth();
  return <Counter key={[currentBranchId, user?._id].join(':')} />;
}
function Counter() {
  const { uiT } = useTranslate();
  const navigate = useNavigate();
  const toast = useToast();
  const [receipt, setReceipt] = useState<{
    _id: string;
    billNumber: string;
    totalAmount: number;
    pendingAmount: number;
  }>();
  const [highlight, setHighlight] = useState(-1);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Customer[]>([]);
  const [retry, setRetry] = useState(0);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState<Customer | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const location = useLocation();
  const [phase, setPhase] = useState<'search' | 'new' | 'overview' | 'sale'>(
    location.state?.directSell ? 'sale' : 'search'
  );
  const [saving, setSaving] = useState(false);
  const creating = useRef(false);
  const [customerForm, setCustomerForm] = useState<Partial<Customer>>({});
  const {
    options: customerNameSuggestions,
    loading: customerNamesLoading,
    reload: reloadCustomerNames,
  } = useCustomerFieldSuggestions('name', phase === 'new');
  const {
    options: citySuggestions,
    loading: citiesLoading,
    reload: reloadCities,
  } = useCustomerFieldSuggestions('city', phase === 'new');
  const term = query.trim();
  const lookup = customerLookup(term);
  function directSale() {
    setReceipt(undefined);
    setPhase('sale');
  }
  useEffect(() => {
    if (phase !== 'search') return;
    function shortcut(e: KeyboardEvent) {
      if (
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        e.repeat ||
        document.querySelector('[role="dialog"]')
      )
        return;
      if (e.key === 'F2') {
        e.preventDefault();
        directSale();
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [phase]);
  useEffect(() => {
    let current = true;
    if (phase !== 'search' || term.length < 2) return;
    const timer = setTimeout(async () => {
      try {
        const res = await api.get<{ data: Customer[] }>(
          '/api/customers?search=' + encodeURIComponent(lookup) + '&limit=15'
        );
        if (!current) return;
        if (!res.success || !Array.isArray(res.data?.data)) throw Error();
        setResults(res.data.data);
      } catch {
        if (current) setError(true);
      } finally {
        if (current) setSearching(false);
      }
    }, 220);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [term, lookup, phase, retry]);
  function search(s: string) {
    setHighlight(-1);
    setQuery(s);
    setError(false);
    setResults([]);
    setSearching(s.trim().length >= 2);
    setRetry((n) => n + 1);
  }
  useEffect(() => {
    if (phase !== 'overview' || !selected) return;
    let current = true;
    api
      .get<Summary>('/api/customers/summary/' + selected._id)
      .then((res) => {
        if (!current) return;
        if (res.success && res.data) setSummary(res.data);
        else setError(true);
      })
      .catch(() => {
        if (current) setError(true);
      });
    return () => {
      current = false;
    };
  }, [selected, phase, retry]);
  function back() {
    setSelected(null);
    setSummary(null);
    setPhase('search');
    search(query);
  }
  function pick(c: Customer) {
    setSelected(c);
    setSummary(null);
    setError(false);
    setPhase('overview');
  }
  function register() {
    const phone = /^[+0-9 ()-]+$/.test(term);
    setCustomerForm({ name: phone ? '' : term, mobile: phone ? lookup : '' });
    setPhase('new');
  }
  async function create() {
    if (creating.current) return;
    const name = customerForm.name?.trim(),
      mobile = customerForm.mobile?.trim();
    if (!name || !mobile) {
      toast.error(uiT('Enter the name and phone number.', 'नाम और फोन भरें।'));
      return;
    }
    if (customerForm.isAyushman && !/^\d{14}$/.test(customerForm.abhaNumber?.trim() || '')) {
      toast.error(uiT('Enter the 14-digit ABHA number.', '14 अंकों का ABHA नंबर दर्ज करें।'));
      return;
    }
    creating.current = true;
    setSaving(true);
    try {
      const res = await api.post<Customer>('/api/customers', {
        ...customerForm,
        name,
        mobile,
        email: customerForm.email?.trim(),
        abhaNumber: customerForm.isAyushman ? customerForm.abhaNumber?.trim() : undefined,
      });
      if (!res.success || !res.data?._id) {
        toast.error(res.message || uiT('Could not register customer', 'ग्राहक नहीं बना'));
        return;
      }
      void reloadCustomerNames();
      void reloadCities();
      toast.success(uiT('Customer registered', 'ग्राहक पंजीकृत'));
      navigate('/customers/' + res.data._id + '/create-visit');
    } catch {
      toast.error(
        uiT(
          'Unable to register. Check your connection and try again.',
          'पंजीकरण नहीं हुआ। कनेक्शन जाँचें।'
        )
      );
    } finally {
      creating.current = false;
      setSaving(false);
    }
  }
  if (phase === 'sale')
    return (
      <VisitCheckout
        direct
        onExit={back}
        onSaleSaved={(bill) => {
          setReceipt(bill);
          setPhase('search');
          search('');
        }}
      />
    );
  if (phase === 'new')
    return (
      <form
        className="max-w-3xl mx-auto my-4 p-4 sm:p-6 space-y-5 bg-th-surface text-th-text border border-th-border rounded-lg"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <header className="flex items-center gap-3">
          <UserPlus size={21} />
          <h1 className="text-xl font-bold">{uiT('New customer', 'नया ग्राहक')}</h1>
        </header>
        <fieldset disabled={saving} className="min-w-0">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-th-secondary mb-1">
                {uiT('Name', 'नाम')} *
              </label>
              <SmartSuggestInput
                className="w-full px-4 py-2.5 bg-th-elevated border border-th-border rounded-lg text-sm text-th-text placeholder-th-muted focus:outline-none focus:ring-2 focus:ring-th-accent/20 focus:border-th-accent transition-all"
                required
                autoFocus
                placeholder={uiT('Full name', 'पूरा नाम')}
                aria-label={uiT('Full name', 'पूरा नाम')}
                value={customerForm.name || ''}
                onChange={(value) => setCustomerForm({ ...customerForm, name: value })}
                suggestions={customerNameSuggestions}
                filterOptions={suggestName}
                loading={customerNamesLoading}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-th-secondary mb-1">
                {uiT('Phone', 'फोन')} *
              </label>
              <input
                className="w-full px-4 py-2.5 bg-th-elevated border border-th-border rounded-lg text-sm text-th-text placeholder-th-muted focus:outline-none focus:ring-2 focus:ring-th-accent/20 focus:border-th-accent transition-all tabular-nums"
                type="tel"
                required
                placeholder={uiT('Phone number', 'फोन नंबर')}
                aria-label={uiT('Phone number', 'फ़ोन नंबर')}
                value={customerForm.mobile || ''}
                onChange={(e) => setCustomerForm({ ...customerForm, mobile: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-th-secondary mb-1">
                {uiT('Email', 'ईमेल')}
              </label>
              <input
                className="w-full px-4 py-2.5 bg-th-elevated border border-th-border rounded-lg text-sm text-th-text placeholder-th-muted focus:outline-none focus:ring-2 focus:ring-th-accent/20 focus:border-th-accent transition-all"
                type="email"
                placeholder="email@example.com"
                aria-label={uiT('Email address', 'ईमेल पता')}
                value={customerForm.email || ''}
                onChange={(e) => setCustomerForm({ ...customerForm, email: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-th-secondary mb-1">
                {uiT('Age', 'आयु')}
              </label>
              <input
                type="number"
                min="0"
                max="150"
                className="w-full px-4 py-2.5 bg-th-elevated border border-th-border rounded-lg text-sm text-th-text placeholder-th-muted focus:outline-none focus:ring-2 focus:ring-th-accent/20 focus:border-th-accent transition-all"
                placeholder={uiT('Age', 'आयु')}
                aria-label={uiT('Age', 'आयु')}
                value={customerForm.age ?? ''}
                onChange={(e) =>
                  setCustomerForm({
                    ...customerForm,
                    age: e.target.value ? Number(e.target.value) : undefined,
                  })
                }
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-th-secondary mb-1">
                {uiT('Gender', 'लिंग')}
              </label>
              <select
                className="w-full px-4 py-2.5 bg-th-elevated border border-th-border rounded-lg text-sm text-th-text focus:outline-none focus:ring-2 focus:ring-th-accent/20 focus:border-th-accent transition-all"
                aria-label={uiT('Gender', 'लिंग')}
                value={customerForm.gender || ''}
                onChange={(e) => setCustomerForm({ ...customerForm, gender: e.target.value })}
              >
                <option value="">{uiT('Select', 'चुनें')}</option>
                <option value="Male">{uiT('Male', 'पुरुष')}</option>
                <option value="Female">{uiT('Female', 'महिला')}</option>
                <option value="Other">{uiT('Other', 'अन्य')}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-th-secondary mb-1">
                {uiT('City', 'शहर')}
              </label>
              <SmartSuggestInput
                className="w-full px-4 py-2.5 bg-th-elevated border border-th-border rounded-lg text-sm text-th-text placeholder-th-muted focus:outline-none focus:ring-2 focus:ring-th-accent/20 focus:border-th-accent transition-all"
                placeholder={uiT('City', 'शहर')}
                aria-label={uiT('City', 'शहर')}
                value={customerForm.city || ''}
                onChange={(value) => setCustomerForm({ ...customerForm, city: value })}
                suggestions={citySuggestions}
                loading={citiesLoading}
                showOnEmpty
                maxSuggestions={12}
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-th-secondary mb-1">
                {uiT('Address', 'पता')}
              </label>
              <input
                className="w-full px-4 py-2.5 bg-th-elevated border border-th-border rounded-lg text-sm text-th-text placeholder-th-muted focus:outline-none focus:ring-2 focus:ring-th-accent/20 focus:border-th-accent transition-all"
                placeholder={uiT('Address', 'पता')}
                aria-label={uiT('Address', 'पता')}
                value={customerForm.address || ''}
                onChange={(e) => setCustomerForm({ ...customerForm, address: e.target.value })}
              />
            </div>
            <div className="md:col-span-2 rounded-lg border border-th-border bg-th-elevated p-4">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5 w-4 h-4 rounded border-th-border text-th-accent focus:ring-th-accent/30"
                  checked={!!customerForm.isAyushman}
                  onChange={(e) =>
                    setCustomerForm({ ...customerForm, isAyushman: e.target.checked })
                  }
                />
                <span>
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-th-text">
                    <Tag size={14} className="text-th-accent" aria-hidden="true" />
                    {uiT('ABHA / Ayushman customer', 'ABHA / Ayushman customer')}
                  </span>
                  <span className="block text-xs text-th-secondary mt-0.5">
                    {uiT(
                      'Mark this customer as an Ayushman beneficiary to apply the 50% scheme on bills.',
                      'आयुष्मान लाभार्थी के लिए योजना की छूट उपलब्ध करें।'
                    )}
                  </span>
                </span>
              </label>
              {customerForm.isAyushman && (
                <div className="mt-3">
                  <label className="block text-xs font-medium text-th-secondary mb-1">
                    {uiT('ABHA Number', 'ABHA Number')}
                  </label>
                  <input
                    className="w-full px-4 py-2.5 bg-th-surface border border-th-border rounded-lg text-sm text-th-text placeholder-th-muted focus:outline-none focus:ring-2 focus:ring-th-accent/20 focus:border-th-accent transition-all tabular-nums"
                    placeholder={uiT('14-digit ABHA number', '14-digit ABHA number')}
                    aria-label={uiT('ABHA number', 'ABHA number')}
                    inputMode="numeric"
                    value={customerForm.abhaNumber || ''}
                    onChange={(e) =>
                      setCustomerForm({ ...customerForm, abhaNumber: e.target.value })
                    }
                  />
                </div>
              )}
            </div>
          </div>
        </fieldset>
        <footer className="flex justify-between gap-2">
          <button type="button" className={button} disabled={saving} onClick={back}>
            {uiT('Cancel', 'रद्द करें')}
          </button>
          <button
            className={primary}
            disabled={saving}
            aria-label={uiT('Save customer and continue', 'ग्राहक सहेजें और जारी रखें')}
          >
            {saving ? <Loader2 className="animate-spin" size={16} /> : <ArrowRight size={16} />}
            {uiT('Save & continue', 'सहेजें और जारी रखें')}
          </button>
        </footer>
      </form>
    );
  const last = summary?.lastOrder,
    rx = summary?.lastPrescription;
  const start = selected ? '/customers/' + selected._id + '/create-visit' : '';
  return (
    <div className="visit-start mx-auto pt-2 pb-6 space-y-4 text-th-text">
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">{uiT('New visit', 'नई विज़िट')}</h1>
        {selected ? (
          <button className={button} onClick={back}>
            <ArrowLeft size={16} />
            {uiT('Change customer', 'ग्राहक बदलें')}
          </button>
        ) : null}
      </header>
      {selected ? (
        <>
          <div className={panel}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <button
                  className="text-lg font-bold hover:underline"
                  onClick={() => navigate('/customers/' + selected._id)}
                >
                  {selected.name}
                </button>
                <p className="text-sm text-th-secondary">
                  {[selected.mobile, selected.customerId, selected.city]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  className={primary}
                  onClick={() => navigate(start)}
                  aria-label={uiT('Start new visit', 'नई विज़िट शुरू करें')}
                >
                  <FileText size={16} />
                  {uiT('Start new visit', 'नई विज़िट शुरू करें')}
                </button>
                {last && last.status !== 'Cancelled' && (
                  <button
                    className={button}
                    onClick={() => navigate(start + '?repeat=' + last._id)}
                  >
                    <Repeat size={16} />
                    {uiT('Repeat last order', 'पिछला ऑर्डर दोहराएं')}
                  </button>
                )}
              </div>
            </div>
            <dl className="grid grid-cols-3 gap-2 border-t border-th-border mt-4 pt-3 text-xs text-th-secondary">
              {[
                [uiT('Visits', 'विज़िट'), summary?.visitCount ?? selected.totalVisits ?? 0],
                [uiT('Billed', 'कुल बिल'), summary ? amount(summary.totalBilled) : '—'],
                [uiT('Balance', 'बकाया'), amount(summary?.pendingAmount ?? selected.pendingAmount)],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd className="font-semibold text-base text-th-text">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          {summary ? (
            <div className="grid lg:grid-cols-[1.4fr_1fr] gap-3">
              <section className={panel + ' min-w-0 space-y-3'}>
                <h2 className="font-semibold">{uiT('Last prescription', 'पिछला पर्चा')}</h2>
                {rx ? (
                  <>
                    <p className="text-sm text-th-secondary">
                      {rx.createdAt && formatDate(rx.createdAt)} {rx.pd && ' · PD ' + rx.pd}
                    </p>
                    <OrderPrescription rx={rx} embedded />
                  </>
                ) : (
                  <p className="text-sm text-th-secondary">
                    {uiT('No saved prescription', 'कोई पर्चा नहीं')}
                  </p>
                )}
              </section>
              <section className={panel}>
                <h2 className="font-semibold mb-2">{uiT('Recent orders', 'पिछले ऑर्डर')}</h2>
                {summary.recentOrders.length ? (
                  summary.recentOrders.map((o) => (
                    <button
                      className="block py-2 text-left w-full border-t border-th-border text-sm hover:underline"
                      key={o._id}
                      onClick={() =>
                        navigate(
                          '/customers/' +
                            selected._id +
                            (o.visitId
                              ? '?visitId=' + o.visitId + '&orderId=' + o._id
                              : '?tab=orders')
                        )
                      }
                    >
                      <span className="block text-xs text-th-secondary">
                        {formatDate(o.createdAt)} · {o.status}
                      </span>
                      <ProductLines order={o} fallback={uiT('View order', 'ऑर्डर देखें')} />
                    </button>
                  ))
                ) : (
                  <p className="text-sm text-th-secondary">
                    {uiT('No previous orders', 'कोई पिछला ऑर्डर नहीं')}
                  </p>
                )}
              </section>
            </div>
          ) : (
            !error && <Loader2 className="animate-spin" />
          )}
        </>
      ) : (
        <>
          {receipt && (
            <div className="sale-receipt" role="status">
              <div>
                <strong>
                  {uiT('Sale saved', 'बिक्री सहेजी गई')} · {visitCurrency(receipt.totalAmount)}
                </strong>
                <p>
                  {receipt.billNumber} ·{' '}
                  {receipt.pendingAmount > 0
                    ? visitCurrency(receipt.pendingAmount) + ' ' + uiT('due', 'बकाया')
                    : uiT('Paid', 'भुगतान हो गया')}
                </p>
              </div>
              <button
                className={button}
                onClick={() => navigate('/bills?billId=' + encodeURIComponent(receipt._id))}
              >
                <FileText size={16} />
                {uiT('View bill', 'बिल देखें')}
              </button>
              <button
                aria-label={uiT('Dismiss receipt', 'रसीद हटाएँ')}
                onClick={() => setReceipt(undefined)}
              >
                <X size={17} />
              </button>
            </div>
          )}
          <div className="visit-choices">
            <button
              className="visit-direct"
              onClick={directSale}
              aria-keyshortcuts="F2"
              aria-label={uiT('Direct sell without customer', 'बिना ग्राहक के सीधे बेचें')}
            >
              <span className="flex items-center gap-3">
                <ReceiptIndianRupee size={25} aria-hidden />
                <strong>{uiT('Direct Sell', 'सीधी बिक्री')}</strong>
                <kbd>F2</kbd>
              </span>
              <small>{uiT('Bill without registration', 'बिना पंजीकरण बिल बनाएँ')}</small>
              <ArrowRight size={22} aria-hidden />
            </button>
            <div className={panel + ' visit-finder space-y-3'}>
              <h2 className="font-semibold">{uiT('Find a customer', 'ग्राहक खोजें')}</h2>
              <div className="flex gap-2 items-center bg-th-base rounded-lg border border-th-border px-3 focus-within:border-th-secondary min-h-[52px]">
                <Search size={18} />
                <input
                  autoFocus={window.matchMedia('(pointer:fine)').matches}
                  autoComplete="off"
                  aria-label={uiT('Search customer by name or phone', 'नाम या फोन से ग्राहक खोजें')}
                  placeholder={uiT('Name, phone or ID', 'नाम, फोन या आईडी')}
                  value={query}
                  className="min-w-0 flex-1 bg-transparent text-base outline-none h-12"
                  onChange={(e) => search(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === 'Escape') search('');
                    if (searching || !results.length) return;
                    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                      e.preventDefault();
                      const index = Math.max(
                        0,
                        Math.min(results.length - 1, highlight + (e.key === 'ArrowDown' ? 1 : -1))
                      );
                      setHighlight(index);
                      document
                        .getElementById('visit-result-' + index)
                        ?.scrollIntoView({ block: 'nearest' });
                    }
                    if (e.key === 'Enter' && (highlight >= 0 || results.length === 1))
                      pick(results[Math.max(0, highlight)]);
                  }}
                />
                {searching ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  query && (
                    <button
                      aria-label={uiT('Clear search', 'खोज हटाएं')}
                      onClick={() => search('')}
                    >
                      <X size={17} />
                    </button>
                  )
                )}
              </div>
              {!error && term.length < 2 && (
                <p className="text-sm text-th-secondary">
                  {uiT(
                    'Type at least two letters or digits.',
                    'ग्राहक खोजने के लिए कम से कम दो अक्षर भरें।'
                  )}
                </p>
              )}
              {!error && !searching && term.length >= 2 && !results.length && (
                <p role="status" className="text-sm">
                  {uiT('No matching customer found.', 'कोई ग्राहक नहीं मिला।')}
                </p>
              )}
              {term.length >= 2 && (
                <button type="button" className="visit-register" onClick={register}>
                  <UserPlus size={22} aria-hidden />
                  <span className="flex-1">
                    {uiT('Add new customer', 'नया ग्राहक जोड़ें')}
                    {/^[0-9]{10}$/.test(lookup) && (
                      <span className="block text-sm font-medium tabular-nums text-th-secondary">
                        {lookup}
                      </span>
                    )}
                  </span>
                  <ArrowRight size={19} aria-hidden />
                </button>
              )}
              {!!results.length && (
                <div className="visit-results">
                  {results.map((c, i) => (
                    <div key={c._id} data-highlighted={highlight === i} id={'visit-result-' + i}>
                      <button
                        key={c._id}
                        onClick={() => pick(c)}
                        className="flex min-w-0 flex-1 text-left gap-3 items-center py-3"
                        aria-label={uiT('Select customer', 'ग्राहक चुनें') + ' ' + c.name}
                      >
                        <span className="rounded-md w-10 h-10 grid place-items-center bg-th-elevated font-bold shrink-0">
                          {c.name[0]}
                        </span>
                        <span className="min-w-0 flex-1 break-words">
                          <strong>{c.name}</strong>
                          <span className="block text-sm text-th-secondary">
                            {[c.mobile, c.customerId, c.city].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        <span className="text-xs text-th-secondary">
                          {c.totalVisits || 0} {uiT('visits', 'विज़िट')}
                          {!!c.pendingAmount && (
                            <strong className="block mt-1 text-amber-600 dark:text-amber-300">
                              {amount(c.pendingAmount)} {uiT('due', 'बाकी')}
                            </strong>
                          )}
                        </span>
                        <ChevronRight size={17} className="shrink-0" />
                      </button>
                      <button
                        className={button}
                        onClick={() => navigate('/customers/' + c._id + '/create-visit')}
                        aria-label={uiT('Start visit for ', 'विज़िट शुरू करें ') + c.name}
                      >
                        <FileText size={16} />
                        {uiT('Start visit', 'विज़िट शुरू करें')}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
      {error && (
        <div role="alert">
          {uiT('Customer information unavailable.', 'ग्राहक विवरण लोड नहीं हुए।')}{' '}
          <button className={button} onClick={() => search(query)}>
            {uiT('Retry', 'फिर प्रयास करें')}
          </button>
        </div>
      )}
    </div>
  );
}
