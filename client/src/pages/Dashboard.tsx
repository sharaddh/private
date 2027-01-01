import BalanceReminder from '../components/BalanceReminder';
import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Banknote,
  ChevronRight,
  ClipboardList,
  Glasses,
  Package,
  Plus,
  Receipt,
  RefreshCw,
  AlertTriangle,
  ShoppingCart,
  Truck,
  Wallet,
} from 'lucide-react';
import { useDashboard, useVisibilityPolling } from '../hooks';
import { useAuth } from '../context/AuthContext';
import { useTranslate } from '../context/TranslateContext';
import ListError from '../components/ListError';
import Modal from '../components/Modal';
import PageSkeleton from '../components/PageSkeleton';
import { formatShopDate, shopDay } from '../utils/date';
import { visitCurrency } from '../utils/visit';
import {
  colors,
  icons,
  reference,
  stageLabels,
  orderContact,
  frameSummary,
  lensSummary,
} from '../utils/orderStages';
import type { Order } from '../types';
import './dashboard.css';

const Tasks = lazy(() => import('../components/DashboardTasks'));
const LensDemand = lazy(() => import('../components/DashboardLenses'));

export default function Dashboard() {
  const { currentBranchId, user } = useAuth();
  if (!user) return <PageSkeleton page="dashboard" />;
  return <BranchDashboard key={currentBranchId + ':' + user._id} />;
}
function BranchDashboard() {
  const { isStaff, user, currentBranch } = useAuth();
  const { uiT: t } = useTranslate();
  const { dashboard: d, loading, error, refetch } = useDashboard();
  const [queue, setQueue] = useState<'ready' | 'today' | 'due' | 'delivered'>('ready');
  const [tool, setTool] = useState<'tasks' | 'lenses'>();
  useVisibilityPolling(refetch, 120000, !loading && !tool);
  if (!d) return loading ? <PageSkeleton page="dashboard" /> : <ListError retry={refetch} />;
  const count = (status: string) =>
    d.orderStatusCounts.find((row) => row.status === status)?.count ?? 0;
  const ready = count('Ready');
  const readyUrl = isStaff ? '/orders?dates=all&status=Ready' : '/delivery';
  const billsUrl = '/bills?payment=due';
  const actions = [
    {
      label: t('Sales today', 'आज की बिक्री'),
      value: visitCurrency(d.todaySales),
      icon: Receipt,
      to: '/bills',
      hint: d.todayBills + ' ' + t(d.todayBills === 1 ? 'bill' : 'bills', 'बिल'),
    },
    {
      label: t('Collected today', 'आज का संग्रह'),
      value: visitCurrency(d.todayCollection),
      icon: Banknote,
      to: '/payments',
      hint: t('View payments', 'भुगतान देखें'),
    },
    {
      label: t('Balance due', 'बकाया'),
      value: visitCurrency(d.pendingAmount ?? 0),
      icon: Wallet,
      to: billsUrl,
      hint:
        d.pendingPayments +
        ' ' +
        t(d.pendingPayments === 1 ? 'unpaid bill' : 'unpaid bills', 'बकाया बिल'),
    },
    {
      label: t('Ready for pickup', 'पिकअप के लिए तैयार'),
      value: ready,
      icon: Truck,
      to: readyUrl,
      hint: (d.dueToday ?? 0) + ' ' + t('due today', 'आज देय'),
    },
  ];
  const tabs = [
    {
      key: 'ready',
      name: t('Ready', 'तैयार'),
      orders: d.pendingDeliveries,
      total: ready,
      url: readyUrl,
    },
    {
      key: 'due',
      name: t('Due today', 'आज देय'),
      orders: d.todayDeliveries,
      total: d.dueToday,
      url: '/delivery?period=today',
    },
    {
      key: 'today',
      name: t('New today', 'आज के नए'),
      orders: d.recentOrders,
      total: d.todayOrders,
      url: '/orders',
    },
    {
      key: 'delivered',
      name: t('Delivered today', 'आज डिलीवर'),
      orders: d.todayDeliveredOrders,
      total: d.deliveredToday,
      url: '/delivery?view=delivered',
    },
  ] as const;
  const active = tabs.find((row) => row.key === queue) ?? tabs[0];
  const labels = stageLabels(t);
  const orderLink = (o: Order) =>
    '/orders?' + new URLSearchParams({ search: reference(o), orderId: o._id });
  const drafts = d.incompleteOrders.filter((o) => o.status === 'Draft');
  const tools = [
    { id: 'tasks', label: t('Tasks', 'कार्य'), icon: ClipboardList },
    { id: 'lenses', label: t('Lens demand', 'लेंस मांग'), icon: Glasses },
  ] as const;
  const displayName = user?.name?.trim() || user?.username?.trim();
  const more = t('View all', 'सभी देखें');
  return (
    <div className="desk">
      <div className="desk-top">
        <div>
          <h1>
            {displayName ? t('Hello', 'नमस्ते') + ', ' + displayName : t('Dashboard', 'डैशबोर्ड')}
          </h1>
          <p>
            {user?.username && user.username !== displayName && <span>@{user.username} · </span>}
            {currentBranch?.name} · {formatShopDate(shopDay())}
          </p>
        </div>
        <nav>
          <button
            aria-label={t('Refresh dashboard', 'डैशबोर्ड रीफ़्रेश करें')}
            onClick={refetch}
            disabled={loading}
          >
            <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
          </button>
          <Link to="/workspace" state={{ directSell: true }} className="desk-sale">
            <ShoppingCart size={18} />
            {t('Direct Sell', 'सीधी बिक्री')}
          </Link>
          <Link to="/workspace" className="desk-primary">
            <Plus size={18} />
            {t('New visit', 'नई विज़िट')}
          </Link>
        </nav>
      </div>
      {error && (
        <div role="alert">
          {t(
            'Refresh failed. Showing the last loaded figures.',
            'रीफ़्रेश नहीं हुआ। पिछले आँकड़े दिख रहे हैं।'
          )}
        </div>
      )}
      {!isStaff && (
        <div className="desk-metrics">
          {actions.map(({ label, icon: Icon, value, to, hint }) => (
            <Link key={label} to={to}>
              <span>
                <Icon size={17} />
                {label}
                <ArrowUpRight size={15} />
              </span>
              <strong>{value}</strong>
              <small>{hint}</small>
            </Link>
          ))}
        </div>
      )}
      {!isStaff && (d.overdue > 0 || d.deliveredDueCount > 0) && (
        <div className="desk-alerts">
          <strong>
            <AlertTriangle size={16} />
            {t('Needs attention', 'ध्यान दें')}
          </strong>
          {d.overdue > 0 && (
            <Link to="/delivery?view=all&period=late">
              {d.overdue}{' '}
              {t(d.overdue === 1 ? 'overdue order' : 'overdue orders', 'देरी वाले ऑर्डर')}
              <ChevronRight size={15} />
            </Link>
          )}
          {d.deliveredDueCount > 0 && (
            <Link to="/bills?payment=delivered-due">
              {visitCurrency(d.deliveredDueAmount)}{' '}
              {t('due after delivery', 'डिलीवरी के बाद बकाया')}
              <ChevronRight size={15} />
            </Link>
          )}
        </div>
      )}
      <div className="desk-columns" data-unpaid={d.deliveredDueCount > 0}>
        <section>
          <header>
            <Package size={18} />
            <h2>{t('Orders', 'ऑर्डर')}</h2>
            <Link to={active.url}>
              {more}
              <ChevronRight size={15} />
            </Link>
          </header>
          <div className="desk-tabs">
            {tabs
              .filter((tab) => !isStaff || tab.key === 'today' || tab.key === 'ready')
              .map((tab) => (
                <button
                  key={tab.key}
                  aria-pressed={active.key === tab.key}
                  onClick={() => setQueue(tab.key)}
                >
                  {tab.name} <span>{tab.total}</span>
                </button>
              ))}
          </div>
          {!active.orders.length && (
            <p className="desk-empty">
              {t('No orders in this group.', 'इस समूह में कोई ऑर्डर नहीं है।')}
            </p>
          )}
          {active.orders.slice(0, 5).map((o) => {
            const Icon = icons[o.status];
            const late = o.deliveryDate && shopDay(0, new Date(o.deliveryDate)) < shopDay();
            const to =
              o.status === 'Ready'
                ? isStaff
                  ? '/pickup?orderId=' + o._id
                  : '/delivery?order=' + o._id
                : orderLink(o);
            return (
              <Link className="desk-row" key={o._id} to={to}>
                <div>
                  <strong>{orderContact(o).name || reference(o)}</strong>
                  <small>
                    {[frameSummary(o), lensSummary(o)].filter(Boolean).join(' · ') || reference(o)}
                  </small>
                </div>
                <div>
                  <span className={'desk-stage ' + colors[o.status]}>
                    <Icon size={14} />
                    {labels[o.status]}
                  </span>
                  {o.deliveryDate && o.status === 'Ready' && (
                    <small className={late ? 'desk-late' : ''}>
                      {late ? t('Overdue', 'समय पार') + ' · ' : ''}
                      {formatShopDate(o.deliveryDate)}
                    </small>
                  )}
                </div>
                <ChevronRight size={15} />
              </Link>
            );
          })}
        </section>
        <section>
          <header>
            <Receipt size={18} />
            <h2>
              {t('Delivered, still due', 'डिलीवर हुए, भुगतान बाकी')} · {d.deliveredDueCount}
            </h2>
            <Link to="/bills?payment=delivered-due">
              {more}
              <ChevronRight size={15} />
            </Link>
          </header>
          {!d.pendingBills.length && (
            <p className="desk-empty">
              {t('No unpaid delivered orders.', 'डिलीवरी के बाद कोई बकाया नहीं है।')}
            </p>
          )}
          {d.pendingBills.map((b) => {
            const date =
              b.order?.actualDeliveryDate ??
              (!b.order ? b.visit?.orders[0]?.actualDeliveryDate : undefined);
            return (
              <div key={b._id} className="desk-debt">
                <Link to={'/bills?billId=' + b._id}>
                  <strong>{b.customer?.name || t('Walk-in', 'वॉक-इन')}</strong>
                  <small>
                    {b.billNumber}
                    {date ? ' · ' + formatShopDate(date) : ''}
                  </small>
                </Link>
                <strong>{visitCurrency(b.pendingAmount)}</strong>
                <div>
                  {!isStaff && <BalanceReminder id={b._id} number={b.billNumber} />}
                  <Link
                    className="desk-btn"
                    aria-label={t('Collect', 'भुगतान लें') + ' ' + b.billNumber}
                    to={'/collect?billId=' + b._id}
                  >
                    {t('Collect', 'भुगतान लें')}
                  </Link>
                </div>
              </div>
            );
          })}
        </section>
      </div>
      <div className="desk-tools">
        {tools.map(({ id, label, icon: Icon }) => (
          <button key={id} onClick={() => setTool(id)}>
            <Icon size={18} />
            {label}
            {id === 'lenses' ? ' · ' + count('Draft') : ''}
            <ChevronRight size={16} />
          </button>
        ))}
      </div>
      {tool && (
        <Modal
          title={tools.find((item) => item.id === tool)!.label}
          open
          size={tool === 'lenses' ? 'lg' : 'md'}
          onClose={() => setTool(undefined)}
        >
          <Suspense fallback={<p>{t('Loading…', 'लोड हो रहा है…')}</p>}>
            {tool === 'tasks' ? (
              <Tasks />
            ) : (
              <LensDemand orders={drafts} total={count('Draft')} refresh={refetch} />
            )}
          </Suspense>
        </Modal>
      )}
    </div>
  );
}
