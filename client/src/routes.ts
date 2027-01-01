import { lazy, type ComponentType } from 'react';

function page(
  path: string,
  skeleton: string,
  load: () => Promise<{ default: ComponentType }>,
  guarded: boolean
) {
  return { path, skeleton, guarded, load, Page: lazy(load) };
}

export const pages = [
  page('/', 'dashboard', () => import('./pages/Dashboard'), false),
  page('/customers', 'customers', () => import('./pages/Customers'), false),
  page('/customers/:id', 'customerdetail', () => import('./pages/CustomerDetail'), false),
  page('/orders', 'orders', () => import('./pages/Orders'), false),
  page('/bills', 'bills', () => import('./pages/Bills'), false),
  page('/payments', 'payments', () => import('./pages/Payments'), true),
  page('/collect', 'bills', () => import('./pages/CollectPayment'), false),
  page('/inventory', 'inventory', () => import('./pages/InventoryPage'), true),
  page('/inventory-v2', 'inventory-v2', () => import('./pages/InventoryV2'), true),
  page('/delivery', 'delivery', () => import('./pages/Delivery'), true),
  page('/pickup', 'pickup', () => import('./pages/Pickup'), false),
  page('/reports', 'reports', () => import('./pages/Reports'), true),
  page('/settings', 'settings', () => import('./pages/Settings'), false),
  page('/communications', 'settings', () => import('./pages/Communications'), true),
  page('/cameras', 'cameras', () => import('./pages/Cameras'), false),
  page('/workspace', 'workspace', () => import('./pages/Workspace'), false),
  page('/customers/:id/new-visit', 'newvisit', () => import('./pages/CustomerNewVisit'), false),
  page(
    '/customers/:id/create-visit',
    'customerdetail',
    () => import('./pages/CustomerNewVisit'),
    false
  ),
  page('/inventory/scan/:code', 'inventory', () => import('./pages/ItemScan'), false),
  page('/inventory/withdraw', 'inventory', () => import('./pages/Withdraw'), false),
  page('/inventory/withdraw/history', 'inventory', () => import('./pages/WithdrawHistory'), false),
  page('/login', 'login', () => import('./pages/Login'), false),
  page('/staff-login', 'login', () => import('./pages/StaffLogin'), false),
  page('/owner-setup', 'login', () => import('./pages/OwnerSetup'), false),
  page('*', 'dashboard', () => import('./pages/NotFound'), false),
];

// Only warm a page when the user points at or focuses its navigation link.
export function warmPage(path: string) {
  const network = (
    navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
  ).connection;
  if (network?.saveData || network?.effectiveType?.includes('2g')) return;
  void pages
    .find((page) => page.path === path)
    ?.load()
    .catch(() => undefined);
}
