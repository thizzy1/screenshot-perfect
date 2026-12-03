export const GA_MEASUREMENT_ID: string =
  (typeof import.meta !== 'undefined' && import.meta.env?.['VITE_GA_MEASUREMENT_ID']) ||
  'G-SEAPORTDEMO';

const SESSION_COUNT_KEY = 'seaport-ga-sessions-v1';
const SESSION_ACTIVE_KEY = 'seaport-ga-session-active-v1';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

function sendGtag(command: 'js' | 'config' | 'event', ...args: unknown[]) {
  if (typeof window === 'undefined') return;
  if (typeof window.gtag === 'function') {
    window.gtag(command, ...args);
    return;
  }
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push([command, ...args]);
}

export function recordSessionVisit(): number {
  if (typeof window === 'undefined') return 1;
  try {
    const current = Number(window.localStorage.getItem(SESSION_COUNT_KEY) ?? '0');
    const safeCurrent = Number.isFinite(current) && current > 0 ? current : 0;
    if (!window.sessionStorage.getItem(SESSION_ACTIVE_KEY)) {
      const next = safeCurrent + 1;
      window.sessionStorage.setItem(SESSION_ACTIVE_KEY, '1');
      window.localStorage.setItem(SESSION_COUNT_KEY, String(next));
      return next;
    }
    return safeCurrent || 1;
  } catch {
    return 1;
  }
}

export function getSessionVisits(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = Number(window.localStorage.getItem(SESSION_COUNT_KEY) ?? '0');
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  } catch {
    return 0;
  }
}

export function trackPageView(path: string) {
  recordSessionVisit();
  sendGtag('event', 'page_view', {
    page_path: path,
    send_to: GA_MEASUREMENT_ID,
  });
}

export function trackViewItem(product: { id: string; name: string; price: number }) {
  sendGtag('event', 'view_item', {
    currency: 'IDR',
    value: product.price,
    items: [
      {
        item_id: product.id,
        item_name: product.name,
        price: product.price,
      },
    ],
  });
}

export function trackAddToCart(item: {
  id: string;
  name: string;
  price: number;
  quantity: number;
}) {
  sendGtag('event', 'add_to_cart', {
    currency: 'IDR',
    value: item.price * item.quantity,
    items: [
      {
        item_id: item.id,
        item_name: item.name,
        price: item.price,
        quantity: item.quantity,
      },
    ],
  });
}

export function trackBeginCheckout(total: number, itemCount: number) {
  sendGtag('event', 'begin_checkout', {
    currency: 'IDR',
    value: total,
    item_count: itemCount,
  });
}

export function trackPurchase(order: {
  id: string;
  total: number;
  paymentMethod: string;
}) {
  sendGtag('event', 'purchase', {
    transaction_id: order.id,
    currency: 'IDR',
    value: order.total,
    payment_type: order.paymentMethod,
  });
}

// ---------------------------------------------------------------------------
// E-Commerce KPI Calculations & ETL Dataset Helpers (FTI UNISKA Standard)
// ---------------------------------------------------------------------------

export const SUCCESSFUL_ORDER_STATUSES = [
  'paid',
  'processing',
  'shipped',
  'completed',
] as const;

export interface AnalyticsOrderRecord {
  id: string;
  order_number: string;
  customer_id: string;
  status: string;
  total: number;
  subtotal?: number;
  shipping_fee?: number;
  commission?: number;
  payment_method: string;
  payment_channel?: string | null;
  courier?: string;
  created_at: string;
  store?: { name?: string | null } | null;
}

export interface AnalyticsOrderItemRecord {
  id: string;
  order_id: string;
  product_id: string | null;
  name: string;
  price: number;
  quantity: number;
  size: string | null;
}

export interface AnalyticsProductRecord {
  id: string;
  name: string;
  slug: string;
  price: number;
  gender: string;
  collection: string | null;
  is_active: boolean;
  featured?: boolean;
  created_at: string;
  category?: { name: string; slug: string } | null;
  variants?: Array<{ size: string; stock: number }>;
}

