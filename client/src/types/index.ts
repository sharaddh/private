// ─── API Response ────────────────────────────────────────────────────────────

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  message?: string;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  pages: number;
  hasMore: boolean;
  nextCursor: string | null;
}

// ─── Auth ────────────────────────────────────────────────────────────────────

export interface User {
  _id: string;
  username: string;
  name?: string;
  mobile?: string;
  role: 'owner' | 'staff';
  primaryBranchId?: string | null;
  branches: BranchInfo[];
  createdAt?: string;
}

export interface BranchInfo {
  _id: string;
  name: string;
  code: string;
  dbName: string;
  isActive: boolean;
  settings?: {
    shopName?: string;
    shopAddress?: string;
    shopPhone?: string;
    shopEmail?: string;
    adminWhatsApp?: string;
    logo?: string;
    ownerName?: string;
    ownerPhone?: string;
    ownerEmail?: string;
    frameColors?: string[];
    lensFeatures?: string[];
    lensIndexes?: string[];
    lensCoatings?: string[];
    accessoryNames?: string[];
  };
}

export interface LoginPayload {
  username: string;
  password: string;
}

export interface AuthTokens {
  access: string;
  refresh: string;
}

// ─── Customer ────────────────────────────────────────────────────────────────

export interface Customer {
  _id: string;
  customerId: string;
  name: string;
  email?: string;
  mobile?: string;
  alternateMobile?: string;
  address?: string;
  city?: string;
  age?: number;
  gender?: string;
  tags?: string[];
  totalVisits?: number;
  totalSpent?: number;
  pendingAmount?: number;
  // Ayushman Bharat Scheme fields
  isAyushman?: boolean;
  abhaNumber?: string;
  ayushmanLastUsedAt?: string | Date | null;
  ayushmanUsedYear?: number | null;
  createdAt: string;
  updatedAt?: string;
}

export interface CustomerFormData {
  name: string;
  email: string;
  mobile: string;
  alternateMobile: string;
  address: string;
  city: string;
  age: string;
  gender: string;
  tags: string;
  // Ayushman Bharat Scheme fields
  isAyushman: boolean;
  abhaNumber: string;
}

// ─── Visit ───────────────────────────────────────────────────────────────────

export type VisitType = 'new' | 'frame_change' | 'new_lens' | 'contact_lens' | 'service' | 'other';

export interface EyeData {
  sph?: number;
  cyl?: number;
  axis?: number;
  va?: string;
  pc?: Record<string, unknown>;
}

export interface Prescription {
  rightEye: { dv: Partial<EyeData>; nv: Partial<EyeData>; pc?: Record<string, unknown> };
  leftEye: { dv: Partial<EyeData>; nv: Partial<EyeData>; pc?: Record<string, unknown> };
  pd?: string;
  pdRight?: string;
  pdLeft?: string;
  nearPD?: string;
  problems?: string;
  notes?: string;
}

export interface Visit {
  _id: string;
  customerId: string;
  visitType: VisitType;
  visitDate: string;
  prescription?: Prescription;
  notes?: string;
  doctorName?: string;
  createdAt: string;
}

// ─── Order ───────────────────────────────────────────────────────────────────

export type OrderStatus = 'Draft' | 'Ordered' | 'In Lab' | 'Ready' | 'Delivered' | 'Cancelled';

export type OrderClassification = 'pending' | 'stock' | 'buy' | 'order';

export interface OrderItem {
  description: string;
  quantity?: number;
  unitPrice?: number;
  total?: number;
}

export interface StockStatus {
  lensBrand?: { shop: number; warehouse: number } | null;
  frameBrand?: { shop: number; warehouse: number } | null;
}

export interface Order {
  _id: string;
  customerId: string | { _id: string; name: string; mobile: string };
  customer?: { name?: string; mobile?: string };
  visitId?: string;
  status: OrderStatus;
  classification?: OrderClassification;
  quantity?: number;
  forwardedCount?: number;
  frameBrand?: string;
  frameModel?: string;
  frameColor?: string;
  frameSize?: string;
  framePrice?: number;
  lensBrand?: string;
  lensType?: string;
  lensIndex?: string;
  lensMaterial?: string;
  lensPrice?: number;
  coating?: string;
  coatingPrice?: number;
  tint?: string;
  accessories?: string[];
  rightLensStatus?: string;
  leftLensStatus?: string;
  prescription?: Prescription;
  stockStatus?: StockStatus;
  billInfo?: { totalAmount: number; pendingAmount: number };
  deliveryDate?: string;
  notes?: string;
  problems?: string;
  createdAt: string;
  updatedAt?: string;
}

// ─── Bill ────────────────────────────────────────────────────────────────────

export type BillStatus = 'Active' | 'Cancelled';

export interface BillItem {
  description: string;
  quantity: number;
  unitPrice: number;
  total?: number;
}

