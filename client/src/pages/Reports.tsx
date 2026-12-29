import React, { useEffect, useState, useMemo } from 'react';
import {
  loadReport,
  exportRows,
  csvCell,
  pageSize,
  reportRange,
  type ReportTab,
  type ReportData,
} from '../services/report.service';
import PageSkeleton from '../components/PageSkeleton';
import ShineCard from '../components/ShineCard';
import {
  Users,
  TrendingUp,
  Clock,
  Package,
  AlertTriangle,
  Download,
  ShoppingCart,
  Calendar,
} from 'lucide-react';
import { useTranslate } from '../context/TranslateContext';
import type { Customer, Bill, InventoryItem } from '../types';
import { todayStr } from '../utils/date';

const TABS: { key: ReportTab; label: string; icon: typeof Users }[] = [
  { key: 'customers', label: 'Customers', icon: Users },
  { key: 'sales', label: 'Sales', icon: TrendingUp },
  { key: 'pending', label: 'Pending', icon: Clock },
  { key: 'inventory', label: 'Inventory', icon: Package },
];

const DATE_PRESETS = [
  { label: 'Today' },
  { label: 'This Week' },
  { label: 'This Month' },
  { label: 'This Quarter' },
  { label: 'This Year' },
  { label: 'All' },
];

export default function Reports() {
  const { uiT } = useTranslate();
  const tabLabels: Record<string, string> = {
    Customers: 'ग्राहक',
    Sales: 'बिक्री',
    Pending: 'बाकी',
    Inventory: 'इन्वेंट्री',
  };
  const presetLabels: Record<string, string> = {
    Today: 'आज',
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
      customStart || customEnd ? { start: customStart, end: customEnd } : reportRange(datePreset),
    [customStart, customEnd, datePreset]
  );
  const key = JSON.stringify([activeTab, dateRange, page, retry]);
  const invalid =
    (activeTab === 'sales' || activeTab === 'pending') &&
    !!dateRange.end &&
    dateRange.start > dateRange.end;
  useEffect(() => {
    if (invalid) return;
    let active = true;
    loadReport(activeTab, dateRange, page)
      .then((data) => {
        if (active) setResult({ key, data });
      })
      .catch(() => {
        if (active) setResult({ key });
      });
    return () => {
      active = false;
    };
  }, [key, activeTab, page, invalid, dateRange]);
  const loading = result?.key !== key;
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
              ...(await exportRows(activeTab, dateRange, total)).map((c) => [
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
              ...(await exportRows(activeTab, dateRange, total)).map((b) => [
                b.billNumber || '',
                b.customer?.name || '—',
                b.totalAmount,
                b.pendingAmount,
                Math.floor((Date.now() - new Date(b.createdAt).getTime()) / 86400000),
              ]),
            ];
      const csv = data.map((row) => row.map(csvCell).join(',')).join('\r\n');
      const url = URL.createObjectURL(
        new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' })
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = 'reports-' + activeTab + '-' + todayStr() + '.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  }
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="page-title">{uiT('Reports', 'रिपोर्ट')}</h1>
          <p className="page-subtitle">
            {uiT('Business insights and analytics.', 'व्यापार जानकारी और विश्लेषण।')}
          </p>
        </div>
        <div className="flex gap-2">
          {activeTab === 'customers' && customerData?.length > 0 && (
            <button
              disabled={exporting}
              onClick={download}
              aria-label={uiT('Export customers CSV', 'ग्राहक CSV निर्यात')}
              className="btn-secondary btn-sm flex items-center gap-1.5"
            >
              <Download size={14} />{' '}
              {exporting ? uiT('Exporting…', 'निर्यात जारी…') : uiT('Export CSV', 'CSV निर्यात')}
            </button>
          )}
          {activeTab === 'pending' && pendingData?.length > 0 && (
            <button
              disabled={exporting}
              onClick={download}
              aria-label={uiT('Export pending bills CSV', 'बाकी बिल CSV निर्यात')}
              className="btn-secondary btn-sm flex items-center gap-1.5"
            >
              <Download size={14} />{' '}
              {exporting ? uiT('Exporting…', 'निर्यात जारी…') : uiT('Export CSV', 'CSV निर्यात')}
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-th-border">
        <div className="flex gap-1 overflow-x-auto">
          {TABS.map((t) => {
            const Icon = t.icon;
            const isActive = activeTab === t.key;
            return (
              <button
                key={t.key}
                onClick={() => {
                  setPage(1);
                  setTab(t.key);
                  setExportError(false);
                }}
                aria-label={uiT(t.label, tabLabels[t.label] || t.label)}
                aria-pressed={isActive}
                className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors shrink-0 ${
                  isActive
                    ? 'border-[#1ed760] text-[#1ed760]'
                    : 'border-transparent text-th-muted hover:text-th-secondary'
                }`}
              >
                <Icon size={16} /> {uiT(t.label, tabLabels[t.label] || t.label)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Date Filters (Sales + Pending) */}
      {(activeTab === 'sales' || activeTab === 'pending') && (
        <div className="flex flex-wrap items-center gap-2">
          <Calendar size={14} className="text-th-muted" />
          {DATE_PRESETS.map((p, i) => (
            <button
              key={p.label}
              onClick={() => handlePresetClick(i)}
              aria-label={uiT(p.label, presetLabels[p.label] || p.label)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-all ${
                datePreset === i && !customStart
                  ? 'bg-[#1ed760]/10 border-[#1ed760]/30 text-[#1ed760]'
                  : 'bg-th-elevated border-th-border text-th-secondary hover:border-[#555]'
              }`}
            >
              {uiT(p.label, presetLabels[p.label] || p.label)}
            </button>
          ))}
          <span className="text-th-border text-xs px-1">|</span>
          <input
            type="date"
            value={customStart}
            aria-label={uiT('Start date', 'प्रारंभ तिथि')}
            onChange={(e) => {
              setCustomStart(e.target.value);
              setPage(1);
              setDatePreset(-1);
            }}
            className="text-xs bg-th-elevated border border-th-border rounded-lg px-2.5 py-1.5 text-th-secondary focus:outline-none"
          />
          <span className="text-th-muted text-xs">to</span>
          <input
            type="date"
            value={customEnd}
            aria-label={uiT('End date', 'अंतिम तिथि')}
            onChange={(e) => {
              setCustomEnd(e.target.value);
              setPage(1);
              setDatePreset(-1);
            }}
            className="text-xs bg-th-elevated border border-th-border rounded-lg px-2.5 py-1.5 text-th-secondary focus:outline-none"
          />
          {(customStart || customEnd) && (
            <button
              onClick={() => {
                setCustomStart('');
                setCustomEnd('');
                setPage(1);
                setDatePreset(2);
              }}
              aria-label={uiT('Clear date range', 'तिथि सीमा साफ़ करें')}
              className="text-xs text-th-muted hover:text-[#e74c3c] px-2"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {/* ──────────────── CUSTOMERS ──────────────── */}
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
          {uiT(
            'End date must be on or after the start date.',
            'अंतिम तिथि प्रारंभ तिथि से पहले नहीं हो सकती।'
          )}
        </p>
      ) : loading ? (
        <PageSkeleton page="reports" />
      ) : !report ? (
        <div role="alert">
          {uiT('Report unavailable.', 'रिपोर्ट उपलब्ध नहीं है।')}{' '}
          <button className="btn-secondary" onClick={() => setRetry((n) => n + 1)}>
            {uiT('Try again', 'फिर कोशिश करें')}
          </button>
        </div>
      ) : (
        <>
          {activeTab === 'customers' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <ShineCard className="card text-center">
                  <p className="text-3xl font-bold text-th-text">{total.toLocaleString()}</p>
                  <p className="text-sm text-th-secondary">
                    {uiT('Total Customers', 'कुल ग्राहक')}
                  </p>
                </ShineCard>
                <ShineCard className="card text-center">
                  <p className="text-3xl font-bold text-[#1ed760]">
                    {(report.customers?.firstVisit ?? 0).toLocaleString()}
                  </p>
                  <p className="text-sm text-th-secondary">{uiT('One visit', 'एक विज़िट')}</p>
                </ShineCard>
                <ShineCard className="card text-center">
                  <p className="text-3xl font-bold text-[#1ed760]">
                    {(report.customers?.returning ?? 0).toLocaleString()}
                  </p>
                  <p className="text-sm text-th-secondary">
                    {uiT('Returning Customers', 'वापसी ग्राहक')}
                  </p>
                </ShineCard>
              </div>

              {topCustomers.length > 0 && (
                <div className="card">
                  <h3 className="section-title mb-4">
                    {uiT('Top Customers by Spend', 'खर्च के अनुसार शीर्ष ग्राहक')}
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-th-border">
                          <th className="text-left py-2 px-3 text-th-muted font-medium">#</th>
                          <th className="text-left py-2 px-3 text-th-muted font-medium">
                            {uiT('Name', 'नाम')}
                          </th>
                          <th className="text-right py-2 px-3 text-th-muted font-medium">
                            {uiT('Visits', 'विज़िट')}
                          </th>
                          <th className="text-right py-2 px-3 text-th-muted font-medium">
                            {uiT('Total Spent', 'कुल खर्च')}
                          </th>
                          <th className="text-right py-2 px-3 text-th-muted font-medium">
                            {uiT('Pending', 'बाकी')}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {topCustomers.slice(0, 10).map((c: Customer, i: number) => (
                          <tr key={c._id} className="border-b border-th-card hover:bg-th-elevated">
                            <td className="py-2 px-3 text-th-muted text-xs">{i + 1}</td>
                            <td className="py-2 px-3 font-medium text-th-text">{c.name}</td>
                            <td className="py-2 px-3 text-right text-th-secondary">
                              {c.totalVisits || 0}
                            </td>
                            <td className="py-2 px-3 text-right text-[#1ed760] font-medium">
                              ₹{(c.totalSpent || 0).toLocaleString()}
                            </td>
                            <td className="py-2 px-3 text-right">
                              <span
                                className={
                                  (c.pendingAmount || 0) > 0
                                    ? 'text-amber-400 font-medium'
                                    : 'text-th-muted'
                                }
                              >
                                {(c.pendingAmount || 0) > 0
                                  ? `₹${(c.pendingAmount || 0).toLocaleString()}`
                                  : '—'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="card">
                <h3 className="section-title mb-4">
                  {uiT('All Customers', 'सभी ग्राहक')} ({total})
                </h3>
                {!customerData || customerData.length === 0 ? (
                  <p className="text-th-muted text-sm text-center py-8">
                    {uiT('No customers yet.', 'अभी तक कोई ग्राहक नहीं।')}
                  </p>
                ) : (
                  <div className="overflow-x-auto max-h-96 overflow-y-auto">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-th-surface">
                        <tr className="border-b border-th-border">
                          <th className="text-left py-2 px-3 text-th-muted font-medium">
                            {uiT('Name', 'नाम')}
                          </th>
                          <th className="text-left py-2 px-3 text-th-muted font-medium">
                            {uiT('Mobile', 'मोबाइल')}
                          </th>
                          <th className="text-right py-2 px-3 text-th-muted font-medium">
                            {uiT('Visits', 'विज़िट')}
                          </th>
                          <th className="text-right py-2 px-3 text-th-muted font-medium">
                            {uiT('Total Spent', 'कुल खर्च')}
                          </th>
                          <th className="text-right py-2 px-3 text-th-muted font-medium">
                            {uiT('Pending', 'बाकी')}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {customerData?.map((c: Customer) => (
                          <tr key={c._id} className="border-b border-th-card hover:bg-th-elevated">
                            <td className="py-2 px-3 font-medium text-th-text">{c.name}</td>
                            <td className="py-2 px-3 text-th-secondary">{c.mobile || '—'}</td>
                            <td className="py-2 px-3 text-right text-th-secondary">
                              {(c.totalVisits || 0).toLocaleString()}
                            </td>
                            <td className="py-2 px-3 text-right text-[#1ed760] font-medium">
                              ₹{(c.totalSpent || 0).toLocaleString()}
                            </td>
                            <td className="py-2 px-3 text-right">
                              <span
                                className={
                                  (c.pendingAmount || 0) > 0
                                    ? 'text-amber-400 font-medium'
                                    : 'text-th-muted'
                                }
                              >
                                {(c.pendingAmount || 0) > 0
                                  ? `₹${(c.pendingAmount || 0).toLocaleString()}`
                                  : '—'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ──────────────── SALES ──────────────── */}
          {activeTab === 'sales' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <ShineCard className="card text-center">
                  <p className="text-3xl font-bold text-th-text">
                    ₹{(salesData?.totalRevenue || 0).toLocaleString()}
                  </p>
                  <p className="text-xs text-th-secondary">
                    {uiT('Total', 'कुल')} {uiT('Revenue', 'राजस्व')}
                  </p>
                </ShineCard>
                <ShineCard className="card text-center">
                  <p className="text-3xl font-bold text-[#1ed760]">
                    ₹{(salesData?.totalCollection || 0).toLocaleString()}
                  </p>
                  <p className="text-xs text-th-secondary">
                    {uiT('Total Collection', 'कुल संग्रह')}
                  </p>
                </ShineCard>
                <ShineCard className="card text-center">
                  <p className="text-3xl font-bold text-amber-400">
                    ₹{(salesData?.outstanding ?? 0).toLocaleString()}
                  </p>
                  <p className="text-xs text-th-secondary">{uiT('Outstanding', 'बकाया')}</p>
                </ShineCard>
                <ShineCard className="card text-center">
                  <p className="text-3xl font-bold text-[#1ed760]">
                    {salesData && salesData.totalRevenue > 0
                      ? `${((salesData.totalCollection / salesData.totalRevenue) * 100).toFixed(1)}%`
                      : '—'}
                  </p>
                  <p className="text-xs text-th-secondary">
                    {uiT('Collection Ratio', 'संग्रह अनुपात')}
                  </p>
                </ShineCard>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="card">
                  <p className="text-xs text-th-secondary">{uiT('Total Bills', 'कुल बिल')}</p>
                  <p className="text-xl font-bold text-th-text">{salesData?.billCount || 0}</p>
                </div>
                <div className="card">
                  <p className="text-xs text-th-secondary">{uiT('Total Payments', 'कुल भुगतान')}</p>
                  <p className="text-xl font-bold text-th-text">{salesData?.paymentCount || 0}</p>
                </div>
                <div className="card">
                  <p className="text-xs text-th-secondary">
                    {uiT('Avg Order Value', 'औसत ऑर्डर मूल्य')}
                  </p>
                  <p className="text-xl font-bold text-[#1ed760]">
                    ₹
                    {salesData && salesData.billCount > 0
                      ? (salesData.totalRevenue / salesData.billCount).toLocaleString(undefined, {
                          maximumFractionDigits: 0,
                        })
                      : 0}
                  </p>
                </div>
                <div className="card">
                  <p className="text-xs text-th-secondary">{uiT('Total Discount', 'कुल छूट')}</p>
                  <p className="text-xl font-bold text-[#e74c3c]">
                    ₹{(salesData?.totalDiscount || 0).toLocaleString()}
                  </p>
                </div>
              </div>

              {salesData?.billCount === 0 && (
                <ShineCard className="card text-center py-8">
                  <ShoppingCart size={32} className="mx-auto mb-2 text-th-muted" />
                  <p className="text-sm text-th-muted">{uiT('No data', 'कोई डेटा नहीं')}</p>
                </ShineCard>
              )}
            </div>
          )}

          {/* ──────────────── PENDING ──────────────── */}
          {activeTab === 'pending' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <ShineCard className="card text-center">
                  <p className="text-3xl font-bold text-amber-400">{total}</p>
                  <p className="text-sm text-th-secondary">{uiT('Pending Bills', 'बाकी बिल')}</p>
                </ShineCard>
                <ShineCard className="card text-center">
                  <p className="text-3xl font-bold text-[#e74c3c]">
                    ₹{(report.pending?.amount ?? 0).toLocaleString()}
                  </p>
                  <p className="text-sm text-th-secondary">
                    {uiT('Total Pending Amount', 'कुल बाकी राशि')}
                  </p>
                </ShineCard>
                <ShineCard className="card text-center">
                  <p className="text-3xl font-bold text-[#1ed760]">
                    ₹{(report.pending?.overdue ?? 0).toLocaleString()}
                  </p>
                  <p className="text-sm text-th-secondary">
                    {uiT('Over 30 Days (Amount)', '30 दिन से अधिक (राशि)')}
                  </p>
                </ShineCard>
              </div>

              <div className="card">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="section-title">{uiT('Pending Payments', 'बाकी भुगतान')}</h3>
                  <span className="text-xs text-th-muted">{total} bills</span>
                </div>
                {pendingData.length === 0 ? (
                  <div className="text-center py-8">
                    <Clock size={32} className="mx-auto mb-2 text-th-muted" />
                    <p className="text-sm text-th-muted">
                      {uiT('No pending payments.', 'कोई बाकी भुगतान नहीं।')}
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-96 overflow-y-auto">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-th-surface">
                        <tr className="border-b border-th-border">
                          <th className="text-left py-2 px-3 text-th-muted font-medium">
                            {uiT('Bill', 'बिल')}
                          </th>
                          <th className="text-left py-2 px-3 text-th-muted font-medium">
                            {uiT('Customer', 'ग्राहक')}
                          </th>
                          <th className="text-right py-2 px-3 text-th-muted font-medium">
                            {uiT('Total', 'कुल')}
                          </th>
                          <th className="text-right py-2 px-3 text-th-muted font-medium">
                            {uiT('Pending', 'बाकी')}
                          </th>
                          <th className="text-right py-2 px-3 text-th-muted font-medium">
                            {uiT('Days', 'दिन')}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {pendingData.map((b: Bill) => {
                          const days = Math.floor(
                            (Date.now() - new Date(b.createdAt).getTime()) / (1000 * 60 * 60 * 24)
                          );
                          const custName =
                            b.customer?.name ||
                            (typeof b.customerId === 'object' && b.customerId?.name
                              ? b.customerId.name
                              : '—');
                          return (
                            <tr
                              key={b._id}
                              className="border-b border-th-card hover:bg-th-elevated"
                            >
                              <td className="py-2 px-3 font-medium text-th-text">
                                {b.billNumber || '—'}
                              </td>
                              <td className="py-2 px-3 text-th-secondary">{custName}</td>
                              <td className="py-2 px-3 text-right text-th-secondary">
                                ₹{(b.totalAmount || 0).toLocaleString()}
                              </td>
                              <td className="py-2 px-3 text-right text-amber-400 font-medium">
                                ₹{(b.pendingAmount || 0).toLocaleString()}
                              </td>
                              <td className="py-2 px-3 text-right">
                                <span
                                  className={`font-medium ${days > 30 ? 'text-[#e74c3c]' : days > 7 ? 'text-amber-400' : 'text-th-muted'}`}
                                >
                                  {days}d
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ──────────────── INVENTORY ──────────────── */}
          {activeTab === 'inventory' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <ShineCard className="card text-center">
                  <p className="text-3xl font-bold text-th-text">
                    {(invData?.overview.totalItems || 0).toLocaleString()}
                  </p>
                  <p className="text-sm text-th-secondary">{uiT('Total Items', 'कुल आइटम')}</p>
                </ShineCard>
                <ShineCard className="card text-center">
                  <p className="text-3xl font-bold text-[#e74c3c]">
                    {(invData?.overview.lowStockCount || 0).toLocaleString()}
                  </p>
                  <p className="text-sm text-th-secondary">
                    {uiT('Low Stock (≤5)', 'कम स्टॉक (<=5)')}
                  </p>
                </ShineCard>
                <ShineCard className="card text-center">
                  <p className="text-3xl font-bold text-[#1ed760]">
                    ₹{(invData?.overview.totalValue || 0).toLocaleString()}
                  </p>
                  <p className="text-sm text-th-secondary">{uiT('Stock Value', 'स्टॉक मूल्य')}</p>
                </ShineCard>
                <ShineCard className="card text-center">
                  <p className="text-3xl font-bold text-[#1ed760]">
                    {(invData?.categoryBreakdown?.length || 0).toLocaleString()}
                  </p>
                  <p className="text-sm text-th-secondary">{uiT('Categories', 'श्रेणियाँ')}</p>
                </ShineCard>
              </div>

              {invData?.categoryBreakdown && invData.categoryBreakdown.length > 0 && (
                <div className="card">
                  <h3 className="section-title mb-4">
                    {uiT('Stock by Category', 'श्रेणी अनुसार स्टॉक')}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {invData.categoryBreakdown.map(
                      (cat: { _id: string; count: number; totalQuantity: number }) => (
                        <div
                          key={cat._id}
                          className="flex items-center justify-between p-3 rounded-lg bg-th-elevated"
                        >
                          <div>
                            <p className="text-sm font-medium text-th-text capitalize">
                              {cat._id || uiT('Uncategorized', 'बिना श्रेणी')}
                            </p>
                            <p className="text-xs text-th-secondary">
                              {cat.count} {uiT('items', 'आइटम')}
                            </p>
                          </div>
                          <span className="text-sm font-semibold text-[#1ed760]">
                            {cat.totalQuantity} {uiT('units', 'इकाई')}
                          </span>
                        </div>
                      )
                    )}
                  </div>
                </div>
              )}

              {invData?.lowStockItems && invData.lowStockItems.length > 0 && (
                <div className="card border border-[#e74c3c]/30">
                  <div className="flex items-center gap-2 mb-4">
                    <AlertTriangle size={18} className="text-[#e74c3c]" />
                    <h3 className="section-title text-[#e74c3c]">
                      {uiT('Low Stock Alert', 'कम स्टॉक अलर्ट')} ({invData.lowStockItems.length}/
                      {invData.overview.lowStockCount})
                    </h3>
                  </div>
                  <div className="space-y-2">
                    {invData.lowStockItems.map((item: InventoryItem) => (
                      <div
                        key={item._id}
                        className="flex items-center justify-between p-3 rounded-lg bg-[#e74c3c]/5"
                      >
                        <div>
                          <p className="text-sm font-medium text-th-text">
                            {item.sku} {item.brand ? `- ${item.brand}` : ''}
                          </p>
                          <p className="text-xs text-th-secondary">{item.category || 'Frame'}</p>
                        </div>
                        <span className="text-sm font-bold text-[#e74c3c]">
                          {item.quantity || 0} {uiT('left', 'शेष')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(!invData?.lowStockItems || invData.lowStockItems.length === 0) && (
                <ShineCard className="card text-center py-8">
                  <Package size={32} className="mx-auto mb-2 text-th-muted" />
                  <p className="text-sm text-th-muted">
                    {uiT('No inventory data available.', 'कोई इन्वेंट्री डेटा उपलब्ध नहीं।')}
                  </p>
                </ShineCard>
              )}
            </div>
          )}
          {(pages > 1 || page > 1) && (
            <div className="flex items-center justify-between gap-2">
              <button
                className="btn-secondary"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                {uiT('Previous', 'पिछला')}
              </button>
              <span>
                {page} / {pages}
              </span>
              <button
                className="btn-secondary"
                disabled={page >= pages}
                onClick={() => setPage(page + 1)}
              >
                {uiT('Next', 'अगला')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
