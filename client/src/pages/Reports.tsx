import DateRangePicker from '../components/DateRangePicker';
import { useEffect, useState, useMemo } from 'react';
import {
  billAge,
  billProgress,
  loadReport,
  exportRows,
  csvCell,
  pageSize,
  reportRange,
  type ReportTab,
  type ReportData,
} from '../services/report.service';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { visitCurrency as money } from '../utils/visit';
import { shopDay, formatShopDate } from '../utils/date';
import './bills.css';
import './reports.css';

import {
  Users,
  TrendingUp,
  Clock,
  Package,
  Search,
  RefreshCw,
  X,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  Download,
} from 'lucide-react';
import { useTranslate } from '../context/TranslateContext';
import type { Customer } from '../types';

const TABS: { key: ReportTab; label: string; icon: typeof Users }[] = [
  { key: 'sales', label: 'Sales', icon: TrendingUp },
  { key: 'pending', label: 'Pending', icon: Clock },
  { key: 'customers', label: 'Customers', icon: Users },
  { key: 'inventory', label: 'Inventory', icon: Package },
];

const DATE_PRESETS = [
  { label: 'Today' },
  { label: 'This Week' },
  { label: 'This Month' },
  { label: 'This Quarter' },
  { label: 'This Year' },
  { label: 'All' },
  { label: 'Yesterday' },
];