export interface EcommerceKpis {
  totalRevenue: number;
  totalTransactions: number;
  totalOrders: number;
  totalProfiles: number;
  uniqueBuyers: number;
  sessionVisits: number;
  retentionPeriods: number;
  cvr: number;
  aov: number;
  avgPurchaseFrequency: number;
  clv: number;
}

export function isSuccessfulOrderStatus(status: string): boolean {
  return (SUCCESSFUL_ORDER_STATUSES as readonly string[]).includes(status);
}

export function computeEcommerceKpis(params: {
  orders: AnalyticsOrderRecord[];
  profilesCount: number;
  sessionVisits: number;
  retentionPeriods?: number;
}): EcommerceKpis {
  const { orders, profilesCount, sessionVisits, retentionPeriods = 3 } = params;
  const successfulOrders = orders.filter((order) => isSuccessfulOrderStatus(order.status));
  const totalRevenue = successfulOrders.reduce((sum, order) => sum + (Number(order.total) || 0), 0);
  const totalTransactions = successfulOrders.length;
  const safeSessions = Math.max(0, Number(sessionVisits) || 0);
  const safeRetention = Math.max(0, Number(retentionPeriods) || 0);

  const uniqueBuyers = new Set(
    successfulOrders.map((order) => order.customer_id).filter(Boolean),
  ).size;

  const cvr = safeSessions > 0 ? (totalTransactions / safeSessions) * 100 : 0;
  const aov = totalTransactions > 0 ? totalRevenue / totalTransactions : 0;
  const avgPurchaseFrequency = uniqueBuyers > 0 ? totalTransactions / uniqueBuyers : 0;
  const clv = aov * avgPurchaseFrequency * safeRetention;

  return {
    totalRevenue,
    totalTransactions,
    totalOrders: orders.length,
    totalProfiles: profilesCount,
    uniqueBuyers,
    sessionVisits: safeSessions,
    retentionPeriods: safeRetention,
    cvr,
    aov,
    avgPurchaseFrequency,
    clv,
  };
}

export interface DailyTrendPoint {
  date: string;
  label: string;
  revenue: number;
  orders: number;
}

function toIsoDay(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function buildDailyTrendData(
  orders: AnalyticsOrderRecord[],
  days = 14,
  now = new Date(),
): DailyTrendPoint[] {
  const safeDays = Math.max(1, Math.min(90, Math.round(days)));
  const buckets = new Map<string, { revenue: number; orders: number }>();

  for (let offset = safeDays - 1; offset >= 0; offset--) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - offset);
    buckets.set(toIsoDay(d), { revenue: 0, orders: 0 });
  }

  for (const order of orders) {
    if (!isSuccessfulOrderStatus(order.status)) continue;
    const parsed = new Date(order.created_at);
    if (Number.isNaN(parsed.getTime())) continue;
    const key = toIsoDay(parsed);
    const bucket = buckets.get(key);
    if (!bucket) continue;
    bucket.revenue += Number(order.total) || 0;
    bucket.orders += 1;
  }

  return Array.from(buckets.entries()).map(([date, stats]) => {
    const [year, month, day] = date.split('-');
    const shortLabel = `${day ?? ''}/${month ?? ''}`;
    return {
      date,
      label: year ? shortLabel : date,
      revenue: stats.revenue,
      orders: stats.orders,
    };
  });
}

export interface TopProductPoint {
  productId: string;
  name: string;
  shortName: string;
  quantity: number;
  revenue: number;
}