export interface Bill {
  discountDetails?: import('../components/DiscountSummary').DiscountEntry[];
  _id: string;
  customerId: string | { _id: string; name: string; mobile: string; address?: string };
  customer?: { name?: string; mobile?: string };
  visitId?: string;
  orderId?: string | null;
  billNumber: string;
  status: BillStatus;
  items: BillItem[];
  subtotal: number;
  discount: number;
  tax: number;
  totalAmount: number;
  advancePaid: number;
  pendingAmount: number;
  notes?: string;
  // Ayushman Bharat Scheme fields
  ayushmanApplied?: boolean;
  ayushmanDiscount?: number;
  createdAt: string;
  updatedAt?: string;
}

// ─── Payment ─────────────────────────────────────────────────────────────────

export type PaymentMode =
  'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'नकद' | 'कार्ड' | 'बैंक' | 'बीमा' | 'Insurance';

export interface Payment {
  _id: string;
  customerId: string | { _id: string; name: string; mobile: string };
  customer?: { name?: string; mobile?: string };
  billId?: string;
  bill?: { billNumber: string } | null;
  amount: number;
  paymentMode: PaymentMode;
  paymentDate: string;
  notes?: string;
  createdAt: string;
}

// ─── Inventory ───────────────────────────────────────────────────────────────

export type InventoryCategory =
  'Specs' | 'Sunglasses' | 'Contact Lens' | 'Hearing Aid' | 'Solution' | 'Kit';

export type InventoryType =
  | 'spectacles'
  | 'sunglasses'
  | 'lens'
  | 'bifocal'
  | 'progressive'
  | 'blue-cut'
  | 'photochromic'
  | 'accessory'
  | 'hearing-aid'
  | 'cleaner'
  | 'case'
  | 'other';

export type InventoryLocation = 'shop' | 'warehouse';

export type InventoryGender = 'Male' | 'Female' | 'Unisex' | '';

export interface StockHistoryEntry {
  qty: number;
  type: 'adjust' | 'import' | 'order' | 'restore';
  note?: string;
  by?: string;
  at: string;
}

export interface InventoryItem {
  _id: string;
  sku: string;
  category: InventoryCategory;
  inventoryType: InventoryType;
  brand: string;
  model: string;
  color: string;
  size: string;
  gender: InventoryGender;
  supplier: string;
  quantity: number;
  purchasePrice: number;
  sellingPrice: number;
  description: string;
  location: InventoryLocation;
  lensIndex: string;
  lensCoating: string;
  sphRight: string;
  cylRight: string;
  axisRight: string;
  sphLeft: string;
  cylLeft: string;
  axisLeft: string;
  addPower: string;
  stockHistory?: StockHistoryEntry[];
  createdAt: string;
  updatedAt?: string;
}

export interface InventoryFormData {
  sku: string;
  category: string;
  inventoryType: string;
  brand: string;
  model: string;
  color: string;
  size: string;
  gender: string;
  supplier: string;
  quantity: number;
  purchasePrice: number;
  sellingPrice: number;
  description: string;
  location: string;
  lensIndex: string;
  lensCoating: string;
  sphRight: string;
  cylRight: string;
  axisRight: string;
  sphLeft: string;
  cylLeft: string;
  axisLeft: string;
  addPower: string;
}

export interface InventoryStats {
  totalItems: number;
  lowStock: number;
  lowStockThreshold: number;
  warehouseItems: number;
  totalValue: number;
  recentItems: InventoryItem[];
  categoryCounts: Record<string, number>;
}

export interface InventoryImportResult {
  created: number;
  updated: number;
  skipped: number;
  errors: Array<{ row: number; message: string }>;
}

// ─── Withdrawals ─────────────────────────────────────────────────────────────

export interface WithdrawalItem {
  sku: string;
  brand: string;
  model: string;
  color: string;
  category: string;
  qty: number;
  price: number;
}

