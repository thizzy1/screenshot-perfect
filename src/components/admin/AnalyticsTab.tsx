import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  Check,
  Code2,
  Copy,
  CreditCard,
  DollarSign,
  Download,
  FileSpreadsheet,
  Repeat,
  ShoppingBag,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { formatIDR } from '@/lib/format';
import {
  GA_MEASUREMENT_ID,
  buildDailyTrendData,
  buildPaymentMethodBreakdown,
  buildProductsCsv,
  buildTopSellingProducts,
  buildTransactionsCsv,
  computeEcommerceKpis,
  downloadCsvFile,
  getSessionVisits,
  type AnalyticsOrderItemRecord,
  type AnalyticsOrderRecord,
  type AnalyticsProductRecord,
} from '@/lib/analytics';

interface AnalyticsProfileRecord {
  id: string;
  full_name?: string | null;
  email?: string | null;
  status?: string | null;
  created_at?: string;
}

interface AnalyticsTabProps {
  orders: AnalyticsOrderRecord[];
  profiles: AnalyticsProfileRecord[];
}

const PIE_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
];

const PANDAS_SNIPPET = `import pandas as pd
import matplotlib.pyplot as plt

df = pd.read_csv('transaksi_seaport.csv')
aov = df['total'].sum() / len(df)
print(f"Average Order Value (AOV): Rp {aov:,.2f}")`;

interface CustomTooltipPayloadItem {
  name?: string;
  value?: number | string;
  payload?: Record<string, unknown>;
}

function TrendTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  const first = payload[0]?.payload;
  const revenue = Number(first?.['revenue'] ?? 0);
  const orderCount = Number(first?.['orders'] ?? 0);
  const fullDate = String(first?.['date'] ?? label ?? '');

  return (
    <div className="rounded-lg border bg-popover p-3 text-xs text-popover-foreground shadow-md">
      <p className="font-semibold">{fullDate}</p>
      <p className="mt-1 text-muted-foreground">
        Omset: <span className="font-semibold text-foreground">{formatIDR(revenue)}</span>
      </p>
      <p className="text-muted-foreground">
        Volume Order: <span className="font-semibold text-foreground">{orderCount} transaksi</span>
      </p>
    </div>
  );
}

function TopProductTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
}) {
  if (!active || !payload?.length) return null;
  const item = payload[0]?.payload;
  const name = String(item?.['name'] ?? '');
  const revenue = Number(item?.['revenue'] ?? 0);
  const quantity = Number(item?.['quantity'] ?? 0);

  return (
    <div className="rounded-lg border bg-popover p-3 text-xs text-popover-foreground shadow-md">
      <p className="max-w-[220px] font-semibold">{name}</p>
      <p className="mt-1 text-muted-foreground">
        Omset: <span className="font-semibold text-foreground">{formatIDR(revenue)}</span>
      </p>
      <p className="text-muted-foreground">
        Terjual: <span className="font-semibold text-foreground">{quantity} pcs</span>
      </p>
    </div>
  );
}

function PaymentTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
}) {
  if (!active || !payload?.length) return null;
  const item = payload[0]?.payload;
  const label = String(item?.['label'] ?? '');
  const count = Number(item?.['count'] ?? 0);
  const revenue = Number(item?.['revenue'] ?? 0);
  const percentage = Number(item?.['percentage'] ?? 0);

  return (
    <div className="rounded-lg border bg-popover p-3 text-xs text-popover-foreground shadow-md">
      <p className="font-semibold">{label}</p>
      <p className="mt-1 text-muted-foreground">
        Transaksi: <span className="font-semibold text-foreground">{count} ({percentage.toFixed(1)}%)</span>
      </p>
      <p className="text-muted-foreground">
        Total Nilai: <span className="font-semibold text-foreground">{formatIDR(revenue)}</span>
      </p>
    </div>
  );
}

