import DirectorySearch from '../components/DirectorySearch';
import { customerLookup } from '../utils/customerLookup';
import { visitCurrency, suggestName } from '../utils/visit';
import CustomerReminder from '../components/CustomerReminder';
import OrderPrescription from '../components/OrderPrescription';
import { RecordList, RecordIdentity, RecordBalance } from '../components/RecordList';
import { colors, reference, stageLabels } from '../utils/orderStages';
import Modal from '../components/Modal';
import ListError from '../components/ListError';
import React, { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import './customers.css';
import api from '../api';
import { clearAllCache } from '../hooks/useCache';
import { useDebounce } from '../hooks';
import { useCustomerFieldSuggestions } from '../hooks/useCustomerSuggestions';
import PageSkeleton from '../components/PageSkeleton';
import SmartSuggestInput from '../components/smart/SmartSuggestInput';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useTranslate } from '../context/TranslateContext';
import { customerService } from '../services';
import {
  Bell,
  Edit2,
  Trash2,
  UserRound,
  Phone,
  Users,
  MapPin,
  Tag,
  Activity,
  History,
  ReceiptText,
  Plus,
} from 'lucide-react';
import type {
  Customer,
  CustomerFormData,
  Prescription,
  Order,
  PaginatedResponse,
  PaginationParams,
} from '../types';

interface CardDetail {
  loadedAt?: number;
  loading: boolean;
  prescriptions: (Prescription & { _id?: string; createdAt?: string })[];
  failed?: boolean;
  orders: Order[];
}

