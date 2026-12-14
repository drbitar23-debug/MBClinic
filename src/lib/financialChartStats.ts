import {
  CurrencyCode,
  extractToothNumbersList,
  InventoryCostEntry,
  InventoryItem,
  InventoryPurchase,
  Invoice,
  LabOrder,
  LabPayment,
  normalizeCurrency,
  SupplyExpense,
  toEnglishDigits,
} from '../types/clinic';
import {extractIsoDatePart, normalizeLabMatchText} from './labSync';

export type ChartViewMode = 'monthly' | 'yearly';
export type ChartCurrencyMode = 'SYP' | 'USD' | 'UNIFIED_SYP';

export interface FinancialChartBucket {
  key: string; // 'YYYY-MM' for monthly or 'YYYY' for yearly
  label: string;
  shortLabel: string;
  revenueSyp: number;
  revenueUsd: number;
  labCostSyp: number;
  labCostUsd: number;
  inventorySpendSyp: number;
  inventorySpendUsd: number;
  netBalanceSyp: number;
  netBalanceUsd: number;
}

export interface ChartPlotPoint {
  key: string;
  label: string;
  shortLabel: string;
  revenue: number;
  labCost: number;
  inventorySpend: number;
  netBalance: number;
}

export interface InventorySnapshotStats {
  totalItems: number;
  totalQuantity: number;
  lowStockCount: number;
  stockValueSyp: number;
  stockValueUsd: number;
  stockValueUnifiedSyp: number | null;
}

export interface BuildChartDataParams {
  invoices: Invoice[];
  labOrders: LabOrder[];
  labPayments?: LabPayment[];
  inventoryPurchases?: InventoryPurchase[];
  supplyExpenses?: SupplyExpense[];
  inventoryCostMap?: Record<string, InventoryCostEntry>;
  invoiceCurrencyMap?: Record<string, CurrencyCode>;
  labCurrencyMap?: Record<string, CurrencyCode>;
  year?: number;
}

const MONTH_LABELS_AR = [
  '01 يناير',
  '02 فبراير',
  '03 مارس',
  '04 أبريل',
  '05 مايو',
  '06 يونيو',
  '07 يوليو',
  '08 أغسطس',
  '09 سبتمبر',
  '10 أكتوبر',
  '11 نوفمبر',
  '12 ديسمبر',
];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function getYearMonth(isoOrDate: string | null | undefined): {
  year: number;
  month: number; // 1..12
} | null {
  const iso = extractIsoDatePart(isoOrDate);
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(iso);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return null;
  }
  return {year, month};
}

function makeEmptyBucket(key: string, label: string, shortLabel: string): FinancialChartBucket {
  return {
    key,
    label,
    shortLabel,
    revenueSyp: 0,
    revenueUsd: 0,
    labCostSyp: 0,
    labCostUsd: 0,
    inventorySpendSyp: 0,
    inventorySpendUsd: 0,
    netBalanceSyp: 0,
    netBalanceUsd: 0,
  };
}

function finalizeBucket(b: FinancialChartBucket): FinancialChartBucket {
  const revenueSyp = round2(b.revenueSyp);
  const revenueUsd = round2(b.revenueUsd);
  const labCostSyp = round2(b.labCostSyp);
  const labCostUsd = round2(b.labCostUsd);
  const inventorySpendSyp = round2(b.inventorySpendSyp);
  const inventorySpendUsd = round2(b.inventorySpendUsd);
  return {
    ...b,
    revenueSyp,
    revenueUsd,
    labCostSyp,
    labCostUsd,
    inventorySpendSyp,
    inventorySpendUsd,
    netBalanceSyp: round2(revenueSyp - labCostSyp - inventorySpendSyp),
    netBalanceUsd: round2(revenueUsd - labCostUsd - inventorySpendUsd),
  };
}

function labOrderMatchedByPayment(
  order: LabOrder,
  labPayments: LabPayment[]
): boolean {
  const orderTeeth = new Set(extractToothNumbersList(order.tooth_numbers));
  const orderWork = normalizeLabMatchText(order.work_type);
  const orderPatientName = normalizeLabMatchText(order.patient?.full_name || '');

  return labPayments.some((pay) => {
    const samePatient =
      (pay.patient_id && pay.patient_id === order.patient_id) ||
      (!pay.patient_id &&
        orderPatientName.length > 0 &&
        normalizeLabMatchText(pay.patient_name) === orderPatientName);
    if (!samePatient) return false;

    const payTeeth = extractToothNumbersList(pay.tooth_numbers);
    if (orderTeeth.size > 0 && payTeeth.some((t) => orderTeeth.has(t))) {
      return true;
    }
    const payWork = normalizeLabMatchText(pay.work_type);
    if (orderWork && payWork) {
      return (
        orderWork === payWork ||
        (orderWork.length >= 3 &&
          payWork.length >= 3 &&
          (orderWork.includes(payWork) || payWork.includes(orderWork)))
      );
    }
    return false;
  });
}

