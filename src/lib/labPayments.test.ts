import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateRawLabPaymentAmount,
  countTeethForLabPricing,
  extractToothNumbersList,
  findMatchingRawLabPricing,
  Profile,
  resolveMemberPermissions,
  TreatmentPricing,
} from '../types/clinic';

const samplePricing: TreatmentPricing[] = [
  {
    id: 'pr-1',
    clinic_id: 'c-1',
    name: 'تاج زيركون',
    category: 'lab_work',
    lab_cost: 25,
    patient_price: 80,
    currency: 'USD',
  },
  {
    id: 'pr-2',
    clinic_id: 'c-1',
    name: 'جسر بورسلين',
    category: 'lab_work',
    lab_cost: 150000,
    patient_price: 450000,
    currency: 'ل.س',
  },
];

test('countTeethForLabPricing extracts unique English-digit tooth tokens accurately', () => {
  assert.deepEqual(extractToothNumbersList('١١, ١٢, 11'), ['11', '12']);
  assert.equal(countTeethForLabPricing('11, 12, 21'), 3);
  assert.equal(countTeethForLabPricing(''), 1);
  assert.equal(countTeethForLabPricing(null), 1);
});

test('calculateRawLabPaymentAmount uses raw lab_cost only (no profit margin) multiplied by tooth count', () => {
  const matched = findMatchingRawLabPricing('تاج زيركون', samplePricing);
  assert.ok(matched);
  assert.equal(matched?.id, 'pr-1');

  const singleTooth = calculateRawLabPaymentAmount({
    pricing: matched,
    toothNumbers: '11',
  });
  assert.deepEqual(singleTooth, {
    unitLabCost: 25,
    quantity: 1,
    totalAmount: 25,
    currency: 'USD',
  });

  const threeTeeth = calculateRawLabPaymentAmount({
    pricing: matched,
    toothNumbers: '١١, ١٢, ٢١',
  });
  assert.deepEqual(threeTeeth, {
    unitLabCost: 25,
    quantity: 3,
    totalAmount: 75,
    currency: 'USD',
  });
});

test('Staff without lab_cost visibility never fall back to patient_price and permissions default safely', () => {
  const staffPublicPricing: TreatmentPricing[] = [
    {
      id: 'pr-1',
      clinic_id: 'c-1',
      name: 'تاج زيركون',
      category: 'lab_work',
      patient_price: 80,
      currency: 'USD',
    },
  ];
  const staffMatch = findMatchingRawLabPricing(
    'تاج زيركون',
    staffPublicPricing
  );
  assert.equal(staffMatch, null);

  const calc = calculateRawLabPaymentAmount({
    pricing: staffPublicPricing[0],
    toothNumbers: '11, 12',
  });
  assert.equal(calc, null);

  const ownerProfile: Profile = {
    id: 'u-1',
    clinic_id: 'c-1',
    full_name: 'د. محمد',
    role: 'owner',
    created_at: '2026-01-01T00:00:00Z',
  };
  const staffProfile: Profile = {
    id: 'u-2',
    clinic_id: 'c-1',
    full_name: 'سارة',
    role: 'staff',
    created_at: '2026-01-01T00:00:00Z',
  };

  assert.equal(resolveMemberPermissions(ownerProfile).can_view_lab_payments, true);
  assert.equal(resolveMemberPermissions(staffProfile).can_view_lab_payments, false);
  assert.equal(
    resolveMemberPermissions(staffProfile, {can_view_lab_payments: true})
      .can_view_lab_payments,
    true
  );
});
