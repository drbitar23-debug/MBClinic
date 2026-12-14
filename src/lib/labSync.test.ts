import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLabPaymentsSummary,
  findLinkedLabRecords,
  removeToothFromList,
  replaceToothInList,
} from './labSync';
import type {LabOrder, LabPayment, TreatmentPricing} from '../types/clinic';

const samplePricing: TreatmentPricing[] = [
  {
    id: 'pr-1',
    clinic_id: 'c-1',
    name: 'تاج زيركون',
    category: 'lab_work',
    patient_price: 200,
    lab_cost: 65,
    currency: 'USD',
    created_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'pr-2',
    clinic_id: 'c-1',
    name: 'جهاز متحرك جزئي',
    category: 'lab_work',
    patient_price: 600000,
    lab_cost: 250000,
    currency: 'ل.س',
    created_at: '2026-01-01T00:00:00Z',
  },
];

const sampleOrders: LabOrder[] = [
  {
    id: 'ord-1',
    clinic_id: 'c-1',
    patient_id: 'pat-1',
    lab_name: 'مخبر النور',
    work_type: 'تاج زيركون',
    tooth_numbers: '16, 17',
    shade: 'A2',
    due_date: '2026-12-20',
    cost: 130, // 2 teeth * 65 USD raw cost
    currency: 'USD',
    status: 'in_progress',
    notes: null,
    created_at: '2026-12-05T10:00:00Z',
    patient: {
      id: 'pat-1',
      clinic_id: 'c-1',
      full_name: 'أحمد العلي',
      phone: null,
      gender: 'male',
      birth_date: null,
      medical_history: null,
      notes: null,
      created_at: '2026-01-01T00:00:00Z',
    },
  },
  {
    id: 'ord-2',
    clinic_id: 'c-1',
    patient_id: 'pat-2',
    lab_name: 'مخبر الشام',
    work_type: 'جهاز متحرك جزئي',
    tooth_numbers: '31',
    shade: null,
    due_date: null,
    cost: 250000,
    currency: 'ل.س',
    status: 'ready',
    notes: null,
    created_at: '2026-12-08T10:00:00Z',
    patient: {
      id: 'pat-2',
      clinic_id: 'c-1',
      full_name: 'سارة محمد',
      phone: null,
      gender: 'female',
      birth_date: null,
      medical_history: null,
      notes: null,
      created_at: '2026-01-01T00:00:00Z',
    },
  },
  {
    id: 'ord-cancelled',
    clinic_id: 'c-1',
    patient_id: 'pat-2',
    lab_name: 'مخبر الشام',
    work_type: 'تاج زيركون',
    tooth_numbers: '11',
    shade: null,
    due_date: null,
    cost: 999,
    currency: 'USD',
    status: 'cancelled',
    notes: null,
    created_at: '2026-12-09T10:00:00Z',
  },
];

const samplePayments: LabPayment[] = [
  {
    id: 'lp-1',
    clinic_id: 'c-1',
    payment_date: '2026-12-06',
    patient_id: 'pat-1',
    patient_name: 'أحمد العلي',
    tooth_numbers: '16, 17',
    work_type: 'تاج زيركون',
    pricing_id: 'pr-1',
    unit_lab_cost: 65,
    quantity: 2,
    amount: 80, // partial payment of 80 USD out of 130 USD raw
    currency: 'USD',
    lab_name: 'مخبر النور',
    created_at: '2026-12-06T12:00:00Z',
  },
  {
    id: 'lp-2',
    clinic_id: 'c-1',
    payment_date: '2026-12-10',
    patient_id: 'pat-2',
    patient_name: 'سارة محمد',
    tooth_numbers: '31',
    work_type: 'جهاز متحرك جزئي',
    pricing_id: 'pr-2',
    unit_lab_cost: 250000,
    quantity: 1,
    amount: 250000, // full payment in SYP
    currency: 'ل.س',
    lab_name: 'مخبر الشام',
    created_at: '2026-12-10T12:00:00Z',
  },
];

