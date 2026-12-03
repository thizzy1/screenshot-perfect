import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildDailyTrendData,
  buildPaymentMethodBreakdown,
  buildProductsCsv,
  buildTopSellingProducts,
  buildTransactionsCsv,
  computeEcommerceKpis,
  trackAddToCart,
  trackBeginCheckout,
  trackPageView,
  trackPurchase,
  trackViewItem,
  type AnalyticsOrderItemRecord,
  type AnalyticsOrderRecord,
  type AnalyticsProductRecord,
} from "@/lib/analytics";

describe("GA4 e-commerce tracking helpers", () => {
  beforeEach(() => {
    window.gtag = vi.fn();
    window.dataLayer = [];
    localStorage.clear();
    sessionStorage.clear();
  });

  it("dispatches standard GA4 events via window.gtag", () => {
    trackPageView("/shop");
    trackViewItem({ id: "prod-1", name: "ANTA KAI 1", price: 2_199_000 });
    trackAddToCart({ id: "prod-1", name: "ANTA KAI 1", price: 2_199_000, quantity: 2 });
    trackBeginCheckout(4_398_000, 2);
    trackPurchase({ id: "chk-1", total: 4_423_000, paymentMethod: "qris" });

    expect(window.gtag).toHaveBeenCalledWith(
      "event",
      "page_view",
      expect.objectContaining({ page_path: "/shop" }),
    );
    expect(window.gtag).toHaveBeenCalledWith(
      "event",
      "view_item",
      expect.objectContaining({
        currency: "IDR",
        value: 2_199_000,
      }),
    );
    expect(window.gtag).toHaveBeenCalledWith(
      "event",
      "add_to_cart",
      expect.objectContaining({
        currency: "IDR",
        value: 4_398_000,
      }),
    );
    expect(window.gtag).toHaveBeenCalledWith(
      "event",
      "begin_checkout",
      expect.objectContaining({
        currency: "IDR",
        value: 4_398_000,
        item_count: 2,
      }),
    );
    expect(window.gtag).toHaveBeenCalledWith(
      "event",
      "purchase",
      expect.objectContaining({
        transaction_id: "chk-1",
        currency: "IDR",
        value: 4_423_000,
        payment_type: "qris",
      }),
    );
  });
});