export interface Withdrawal {
  _id: string;
  items: WithdrawalItem[];
  note: string;
  by: string;
  totalQty: number;
  totalPrice: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateWithdrawalInput {
  items: Array<{ sku: string; qty: number; price?: number }>;
  note?: string;
}

// ─── Lens Stock ───────────────────────────────────────────────────────────────

export type LensType = 'sph' | 'cyl' | 'compound';

export type LensStockScope = 'shop' | 'warehouse';

export interface LensStockItem {
  _id: string;
  coating: string;
  price?: number;
  priceNeg?: number;
  pricePos?: number;
  quantities: Record<LensType, Record<string, number>>;
  createdAt: string;
  updatedAt: string;
}

export interface ShopCartItem {
  _id: string;
  coating: string;
  lensType: LensType;
  powerKey: string;
  quantity: number;
  price: number;
  fogMark?: string;
  available?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ShopLensWithdrawalItem {
  coating: string;
  lensType: LensType;
  powerKey: string;
  quantity: number;
  price: number;
  fogMark?: string;
  available?: number;
}

export type ShopLensWithdrawalItemInput = Pick<
  ShopLensWithdrawalItem,
  'coating' | 'lensType' | 'powerKey' | 'quantity'
>;

export interface ShopLensWithdrawal {
  _id: string;
  username: string;
  items: ShopLensWithdrawalItem[];
  totalQuantity: number;
  totalPrice: number;
  note?: string;
  paid?: boolean;
  withdrawnAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface WithdrawResult {
  withdrawn: number;
  errors: string[];
}

export interface FogMark {
  _id: string;
  name: string;
}

export interface LensCartApi {
  getItems: () => Promise<ApiResponse<ShopCartItem[]>>;
  addItem: (
    coating: string,
    lensType: LensType,
    powerKey: string,
    quantity?: number
  ) => Promise<ApiResponse<ShopCartItem>>;
  updateItem: (id: string, quantity: number) => Promise<ApiResponse<ShopCartItem>>;
  updateFogMark?: (id: string, fogMark: string) => Promise<ApiResponse<ShopCartItem>>;
  removeItem: (id: string) => Promise<ApiResponse<null>>;
  clear: () => Promise<ApiResponse<null>>;
  withdraw: (note?: string) => Promise<ApiResponse<WithdrawResult>>;
  getWithdrawals: () => Promise<ApiResponse<ShopLensWithdrawal[]>>;
  updateWithdrawal: (
    id: string,
    items: ShopLensWithdrawalItemInput[]
  ) => Promise<ApiResponse<ShopLensWithdrawal>>;
  deleteWithdrawal: (id: string) => Promise<ApiResponse<null>>;
}

// ─── Delivery ────────────────────────────────────────────────────────────────

export type DeliveryStatus = 'Pending' | 'In Transit' | 'Ready' | 'Delivered' | 'Cancelled';

export interface Delivery {
  _id: string;
  orderId: string;
  customerId: string | { _id: string; name: string; mobile: string };
  customer?: { name?: string; mobile?: string };
  status: DeliveryStatus;
  deliveryDate?: string;
  notes?: string;
  createdAt: string;
}

// ─── Todo ────────────────────────────────────────────────────────────────────

export interface Todo {
  _id: string;
  task: string;
  done: boolean;
  notes?: string;
  createdAt: string;
}

// ─── Settings ────────────────────────────────────────────────────────────────

export interface ShopSettings {
  shopName: string;
  shopAddress: string;
  shopPhone: string;
  shopEmail: string;
  logo: string;
  taxRate: number;
  currency: string;
  invoicePrefix: string;
  lowStockThreshold: number;
}

// ─── Dashboard ───────────────────────────────────────────────────────────────

export interface DashboardCounts {
  customers: number;
  orders: number;
  bills: number;
  payments: number;
  inventory: number;
  deliveries: number;
  visits: number;
}

export interface DashboardData {
  counts: DashboardCounts;
  todaySales: number;
  todayCollection: number;
  weekSales: number;
  monthSales: number;
  readyDeliveries: number;
  newCustomersToday: number;
  lowStock: number;
  pendingPayments: number;
  pendingAmount?: number;
  dueToday?: number;
  deliveredToday?: number;
  recentOrders: Order[];
  todayDeliveries: Order[];
  pendingDeliveries: Order[];
  pendingBills: (Bill & {
    order?: { actualDeliveryDate?: string };
    visit?: { orders: { actualDeliveryDate?: string }[] };
  })[];
  deliveredDueCount: number;
  deliveredDueAmount: number;
  overdue: number;
  incompleteOrders: Order[];
  todayOrders: number;
  weekOrders: number;
  monthOrders: number;
  todayBills: number;
  weekBills: number;
  monthBills: number;
  dailySales: { date: string; total: number }[];
  paymentModeSplit: { mode: string; total: number; count: number }[];
  orderStatusCounts: { status: string; count: number }[];
  salesTrend: string;
  todayDeliveredOrders: Order[];
  dailyCollections: { date: string; total: number }[];
  weeklyOrderTrend: { date: string; count: number }[];
  categoryBreakdown: { category: string; count: number; totalValue: number }[];
  todayPaymentModeSplit: { mode: string; total: number; count: number }[];
}

// ─── Reports ─────────────────────────────────────────────────────────────────

export interface ReportData {
  dailySales: { date: string; total: number }[];
  monthlySales: { month: string; total: number }[];
  topCustomers: Customer[];
  paymentModeSplit: { mode: string; total: number; count: number }[];
  orderStatusCounts: { status: string; count: number }[];
}

// ─── WhatsApp ────────────────────────────────────────────────────────────────

export interface WhatsAppMessage {
  to: string;
  message: string;
  template?: string;
}

// ─── Query Params ────────────────────────────────────────────────────────────

export interface PaginationParams {
  page?: number;
  limit?: number;
  search?: string;
  sort?: string;
  order?: 'asc' | 'desc';
  isAyushman?: boolean;
}

export interface DateRangeParams {
  startDate?: string;
  endDate?: string;
}

export type OrderStatusType = OrderStatus;