export function buildTopSellingProducts(
  orders: AnalyticsOrderRecord[],
  orderItems: AnalyticsOrderItemRecord[],
  limit = 5,
): TopProductPoint[] {
  const paidOrderIds = new Set(
    orders.filter((order) => isSuccessfulOrderStatus(order.status)).map((order) => order.id),
  );
  const aggregated = new Map<string, { productId: string; name: string; quantity: number; revenue: number }>();

  for (const item of orderItems) {
    if (!paidOrderIds.has(item.order_id)) continue;
    const key = item.product_id ?? item.name;
    const existing = aggregated.get(key);
    const qty = Number(item.quantity) || 0;
    const rev = (Number(item.price) || 0) * qty;
    if (existing) {
      existing.quantity += qty;
      existing.revenue += rev;
    } else {
      aggregated.set(key, {
        productId: key,
        name: item.name,
        quantity: qty,
        revenue: rev,
      });
    }
  }

  return Array.from(aggregated.values())
    .sort((a, b) => b.revenue - a.revenue || b.quantity - a.quantity)
    .slice(0, limit)
    .map((entry) => ({
      ...entry,
      shortName: entry.name.length > 20 ? `${entry.name.slice(0, 18)}…` : entry.name,
    }));
}

export interface PaymentBreakdownPoint {
  method: string;
  label: string;
  count: number;
  revenue: number;
  percentage: number;
}

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  qris: 'QRIS',
  bank_transfer: 'VA Bank',
  ewallet: 'E-Wallet',
  cod: 'COD',
};

export function buildPaymentMethodBreakdown(
  orders: AnalyticsOrderRecord[],
): PaymentBreakdownPoint[] {
  const successfulOrders = orders.filter((order) => isSuccessfulOrderStatus(order.status));
  const counts = new Map<string, { count: number; revenue: number }>();

  for (const order of successfulOrders) {
    const method = (order.payment_method || 'unknown').toLowerCase();
    const existing = counts.get(method) ?? { count: 0, revenue: 0 };
    existing.count += 1;
    existing.revenue += Number(order.total) || 0;
    counts.set(method, existing);
  }

  const totalCount = successfulOrders.length;
  return Array.from(counts.entries())
    .map(([method, stats]) => ({
      method,
      label: PAYMENT_METHOD_LABELS[method] ?? method.toUpperCase(),
      count: stats.count,
      revenue: stats.revenue,
      percentage: totalCount > 0 ? (stats.count / totalCount) * 100 : 0,
    }))
    .sort((a, b) => b.count - a.count);
}

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value).replace(/\r?\n/g, ' ');
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return [headerLine, ...dataLines].join('\n');
}

export function buildTransactionsCsv(orders: AnalyticsOrderRecord[]): string {
  const successfulOrders = orders.filter((order) => isSuccessfulOrderStatus(order.status));
  const sourceOrders = successfulOrders.length > 0 ? successfulOrders : orders;

  const headers = [
    'order_id',
    'order_number',
    'customer_id',
    'store_name',
    'status',
    'payment_method',
    'payment_channel',
    'courier',
    'subtotal',
    'shipping_fee',
    'total',
    'commission',
    'created_at',
  ];

  const rows = sourceOrders.map((o) => [
    o.id,
    o.order_number,
    o.customer_id,
    o.store?.name ?? 'Seaport Official',
    o.status,
    o.payment_method,
    o.payment_channel ?? '',
    o.courier ?? '',
    Number(o.subtotal) || 0,
    Number(o.shipping_fee) || 0,
    Number(o.total) || 0,
    Number(o.commission) || 0,
    o.created_at,
  ]);

  return toCsv(headers, rows);
}

export function buildProductsCsv(products: AnalyticsProductRecord[]): string {
  const headers = [
    'product_id',
    'name',
    'slug',
    'category',
    'gender',
    'collection',
    'price',
    'total_stock',
    'variant_count',
    'is_active',
    'created_at',
  ];

  const rows = products.map((p) => {
    const variants = p.variants ?? [];
    const totalStock = variants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
    return [
      p.id,
      p.name,
      p.slug,
      p.category?.name ?? p.category?.slug ?? 'Uncategorized',
      p.gender,
      p.collection ?? '',
      Number(p.price) || 0,
      totalStock,
      variants.length,
      p.is_active ? 'true' : 'false',
      p.created_at,
    ];
  });

  return toCsv(headers, rows);
}

export function downloadCsvFile(filename: string, csvContent: string) {
  if (typeof window === 'undefined') return;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