export default function Reports() {
  const { currentBranchId } = useAuth();
  return <BranchReports key={currentBranchId} />;
}
function BranchReports() {
  const [term, setTerm] = useState('');
  const [search, setSearch] = useState('');
  const searchable = (tab: ReportTab) => tab === 'customers' || tab === 'pending';
  useEffect(() => {
    const timer = setTimeout(() => setSearch(term.trim()), term ? 250 : 0);
    return () => clearTimeout(timer);
  }, [term]);
  function changeTab(tab: ReportTab) {
    setTab(tab);
    setPage(1);
    setTerm('');
    setSearch('');
    setExportError(false);
  }
  const today = shopDay();

  const { uiT } = useTranslate();
  const tabLabels: Record<string, string> = {
    Customers: 'ग्राहक',
    Sales: 'बिक्री',
    Pending: 'बाकी',
    Inventory: 'इन्वेंट्री',
  };
  const presetLabels: Record<string, string> = {
    Today: 'आज',
    Yesterday: 'कल',
    'This Week': 'इस सप्ताह',
    'This Month': 'इस महीने',
    'This Quarter': 'इस तिमाही',
    'This Year': 'इस वर्ष',
    All: 'सभी',
  };
  const [activeTab, setTab] = useState<ReportTab>('sales');
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: ReportData }>();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const [datePreset, setDatePreset] = useState<number>(2);
  const [customStart, setCustomStart] = useState<string>('');
  const [customEnd, setCustomEnd] = useState<string>('');

  const dateRange = useMemo(
    () =>
      customStart || customEnd
        ? { start: customStart, end: customEnd }
        : reportRange(datePreset, new Date(today)),
    [customStart, customEnd, datePreset, today]
  );
  const key = JSON.stringify([activeTab, dateRange, page, retry, search]);
  const invalid =
    (activeTab === 'sales' || activeTab === 'pending') &&
    !!dateRange.end &&
    dateRange.start > dateRange.end;
  useEffect(() => {
    if (invalid || term.trim() !== search) return;
    let active = true;
    loadReport(activeTab, dateRange, page, pageSize, search)
      .then((data) => {
        if (!active) return;
        const last = Math.max(
          1,
          Math.ceil((data.customers?.total ?? data.pending?.total ?? 0) / pageSize)
        );
        if (page > last) setPage(last);
        else setResult({ key, data });
      })
      .catch(() => {
        if (active) setResult({ key });
      });
    return () => {
      active = false;
    };
  }, [key, activeTab, page, invalid, dateRange, search, term]);
  const loading = term.trim() !== search || result?.key !== key;
  const report = loading || invalid ? undefined : result?.data;
  const salesData = report?.sales;
  const customerData = report?.customers?.rows || [];
  const pendingData = report?.pending?.rows || [];
  const topCustomers = report?.customers?.topCustomers || [];
  const invData = report?.inventory;
  const total = report?.customers?.total ?? report?.pending?.total ?? 0;
  const pages = Math.ceil(total / pageSize);
  function handlePresetClick(index: number) {
    setPage(1);
    setDatePreset(index);
    setCustomStart('');
    setCustomEnd('');
  }

  async function download() {
    if (activeTab !== 'pending' && activeTab !== 'customers') return;
    setExporting(true);
    setExportError(false);
    try {
      const data =
        activeTab === 'customers'
          ? [
              [
                uiT('Name', 'नाम'),
                uiT('Mobile', 'मोबाइल'),
                uiT('Visits', 'विज़िट'),
                uiT('Total Spent', 'कुल खर्च'),
                uiT('Pending Amount', 'बाकी राशि'),
              ],
              ...(await exportRows(activeTab, dateRange, total, search)).map((c) => [
                c.name || '',
                c.mobile || '',
                c.totalVisits || 0,
                c.totalSpent || 0,
                c.pendingAmount || 0,
              ]),
            ]
          : [
              [
                uiT('Bill', 'बिल'),
                uiT('Customer', 'ग्राहक'),
                uiT('Total', 'कुल'),
                uiT('Pending', 'बाकी'),
                uiT('Days', 'दिन'),
              ],
              ...(await exportRows(activeTab, dateRange, total, search)).map((b) => [
                b.billNumber || '',
                b.customer?.name || '—',
                b.totalAmount,
                b.pendingAmount,
                billAge(b.createdAt, today),
              ]),
            ];
      const csv = data.map((row) => row.map(csvCell).join(',')).join('\r\n');
      const url = URL.createObjectURL(
        new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' })
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = 'reports-' + activeTab + '-' + today + '.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  }
  const ranged = activeTab === 'sales' || activeTab === 'pending';
  const preset = DATE_PRESETS[datePreset]?.label;
  const progress = salesData && billProgress(salesData);
  const displayDate =
    customStart || customEnd
      ? [customStart || '…', customEnd || '…'].join(' – ')
      : uiT(preset, presetLabels[preset]);
  function customerRows(customers: Customer[]) {
    return (
      <div>
        {customers.map((c) => (
          <Link className="report-row" key={c._id} to={'/customers/' + encodeURIComponent(c._id)}>
            <div>
              <strong>{c.name}</strong>
              <small>{c.mobile}</small>
            </div>
            <div>
              <small>{uiT('Visits', 'विज़िट')}</small>
              {c.totalVisits || 0}
            </div>
            <div>
              <small>{uiT('Spent', 'खर्च')}</small>
              {money(c.totalSpent || 0)}
            </div>
            <div>
              <small>{uiT('Pending', 'बकाया')}</small>
              <span className={c.pendingAmount ? 'report-warning' : ''}>
                {money(c.pendingAmount || 0)}
              </span>
            </div>
          </Link>
        ))}
      </div>
    );
  }
  return (
    <div className="bill-directory reports space-y-4 pt-2 pb-6 text-th-text">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-bold tracking-tight">{uiT('Reports', 'रिपोर्ट')}</h1>
        {searchable(activeTab) && (
          <div className="bill-control bill-search">
            <Search size={16} className="shrink-0 text-th-secondary" />
            <input
              type="search"
              className="min-w-0 flex-1 bg-transparent outline-none font-normal"
              maxLength={100}
              aria-label={uiT('Search reports', 'रिपोर्ट खोजें')}
              placeholder={
                activeTab === 'pending'
                  ? uiT('Bill number, name or phone', 'बिल नंबर, नाम या फोन')
                  : uiT('Name or phone', 'नाम या फोन')
              }
              value={term}
              onChange={(e) => {
                setTerm(e.target.value);
                setPage(1);
              }}
            />
            {term && (
              <button
                aria-label={uiT('Clear search', 'खोज हटाएं')}
                onClick={() => {
                  setTerm('');
                  setPage(1);
                }}
              >
                <X size={16} />
              </button>
            )}
          </div>
        )}
        {ranged && (
          <DateRangePicker
            label={displayDate}
            startDate={dateRange.start}
            endDate={dateRange.end}
            allowOpenRange
            presets={[0, 6, 1, 2, 3, 4, 5].map((i) => ({
              label: uiT(DATE_PRESETS[i].label, presetLabels[DATE_PRESETS[i].label]),
              active: !customStart && !customEnd && datePreset === i,
              select: () => handlePresetClick(i),
            }))}
            onChange={(start, end) => {
              setCustomStart(start);
              setCustomEnd(end);
              setPage(1);
            }}
          />
        )}
        {searchable(activeTab) && (
          <button
            className="bill-control"
            disabled={exporting || !total || loading}
            onClick={download}
            aria-label={
              activeTab === 'customers'
                ? uiT('Export customers CSV', 'ग्राहक CSV निर्यात')
                : uiT('Export pending bills CSV', 'बाकी बिल CSV निर्यात')
            }
          >
            <Download size={16} />
            <span className="report-export">
              {exporting ? uiT('Exporting…', 'निर्यात जारी…') : uiT('Export CSV', 'CSV निर्यात')}
            </span>
          </button>
        )}
        <button
          className="bill-control"
          aria-label={uiT('Refresh report', 'रिपोर्ट रीफ़्रेश करें')}
          onClick={() => {
            setRetry((v) => v + 1);
            setExportError(false);
          }}
        >
          <RefreshCw size={16} className={loading && !invalid ? 'animate-spin' : ''} />
        </button>
      </header>
      <nav className="report-tabs" aria-label={uiT('Reports', 'रिपोर्ट')}>
        {TABS.map(({ key, label, icon: Icon }) => (
          <button
            className="bill-control"
            aria-pressed={activeTab === key}
            key={key}
            onClick={() => changeTab(key)}
          >
            <Icon size={16} />
            {uiT(label, tabLabels[label])}
          </button>
        ))}
      </nav>
      {exportError && (
        <p role="alert">
          {uiT(
            'Export failed. Refresh the report and retry.',
            'निर्यात विफल। रिपोर्ट रीफ़्रेश करें।'
          )}
        </p>
      )}
      {invalid ? (
        <p role="alert">
          {uiT('End date must be on or after the start date.', 'अंतिम तिथि जाँचें।')}
        </p>
      ) : loading ? (
        <p role="status" className="text-sm text-th-secondary">
          {uiT('Loading report…', 'रिपोर्ट लोड हो रही है…')}
        </p>
      ) : !report ? (
        <button className="bill-control" onClick={() => setRetry((v) => v + 1)}>
          {uiT('Report unavailable. Try again', 'रिपोर्ट उपलब्ध नहीं है। फिर कोशिश करें')}
        </button>
      ) : (
        <>
          {salesData && progress && (
            <>
              <dl className="report-metrics">
                <Metric
                  name={uiT('Net sales', 'शुद्ध बिक्री')}
                  value={money(salesData.totalRevenue)}
                  hint={
                    salesData.billCount +
                    ' ' +
                    uiT(salesData.billCount === 1 ? 'bill' : 'bills', 'बिल')
                  }
                />
                <Metric
                  name={uiT('Collected', 'कुल संग्रह')}
                  value={money(salesData.totalCollection)}
                  hint={
                    salesData.paymentCount +
                    ' ' +
                    uiT(salesData.paymentCount === 1 ? 'payment' : 'payments', 'भुगतान')
                  }
                />
                <Metric
                  name={uiT('Outstanding', 'बकाया')}
                  value={money(salesData.outstanding)}
                  hint={uiT('On these bills', 'इन बिलों पर')}
                />
              </dl>
              <div className="report-columns">
                <section>
                  <h2>{uiT('Bills issued', 'जारी बिल')}</h2>
                  <div className="report-line">
                    <span>{uiT('Paid on these bills', 'इन बिलों पर भुगतान')}</span>
                    <strong>{money(progress.paid)}</strong>
                  </div>
                  {progress.percent !== null && (
                    <>
                      <progress
                        aria-label={uiT('Share paid', 'भुगतान प्रतिशत')}
                        value={progress.percent}
                        max={100}
                      />
                      <small>
                        {progress.percent.toFixed(1)}% {uiT('paid to date', 'अब तक भुगतान')}
                      </small>
                    </>
                  )}
                  <div className="report-line">
                    <span>{uiT('Average bill', 'औसत बिल')}</span>
                    <strong>
                      {salesData.billCount
                        ? money(salesData.totalRevenue / salesData.billCount)
                        : '—'}
                    </strong>
                  </div>
                  <div className="report-line">
                    <span>{uiT('Discounts', 'कुल छूट')}</span>
                    <strong>{money(salesData.totalDiscount)}</strong>
                  </div>
                  <button
                    className="inline-flex items-center gap-2 text-th-accent font-semibold py-2"
                    onClick={() => changeTab('pending')}
                  >
                    {uiT('View pending bills', 'बकाया बिल देखें')}
                    <ArrowRight size={16} />
                  </button>
                </section>
                <section>
                  <h2>{uiT('Payments received', 'प्राप्त भुगतान')}</h2>
                  <small>
                    {uiT(
                      'Includes payments on earlier bills.',
                      'पुराने बिलों के भुगतान भी शामिल हैं।'
                    )}
                  </small>
                  {[...(salesData.methods || [])]
                    .sort((a, b) => b.amount - a.amount)
                    .map((m) => (
                      <div key={m.mode}>
                        <div className="report-line">
                          <span>
                            {m.mode} · {m.count}
                          </span>
                          <strong>{money(m.amount)}</strong>
                        </div>
                        <progress
                          aria-label={m.mode}
                          value={m.amount}
                          max={salesData.totalCollection || 1}
                        />
                      </div>
                    ))}
                  {!salesData.paymentCount && (
                    <p className="py-4">
                      {uiT('No payments in this period', 'इस अवधि में कोई भुगतान नहीं')}
                    </p>
                  )}
                </section>
              </div>
            </>
          )}
          {report.customers && (
            <>
              <dl className="report-metrics">
                <Metric name={uiT('Customers', 'ग्राहक')} value={total} />
                <Metric name={uiT('One visit', 'एक विज़िट')} value={report.customers.firstVisit} />
                <Metric
                  name={uiT('Returning', 'वापसी ग्राहक')}
                  value={report.customers.returning}
                />
              </dl>
              {!!topCustomers.length && (
                <details>
                  <summary className="cursor-pointer py-2 font-semibold">
                    {uiT('Top customers by spend', 'खर्च के अनुसार शीर्ष ग्राहक')}
                  </summary>
                  {customerRows(topCustomers)}
                </details>
              )}
              {total ? (
                customerRows(customerData)
              ) : (
                <p>{uiT('No customers found', 'कोई ग्राहक नहीं मिला')}</p>
              )}
            </>
          )}
          {report.pending && (
            <>
              <dl className="report-metrics">
                <Metric name={uiT('Pending bills', 'बाकी बिल')} value={total} />
                <Metric name={uiT('Outstanding', 'बकाया')} value={money(report.pending.amount)} />
                <Metric
                  name={uiT('Over 30 days', '30 दिन से अधिक')}
                  value={money(report.pending.overdue)}
                />
              </dl>
              {!total ? (
                <p>{uiT('No pending bills', 'कोई बकाया बिल नहीं')}</p>
              ) : (
                <div>
                  {pendingData.map((b) => {
                    const age = billAge(b.createdAt, today);
                    return (
                      <Link
                        key={b._id}
                        to={
                          '/bills?' +
                          new URLSearchParams({
                            billId: b._id,
                            ...(typeof b.customerId === 'string'
                              ? { customerId: b.customerId }
                              : {}),
                          })
                        }
                        className="report-row"
                      >
                        <div>
                          <strong>{b.customer?.name || '—'}</strong>
                          <small>{b.customer?.mobile}</small>
                        </div>
                        <div>
                          {b.billNumber}
                          <small>{formatShopDate(b.createdAt)}</small>
                        </div>
                        <div>
                          <small>{uiT('Bill total', 'कुल बिल')}</small>
                          {money(b.totalAmount)}
                        </div>
                        <div>
                          <strong className="report-warning">{money(b.pendingAmount)}</strong>
                          <small>
                            {age === 0
                              ? uiT('Issued today', 'आज जारी')
                              : age +
                                ' ' +
                                uiT(age === 1 ? 'day pending' : 'days pending', 'दिन से बकाया')}
                          </small>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </>
          )}
          {invData && (
            <>
              <dl className="report-metrics">
                <Metric
                  name={uiT('Items', 'आइटम')}
                  value={invData.overview.totalItems}
                  hint={
                    invData.overview.totalQuantity +
                    ' ' +
                    uiT(invData.overview.totalQuantity === 1 ? 'unit' : 'units', 'इकाई')
                  }
                />
                <Metric
                  name={uiT('Retail value', 'बिक्री मूल्य')}
                  value={money(invData.overview.totalValue)}
                />
                <Metric
                  name={uiT('Low stock', 'कम स्टॉक')}
                  value={invData.overview.lowStockCount}
                  hint={uiT('5 or fewer left', '5 या कम')}
                />
              </dl>
              <div className="report-columns">
                <section>
                  <h2>
                    {uiT('Categories', 'श्रेणियाँ')} · {invData.categoryBreakdown.length}
                  </h2>
                  {invData.categoryBreakdown.map((c) => (
                    <div className="report-line" key={c._id}>
                      <span>
                        {c._id || uiT('Uncategorized', 'बिना श्रेणी')}
                        <small>
                          {c.count} {uiT(c.count === 1 ? 'item' : 'items', 'आइटम')}
                        </small>
                      </span>
                      <strong>
                        {c.totalQuantity} {uiT(c.totalQuantity === 1 ? 'unit' : 'units', 'इकाई')}
                      </strong>
                    </div>
                  ))}
                  {!invData.categoryBreakdown.length && (
                    <p>{uiT('No inventory yet', 'कोई स्टॉक नहीं')}</p>
                  )}
                </section>
                <section>
                  <h2>
                    {uiT('Low stock', 'कम स्टॉक')} · {invData.lowStockItems.length}/
                    {invData.overview.lowStockCount}
                  </h2>
                  {invData.lowStockItems.map((item) => (
                    <div className="report-line" key={item._id}>
                      <span>
                        {[item.brand, item.model].filter(Boolean).join(' ') || item.category}
                        <small>
                          {item.sku} · {item.category}
                        </small>
                      </span>
                      <strong className="report-warning">
                        {item.quantity} {uiT('left', 'शेष')}
                      </strong>
                    </div>
                  ))}
                  {!invData.lowStockItems.length && (
                    <p>{uiT('No low stock items', 'कम स्टॉक वाले आइटम नहीं हैं')}</p>
                  )}
                </section>
              </div>
            </>
          )}
          {pages > 1 && (
            <div className="flex gap-3 justify-center items-center text-sm">
              <button
                className="bill-control"
                aria-label={uiT('Previous', 'पिछला')}
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              {page} / {pages}
              <button
                className="bill-control"
                aria-label={uiT('Next', 'अगला')}
                disabled={page >= pages}
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
function Metric({ name, value, hint }: { name: string; value: number | string; hint?: string }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{value}</dd>
      {hint && (
        <dd>
          <small>{hint}</small>
        </dd>
      )}
    </div>
  );
}