function fmtDate(d?: string | Date): string {
  if (!d) return '—';
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

const PAGE_SIZE = 40;
const PREVIEW_SIZE = 3;
function recentRows<T>(data: T[] | PaginatedResponse<T> | undefined) {
  const rows = Array.isArray(data) ? data : data?.data;
  if (!Array.isArray(rows)) throw new Error('History unavailable');
  return rows.slice(0, PREVIEW_SIZE);
}

type CustomerFilter = 'all' | 'due' | 'abha' | 'unvisited';

export default function Customers(): React.JSX.Element {
  const toast = useToast();
  const [list, setList] = useState<Customer[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [customerFilter, setCustomerFilter] = useState<CustomerFilter>('all');
  const [page, setPage] = useState<number>(1);
  const [pages, setPages] = useState<number>(1);
  const [total, setTotal] = useState<number>(0);
  const [abhaCount, setAbhaCount] = useState<number>();
  const lookup = customerLookup(searchQuery);
  const debouncedSearch = useDebounce(lookup, 220);

  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState<CustomerFormData>({
    name: '',
    email: '',
    mobile: '',
    alternateMobile: '',
    address: '',
    city: '',
    age: '',
    gender: '',
    tags: '',
    isAyushman: false,
    abhaNumber: '',
  });
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const {
    options: customerNameSuggestions,
    loading: customerNamesLoading,
    reload: reloadCustomerNames,
  } = useCustomerFieldSuggestions('name', !!editing);
  const {
    options: citySuggestions,
    loading: citiesLoading,
    reload: reloadCities,
  } = useCustomerFieldSuggestions('city', !!editing);
  const navigate = useNavigate();
  const { isStaff } = useAuth();
  const { uiT } = useTranslate();
  const [listRevision, setListRevision] = useState(0);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [recalculating, setRecalculating] = useState<boolean>(false);
  const [detailMap, setDetailMap] = useState<Record<string, CardDetail>>({});
  const [reminderId, setReminderId] = useState<string | null>(null);
  const [preview, setPreview] = useState<Customer | null>(null);
  const detail = preview && detailMap[preview._id];
  const labels = stageLabels(uiT);
  const detailFetching = useRef<Set<string>>(new Set());

  async function loadCardDetail(id: string) {
    if (detailFetching.current.has(id)) return;
    const loadedAt = detailMap[id]?.loadedAt;
    if (loadedAt && Date.now() - loadedAt < 60_000) return;
    detailFetching.current.add(id);
    setDetailMap((m) => ({ ...m, [id]: { loading: true, prescriptions: [], orders: [] } }));
    try {
      const query = new URLSearchParams({ customerId: id, limit: String(PREVIEW_SIZE) });
      const [rxRes, ordRes] = await Promise.all([
        api.get<Prescription[] | PaginatedResponse<Prescription>>('/api/prescriptions?' + query),
        api.get<Order[] | PaginatedResponse<Order>>('/api/orders?' + query),
      ]);
      if (!rxRes.success || !ordRes.success) throw new Error('History unavailable');
      const prescriptions = recentRows(rxRes.data).filter(
        (p) => p && (p.rightEye || p.leftEye || p.pd)
      );
      const orders = recentRows(ordRes.data);
      const fetchedAt = Date.now();
      setDetailMap((m) => ({
        ...m,
        [id]: { loading: false, loadedAt: fetchedAt, prescriptions, orders },
      }));
    } catch {
      setDetailMap((m) => ({
        ...m,
        [id]: { loading: false, failed: true, prescriptions: [], orders: [] },
      }));
    } finally {
      detailFetching.current.delete(id);
    }
  }

  const [failed, setFailed] = useState(false);
  const [loadedKey, setLoadedKey] = useState('');
  const requestKey = JSON.stringify([page, lookup, customerFilter, listRevision]);
  const busy = loadedKey !== requestKey;

  function changeSearch(value: string) {
    setSearchQuery(value);
    setPage(1);
  }
  function changeFilter(value: CustomerFilter) {
    setCustomerFilter(value);
    setPage(1);
  }
  function refreshList() {
    setListRevision((revision) => revision + 1);
  }

  useEffect(() => {
    if (lookup !== debouncedSearch) return;
    let active = true;
    async function fetchCustomers() {
      try {
        const params: PaginationParams & { hasBalance?: boolean; noVisits?: boolean } = {
          page,
          limit: PAGE_SIZE,
        };
        const q = debouncedSearch.trim();
        if (q) params.search = q;
        if (customerFilter === 'abha') params.isAyushman = true;
        if (customerFilter === 'due') params.hasBalance = true;
        if (customerFilter === 'unvisited') params.noVisits = true;

        const res = await customerService.list<PaginatedResponse<Customer>>(params);
        if (!active) return;
        if (!res.success || !res.data) throw new Error();
        setFailed(false);
        const data = res.data as unknown;
        if (Array.isArray(data)) {
          setList(data as Customer[]);
          setTotal(data.length);
          setPages(1);
        } else {
          const page_ = data as { data?: Customer[]; total?: number; pages?: number } | undefined;
          const rows = page_?.data ?? [];
          if (!rows.length && page > 1 && page > (page_?.pages || 1)) {
            setPage(Math.max(1, page_?.pages || 1));
            return;
          }
          setList(rows);
          setTotal(page_?.total ?? rows.length);
          setPages(page_?.pages ?? 1);
        }
      } catch {
        if (!active) return;
        setFailed(true);
        setList([]);
        setTotal(0);
        setPages(1);
      } finally {
        if (active) {
          setLoading(false);
          setLoadedKey(requestKey);
        }
      }
    }
    void fetchCustomers();
    return () => {
      active = false;
    };
  }, [page, lookup, debouncedSearch, customerFilter, requestKey]);

  useEffect(() => {
    let active = true;
    customerService
      .list<PaginatedResponse<Customer>>({ limit: 1, isAyushman: true })
      .then((res) => {
        if (active) setAbhaCount(res.data?.total);
      })
      .catch(() => {
        if (active) setAbhaCount(undefined);
      });
    return () => {
      active = false;
    };
  }, [listRevision]);

  function openEdit(c: Customer): void {
    setEditing(c);
    setForm({
      name: c.name || '',
      email: c.email || '',
      mobile: c.mobile || '',
      alternateMobile: c.alternateMobile || '',
      address: c.address || '',
      city: c.city || '',
      age: c.age?.toString() || '',
      gender: c.gender || '',
      tags: c.tags?.join(', ') || '',
      isAyushman: c.isAyushman || false,
      abhaNumber: c.abhaNumber || '',
    });
    setError('');
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!editing || deletingId || isLoading) return;
    setIsLoading(true);
    setError('');
    try {
      const payload: Record<string, unknown> = {
        ...form,
        age: form.age ? Number(form.age) : undefined,
        tags: form.tags
          .split(',')
          .map((t: string) => t.trim())
          .filter(Boolean),
        email: form.email || undefined,
        mobile: form.mobile || undefined,
      };
      const res = await customerService.update<Customer>(editing._id, payload);
      if (res.success) {
        void reloadCustomerNames();
        void reloadCities();
        setEditing(null);
        refreshList();
        toast.success(uiT('Customer updated', 'ग्राहक अपडेट किया गया'));
      } else setError(res.message || uiT('Operation failed', 'ऑपरेशन विफल'));
    } catch {
      setError(uiT('An error occurred', 'एक त्रुटि हुई'));
    } finally {
      setIsLoading(false);
    }
  }

  async function handleDelete(customer: Customer): Promise<void> {
    if (
      deletingId ||
      !confirm(
        uiT(
          'Permanently delete ' +
            customer.name +
            '? This also removes visits, prescriptions, orders, bills, payments and pending WhatsApp updates. This cannot be undone.',
          customer.name +
            ' को हमेशा के लिए हटाएं? उनकी विज़िट, पर्चे, ऑर्डर, बिल, भुगतान और लंबित WhatsApp अपडेट भी हट जाएंगे। इसे वापस नहीं किया जा सकता।'
        )
      )
    )
      return;
    setDeletingId(customer._id);
    try {
      const res = await customerService.remove(customer._id);
      if (!res.success) {
        toast.error(
          res.message ||
            uiT(
              'Could not delete customer. Please retry.',
              'ग्राहक नहीं हटाया जा सका। दोबारा कोशिश करें।'
            )
        );
        return;
      }
      setEditing(null);
      setList((rows) => rows.filter((c) => c._id !== customer._id));
      setDetailMap((current) => {
        const next = { ...current };
        delete next[customer._id];
        return next;
      });
      toast.success(uiT('Customer deleted', 'ग्राहक हटा दिया गया'));
      void reloadCustomerNames();
      // Reload with the current search and page even if they changed during deletion.
      setListRevision((revision) => revision + 1);
    } catch {
      toast.error(
        uiT(
          'Could not confirm deletion. Refresh the customer list.',
          'हटाने की पुष्टि नहीं हुई। ग्राहक सूची रीफ़्रेश करें।'
        )
      );
    } finally {
      setDeletingId(null);
    }
  }

  if (loading) return <PageSkeleton page="customers" />;

  return (
    <div className="customer-directory bg-th-base text-th-text pb-6 pt-2">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h1 className="text-2xl font-bold text-th-text tracking-tight">
            {uiT('Customers', 'ग्राहक')}{' '}
            {!busy && <span className="text-base font-medium text-th-secondary">{total}</span>}
          </h1>
        </div>
        {!isStaff && (
          <button
            onClick={async (): Promise<void> => {
              setRecalculating(true);
              try {
                const res = await api.post('/api/recalculate/customer-totals', {});
                if (res.success) {
                  clearAllCache();
                  refreshList();
                  const d = res.data as Record<string, unknown> | undefined;
                  toast.success(
                    `${uiT('Fixed', 'ठीक किया')} ${(d as { updated?: number })?.updated || 0} ${uiT('customer records', 'ग्राहक रिकॉर्ड')}`
                  );
                } else {
                  toast.error(
                    `${uiT('Recalculation failed', 'पुनर्गणना विफल')}: ` +
                      (res.message || uiT('Unknown error', 'अज्ञात त्रुटि'))
                  );
                }
              } catch {
                toast.error(uiT('Recalculation failed', 'पुनर्गणना विफल'));
              } finally {
                setRecalculating(false);
              }
            }}
            disabled={recalculating}
            className="ml-auto inline-flex gap-1.5 items-center text-xs font-medium px-2 py-2 rounded-md text-th-secondary hover:bg-th-hover hover:text-th-text transition-colors disabled:opacity-50"
          >
            <Activity size={14} />
            {recalculating
              ? uiT('Updating…', 'अपडेट हो रहा है…')
              : uiT('Recalculate totals', 'कुल फिर से गिनें')}
          </button>
        )}
      </div>

      <div className="customer-tools">
        <DirectorySearch
          label={uiT('Search customers', 'ग्राहक खोजें')}
          placeholder={uiT('Name, phone, email or ID', 'नाम, फोन, ईमेल या आईडी')}
          value={searchQuery}
          busy={busy}
          onChange={changeSearch}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;

            if (busy || failed || !list.length) return;
            if (e.key === 'Enter' && lookup && total === 1 && list.length === 1) {
              navigate('/customers/' + list[0]._id);
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              document.querySelector<HTMLButtonElement>('.records-customers .record-open')?.focus();
            }
          }}
        />
        <div className="customer-filters">
          <button aria-pressed={customerFilter === 'all'} onClick={() => changeFilter('all')}>
            {uiT('All', 'सभी')}
          </button>
          <button aria-pressed={customerFilter === 'due'} onClick={() => changeFilter('due')}>
            {uiT('Balance due', 'बकाया')}
          </button>
          <button
            aria-pressed={customerFilter === 'unvisited'}
            onClick={() => changeFilter('unvisited')}
          >
            {uiT('No visits', 'बिना विज़िट')}
          </button>
          <button aria-pressed={customerFilter === 'abha'} onClick={() => changeFilter('abha')}>
            ABHA {!lookup && abhaCount}
          </button>
        </div>
      </div>

      {busy ? (
        <p role="status" className="py-6 text-sm text-th-secondary">
          {uiT('Loading customers…', 'ग्राहक लोड हो रहे हैं…')}
        </p>
      ) : failed ? (
        <ListError retry={refreshList} />
      ) : list.length === 0 ? (
        <div className="bg-th-surface rounded-lg text-center py-16 mt-6">
          <div className="w-16 h-16 bg-th-hover rounded-lg flex items-center justify-center mx-auto mb-4">
            <Users size={28} className="text-[#535353]" />
          </div>
          <h3 className="text-lg font-bold text-th-text mb-1">
            {lookup || customerFilter !== 'all'
              ? uiT('No customers found', 'कोई ग्राहक नहीं मिला')
              : uiT('No customers yet', 'अभी तक कोई ग्राहक नहीं')}
          </h3>
          <p className="text-sm text-th-secondary mb-5">
            {searchQuery
              ? `${uiT('No results matching', 'कोई परिणाम मेल नहीं खा रहा')} "${searchQuery}"`
              : customerFilter === 'due'
                ? uiT('No outstanding balances.', 'कोई बकाया नहीं है।')
                : customerFilter === 'unvisited'
                  ? uiT('Every customer has a visit.', 'सभी ग्राहकों की विज़िट दर्ज है।')
                  : customerFilter === 'abha'
                    ? uiT('No ABHA customers yet.', 'अभी तक कोई ABHA ग्राहक नहीं है।')
                    : uiT('Register customers in New Visit.', 'नई विज़िट में ग्राहक जोड़ें।')}
          </p>
          {(lookup || customerFilter !== 'all') && (
            <button
              className="px-4 py-2 rounded-md bg-th-hover text-sm font-semibold"
              onClick={() => {
                changeSearch('');
                changeFilter('all');
              }}
            >
              {uiT('Clear filters', 'फ़िल्टर हटाएं')}
            </button>
          )}
        </div>
      ) : (
        <div className="mt-4">
          <RecordList mode="customers">
            {list.map((c) => {
              const profile = () => navigate('/customers/' + c._id);
              const billLabel = c.isAyushman
                ? uiT('Bill with Ayushman', 'आयुष्मान से बिल बनाएं')
                : uiT('Bill', 'बिल बनाएं');

              return (
                <article key={c._id} className="record-row" aria-label={c.name}>
                  <RecordIdentity name={c.name} mobile={c.mobile} onOpen={profile}>
                    {c.isAyushman && <span className="customer-abha">ABHA</span>}
                  </RecordIdentity>
                  <div className="record-state">
                    <span className="font-medium">
                      {c.totalVisits || 0}{' '}
                      {c.totalVisits === 1 ? uiT('visit', 'विज़िट') : uiT('visits', 'विज़िट')}
                    </span>
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      className="inline-flex items-center gap-1.5 min-h-8 text-[13px] font-medium text-[rgb(var(--accent-text))] hover:underline"
                      onClick={() => {
                        setPreview(c);
                        void loadCardDetail(c._id);
                      }}
                    >
                      <History size={15} />
                      {uiT('History', 'इतिहास')}
                    </button>
                  </div>
                  <RecordBalance
                    customer
                    due={c.pendingAmount || (c.totalVisits || c.totalSpent ? 0 : undefined)}
                    total={c.totalSpent || (c.totalVisits ? 0 : undefined)}
                  />
                  <div className="record-actions">
                    <button
                      className="record-icon"
                      onClick={() => openEdit(c)}
                      title={uiT('Edit', 'संपादित करें')}
                      aria-label={uiT('Edit', 'संपादित करें')}
                    >
                      <Edit2 size={16} />
                    </button>
                    {!isStaff && (
                      <button
                        type="button"
                        className="record-icon"
                        aria-haspopup="dialog"
                        title={uiT('WhatsApp reminder', 'WhatsApp रिमाइंडर')}
                        aria-label={uiT('WhatsApp reminder', 'WhatsApp रिमाइंडर')}
                        onClick={() => setReminderId(c._id)}
                      >
                        <Bell size={17} />
                      </button>
                    )}
                    <button
                      className="record-icon"
                      onClick={() => navigate('/pickup?customerId=' + c._id)}
                      title={billLabel}
                      aria-label={billLabel}
                    >
                      <ReceiptText size={18} />
                    </button>
                    <button
                      className="record-action primary"
                      onClick={() => navigate('/customers/' + c._id + '/create-visit')}
                    >
                      <Plus size={17} />
                      {uiT('New visit', 'नई विज़िट')}
                    </button>
                  </div>
                </article>
              );
            })}
          </RecordList>

          {pages > 1 && (
            <div className="flex items-center justify-center gap-3 mt-5">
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
        </div>
      )}

      {reminderId && (
        <CustomerReminder
          key={reminderId}
          customerId={reminderId}
          onClose={() => setReminderId(null)}
        />
      )}
      {preview && (
        <Modal
          title={uiT('Customer history', 'ग्राहक इतिहास')}
          open
          onClose={() => setPreview(null)}
          size="lg"
        >
          <div
            role="region"
            aria-label={preview.name}
            className="text-sm text-th-text space-y-5 [overflow-wrap:anywhere]"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold">{preview.name}</h3>
                <p className="text-th-secondary">
                  {[preview.mobile, preview.customerId, preview.city].filter(Boolean).join(' · ')}
                </p>
                {!!preview.tags?.length && (
                  <p className="text-th-secondary text-xs mt-1">{preview.tags.join(' · ')}</p>
                )}
              </div>
              <button
                className="record-action primary max-w-fit whitespace-nowrap"
                onClick={() => navigate('/customers/' + preview._id)}
              >
                {uiT('Profile', 'प्रोफ़ाइल')}
              </button>
            </div>
            <dl className="grid grid-cols-3 py-3 gap-3 border-y border-th-border tabular-nums">
              <div>
                <dt className="text-th-secondary">{uiT('Visits', 'विज़िट')}</dt>
                <dd className="font-semibold">{preview.totalVisits || 0}</dd>
              </div>
              <div>
                <dt className="text-th-secondary">{uiT('Spent', 'खर्च')}</dt>
                <dd className="font-semibold">{visitCurrency(preview.totalSpent || 0)}</dd>
              </div>
              <div>
                <dt className="text-th-secondary">{uiT('Due', 'बकाया')}</dt>
                <dd className="font-semibold">{visitCurrency(preview.pendingAmount || 0)}</dd>
              </div>
            </dl>
            {detail?.failed ? (
              <div role="alert">
                {uiT('History unavailable', 'इतिहास उपलब्ध नहीं')}{' '}
                <button className="ml-2 underline" onClick={() => loadCardDetail(preview._id)}>
                  {uiT('Retry', 'पुनः प्रयास करें')}
                </button>
              </div>
            ) : !detail || detail.loading ? (
              <p role="status">{uiT('Loading history…', 'इतिहास लोड हो रहा है…')}</p>
            ) : (
              <>
                <section className="space-y-2">
                  <h3 className="font-semibold">{uiT('Recent orders', 'पिछले ऑर्डर')}</h3>
                  {!detail.orders.length && (
                    <p className="text-th-secondary">
                      {uiT('No orders yet', 'अभी तक कोई ऑर्डर नहीं')}
                    </p>
                  )}
                  {detail.orders.map((o) => (
                    <button
                      key={o._id}
                      onClick={() =>
                        navigate(
                          '/customers/' +
                            preview._id +
                            '?visitId=' +
                            (o.visitId || '') +
                            '&orderId=' +
                            encodeURIComponent(o._id)
                        )
                      }
                      className="flex flex-wrap w-full gap-2 items-center text-left py-1 hover:underline"
                    >
                      <span>{reference(o)}</span>
                      <span className="text-th-secondary text-xs">{fmtDate(o.createdAt)}</span>
                      <span
                        className={
                          'ml-auto rounded-md px-2 py-1 text-xs font-medium ' + colors[o.status]
                        }
                      >
                        {labels[o.status] || o.status}
                      </span>
                    </button>
                  ))}
                </section>
                <section className="space-y-3">
                  <h3 className="font-semibold">
                    {uiT('Recent prescriptions', 'पिछले प्रिस्क्रिप्शन')}
                  </h3>
                  {!detail.prescriptions.length && (
                    <p className="text-th-secondary">
                      {uiT('No prescriptions yet', 'अभी तक कोई नुस्खा नहीं')}
                    </p>
                  )}
                  {detail.prescriptions.map((rx, i) => (
                    <div key={rx._id || i} className="space-y-1.5">
                      <div className="flex justify-between text-xs text-th-secondary">
                        <span>{fmtDate(rx.createdAt)}</span>
                        {rx.pd && <span>PD {rx.pd}</span>}
                      </div>
                      <OrderPrescription rx={rx} embedded />
                    </div>
                  ))}
                </section>
              </>
            )}
            <button
              className="record-action w-full"
              onClick={() => navigate('/pickup?customerId=' + preview._id)}
            >
              <ReceiptText size={16} />
              {uiT('Open billing', 'बिल खोलें')}
            </button>
          </div>
        </Modal>
      )}

      {editing && (
        <Modal
          open
          size="lg"
          title={uiT('Edit customer', 'ग्राहक संपादित करें')}
          onClose={() => {
            if (!isLoading && !deletingId) setEditing(null);
          }}
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="border-b border-th-border pb-4">
              <h3 className="text-sm font-semibold text-th-text flex items-center gap-2 mb-3">
                <UserRound size={14} className="text-[#1ed760]" />{' '}
                {uiT('Personal Info', 'व्यक्तिगत जानकारी')}
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-sm font-medium text-th-secondary mb-1">
                    {uiT('Name', 'नाम')} *
                  </label>
                  <SmartSuggestInput
                    className="w-full border border-th-border bg-th-base text-th-text placeholder-[#a7a7a7] px-3 py-2.5 rounded-md text-sm outline-none focus:ring-1 focus:ring-[#1ed760] transition-shadow"
                    value={form.name}
                    onChange={(value) => setForm({ ...form, name: value })}
                    suggestions={customerNameSuggestions}
                    filterOptions={suggestName}
                    loading={customerNamesLoading}
                    required
                    aria-label={uiT('Customer name', 'ग्राहक का नाम')}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-th-secondary mb-1">
                    {uiT('Age', 'आयु')}
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="150"
                    inputMode="numeric"
                    className="w-full border border-th-border bg-th-base text-th-text placeholder-[#a7a7a7] px-3 py-2.5 rounded-md text-sm outline-none focus:ring-1 focus:ring-[#1ed760] transition-shadow [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                    value={form.age}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setForm({ ...form, age: e.target.value })
                    }
                    aria-label={uiT('Customer age', 'ग्राहक की आयु')}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-th-secondary mb-1">
                    {uiT('Gender', 'लिंग')}
                  </label>
                  <select
                    className="w-full border border-th-border bg-th-base text-th-text px-3 py-2.5 rounded-md text-sm outline-none focus:ring-1 focus:ring-[#1ed760] transition-shadow"
                    value={form.gender}
                    onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                      setForm({ ...form, gender: e.target.value })
                    }
                    aria-label={uiT('Customer gender', 'ग्राहक का लिंग')}
                  >
                    <option value="">{uiT('Select', 'चुनें')}</option>
                    <option value="Male">{uiT('Male', 'पुरुष')}</option>
                    <option value="Female">{uiT('Female', 'महिला')}</option>
                    <option value="Other">{uiT('Other', 'अन्य')}</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="border-b border-th-border pb-4">
              <h3 className="text-sm font-semibold text-th-text flex items-center gap-2 mb-3">
                <Phone size={14} className="text-[#1ed760]" /> {uiT('Contact', 'संपर्क')}
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-sm font-medium text-th-secondary mb-1">
                    {uiT('Mobile', 'मोबाइल')} *
                  </label>
                  <input
                    className="w-full border border-th-border bg-th-base text-th-text placeholder-[#a7a7a7] px-3 py-2.5 rounded-md text-sm outline-none focus:ring-1 focus:ring-[#1ed760] transition-shadow"
                    required
                    type="tel"
                    value={form.mobile}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setForm({ ...form, mobile: e.target.value })
                    }
                    aria-label={uiT('Mobile number', 'मोबाइल नंबर')}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-th-secondary mb-1">
                    {uiT('Alt Mobile', 'वैकल्पिक मोबाइल')}
                  </label>
                  <input
                    className="w-full border border-th-border bg-th-base text-th-text placeholder-[#a7a7a7] px-3 py-2.5 rounded-md text-sm outline-none focus:ring-1 focus:ring-[#1ed760] transition-shadow"
                    value={form.alternateMobile}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setForm({ ...form, alternateMobile: e.target.value })
                    }
                    aria-label={uiT('Alternate mobile number', 'वैकल्पिक मोबाइल नंबर')}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-th-secondary mb-1">
                    {uiT('Email', 'ईमेल')}
                  </label>
                  <input
                    type="email"
                    className="w-full border border-th-border bg-th-base text-th-text placeholder-[#a7a7a7] px-3 py-2.5 rounded-md text-sm outline-none focus:ring-1 focus:ring-[#1ed760] transition-shadow"
                    value={form.email}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setForm({ ...form, email: e.target.value })
                    }
                    aria-label={uiT('Email address', 'ईमेल पता')}
                  />
                </div>
              </div>
            </div>
            <div className="border-b border-th-border pb-4">
              <h3 className="text-sm font-semibold text-th-text flex items-center gap-2 mb-3">
                <MapPin size={14} className="text-[#1ed760]" /> {uiT('Address', 'पता')}
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-th-secondary mb-1">
                    {uiT('Address', 'पता')}
                  </label>
                  <textarea
                    className="w-full border border-th-border bg-th-base text-th-text placeholder-[#a7a7a7] px-3 py-2.5 rounded-md text-sm outline-none focus:ring-1 focus:ring-[#1ed760] transition-shadow"
                    rows={2}
                    value={form.address}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      setForm({ ...form, address: e.target.value })
                    }
                    aria-label={uiT('Address', 'पता')}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-th-secondary mb-1">
                    {uiT('City', 'शहर')}
                  </label>
                  <SmartSuggestInput
                    className="w-full border border-th-border bg-th-base text-th-text placeholder-[#a7a7a7] px-3 py-2.5 rounded-md text-sm outline-none focus:ring-1 focus:ring-[#1ed760] transition-shadow"
                    value={form.city}
                    onChange={(value) => setForm({ ...form, city: value })}
                    suggestions={citySuggestions}
                    loading={citiesLoading}
                    showOnEmpty
                    maxSuggestions={12}
                    aria-label={uiT('City', 'शहर')}
                  />
                </div>
              </div>
            </div>
            <div className="border-b border-th-border pb-4">
              <h3 className="text-sm font-semibold text-th-text flex items-center gap-2 mb-3">
                <Tag size={14} className="text-[#1ed760]" /> {uiT('Tags', 'टैग')}
              </h3>
              <input
                className="w-full border border-th-border bg-th-base text-th-text placeholder-[#a7a7a7] px-3 py-2.5 rounded-md text-sm outline-none focus:ring-1 focus:ring-[#1ed760] transition-shadow"
                placeholder="tag1, tag2"
                value={form.tags}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setForm({ ...form, tags: e.target.value })
                }
                aria-label={uiT('Tags', 'टैग')}
              />
            </div>
            <div className="border-b border-th-border pb-4">
              <h3 className="text-sm font-semibold text-th-text flex items-center gap-2 mb-3">
                <Tag size={14} className="text-[#1ed760]" /> Ayushman Bharat Scheme
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    id="isAyushman"
                    checked={form.isAyushman}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setForm({ ...form, isAyushman: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-th-border text-[#1ed760] focus:ring-[#1ed760]"
                  />
                  <label htmlFor="isAyushman" className="text-sm text-th-text font-medium">
                    Ayushman Beneficiary
                  </label>
                </div>
                <div>
                  <label className="block text-sm font-medium text-th-secondary mb-1">
                    ABHA Number
                  </label>
                  <input
                    className="w-full border border-th-border bg-th-base text-th-text placeholder-[#a7a7a7] px-3 py-2.5 rounded-md text-sm outline-none focus:ring-1 focus:ring-[#1ed760] transition-shadow"
                    value={form.abhaNumber}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setForm({ ...form, abhaNumber: e.target.value })
                    }
                    placeholder="ABHA number"
                    aria-label="ABHA number"
                  />
                </div>
              </div>
            </div>{' '}
            <div className="sticky -bottom-6 bg-th-surface flex flex-wrap items-center justify-end gap-2 py-3 border-t border-th-border">
              {!isStaff && (
                <button
                  type="button"
                  className="mr-auto p-2 rounded-md text-red-600 dark:text-red-400 hover:bg-red-500/10"
                  aria-label={uiT('Delete customer', 'ग्राहक हटाएं')}
                  title={uiT('Delete customer', 'ग्राहक हटाएं')}
                  disabled={isLoading || !!deletingId}
                  onClick={() => handleDelete(editing)}
                >
                  <Trash2 size={18} />
                </button>
              )}
              {error && (
                <p role="alert" className="w-full text-sm text-red-600 dark:text-red-400">
                  {error}
                </p>
              )}
              <button
                type="button"
                disabled={isLoading || !!deletingId}
                onClick={() => setEditing(null)}
                className="text-sm font-semibold px-3 py-2 rounded-lg bg-th-elevated text-th-secondary hover:bg-th-hover hover:text-th-text transition-colors"
              >
                {uiT('Cancel', 'रद्द करें')}
              </button>
              <button
                type="submit"
                disabled={isLoading || !!deletingId}
                className="text-sm font-semibold px-3 py-2 rounded-lg bg-[#1ed760] text-black hover:bg-[#1ed760]/90 active:scale-95 transition-transform disabled:opacity-50"
              >
                {isLoading ? uiT('Saving...', 'सहेजा जा रहा है...') : uiT('Save', 'सहेजें')}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