function accumulateIntoBuckets(
  params: BuildChartDataParams,
  getBucketKey: (ym: {year: number; month: number}) => string | null,
  ensureBucket: (key: string) => FinancialChartBucket
): void {
  const {
    invoices,
    labOrders,
    labPayments = [],
    inventoryPurchases = [],
    supplyExpenses = [],
    inventoryCostMap = {},
    invoiceCurrencyMap = {},
    labCurrencyMap = {},
  } = params;

  for (const inv of invoices) {
    const ym = getYearMonth(inv.created_at);
    if (!ym) continue;
    const key = getBucketKey(ym);
    if (!key) continue;
    const bucket = ensureBucket(key);
    const cur = normalizeCurrency(invoiceCurrencyMap[inv.id]);
    const amt = Math.max(0, Number(inv.paid_amount) || 0);
    if (cur === 'USD') bucket.revenueUsd += amt;
    else bucket.revenueSyp += amt;
  }

  for (const pay of labPayments) {
    const ym = getYearMonth(pay.payment_date || pay.created_at);
    if (!ym) continue;
    const key = getBucketKey(ym);
    if (!key) continue;
    const bucket = ensureBucket(key);
    const cur = normalizeCurrency(pay.currency);
    const amt = Math.max(0, Number(pay.amount) || 0);
    if (cur === 'USD') bucket.labCostUsd += amt;
    else bucket.labCostSyp += amt;
  }

  for (const order of labOrders) {
    if (order.status === 'cancelled') continue;
    const cost = Math.max(0, Number(order.cost) || 0);
    if (cost <= 0) continue;
    if (labOrderMatchedByPayment(order, labPayments)) continue;
    const ym = getYearMonth(order.created_at);
    if (!ym) continue;
    const key = getBucketKey(ym);
    if (!key) continue;
    const bucket = ensureBucket(key);
    const cur = normalizeCurrency(order.currency || labCurrencyMap[order.id]);
    if (cur === 'USD') bucket.labCostUsd += cost;
    else bucket.labCostSyp += cost;
  }

  const purchasedItemIds = new Set(
    inventoryPurchases.map((p) => p.inventory_item_id)
  );

  for (const purchase of inventoryPurchases) {
    const ym = getYearMonth(purchase.purchase_date || purchase.created_at);
    if (!ym) continue;
    const key = getBucketKey(ym);
    if (!key) continue;
    const bucket = ensureBucket(key);
    const cur = normalizeCurrency(purchase.currency);
    const amt = Math.max(0, Number(purchase.total_price) || 0);
    if (cur === 'USD') bucket.inventorySpendUsd += amt;
    else bucket.inventorySpendSyp += amt;
  }

  for (const exp of supplyExpenses) {
    const ym = getYearMonth(exp.expense_date);
    if (!ym) continue;
    const key = getBucketKey(ym);
    if (!key) continue;
    const bucket = ensureBucket(key);
    const cur = normalizeCurrency(exp.currency);
    const amt = Math.max(0, Number(exp.amount) || 0);
    if (cur === 'USD') bucket.inventorySpendUsd += amt;
    else bucket.inventorySpendSyp += amt;
  }

  for (const [itemId, entry] of Object.entries(inventoryCostMap)) {
    if (purchasedItemIds.has(itemId)) continue;
    if (!entry || Number(entry.cost) <= 0) continue;
    const ym = getYearMonth(entry.date);
    if (!ym) continue;
    const key = getBucketKey(ym);
    if (!key) continue;
    const bucket = ensureBucket(key);
    const cur = normalizeCurrency(entry.currency);
    const amt = Math.max(0, Number(entry.cost) || 0);
    if (cur === 'USD') bucket.inventorySpendUsd += amt;
    else bucket.inventorySpendSyp += amt;
  }
}

export function collectAvailableChartYears(
  params: Omit<BuildChartDataParams, 'year'>,
  fallbackYear: number = new Date().getFullYear()
): number[] {
  const years = new Set<number>([fallbackYear]);
  const addDate = (d: string | null | undefined) => {
    const ym = getYearMonth(d);
    if (ym) years.add(ym.year);
  };

  params.invoices.forEach((i) => addDate(i.created_at));
  params.labOrders.forEach((o) => addDate(o.created_at));
  (params.labPayments || []).forEach((p) =>
    addDate(p.payment_date || p.created_at)
  );
  (params.inventoryPurchases || []).forEach((p) =>
    addDate(p.purchase_date || p.created_at)
  );
  (params.supplyExpenses || []).forEach((e) => addDate(e.expense_date));
  Object.values(params.inventoryCostMap || {}).forEach((c) => addDate(c?.date));

  return Array.from(years).sort((a, b) => b - a);
}

export function buildMonthlyChartData(
  params: BuildChartDataParams
): FinancialChartBucket[] {
  const targetYear = params.year ?? new Date().getFullYear();
  const buckets = new Map<string, FinancialChartBucket>();

  for (let m = 1; m <= 12; m += 1) {
    const mm = String(m).padStart(2, '0');
    const key = `${targetYear}-${mm}`;
    buckets.set(key, makeEmptyBucket(key, MONTH_LABELS_AR[m - 1], mm));
  }

  accumulateIntoBuckets(
    params,
    (ym) =>
      ym.year === targetYear
        ? `${targetYear}-${String(ym.month).padStart(2, '0')}`
        : null,
    (key) => buckets.get(key)!
  );

  return Array.from(buckets.values()).map(finalizeBucket);
}

