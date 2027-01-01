import './sidebar.css';
import { suggestName } from '../utils/visit';
import { warmPage } from '../routes';
import { useState, useRef, useCallback, useEffect, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import HeaderSearch from './HeaderSearch';
import { post } from '../api';
import { invalidateCache } from '../hooks/useCache';
import { useCustomerFieldSuggestions } from '../hooks/useCustomerSuggestions';
import SmartSuggestInput from './smart/SmartSuggestInput';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { useTranslate } from '../context/TranslateContext';
import { useTheme } from '../context/ThemeContext';
import {
  LayoutDashboard,
  Users,
  PackageCheck,
  FileText,
  CreditCard,
  Package,
  Truck,
  BarChart3,
  Settings,
  MessageCircle,
  Menu,
  X,
  PlusCircle,
  Camera,
  UserPlus,
  Hand,
  PanelLeftOpen,
  Building2,
  PanelLeftClose,
  Sun,
  Moon,
  Boxes,
} from 'lucide-react';

interface DrawerForm {
  name: string;
  mobile: string;
  email: string;
  age: string;
  gender: string;
  city: string;
  address: string;
  isAyushman: boolean;
  abhaNumber: string;
}

const initialDrawer: DrawerForm = {
  name: '',
  mobile: '',
  email: '',
  age: '',
  gender: '',
  city: '',
  address: '',
  isAyushman: false,
  abhaNumber: '',
};

const menu = [
  { path: '/workspace', label: 'New Visit', icon: PlusCircle, staff: true, group: 'main' },
  { path: '/', label: 'Dashboard', icon: LayoutDashboard, staff: true, group: 'main' },
  { path: '/customers', label: 'Customers', icon: Users, staff: true, group: 'main' },
  { path: '/orders', label: 'Orders', icon: Package, staff: true, group: 'orders' },
  { path: '/delivery', label: 'Delivery', icon: Truck, staff: false, group: 'orders' },
  { path: '/pickup', label: 'Pickup', icon: Hand, staff: true, group: 'orders' },
  { path: '/bills', label: 'Bills', icon: FileText, staff: true, group: 'billing' },
  { path: '/payments', label: 'Payments', icon: CreditCard, staff: false, group: 'billing' },
  { path: '/reports', label: 'Reports', icon: BarChart3, staff: false, group: 'billing' },
  { path: '/inventory', label: 'Inventory', icon: PackageCheck, staff: true, group: 'store' },
  { path: '/inventory-v2', label: 'Inventory v2', icon: Boxes, staff: false, group: 'store' },
  { path: '/communications', label: 'WhatsApp', icon: MessageCircle, staff: false, group: 'store' },
  { path: '/cameras', label: 'Cameras', icon: Camera, staff: false, group: 'store' },
  { path: '/settings', label: 'Settings', icon: Settings, staff: true, group: 'footer' },
];

const quickPaths = ['/', '/customers', '/pickup', '/orders', '/bills'];
const sidebarPreference = 'kmj.sidebar.collapsed';

function getToken(): string | null {
  return localStorage.getItem('accessToken');
}

export default function Layout({ children }: { children: ReactNode }) {
  const { user, isStaff, currentBranch } = useAuth();
  const { uiT } = useTranslate();
  const { dark, toggle: toggleTheme } = useTheme();

  const trLabel = useCallback(
    (label: string) => {
      const map: Record<string, string> = {
        'New Visit': uiT('New Visit', 'नई विज़िट'),
        Dashboard: uiT('Dashboard', 'डैशबोर्ड'),
        Customers: uiT('Customers', 'ग्राहक'),
        Orders: uiT('Orders', 'ऑर्डर'),
        Bills: uiT('Bills', 'बिल'),
        Inventory: uiT('Inventory', 'इन्वेंट्री'),
        'Inventory v2': uiT('Inventory v2', 'इन्वेंट्री v2'),
        Delivery: uiT('Delivery', 'डिलीवरी'),
        Pickup: uiT('Pickup', 'पिकअप'),
        Payments: uiT('Payments', 'भुगतान'),
        Reports: uiT('Reports', 'रिपोर्ट'),
        WhatsApp: uiT('WhatsApp', 'WhatsApp'),
        Cameras: uiT('Cameras', 'कैमरे'),
        Settings: uiT('Settings', 'सेटिंग्स'),
        Home: uiT('Home', 'होम'),
      };
      return map[label] || label;
    },
    [uiT]
  );
  const [sidebarOpen, setSidebarOpen] = useState(
    () => localStorage.getItem(sidebarPreference) !== 'true'
  );
  function toggleSidebar() {
    localStorage.setItem(sidebarPreference, String(sidebarOpen));
    setSidebarOpen(!sidebarOpen);
  }
  const [showAddDrawer, setShowAddDrawer] = useState(false);
  const [drawerForm, setDrawerForm] = useState<DrawerForm>(initialDrawer);
  const [drawerSaving, setDrawerSaving] = useState(false);
  const [drawerError, setDrawerError] = useState('');
  const {
    options: customerNameSuggestions,
    loading: customerNamesLoading,
    reload: reloadCustomerNames,
  } = useCustomerFieldSuggestions('name', showAddDrawer);
  const {
    options: citySuggestions,
    loading: citiesLoading,
    reload: reloadCities,
  } = useCustomerFieldSuggestions('city', showAddDrawer);

  const mobileSidebarRef = useRef<HTMLDialogElement>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();

  const currentPath =
    location.pathname === '/collect'
      ? '/bills'
      : /^\/customers\/[^/]+\/(create-visit|new-visit)\/?$/.test(location.pathname)
        ? '/workspace'
        : location.pathname;
  const isActive = (path: string) =>
    currentPath === path || (path !== '/' && currentPath.startsWith(path + '/'));
  const desktopMenu = menu.filter((m) => m.staff || (user && !isStaff));
  const pageLabel = desktopMenu.find((m) => isActive(m.path))?.label;
  const hasDirectorySearch = /^\/(customers|orders)\/?$/.test(location.pathname);
  const isAuthPage = ['/login', '/staff-login', '/owner-setup'].includes(location.pathname);

  useEffect(() => {
    if (isAuthPage) {
      document.title = 'KMJ Optical — Login';
      return;
    }
    document.title = pageLabel ? `KMJ Optical — ${pageLabel}` : 'KMJ Optical';
  }, [pageLabel, isAuthPage]);

  useEffect(() => {
    if (!isAuthPage && !getToken()) navigate('/login', { replace: true });
  }, [isAuthPage, navigate]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width:1024px)');
    const close = () => mobileSidebarRef.current?.close();
    close();
    desktop.addEventListener('change', close);
    return () => desktop.removeEventListener('change', close);
  }, [location.key]);

  useEffect(() => {
    if (!showAddDrawer) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowAddDrawer(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [showAddDrawer]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        if (document.querySelector('[role="dialog"], dialog[open]')) return;
        const input =
          document.querySelector<HTMLInputElement>('#directory-search') ??
          document.querySelector<HTMLInputElement>('#header-search');
        if (input) {
          input.focus();
          input.select();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  function goAddCustomer(query: string) {
    const mobile = /^[+0-9() -]+$/.test(query)
      ? query.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '')
      : '';
    const name = /^[\p{L}\p{M} .'-]+$/u.test(query) ? query : '';
    setDrawerForm({ ...initialDrawer, mobile, name });
    setDrawerError('');
    setShowAddDrawer(true);
  }

  const handleCreateCustomer = useCallback(async () => {
    if (!drawerForm.name.trim()) {
      setDrawerError('Name is required');
      return;
    }
    if (!drawerForm.mobile.trim()) {
      setDrawerError('Mobile is required');
      return;
    }
    const digits = drawerForm.mobile.replace(/\D/g, '');
    if (digits.length < 10) {
      setDrawerError('Mobile must be at least 10 digits');
      return;
    }
    setDrawerSaving(true);
    setDrawerError('');
    try {
      const res = await post<{ _id: string }>('/api/customers', {
        name: drawerForm.name.trim(),
        mobile: drawerForm.mobile.trim(),
        ...(drawerForm.email.trim() && { email: drawerForm.email.trim() }),
        ...(drawerForm.age && { age: Number(drawerForm.age) }),
        ...(drawerForm.gender && { gender: drawerForm.gender }),
        ...(drawerForm.city.trim() && { city: drawerForm.city.trim() }),
        ...(drawerForm.address.trim() && { address: drawerForm.address.trim() }),
        isAyushman: drawerForm.isAyushman,
        ...(drawerForm.isAyushman && drawerForm.abhaNumber.trim()
          ? { abhaNumber: drawerForm.abhaNumber.trim() }
          : {}),
      });
      if (res.success) {
        invalidateCache('/api/customers');
        void reloadCustomerNames();
        void reloadCities();
        setShowAddDrawer(false);
        toast.success('Customer created successfully');
        navigate(`/customers/${res.data?._id}`);
      } else {
        setDrawerError(res.message || 'Failed to create customer');
      }
    } catch {
      setDrawerError('An error occurred');
    } finally {
      setDrawerSaving(false);
    }
  }, [drawerForm, navigate, reloadCities, reloadCustomerNames, toast]);

  if (isAuthPage) return <>{children}</>;

  const mobileNav = quickPaths.flatMap((path) => desktopMenu.filter((item) => item.path === path));
  const groups = [
    { id: 'main', label: '' },
    { id: 'orders', label: uiT('Fulfilment', 'ऑर्डर प्रबंधन') },
    { id: 'billing', label: uiT('Billing', 'बिलिंग') },
    { id: 'store', label: uiT('Store', 'स्टोर') },
  ];
  function navigation(mobile: boolean) {
    const expanded = mobile || sidebarOpen;
    const ThemeIcon = dark ? Sun : Moon;
    const themeLabel = dark ? uiT('Light mode', 'लाइट मोड') : uiT('Dark mode', 'डार्क मोड');
    const toggleLabel = mobile
      ? uiT('Close mobile menu', 'मेन्यू बंद करें')
      : expanded
        ? uiT('Collapse sidebar', 'साइडबार छोटा करें')
        : uiT('Expand sidebar', 'साइडबार बड़ा करें');
    const Toggle = mobile ? X : expanded ? PanelLeftClose : PanelLeftOpen;
    function link(item: (typeof menu)[number]) {
      const active = isActive(item.path);
      const Icon = item.icon;
      const label = trLabel(item.label);
      return (
        <Link
          key={item.path}
          to={item.path}
          onFocus={() => warmPage(item.path)}
          onPointerDown={() => warmPage(item.path)}
          onMouseEnter={() => warmPage(item.path)}
          onClick={() => {
            if (mobile) mobileSidebarRef.current?.close();
          }}
          className={item.path === '/workspace' ? 'kmj-new-visit' : undefined}
          aria-label={label}
          title={expanded ? undefined : label}
          aria-current={active ? 'page' : undefined}
        >
          <Icon size={19} strokeWidth={active ? 2.2 : 1.8} aria-hidden />
          {expanded && <span>{label}</span>}
        </Link>
      );
    }
    return (
      <div className="kmj-side" data-compact={!expanded}>
        <div className="kmj-brand">
          {expanded && (
            <>
              <img src="/favicon-dark.svg" alt="" />
              <strong>KMJ Optical</strong>
            </>
          )}
          <button
            type="button"
            onClick={mobile ? () => mobileSidebarRef.current?.close() : toggleSidebar}
            aria-label={toggleLabel}
            title={toggleLabel}
          >
            <Toggle size={19} />
          </button>
        </div>
        <nav aria-label={mobile ? 'Mobile navigation links' : 'Main navigation'}>
          {groups.map((group) => (
            <div key={group.id} className="kmj-side-group">
              {expanded && group.label && <h3>{group.label}</h3>}
              {desktopMenu.filter((item) => item.group === group.id).map(link)}
            </div>
          ))}
        </nav>
        <div className="kmj-side-footer">
          {desktopMenu.filter((item) => item.group === 'footer').map(link)}
          <button
            type="button"
            aria-label={uiT('Toggle theme', 'थीम बदलें')}
            title={themeLabel}
            onClick={toggleTheme}
          >
            <ThemeIcon size={18} />
            {expanded && <span>{themeLabel}</span>}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden bg-th-base">
      <dialog
        ref={mobileSidebarRef}
        className="kmj-mobile-menu"
        aria-label={uiT('Mobile navigation', 'मोबाइल मेन्यू')}
        onClick={(event) => {
          if (event.target === event.currentTarget) mobileSidebarRef.current?.close();
        }}
      >
        {navigation(true)}
      </dialog>
      <aside className="hidden lg:block shrink-0 h-full" aria-label={uiT('Sidebar', 'साइडबार')}>
        {navigation(false)}
      </aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Header */}
        <header className="sticky top-0 z-30 flex h-14 sm:h-16 items-center justify-between border-b border-th-border px-3 sm:px-4 lg:px-6 bg-th-surface/80 backdrop-blur-xl shadow-sm flex-shrink-0">
          {/* Left: Mobile menu and page title */}
          <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
            <button
              onClick={() => mobileSidebarRef.current?.showModal()}
              aria-haspopup="dialog"
              aria-label="Open mobile menu"
              className="flex h-11 w-11 items-center justify-center rounded-lg text-th-secondary transition-colors hover:bg-th-hover lg:hidden"
            >
              <Menu size={20} />
            </button>
            <h2
              className={`truncate text-sm font-semibold text-th-text sm:block ${hasDirectorySearch ? '' : 'hidden'}`}
            >
              {trLabel(pageLabel || 'Dashboard')}
            </h2>
          </div>

          {!hasDirectorySearch && (
            <HeaderSearch key={location.key + (currentBranch?._id ?? '')} onAdd={goAddCustomer} />
          )}

          {/* Right: Branch Indicator */}
          <div className="flex items-center justify-end flex-shrink-0">
            {currentBranch && (
              <div
                className={`sm:flex items-center gap-2 rounded-lg bg-th-hover px-3 py-1.5 text-xs font-medium text-th-secondary ${hasDirectorySearch ? 'flex' : 'hidden'}`}
              >
                <Building2 size={14} className="text-th-accent flex-shrink-0" />
                <span
                  className={`max-w-[120px] truncate sm:inline-block ${hasDirectorySearch ? '' : 'hidden'}`}
                >
                  {currentBranch.name}
                </span>
              </div>
            )}
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-auto pb-[60px] lg:pb-4 scrollbar-none scroll-smooth">
          <div className="max-w-7xl mx-auto px-3 sm:px-4 lg:p-5 animate-fade-in">{children}</div>
        </main>
      </div>

      {/* Mobile bottom nav — frosted glass */}
      <nav aria-label="Quick navigation" className="fixed bottom-0 left-0 right-0 z-40 lg:hidden">
        <div className="border-t border-th-hover glass-nav">
          <div className="flex items-center justify-around h-[60px] px-1 pb-0.5">
            {mobileNav.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.path);
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onFocus={() => warmPage(item.path)}
                  onPointerDown={() => warmPage(item.path)}
                  onMouseEnter={() => warmPage(item.path)}
                  aria-current={isActive(item.path) ? 'page' : undefined}
                  className="nav-link kmj-quick flex-1 min-w-0 max-w-[78px] py-1"
                >
                  <div className={`nav-link-icon ${active ? 'text-th-text' : 'text-th-secondary'}`}>
                    <Icon
                      size={active ? 21 : 19}
                      className={`transition-all duration-200 ${active ? 'scale-105' : ''}`}
                    />
                  </div>
                  <span
                    className={`nav-link-label ${active ? 'text-th-text font-semibold' : 'text-th-secondary font-normal'}`}
                  >
                    {trLabel(item.path === '/' ? 'Home' : item.label)}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </nav>

      {/* Add Customer drawer */}
      {showAddDrawer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          onClick={() => setShowAddDrawer(false)}
        >
          <div
            className="fixed inset-0 backdrop-blur-sm"
            style={{ backgroundColor: 'rgba(0,0,0,0.7)' }}
          />
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-customer-title"
            className="relative w-full max-w-lg mx-auto rounded-2xl max-h-[90vh] overflow-y-auto animate-scale-in bg-th-surface/95 backdrop-blur-xl"
            style={{ boxShadow: '0 20px 60px rgba(0,0,0,0.28)' }}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between px-6 pt-5 pb-3 bg-th-surface border-b border-th-hover">
              <div className="flex items-center gap-3">
                <div
                  className="w-8 h-8 rounded-sm flex items-center justify-center"
                  style={{ backgroundColor: '#1ed760', color: '#121212' }}
                >
                  <UserPlus size={16} />
                </div>
                <h2 id="add-customer-title" className="text-base font-semibold text-th-text">
                  New Customer
                </h2>
              </div>
              <button
                onClick={() => setShowAddDrawer(false)}
                aria-label="Close"
                className="flex h-11 w-11 items-center justify-center rounded-sm text-th-secondary transition-colors hover:bg-th-hover"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-6 space-y-4">
              {drawerError && (
                <div
                  role="alert"
                  className="px-4 py-3 rounded-sm text-sm border border-red-500/20 bg-red-500/10 text-red-600 dark:text-red-300"
                >
                  {drawerError}
                </div>
              )}
              <div>
                <label htmlFor="drawer-name" className="block text-sm mb-1.5 text-th-secondary">
                  Full Name *
                </label>
                <SmartSuggestInput
                  id="drawer-name"
                  name="name"
                  autoComplete="name"
                  className="w-full min-h-11 px-3 py-2 rounded-lg text-sm text-th-text placeholder-th-muted border border-th-border-med bg-th-elevated focus:outline-none focus:ring-1 focus:ring-th-accent/30"
                  value={drawerForm.name}
                  onChange={(value) => setDrawerForm((f) => ({ ...f, name: value }))}
                  suggestions={customerNameSuggestions}
                  filterOptions={suggestName}
                  loading={customerNamesLoading}
                  placeholder="Enter customer name"
                  autoFocus
                />
              </div>
              <div>
                <label htmlFor="drawer-mobile" className="block text-sm mb-1.5 text-th-secondary">
                  Mobile *
                </label>
                <input
                  id="drawer-mobile"
                  name="mobile"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  className="w-full min-h-11 px-3 py-2 rounded-lg text-sm text-th-text placeholder-th-muted border border-th-border-med bg-th-elevated focus:outline-none focus:ring-1 focus:ring-th-accent/30"
                  value={drawerForm.mobile}
                  onChange={(e) =>
                    setDrawerForm((f) => ({ ...f, mobile: e.target.value.replace(/\D/g, '') }))
                  }
                  placeholder="Phone number"
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="drawer-email" className="block text-sm mb-1.5 text-th-secondary">
                    Email
                  </label>
                  <input
                    id="drawer-email"
                    name="email"
                    autoComplete="email"
                    className="w-full min-h-11 px-3 py-2 rounded-lg text-sm text-th-text placeholder-th-muted border border-th-border-med bg-th-elevated focus:outline-none focus:ring-1 focus:ring-th-accent/30"
                    type="email"
                    value={drawerForm.email}
                    onChange={(e) => setDrawerForm((f) => ({ ...f, email: e.target.value }))}
                    placeholder="Email"
                  />
                </div>
                <div>
                  <label htmlFor="drawer-age" className="block text-sm mb-1.5 text-th-secondary">
                    Age
                  </label>
                  <input
                    id="drawer-age"
                    name="age"
                    className="w-full min-h-11 px-3 py-2 rounded-lg text-sm text-th-text placeholder-th-muted border border-th-border-med bg-th-elevated focus:outline-none focus:ring-1 focus:ring-th-accent/30"
                    type="number"
                    value={drawerForm.age}
                    onChange={(e) => setDrawerForm((f) => ({ ...f, age: e.target.value }))}
                    placeholder="Age"
                  />
                </div>
                <div>
                  <label htmlFor="drawer-gender" className="block text-sm mb-1.5 text-th-secondary">
                    Gender
                  </label>
                  <select
                    id="drawer-gender"
                    name="gender"
                    className="w-full min-h-11 px-3 py-2 rounded-lg text-sm text-th-text border border-th-border-med bg-th-elevated focus:outline-none focus:ring-1 focus:ring-th-accent/30"
                    value={drawerForm.gender}
                    onChange={(e) => setDrawerForm((f) => ({ ...f, gender: e.target.value }))}
                  >
                    <option value="">Select</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="drawer-city" className="block text-sm mb-1.5 text-th-secondary">
                    City
                  </label>
                  <SmartSuggestInput
                    id="drawer-city"
                    name="city"
                    autoComplete="address-level2"
                    className="w-full min-h-11 px-3 py-2 rounded-lg text-sm text-th-text placeholder-th-muted border border-th-border-med bg-th-elevated focus:outline-none focus:ring-1 focus:ring-th-accent/30"
                    value={drawerForm.city}
                    onChange={(value) => setDrawerForm((f) => ({ ...f, city: value }))}
                    suggestions={citySuggestions}
                    loading={citiesLoading}
                    showOnEmpty
                    maxSuggestions={12}
                    placeholder="City"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="drawer-address" className="block text-sm mb-1.5 text-th-secondary">
                  Address
                </label>
                <textarea
                  id="drawer-address"
                  name="address"
                  autoComplete="street-address"
                  className="w-full min-h-11 px-3 py-2 rounded-lg text-sm text-th-text placeholder-th-muted border border-th-border-med bg-th-elevated focus:outline-none focus:ring-1 focus:ring-th-accent/30"
                  rows={2}
                  style={{ resize: 'vertical' }}
                  value={drawerForm.address}
                  onChange={(e) => setDrawerForm((f) => ({ ...f, address: e.target.value }))}
                  placeholder="Address (optional)"
                />
              </div>
              <div className="rounded-lg border border-th-border bg-th-elevated p-4">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 rounded border-th-border text-th-accent focus:ring-th-accent/30"
                    checked={drawerForm.isAyushman}
                    onChange={(e) => setDrawerForm((f) => ({ ...f, isAyushman: e.target.checked }))}
                  />
                  <span>
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-th-text">
                      <UserPlus size={14} className="text-th-accent" aria-hidden="true" />
                      {uiT('ABHA / Ayushman customer', 'ABHA / Ayushman customer')}
                    </span>
                    <span className="mt-0.5 block text-xs text-th-secondary">
                      {uiT(
                        'Mark this customer as an Ayushman beneficiary to apply the 50% scheme on bills.',
                        'Mark this customer as an Ayushman beneficiary to apply the 50% scheme on bills.'
                      )}
                    </span>
                  </span>
                </label>
                {drawerForm.isAyushman && (
                  <div className="mt-3">
                    <label htmlFor="drawer-abha" className="mb-1.5 block text-sm text-th-secondary">
                      {uiT('ABHA Number', 'ABHA Number')}
                    </label>
                    <input
                      id="drawer-abha"
                      className="w-full min-h-11 px-3 py-2 rounded-lg text-sm text-th-text placeholder-th-muted border border-th-border-med bg-th-surface focus:outline-none focus:ring-1 focus:ring-th-accent/30 tabular-nums"
                      placeholder={uiT('14-digit ABHA number', '14-digit ABHA number')}
                      inputMode="numeric"
                      value={drawerForm.abhaNumber}
                      onChange={(e) => setDrawerForm((f) => ({ ...f, abhaNumber: e.target.value }))}
                    />
                  </div>
                )}
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  onClick={() => setShowAddDrawer(false)}
                  className="flex-1 min-h-11 px-4 py-3 rounded-lg text-sm font-bold uppercase tracking-wider transition-colors hover:bg-th-hover text-th-secondary border border-th-muted"
                >
                  Cancel
                </button>
                <button
                  onClick={handleCreateCustomer}
                  disabled={drawerSaving}
                  className="flex min-h-11 flex-1 items-center justify-center gap-2 px-4 py-3 rounded-lg text-sm font-bold uppercase tracking-wider transition-all active:scale-95"
                  style={{ backgroundColor: '#1ed760', color: '#121212' }}
                >
                  {drawerSaving ? (
                    <div className="animate-spin w-4 h-4 border-2 border-[#121212] border-t-transparent rounded-full" />
                  ) : (
                    <UserPlus size={15} />
                  )}
                  {drawerSaving ? 'Creating...' : 'Create Customer'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
