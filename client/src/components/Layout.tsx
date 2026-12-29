import { warmPage } from '../routes';
import { useState, useRef, useCallback, useEffect, memo, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { get, post } from '../api';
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
  ShoppingCart,
  FileText,
  CreditCard,
  Package,
  Truck,
  BarChart3,
  Settings,
  MessageCircle,
  Menu,
  X,
  Search,
  Phone,
  PlusCircle,
  Camera,
  UserPlus,
  Hand,
  ChevronLeft,
  Building2,
  Loader2,
  PanelLeft,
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

const allDesktopMenu = [
  { path: '/workspace', label: 'New Visit', icon: PlusCircle, staff: true },
  { path: '/', label: 'Dashboard', icon: LayoutDashboard, staff: true },
  { path: '/customers', label: 'Customers', icon: Users, staff: true },
  { path: '/orders', label: 'Orders', icon: ShoppingCart, staff: true },
  { path: '/bills', label: 'Bills', icon: FileText, staff: true },
  { path: '/inventory', label: 'Inventory', icon: Package, staff: true },
  { path: '/inventory-v2', label: 'Inventory v2', icon: Boxes, staff: false },
  { path: '/delivery', label: 'Delivery', icon: Truck, staff: false },
  { path: '/pickup', label: 'Pickup', icon: Hand, staff: true },
  { path: '/payments', label: 'Payments', icon: CreditCard, staff: false },
  { path: '/reports', label: 'Reports', icon: BarChart3, staff: false },
  { path: '/communications', label: 'WhatsApp', icon: MessageCircle, staff: false },
  { path: '/cameras', label: 'Cameras', icon: Camera, staff: false },
  { path: '/settings', label: 'Settings', icon: Settings, staff: true },
];

const allMobileNav = [
  { path: '/', label: 'Home', icon: LayoutDashboard, staff: true },
  { path: '/customers', label: 'Customers', icon: Users, staff: true },
  { path: '/pickup', label: 'Pickup', icon: Hand, staff: true },
  { path: '/orders', label: 'Orders', icon: ShoppingCart, staff: true },
  { path: '/bills', label: 'Bills', icon: FileText, staff: true },
];

function getToken(): string | null {
  return localStorage.getItem('accessToken');
}

const SearchResultItem = memo(function SearchResultItem({
  customer,
  isHighlighted,
  onClick,
}: {
  customer: Record<string, unknown>;
  isHighlighted: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group flex w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-200 border-b border-th-border/50 last:border-b-0 ${isHighlighted ? 'bg-th-hover' : 'hover:bg-th-hover/60'}`}
    >
      <div
        className="flex h-9 w-9 items-center justify-center rounded-full font-semibold text-xs flex-shrink-0"
        style={{ backgroundColor: '#1ed760', color: '#121212' }}
      >
        {String(customer.name ?? '?')
          .charAt(0)
          .toUpperCase()}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-th-text truncate">{String(customer.name ?? '')}</p>
        <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-th-secondary">
          {customer.mobile ? (
            <>
              <Phone size={9} className="shrink-0" />
              {String(customer.mobile)}
            </>
          ) : null}
          {customer.mobile && customer.customerId ? <span className="mx-1">·</span> : null}
          {customer.customerId ? <span>{String(customer.customerId)}</span> : null}
        </p>
      </div>
      <div className="rounded-lg bg-th-elevated px-2 py-1 text-xs font-semibold uppercase tracking-wide text-th-secondary group-hover:bg-[#1ed760]/15 group-hover:text-th-accent transition-all">
        Open
      </div>
    </button>
  );
});

export default function Layout({ children }: { children: ReactNode }) {
  const { isStaff, currentBranch } = useAuth();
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
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Array<Record<string, unknown>>>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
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

  const searchRef = useRef<HTMLDivElement>(null);
  const mobileSidebarRef = useRef<HTMLElement>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout>>();
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();

  const isActive = (path: string) =>
    path === '/'
      ? location.pathname === '/'
      : location.pathname === path || location.pathname.startsWith(`${path}/`);

  const isAuthPage = ['/login', '/staff-login', '/owner-setup'].includes(location.pathname);

  useEffect(() => {
    if (isAuthPage) {
      document.title = 'KMJ Optical — Login';
      return;
    }
    const match = desktopMenu.find((m) => isActive(m.path));
    document.title = match ? `KMJ Optical — ${match.label}` : 'KMJ Optical';
  }, [location.pathname, isAuthPage]);

  useEffect(() => {
    if (!isAuthPage && !getToken()) navigate('/login', { replace: true });
  }, [isAuthPage, navigate]);

  useEffect(() => {
    if (mobileSidebarRef.current) mobileSidebarRef.current.inert = !mobileOpen;
  }, [mobileOpen]);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) setSearchOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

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
        const input = searchRef.current?.querySelector('input');
        if (input) {
          input.focus();
          input.select();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleSearch = useCallback((value: string) => {
    const trimmed = value.trim();
    setSearchQuery(value);
    setHighlightedIndex(-1);
    if (searchTimer.current) clearTimeout(searchTimer.current);

    if (!trimmed) {
      setSearchResults([]);
      setSearchOpen(false);
      setSearchLoading(false);
      return;
    }

    setSearchLoading(true);
    searchTimer.current = setTimeout(async () => {
      const res = await get<Array<Record<string, unknown>>>(
        '/api/customers?search=' + encodeURIComponent(trimmed)
      );
      if (res.success) {
        const list = (res.data as any)?.data || res.data || [];
        const results = Array.isArray(list) ? list : [];
        setSearchResults(results);
        setSearchOpen(results.length > 0 || trimmed.length > 0);
      } else {
        setSearchResults([]);
        setSearchOpen(true);
      }
      setSearchLoading(false);
    }, 250);
  }, []);

  const clearSearch = useCallback(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    setSearchQuery('');
    setSearchResults([]);
    setSearchOpen(false);
    setSearchLoading(false);
    setHighlightedIndex(-1);
  }, []);

  const goToCustomer = useCallback(
    (id: string) => {
      setSearchOpen(false);
      setSearchQuery('');
      setSearchResults([]);
      setHighlightedIndex(-1);
      navigate(`/customers/${id}`);
    },
    [navigate]
  );

  const goAddCustomer = useCallback(() => {
    setSearchOpen(false);
    setDrawerForm({ ...initialDrawer, mobile: searchQuery.replace(/\D/g, '') });
    setDrawerError('');
    setShowAddDrawer(true);
  }, [searchQuery]);

  const handleSearchKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (!searchOpen && searchResults.length === 0) return;

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setHighlightedIndex((prev) => (prev + 1) % Math.max(searchResults.length, 1));
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setHighlightedIndex((prev) =>
          prev <= 0 ? Math.max(searchResults.length - 1, 0) : prev - 1
        );
      } else if (event.key === 'Enter') {
        event.preventDefault();
        if (highlightedIndex >= 0 && searchResults[highlightedIndex]) {
          goToCustomer(String((searchResults[highlightedIndex] as any)._id));
        } else if (searchQuery.trim()) {
          goAddCustomer();
        }
      } else if (event.key === 'Escape') {
        setSearchOpen(false);
        setHighlightedIndex(-1);
      }
    },
    [goAddCustomer, goToCustomer, highlightedIndex, searchOpen, searchQuery, searchResults]
  );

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

  const desktopMenu = allDesktopMenu.filter((m) => !isStaff || m.staff);
  const mobileNav = allMobileNav.filter((m) => !isStaff || m.staff);

  return (
    <div className="flex h-screen overflow-hidden bg-th-base">
      {mobileOpen && (
        <div
          className="fixed inset-0 z-20 lg:hidden"
          style={{ backgroundColor: 'rgba(0,0,0,0.7)' }}
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Mobile Sidebar Overlay */}
      <aside
        ref={mobileSidebarRef}
        aria-label="Mobile navigation"
        className={`${mobileOpen ? 'translate-x-0' : '-translate-x-full'} lg:hidden fixed z-30 h-full w-60 flex flex-col bg-th-surface border-r border-th-border transition-transform duration-300`}
      >
        <div className="flex items-center h-16 px-4 border-b border-th-border flex-shrink-0">
          <div className="flex items-center justify-center flex-shrink-0">
            <img
              src={dark ? '/favicon-dark.svg' : '/favicon-light.svg'}
              alt="Logo"
              className="h-10 w-10 object-contain"
            />
            <span className="ml-2.5 font-semibold text-base text-th-text whitespace-nowrap">
              KMJ Optical
            </span>
          </div>
          <button
            onClick={() => setMobileOpen(false)}
            aria-label="Close mobile menu"
            className="ml-auto flex h-11 w-11 items-center justify-center rounded-lg text-th-secondary transition-all duration-200 hover:bg-th-hover"
          >
            <X size={18} />
          </button>
        </div>
        <nav
          aria-label="Mobile navigation links"
          className="flex-1 py-2 px-1.5 flex flex-col gap-0.5 overflow-y-auto scrollbar-none"
        >
          {desktopMenu.map((item) => {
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
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg transition-all duration-150 ${
                  active
                    ? 'bg-[#1ed760]/10 text-th-accent font-semibold'
                    : 'hover:bg-th-hover text-th-secondary hover:text-th-text'
                }`}
              >
                <Icon size={20} strokeWidth={active ? 2.2 : 1.8} />
                <span className="text-[15px] truncate">{trLabel(item.label)}</span>
              </Link>
            );
          })}
        </nav>
        <div className="px-2 py-2 border-t border-th-border">
          <button
            onClick={toggleTheme}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg transition-all duration-150 hover:bg-th-hover text-th-secondary hover:text-th-text"
            aria-label="Toggle theme"
          >
            <div className="relative w-5 h-5 flex items-center justify-center flex-shrink-0">
              <Sun
                size={20}
                className={`absolute transition-all duration-300 ${dark ? 'rotate-0 scale-100 opacity-100' : 'rotate-90 scale-0 opacity-0'}`}
              />
              <Moon
                size={20}
                className={`absolute transition-all duration-300 ${dark ? '-rotate-90 scale-0 opacity-0' : 'rotate-0 scale-100 opacity-100'}`}
              />
            </div>
            <span className="text-[15px] truncate">
              {dark ? uiT('Light Mode', 'लाइट मोड') : uiT('Dark Mode', 'डार्क मोड')}
            </span>
          </button>
        </div>
      </aside>

      {/* Desktop Sidebar */}
      <aside
        className={`${sidebarOpen ? 'w-60' : 'w-[60px]'} hidden lg:flex flex-col transition-all duration-300 ease-out relative z-30 h-full bg-th-surface border-r border-th-border flex-shrink-0`}
      >
        {/* Logo */}
        <div
          className={`flex items-center h-16 border-b border-th-border flex-shrink-0 ${sidebarOpen ? 'px-4 justify-between' : 'px-0 justify-center'}`}
        >
          <div className="flex items-center justify-center flex-shrink-0">
            <img
              src={dark ? '/favicon-dark.svg' : '/favicon-light.svg'}
              alt="Logo"
              className={`${sidebarOpen ? 'h-10 w-10' : 'h-8 w-8'} object-contain transition-all duration-300`}
            />
            {sidebarOpen && (
              <span className="ml-2.5 font-semibold text-base text-th-text whitespace-nowrap">
                KMJ Optical
              </span>
            )}
          </div>
          {sidebarOpen && (
            <button
              onClick={() => setSidebarOpen(false)}
              aria-label="Collapse sidebar"
              className="flex h-11 w-11 items-center justify-center rounded-lg text-th-secondary transition-all duration-200 hover:bg-th-hover"
            >
              <ChevronLeft size={16} />
            </button>
          )}
        </div>
        {!sidebarOpen && (
          <div className="flex justify-center py-1 border-b border-th-border">
            <button
              onClick={() => setSidebarOpen(true)}
              aria-label="Expand sidebar"
              className="flex h-11 w-11 items-center justify-center rounded-lg text-th-secondary transition-all duration-200 hover:bg-th-hover"
            >
              <Menu size={16} />
            </button>
          </div>
        )}

        {/* Nav items */}
        <nav
          aria-label="Main navigation"
          className="flex-1 py-2 px-1.5 flex flex-col gap-0.5 overflow-y-auto scrollbar-none"
        >
          {desktopMenu.map((item) => {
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
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg transition-all duration-150 ${
                  active
                    ? 'bg-[#1ed760]/10 text-th-accent font-semibold'
                    : 'hover:bg-th-hover text-th-secondary hover:text-th-text'
                }`}
              >
                <Icon size={20} strokeWidth={active ? 2.2 : 1.8} />
                {sidebarOpen && <span className="text-[15px] truncate">{trLabel(item.label)}</span>}
              </Link>
            );
          })}
        </nav>

        {/* Theme toggle */}
        <div className="px-2 py-2 border-t border-th-border">
          <button
            onClick={toggleTheme}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg transition-all duration-150 hover:bg-th-hover text-th-secondary hover:text-th-text`}
            aria-label="Toggle theme"
          >
            <div className="relative w-5 h-5 flex items-center justify-center flex-shrink-0">
              <Sun
                size={20}
                className={`absolute transition-all duration-300 ${dark ? 'rotate-0 scale-100 opacity-100' : 'rotate-90 scale-0 opacity-0'}`}
              />
              <Moon
                size={20}
                className={`absolute transition-all duration-300 ${dark ? '-rotate-90 scale-0 opacity-0' : 'rotate-0 scale-100 opacity-100'}`}
              />
            </div>
            {sidebarOpen && (
              <span className="text-[15px] truncate">
                {dark ? uiT('Light Mode', 'लाइट मोड') : uiT('Dark Mode', 'डार्क मोड')}
              </span>
            )}
          </button>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Header */}
        <header className="sticky top-0 z-30 flex h-14 sm:h-16 items-center justify-between border-b border-th-border px-3 sm:px-4 lg:px-6 bg-th-surface/80 backdrop-blur-xl shadow-sm flex-shrink-0">
          {/* Left: Mobile menu + Sidebar toggle + Page title */}
          <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
            <button
              onClick={() => setMobileOpen(true)}
              aria-label="Open mobile menu"
              className="flex h-11 w-11 items-center justify-center rounded-lg text-th-secondary transition-colors hover:bg-th-hover lg:hidden"
            >
              <Menu size={20} />
            </button>
            <button
              onClick={() => setSidebarOpen(true)}
              aria-label="Open sidebar"
              className="hidden h-11 w-11 items-center justify-center rounded-lg text-th-secondary transition-colors hover:bg-th-hover lg:flex"
            >
              <PanelLeft size={20} />
            </button>
            <h2 className="hidden truncate text-sm font-semibold text-th-text sm:block">
              {trLabel(desktopMenu.find((m) => isActive(m.path))?.label || 'Dashboard')}
            </h2>
          </div>

          {/* Center: Search Bar */}
          <div
            ref={searchRef}
            className="relative mx-2 sm:mx-4 flex w-full max-w-xl flex-1 items-center justify-center"
          >
            <div
              className={`group flex w-full items-center rounded-xl border bg-th-hover/50 transition-all duration-300 ease-out ${
                searchOpen
                  ? 'border-th-accent/30 ring-4 ring-[#1ed760]/10 shadow-[0_8px_30px_rgba(30,215,96,0.15)]'
                  : 'border-th-border hover:border-th-accent/15 hover:shadow-sm'
              }`}
            >
              <div
                className={`ml-3 mr-2 flex h-8 w-8 items-center justify-center transition-colors duration-300 ${
                  searchLoading || searchOpen
                    ? 'text-th-accent'
                    : 'text-th-secondary group-hover:text-th-accent'
                }`}
              >
                {searchLoading ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Search size={16} />
                )}
              </div>
              <input
                type="text"
                placeholder={uiT('Search customers...', 'ग्राहक खोजें...')}
                value={searchQuery}
                onChange={(e) => handleSearch(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                onFocus={() => {
                  if (searchQuery.trim()) setSearchOpen(true);
                }}
                className="w-full bg-transparent py-2.5 sm:py-3 pr-2 sm:pr-3 text-xs sm:text-sm font-medium text-th-text placeholder-th-secondary/60 outline-none"
                aria-label="Search customers"
              />
              {searchQuery.trim() && (
                <button
                  type="button"
                  onClick={clearSearch}
                  aria-label="Clear search"
                  className="mr-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-th-secondary transition-all hover:bg-th-card hover:text-th-text"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* Search Results Dropdown */}
            {searchOpen && searchQuery.trim() && (
              <div className="absolute left-0 right-0 top-full z-50 mt-3 flex max-h-[22rem] flex-col overflow-hidden rounded-2xl border border-th-border bg-th-surface shadow-xl">
                <div className="flex-1 overflow-y-auto scrollbar-none">
                  {searchLoading ? (
                    <div className="space-y-3 px-4 py-4">
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="flex animate-pulse items-center gap-3">
                          <div className="h-10 w-10 rounded-full bg-th-hover" />
                          <div className="flex-1 space-y-2">
                            <div className="h-3.5 w-32 rounded bg-th-hover" />
                            <div className="h-2.5 w-20 rounded bg-th-hover/60" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : searchResults.length > 0 ? (
                    <div className="py-2">
                      {searchResults.map((c, index) => (
                        <SearchResultItem
                          key={String(c._id ?? `${c.name}-${index}`)}
                          customer={c}
                          isHighlighted={index === highlightedIndex}
                          onClick={() => goToCustomer(String(c._id ?? ''))}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="px-4 py-8 text-center text-sm text-th-secondary">
                      <p className="font-medium text-th-text">
                        {uiT('No customer found', 'कोई ग्राहक नहीं मिला')}
                      </p>
                      <p className="mt-1.5 text-xs opacity-80">
                        {uiT(
                          'Try a name, phone number, or customer ID',
                          'नाम, फोन नंबर या ग्राहक आईडी से कोशिश करें'
                        )}
                      </p>
                    </div>
                  )}
                </div>
                <div className="border-t border-th-border p-3 bg-th-elevated">
                  <button
                    onClick={goAddCustomer}
                    className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#1ed760] px-4 py-3 text-sm font-bold uppercase tracking-wider text-black transition-all duration-200 hover:brightness-110 hover:shadow-lg active:scale-[0.98]"
                  >
                    <UserPlus size={16} />
                    {uiT('Add New Customer', 'नया ग्राहक जोड़ें')}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right: Branch Indicator */}
          <div className="flex items-center justify-end flex-shrink-0">
            {currentBranch && (
              <div className="hidden sm:flex items-center gap-2 rounded-lg bg-th-hover px-3 py-1.5 text-xs font-medium text-th-secondary">
                <Building2 size={14} className="text-th-accent flex-shrink-0" />
                <span className="hidden max-w-[120px] truncate sm:inline-block">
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
                  className="nav-link flex-1 max-w-[72px] py-1"
                >
                  <div
                    className={`nav-link-icon ${active ? 'text-th-accent' : 'text-th-secondary'}`}
                  >
                    <Icon
                      size={active ? 21 : 19}
                      className={`transition-all duration-200 ${active ? 'scale-105' : ''}`}
                    />
                  </div>
                  <span
                    className={`nav-link-label ${active ? 'text-th-accent font-semibold' : 'text-th-secondary font-normal'}`}
                  >
                    {trLabel(item.label)}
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