export function AnalyticsTab({ orders, profiles }: AnalyticsTabProps) {
  const [trendDays, setTrendDays] = useState<7 | 14 | 30>(14);
  const [sessionVisitsInput, setSessionVisitsInput] = useState<number>(() => {
    const recorded = getSessionVisits();
    const baseline = Math.max(recorded, profiles.length * 4, orders.length * 6, 100);
    return baseline;
  });
  const [retentionPeriodsInput, setRetentionPeriodsInput] = useState<number>(3);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const { data: analyticsExtra, isLoading: loadingExtra } = useQuery({
    queryKey: ['admin-analytics-extra'],
    queryFn: async () => {
      const [itemsRes, productsRes] = await Promise.all([
        supabase
          .from('order_items')
          .select('id, order_id, product_id, name, price, quantity, size'),
        supabase
          .from('products')
          .select(
            'id, name, slug, price, gender, collection, is_active, featured, created_at, category:categories(name, slug), variants:product_variants(size, stock)',
          )
          .order('created_at', { ascending: false }),
      ]);
      if (itemsRes.error) throw itemsRes.error;
      if (productsRes.error) throw productsRes.error;
      return {
        orderItems: (itemsRes.data ?? []) as AnalyticsOrderItemRecord[],
        products: (productsRes.data ?? []) as AnalyticsProductRecord[],
      };
    },
  });

  const kpis = useMemo(
    () =>
      computeEcommerceKpis({
        orders,
        profilesCount: profiles.length,
        sessionVisits: sessionVisitsInput,
        retentionPeriods: retentionPeriodsInput,
      }),
    [orders, profiles.length, sessionVisitsInput, retentionPeriodsInput],
  );

  const dailyTrend = useMemo(
    () => buildDailyTrendData(orders, trendDays),
    [orders, trendDays],
  );

  const topProducts = useMemo(
    () => buildTopSellingProducts(orders, analyticsExtra?.orderItems ?? [], 5),
    [orders, analyticsExtra?.orderItems],
  );

  const paymentBreakdown = useMemo(
    () => buildPaymentMethodBreakdown(orders),
    [orders],
  );

  function handleDownloadTransactionsCsv() {
    if (!orders.length) {
      toast.error('Belum ada data transaksi untuk diekspor.');
      return;
    }
    const csv = buildTransactionsCsv(orders);
    downloadCsvFile('transaksi_seaport.csv', csv);
    toast.success('Dataset transaksi_seaport.csv berhasil diunduh.');
  }

  function handleDownloadProductsCsv() {
    const products = analyticsExtra?.products ?? [];
    if (!products.length) {
      toast.error('Belum ada data produk untuk diekspor.');
      return;
    }
    const csv = buildProductsCsv(products);
    downloadCsvFile('produk_seaport.csv', csv);
    toast.success('Dataset produk_seaport.csv berhasil diunduh.');
  }

  async function handleCopySnippet() {
    try {
      await navigator.clipboard.writeText(PANDAS_SNIPPET);
      setCopiedSnippet(true);
      toast.success('Snippet Python (Pandas) disalin ke clipboard.');
      setTimeout(() => setCopiedSnippet(false), 2000);
    } catch {
      toast.error('Gagal menyalin kode ke clipboard.');
    }
  }

  return (
    <div className="space-y-6">
      {/* HEADER & GA4 + KPI PARAMETERS */}
      <section className="rounded-xl border bg-card p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
                <Activity className="h-5 w-5 text-primary" />
                Analitik Data &amp; KPI E-Commerce
              </h2>
              <Badge variant="secondary" className="font-mono text-xs">
                GA4: {GA_MEASUREMENT_ID}
              </Badge>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Monitoring performa konversi, Average Order Value (AOV), Customer Lifetime Value (CLV),
              serta ekstraksi dataset bersih (ETL) untuk analisis Python / Pandas.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="ga-sessions-input" className="text-xs text-muted-foreground">
                Total Kunjungan Sesi (GA4)
              </Label>
              <Input
                id="ga-sessions-input"
                type="number"
                min={1}
                value={sessionVisitsInput}
                onChange={(e) => setSessionVisitsInput(Math.max(1, Number(e.target.value) || 1))}
                className="h-9 w-full font-mono text-sm sm:w-44"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="clv-retention-input" className="text-xs text-muted-foreground">
                Estimasi Retensi (Periode)
              </Label>
              <Input
                id="clv-retention-input"
                type="number"
                min={1}
                max={20}
                step={0.5}
                value={retentionPeriodsInput}
                onChange={(e) =>
                  setRetentionPeriodsInput(Math.max(1, Number(e.target.value) || 1))
                }
                className="h-9 w-full font-mono text-sm sm:w-44"
              />
            </div>
          </div>
        </div>
      </section>

      {/* KPI METRIC CARDS */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <div className="rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>Total Omset (Revenue)</span>
            <DollarSign className="h-4 w-4 text-emerald-500" />
          </div>
          <p className="mt-2 break-words text-2xl font-bold tabular-nums">
            {formatIDR(kpis.totalRevenue)}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            Dari {kpis.totalTransactions} transaksi berhasil (paid–completed)
          </p>
        </div>

        <div className="rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>Transaksi Berhasil</span>
            <ShoppingBag className="h-4 w-4 text-sky-500" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums">{kpis.totalTransactions}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            Total {kpis.totalOrders} order masuk · {kpis.uniqueBuyers} pembeli unik
          </p>
        </div>

        <div className="rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>Conversion Rate (CVR)</span>
            <TrendingUp className="h-4 w-4 text-violet-500" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums">{kpis.cvr.toFixed(2)}%</p>
          <p className="mt-2 rounded bg-muted/60 px-2 py-1 font-mono text-[11px] text-muted-foreground">
            CVR = Transaksi / Pengunjung * 100%
          </p>
        </div>

        <div className="rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>Average Order Value (AOV)</span>
            <BarChart3 className="h-4 w-4 text-amber-500" />
          </div>
          <p className="mt-2 break-words text-2xl font-bold tabular-nums">
            {formatIDR(kpis.aov)}
          </p>
          <p className="mt-2 rounded bg-muted/60 px-2 py-1 font-mono text-[11px] text-muted-foreground">
            AOV = Total Penjualan / Jumlah Transaksi
          </p>
        </div>

        <div className="rounded-xl border bg-card p-5 sm:col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>Customer Lifetime Value</span>
            <Users className="h-4 w-4 text-rose-500" />
          </div>
          <p className="mt-2 break-words text-2xl font-bold tabular-nums">
            {formatIDR(kpis.clv)}
          </p>
          <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
            <Repeat className="h-3 w-3" />
            Frek: {kpis.avgPurchaseFrequency.toFixed(2)}x · Retensi: {kpis.retentionPeriods}x
          </p>
          <p className="mt-1 rounded bg-muted/60 px-2 py-1 font-mono text-[11px] text-muted-foreground">
            CLV = AOV * Frekuensi * Retensi
          </p>
        </div>
      </section>

      {/* CHART 1: DAILY REVENUE & ORDER VOLUME TREND */}
      <section className="rounded-xl border bg-card p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold">Tren Penjualan Harian &amp; Volume Order</h3>
            <p className="text-xs text-muted-foreground">
              Akumulasi omset harian (Rp) dan jumlah transaksi sukses dalam {trendDays} hari terakhir.
            </p>
          </div>
          <div className="flex gap-1.5">
            {([7, 14, 30] as const).map((days) => (
              <Button
                key={days}
                type="button"
                size="sm"
                variant={trendDays === days ? 'default' : 'outline'}
                onClick={() => setTrendDays(days)}
              >
                {days} Hari
              </Button>
            ))}
          </div>
        </div>

        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={dailyTrend} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="seaportRevenueGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                yAxisId="revenue"
                tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                tickLine={false}
                axisLine={false}
                width={74}
                tickFormatter={(v) =>
                  Number(v) >= 1_000_000
                    ? `${(Number(v) / 1_000_000).toFixed(1)}jt`
                    : Number(v) >= 1000
                      ? `${Math.round(Number(v) / 1000)}rb`
                      : String(v)
                }
              />
              <YAxis
                yAxisId="orders"
                orientation="right"
                allowDecimals={false}
                tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                tickLine={false}
                axisLine={false}
                width={32}
              />
              <Tooltip content={<TrendTooltip />} />
              <Area
                yAxisId="revenue"
                type="monotone"
                dataKey="revenue"
                name="Omset"
                stroke="var(--chart-1)"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#seaportRevenueGradient)"
              />
              <Area
                yAxisId="orders"
                type="monotone"
                dataKey="orders"
                name="Volume Order"
                stroke="var(--chart-2)"
                strokeWidth={2}
                fillOpacity={0}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* CHARTS 2 & 3: TOP PRODUCTS & PAYMENT BREAKDOWN */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* TOP 5 SELLING PRODUCTS */}
        <section className="rounded-xl border bg-card p-5">
          <div className="mb-4">
            <h3 className="text-lg font-bold">5 Produk Terlaris (Top Selling)</h3>
            <p className="text-xs text-muted-foreground">
              Peringkat produk berdasarkan total omset dan kuantitas terjual.
            </p>
          </div>

          {loadingExtra ? (
            <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
              Memuat data produk terlaris…
            </div>
          ) : !topProducts.length ? (
            <div className="flex h-64 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
              Belum ada item transaksi sukses untuk dihitung.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={topProducts}
                    layout="vertical"
                    margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false} />
                    <XAxis
                      type="number"
                      tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v) =>
                        Number(v) >= 1_000_000
                          ? `${(Number(v) / 1_000_000).toFixed(1)}jt`
                          : `${Math.round(Number(v) / 1000)}rb`
                      }
                    />
                    <YAxis
                      type="category"
                      dataKey="shortName"
                      width={130}
                      tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip content={<TopProductTooltip />} />
                    <Bar dataKey="revenue" fill="var(--chart-1)" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="space-y-2 border-t pt-3">
                {topProducts.map((item, index) => (
                  <div
                    key={item.productId}
                    className="flex items-center justify-between gap-3 text-xs"
                  >
                    <span className="truncate font-medium">
                      {index + 1}. {item.name}
                    </span>
                    <span className="shrink-0 font-mono text-muted-foreground">
                      {item.quantity} pcs ·{' '}
                      <strong className="text-foreground">{formatIDR(item.revenue)}</strong>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* PAYMENT METHOD PIE / DONUT CHART */}
        <section className="rounded-xl border bg-card p-5">
          <div className="mb-4">
            <h3 className="flex items-center gap-2 text-lg font-bold">
              <CreditCard className="h-4 w-4 text-primary" />
              Proporsi Metode Pembayaran
            </h3>
            <p className="text-xs text-muted-foreground">
              Distribusi metode pembayaran (QRIS, VA Bank, E-Wallet, COD) pada transaksi berhasil.
            </p>
          </div>

          {!paymentBreakdown.length ? (
            <div className="flex h-64 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
              Belum ada data metode pembayaran dari transaksi sukses.
            </div>
          ) : (
            <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-[1fr_200px]">
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={paymentBreakdown}
                      dataKey="count"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={84}
                      paddingAngle={3}
                    >
                      {paymentBreakdown.map((entry, idx) => (
                        <Cell
                          key={entry.method}
                          fill={PIE_COLORS[idx % PIE_COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip content={<PaymentTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="space-y-2.5">
                {paymentBreakdown.map((entry, idx) => (
                  <div
                    key={entry.method}
                    className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                      />
                      <span className="font-semibold">{entry.label}</span>
                    </div>
                    <div className="text-right font-mono">
                      <span className="font-semibold">{entry.count}x</span>
                      <span className="ml-1 text-muted-foreground">
                        ({entry.percentage.toFixed(1)}%)
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* ETL & DATASET EXPORT FOR PYTHON / PANDAS */}
      <section className="rounded-xl border bg-card p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-lg font-bold">
              <FileSpreadsheet className="h-5 w-5 text-primary" />
              ETL &amp; Ekspor Dataset untuk Python / Pandas (Google Colab)
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Dataset CSV telah dibersihkan (UTF-8, tipe angka konsisten, tanpa HTML tag) dan siap
              diimpor langsung dengan <code>pandas.read_csv()</code>.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={handleDownloadTransactionsCsv}
              className="gap-2"
            >
              <Download className="h-4 w-4" />
              Download Dataset Transaksi (CSV)
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleDownloadProductsCsv}
              disabled={loadingExtra}
              className="gap-2"
            >
              <Download className="h-4 w-4" />
              Download Dataset Produk (CSV)
            </Button>
          </div>
        </div>

        <div className="mt-5 overflow-hidden rounded-lg border bg-zinc-950 text-zinc-100">
          <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900/90 px-4 py-2.5">
            <span className="flex items-center gap-2 font-mono text-xs text-zinc-300">
              <Code2 className="h-4 w-4 text-emerald-400" />
              analisis_seaport.py (Google Colab / Pandas)
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleCopySnippet}
              className="h-7 gap-1.5 text-xs text-zinc-200 hover:bg-zinc-800 hover:text-white"
            >
              {copiedSnippet ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Tersalin
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Salin Kode
                </>
              )}
            </Button>
          </div>
          <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-zinc-100">
            <code>{PANDAS_SNIPPET}</code>
          </pre>
        </div>
      </section>
    </div>
  );
}