export function buildYearlyChartData(
  params: Omit<BuildChartDataParams, 'year'>,
  currentYear: number = new Date().getFullYear()
): FinancialChartBucket[] {
  const buckets = new Map<string, FinancialChartBucket>();
  const ensure = (key: string) => {
    let existing = buckets.get(key);
    if (!existing) {
      existing = makeEmptyBucket(key, toEnglishDigits(key), toEnglishDigits(key));
      buckets.set(key, existing);
    }
    return existing;
  };

  accumulateIntoBuckets(
    params,
    (ym) => String(ym.year),
    ensure
  );

  if (!buckets.has(String(currentYear))) {
    ensure(String(currentYear));
  }

  return Array.from(buckets.values())
    .sort((a, b) => Number(a.key) - Number(b.key))
    .map(finalizeBucket);
}

export function normalizeChartSeriesForCurrency(
  buckets: FinancialChartBucket[],
  currencyMode: ChartCurrencyMode,
  usdToSyp: number | null | undefined
): ChartPlotPoint[] {
  const rate = typeof usdToSyp === 'number' && usdToSyp > 0 ? usdToSyp : null;

  return buckets.map((b) => {
    if (currencyMode === 'USD') {
      return {
        key: b.key,
        label: b.label,
        shortLabel: b.shortLabel,
        revenue: b.revenueUsd,
        labCost: b.labCostUsd,
        inventorySpend: b.inventorySpendUsd,
        netBalance: b.netBalanceUsd,
      };
    }

    if (currencyMode === 'UNIFIED_SYP' && rate !== null) {
      const revenue = Math.round(b.revenueSyp + b.revenueUsd * rate);
      const labCost = Math.round(b.labCostSyp + b.labCostUsd * rate);
      const inventorySpend = Math.round(
        b.inventorySpendSyp + b.inventorySpendUsd * rate
      );
      return {
        key: b.key,
        label: b.label,
        shortLabel: b.shortLabel,
        revenue,
        labCost,
        inventorySpend,
        netBalance: revenue - labCost - inventorySpend,
      };
    }

    return {
      key: b.key,
      label: b.label,
      shortLabel: b.shortLabel,
      revenue: b.revenueSyp,
      labCost: b.labCostSyp,
      inventorySpend: b.inventorySpendSyp,
      netBalance: b.netBalanceSyp,
    };
  });
}

export function computeInventorySnapshotStats(params: {
  inventory: InventoryItem[];
  inventoryCostMap?: Record<string, InventoryCostEntry>;
  usdToSyp?: number | null;
}): InventorySnapshotStats {
  const {inventory, inventoryCostMap = {}, usdToSyp = null} = params;
  let totalQuantity = 0;
  let lowStockCount = 0;
  let stockValueSyp = 0;
  let stockValueUsd = 0;

  for (const item of inventory) {
    const qty = Math.max(0, Number(item.quantity) || 0);
    totalQuantity += qty;
    if (qty <= (Number(item.min_threshold) || 0)) {
      lowStockCount += 1;
    }

    const unitPrice =
      item.last_unit_price !== null &&
      item.last_unit_price !== undefined &&
      Number(item.last_unit_price) > 0
        ? Number(item.last_unit_price)
        : 0;

    if (unitPrice > 0) {
      const val = qty * unitPrice;
      if (normalizeCurrency(item.currency) === 'USD') {
        stockValueUsd += val;
      } else {
        stockValueSyp += val;
      }
    } else {
      const fallbackCost = inventoryCostMap[item.id];
      if (fallbackCost && Number(fallbackCost.cost) > 0) {
        if (normalizeCurrency(fallbackCost.currency) === 'USD') {
          stockValueUsd += Number(fallbackCost.cost);
        } else {
          stockValueSyp += Number(fallbackCost.cost);
        }
      }
    }
  }

  stockValueSyp = round2(stockValueSyp);
  stockValueUsd = round2(stockValueUsd);

  const stockValueUnifiedSyp =
    typeof usdToSyp === 'number' && usdToSyp > 0
      ? Math.round(stockValueSyp + stockValueUsd * usdToSyp)
      : null;

  return {
    totalItems: inventory.length,
    totalQuantity,
    lowStockCount,
    stockValueSyp,
    stockValueUsd,
    stockValueUnifiedSyp,
  };
}

export function formatCompactAxisTick(value: number): string {
  const abs = Math.abs(value);
  if (abs === 0) return '0';
  if (abs >= 1_000_000) {
    const m = value / 1_000_000;
    return `${toEnglishDigits(
      Number.isInteger(m) ? String(m) : m.toFixed(1).replace(/\.0$/, '')
    )}M`;
  }
  if (abs >= 10_000) {
    const k = Math.round(value / 1_000);
    return `${toEnglishDigits(k.toLocaleString('en-US'))}K`;
  }
  return toEnglishDigits(Math.round(value).toLocaleString('en-US'));
}
