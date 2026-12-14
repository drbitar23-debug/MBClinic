import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMonthlyChartData,
  buildYearlyChartData,
  collectAvailableChartYears,
  computeInventorySnapshotStats,
  normalizeChartSeriesForCurrency,
} from './financialChartStats';
import type {
  InventoryItem,
  InventoryPurchase,
  Invoice,
  LabOrder,
  LabPayment,
} from '../types/clinic';

const invoices: Invoice[] = [
  {
    id: 'inv-1',
    clinic_id: 'c-1',
    patient_id: 'p-1',
    description: 'تاج زيركون - سن 16',
    total_amount: 1500000,
    paid_amount: 1000000,
    status: 'partial',
    created_at: '2026-03-10T10:00:00Z',
  },
  {
    id: 'inv-2',
    clinic_id: 'c-1',
    patient_id: 'p-2',
    description: 'زراعة - سن 36',
    total_amount: 400,
    paid_amount: 300,
    status: 'partial',
    created_at: '2026-03-18T10:00:00Z',
  },
  {
    id: 'inv-3',
    clinic_id: 'c-1',
    patient_id: 'p-1',
    description: 'حشوة',
    total_amount: 500000,
    paid_amount: 500000,
    status: 'paid',
    created_at: '2025-11-05T10:00:00Z',
  },
];

const labOrders: LabOrder[] = [
  {
    id: 'ord-1',
    clinic_id: 'c-1',
    patient_id: 'p-1',
    lab_name: 'مخبر النور',
    work_type: 'تاج زيركون',
    tooth_numbers: '16',
    shade: 'A2',
    due_date: null,
    cost: 400000, // already matched by labPayment below -> must NOT double count
    currency: 'ل.س',
    status: 'delivered',
    notes: null,
    created_at: '2026-03-12T10:00:00Z',
  },
  {
    id: 'ord-legacy',
    clinic_id: 'c-1',
    patient_id: 'p-2',
    lab_name: 'مخبر الشام',
    work_type: 'دعامة زراعة',
    tooth_numbers: '36',
    shade: null,
    due_date: null,
    cost: 50,
    currency: 'USD',
    status: 'delivered',
    notes: null,
    created_at: '2026-03-20T10:00:00Z',
  },
];

const labPayments: LabPayment[] = [
  {
    id: 'lp-1',
    clinic_id: 'c-1',
    payment_date: '2026-03-15',
    patient_id: 'p-1',
    patient_name: 'أحمد',
    tooth_numbers: '16',
    work_type: 'تاج زيركون',
    amount: 400000,
    currency: 'ل.س',
    created_at: '2026-03-15T10:00:00Z',
  },
];

const purchases: InventoryPurchase[] = [
  {
    id: 'pur-1',
    clinic_id: 'c-1',
    inventory_item_id: 'item-1',
    item_name: 'كمبوزيت',
    quantity_added: 5,
    total_price: 250000,
    unit_price: 50000,
    currency: 'ل.س',
    purchase_date: '2026-03-04',
    created_by: 'u-1',
    ack_status: 'confirmed',
    acknowledged_by: 'u-1',
    acknowledged_at: '2026-03-04T09:00:00Z',
    created_at: '2026-03-04T09:00:00Z',
  },
  {
    id: 'pur-2',
    clinic_id: 'c-1',
    inventory_item_id: 'item-2',
    item_name: 'قفازات',
    quantity_added: 10,
    total_price: 80,
    unit_price: 8,
    currency: 'USD',
    purchase_date: '2025-11-12',
    created_by: 'u-1',
    ack_status: 'confirmed',
    acknowledged_by: 'u-1',
    acknowledged_at: '2025-11-12T09:00:00Z',
    created_at: '2025-11-12T09:00:00Z',
  },
];

const inventory: InventoryItem[] = [
  {
    id: 'item-1',
    clinic_id: 'c-1',
    item_name: 'كمبوزيت',
    category: 'حشوات',
    quantity: 10,
    unit: 'سرنجة',
    min_threshold: 3,
    currency: 'ل.س',
    last_unit_price: 50000,
    expiry_date: null,
    updated_at: '2026-03-04T09:00:00Z',
  },
  {
    id: 'item-2',
    clinic_id: 'c-1',
    item_name: 'قفازات',
    category: 'وقاية',
    quantity: 2,
    unit: 'علبة',
    min_threshold: 5,
    currency: 'USD',
    last_unit_price: 8,
    expiry_date: null,
    updated_at: '2025-11-12T09:00:00Z',
  },
];

test('buildMonthlyChartData returns 12 months without double-counting labOrders covered by labPayments', () => {
  const monthly = buildMonthlyChartData({
    invoices,
    labOrders,
    labPayments,
    inventoryPurchases: purchases,
    invoiceCurrencyMap: {'inv-1': 'ل.س', 'inv-2': 'USD', 'inv-3': 'ل.س'},
    year: 2026,
  });

  assert.equal(monthly.length, 12);
  const march = monthly[2];
  assert.equal(march.key, '2026-03');
  assert.equal(march.revenueSyp, 1000000);
  assert.equal(march.revenueUsd, 300);
  assert.equal(march.labCostSyp, 400000); // NOT 800,000
  assert.equal(march.labCostUsd, 50); // legacy unmatched order included
  assert.equal(march.inventorySpendSyp, 250000);
  assert.equal(march.netBalanceSyp, 1000000 - 400000 - 250000);
  assert.equal(march.netBalanceUsd, 300 - 50);
});

test('buildYearlyChartData, collectAvailableChartYears, and normalizeChartSeriesForCurrency work across years and currencies', () => {
  const years = collectAvailableChartYears(
    {invoices, labOrders, labPayments, inventoryPurchases: purchases},
    2026
  );
  assert.deepEqual(years, [2026, 2025]);

  const yearly = buildYearlyChartData(
    {
      invoices,
      labOrders,
      labPayments,
      inventoryPurchases: purchases,
      invoiceCurrencyMap: {'inv-1': 'ل.س', 'inv-2': 'USD', 'inv-3': 'ل.س'},
    },
    2026
  );

  assert.equal(yearly.length, 2);
  assert.equal(yearly[0].key, '2025');
  assert.equal(yearly[0].revenueSyp, 500000);
  assert.equal(yearly[0].inventorySpendUsd, 80);
  assert.equal(yearly[1].key, '2026');

  const unified = normalizeChartSeriesForCurrency(yearly, 'UNIFIED_SYP', 15000);
  assert.equal(unified[1].revenue, 1000000 + 300 * 15000);
  assert.equal(unified[1].labCost, 400000 + 50 * 15000);
});

test('computeInventorySnapshotStats computes stock valuation and low stock count cleanly', () => {
  const stats = computeInventorySnapshotStats({
    inventory,
    usdToSyp: 15000,
  });

  assert.equal(stats.totalItems, 2);
  assert.equal(stats.totalQuantity, 12);
  assert.equal(stats.lowStockCount, 1);
  assert.equal(stats.stockValueSyp, 500000);
  assert.equal(stats.stockValueUsd, 16);
  assert.equal(stats.stockValueUnifiedSyp, 500000 + 16 * 15000);
});