test('computeLabPaymentsSummary calculates raw lab cost (without profit), paid total, and remaining lab balance accurately', () => {
  const summary = computeLabPaymentsSummary({
    labOrders: sampleOrders,
    labPayments: samplePayments,
    pricingList: samplePricing,
    usdToSyp: 15000,
    labCurrencyMap: {},
  });

  // Cancelled order (999 USD) excluded
  assert.equal(summary.rawCostUsd, 130);
  assert.equal(summary.rawCostSyp, 250000);
  assert.equal(summary.rawCostEqSyp, 250000 + 130 * 15000);

  assert.equal(summary.paidUsd, 80);
  assert.equal(summary.paidSyp, 250000);

  assert.equal(summary.remainingUsd, 50);
  assert.equal(summary.remainingSyp, 0);
  assert.equal(summary.remainingEqSyp, 50 * 15000);
});

test('computeLabPaymentsSummary includes unmatched direct lab payment raw cost without under-reporting', () => {
  const directOnlyPayment: LabPayment = {
    id: 'lp-direct',
    clinic_id: 'c-1',
    payment_date: '2026-12-11',
    patient_id: 'pat-3',
    patient_name: 'رامي حسن',
    tooth_numbers: '24',
    work_type: 'تاج زيركون',
    pricing_id: 'pr-1',
    unit_lab_cost: 65,
    quantity: 1,
    amount: 40, // paid 40 of 65 raw
    currency: 'USD',
    lab_name: 'مخبر النور',
    created_at: '2026-12-11T09:00:00Z',
  };

  const summary = computeLabPaymentsSummary({
    labOrders: [],
    labPayments: [directOnlyPayment],
    pricingList: samplePricing,
    usdToSyp: null,
    labCurrencyMap: {},
  });

  assert.equal(summary.rawCostUsd, 65);
  assert.equal(summary.paidUsd, 40);
  assert.equal(summary.remainingUsd, 25);
});

test('findLinkedLabRecords matches by tooth number or treatment name and excludes cancelled orders', () => {
  const matchByTooth = findLinkedLabRecords({
    patientId: 'pat-1',
    patientName: 'أحمد العلي',
    toothNumber: 16,
    treatmentNames: ['حشوة ضوئية'],
    labOrders: sampleOrders,
    labPayments: samplePayments,
  });

  assert.equal(matchByTooth.hasMatches, true);
  assert.equal(matchByTooth.linkedOrders.length, 1);
  assert.equal(matchByTooth.linkedPayments.length, 1);

  const matchByDescriptionTooth = findLinkedLabRecords({
    patientId: 'pat-2',
    patientName: 'سارة محمد',
    treatmentNames: ['تاج زيركون - سن 11'], // only cancelled order on tooth 11
    labOrders: sampleOrders,
    labPayments: samplePayments,
  });
  assert.equal(matchByDescriptionTooth.hasMatches, false);

  const matchByWorkName = findLinkedLabRecords({
    patientId: 'pat-2',
    patientName: 'سارة محمد',
    treatmentNames: ['جهاز متحرك جزئي - تعديل'],
    labOrders: sampleOrders,
    labPayments: samplePayments,
  });
  assert.equal(matchByWorkName.hasMatches, true);
  assert.equal(matchByWorkName.linkedOrders[0].id, 'ord-2');
  assert.equal(matchByWorkName.linkedPayments[0].id, 'lp-2');
});

test('removeToothFromList and replaceToothInList preserve clean Western tooth lists', () => {
  const trimmed = removeToothFromList('16, 17', 16);
  assert.equal(trimmed.remainingTeethText, '17');
  assert.equal(trimmed.remainingCount, 1);

  const empty = removeToothFromList('31', 31);
  assert.equal(empty.remainingTeethText, null);
  assert.equal(empty.remainingCount, 0);

  const replaced = replaceToothInList('16, 17', 16, 26);
  assert.equal(replaced, '26, 17');
});