describe("E-Commerce KPI formulas & ETL CSV exports", () => {
  const sampleOrders: AnalyticsOrderRecord[] = [
    {
      id: "ord-1",
      order_number: "SP-001",
      customer_id: "cust-1",
      status: "completed",
      subtotal: 2_000_000,
      shipping_fee: 25_000,
      total: 2_025_000,
      commission: 100_000,
      payment_method: "qris",
      payment_channel: "QRIS",
      courier: "standard",
      created_at: "2026-12-01T10:00:00.000Z",
      store: { name: "Seaport Official" },
    },
    {
      id: "ord-2",
      order_number: "SP-002",
      customer_id: "cust-1",
      status: "paid",
      subtotal: 1_000_000,
      shipping_fee: 0,
      total: 1_000_000,
      commission: 50_000,
      payment_method: "bank_transfer",
      payment_channel: "BCA",
      courier: "pickup",
      created_at: "2026-12-02T10:00:00.000Z",
      store: { name: "Seaport Official" },
    },
    {
      id: "ord-3",
      order_number: "SP-003",
      customer_id: "cust-2",
      status: "shipped",
      subtotal: 1_475_000,
      shipping_fee: 25_000,
      total: 1_500_000,
      commission: 75_000,
      payment_method: "ewallet",
      payment_channel: "GoPay",
      courier: "standard",
      created_at: "2026-12-03T08:00:00.000Z",
      store: { name: "Seaport Official" },
    },
    {
      id: "ord-4",
      order_number: "SP-004",
      customer_id: "cust-3",
      status: "cancelled",
      subtotal: 900_000,
      shipping_fee: 25_000,
      total: 925_000,
      commission: 0,
      payment_method: "cod",
      payment_channel: "COD",
      courier: "standard",
      created_at: "2026-12-03T09:00:00.000Z",
      store: { name: "Seaport Official" },
    },
  ];

  const sampleItems: AnalyticsOrderItemRecord[] = [
    {
      id: "item-1",
      order_id: "ord-1",
      product_id: "prod-a",
      name: "ANTA KAI 1 Playoffs",
      price: 2_000_000,
      quantity: 1,
      size: "42",
    },
    {
      id: "item-2",
      order_id: "ord-2",
      product_id: "prod-b",
      name: "Seaport Running Tee",
      price: 500_000,
      quantity: 2,
      size: "L",
    },
    {
      id: "item-3",
      order_id: "ord-3",
      product_id: "prod-a",
      name: "ANTA KAI 1 Playoffs",
      price: 1_475_000,
      quantity: 1,
      size: "43",
    },
    {
      id: "item-4",
      order_id: "ord-4",
      product_id: "prod-c",
      name: "Cancelled Item",
      price: 900_000,
      quantity: 1,
      size: "41",
    },
  ];

  it("computes CVR, AOV, and CLV according to FTI UNISKA formulas", () => {
    const kpis = computeEcommerceKpis({
      orders: sampleOrders,
      profilesCount: 10,
      sessionVisits: 150,
      retentionPeriods: 3,
    });

    // 3 successful orders totaling 4,525,000 across 2 unique buyers
    expect(kpis.totalTransactions).toBe(3);
    expect(kpis.totalRevenue).toBe(4_525_000);
    expect(kpis.cvr).toBeCloseTo((3 / 150) * 100, 6);
    expect(kpis.aov).toBeCloseTo(4_525_000 / 3, 2);
    expect(kpis.avgPurchaseFrequency).toBeCloseTo(3 / 2, 6);
    expect(kpis.clv).toBeCloseTo((4_525_000 / 3) * 1.5 * 3, 2);
  });

  it("handles zero transactions and zero sessions without NaN", () => {
    const empty = computeEcommerceKpis({
      orders: [],
      profilesCount: 0,
      sessionVisits: 0,
      retentionPeriods: 3,
    });

    expect(empty.cvr).toBe(0);
    expect(empty.aov).toBe(0);
    expect(empty.clv).toBe(0);
  });

  it("aggregates daily trends, top products, and payment methods cleanly", () => {
    const trend = buildDailyTrendData(sampleOrders, 7, new Date("2026-12-03T12:00:00.000Z"));
    expect(trend).toHaveLength(7);
    const totalTrendOrders = trend.reduce((s, d) => s + d.orders, 0);
    expect(totalTrendOrders).toBe(3);

    const top = buildTopSellingProducts(sampleOrders, sampleItems, 5);
    expect(top).toHaveLength(2);
    expect(top[0]?.name).toBe("ANTA KAI 1 Playoffs");
    expect(top[0]?.quantity).toBe(2);
    expect(top[0]?.revenue).toBe(3_475_000);

    const payments = buildPaymentMethodBreakdown(sampleOrders);
    expect(payments).toHaveLength(3);
    expect(payments.map((p) => p.label)).toEqual(
      expect.arrayContaining(["QRIS", "VA Bank", "E-Wallet"]),
    );
  });

  it("exports clean Pandas-ready CSV datasets for transactions and products", () => {
    const txCsv = buildTransactionsCsv(sampleOrders);
    const txLines = txCsv.split("\n");
    expect(txLines[0]).toContain("order_id,order_number");
    expect(txLines[0]).toContain("total");
    // Only 3 successful orders + 1 header row = 4 lines
    expect(txLines).toHaveLength(4);

    const sampleProducts: AnalyticsProductRecord[] = [
      {
        id: "prod-a",
        name: 'ANTA KAI 1, "Playoffs"',
        slug: "anta-kai-1-playoffs",
        price: 2_199_000,
        gender: "men",
        collection: "KAI",
        is_active: true,
        created_at: "2026-11-01T00:00:00.000Z",
        category: { name: "Basketball Shoes", slug: "basketball-shoes" },
        variants: [
          { size: "42", stock: 5 },
          { size: "43", stock: 3 },
        ],
      },
    ];

    const prodCsv = buildProductsCsv(sampleProducts);
    const prodLines = prodCsv.split("\n");
    expect(prodLines[0]).toContain("product_id,name,slug,category");
    expect(prodLines[1]).toContain('"ANTA KAI 1, ""Playoffs"""');
    expect(prodLines[1]).toContain(",8,2,true,");
  });
});
