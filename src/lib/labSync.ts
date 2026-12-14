import {
  calculateRawLabPaymentAmount,
  CurrencyCode,
  extractToothNumbersList,
  findMatchingRawLabPricing,
  getCurrencyMap,
  LabOrder,
  LabPayment,
  normalizeCurrency,
  toEnglishDigits,
  TreatmentPricing,
} from '../types/clinic';

const LAB_CURRENCY_KEY = 'mb_lab_currencies';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function extractIsoDatePart(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '';
  const trimmed = isoOrDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return trimmed.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function normalizeLabMatchText(raw: string | null | undefined): string {
  if (!raw) return '';
  return toEnglishDigits(raw)
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/(?:سن|السن|أسنان|اسنان)\s*\d{1,2}/gi, ' ')
    .replace(/\b[1-8][1-8]\b/g, ' ')
    .replace(/[-_—·.,،/\\()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function worksOverlap(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = normalizeLabMatchText(a);
  const nb = normalizeLabMatchText(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 3 && nb.length >= 3) {
    return na.includes(nb) || nb.includes(na);
  }
  return false;
}

function teethOverlap(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  const ta = extractToothNumbersList(a);
  const tb = extractToothNumbersList(b);
  if (ta.length === 0 || tb.length === 0) return false;
  const setA = new Set(ta);
  return tb.some((t) => setA.has(t));
}

export interface ComputeLabSummaryParams {
  labOrders: LabOrder[];
  labPayments: LabPayment[];
  pricingList: TreatmentPricing[];
  usdToSyp?: number | null;
  fromDate?: string;
  toDate?: string;
  searchQuery?: string;
  labCurrencyMap?: Record<string, CurrencyCode>;
}

export interface LabSummaryTotals {
  rawCostSyp: number;
  rawCostUsd: number;
  rawCostEqSyp: number | null;
  paidSyp: number;
  paidUsd: number;
  paidEqSyp: number | null;
  remainingSyp: number;
  remainingUsd: number;
  remainingEqSyp: number | null;
  ordersCount: number;
  paymentsCount: number;
}

export function resolveOrderRawLabCost(
  order: LabOrder,
  pricingList: TreatmentPricing[],
  labCurrencyMap: Record<string, CurrencyCode> = {}
): {amount: number; currency: 'ل.س' | 'USD'} {
  const orderCur = normalizeCurrency(order.currency || labCurrencyMap[order.id]);
  if (order.cost !== null && order.cost !== undefined && Number(order.cost) > 0) {
    return {
      amount: round2(Number(order.cost)),
      currency: orderCur,
    };
  }
  const pricing = findMatchingRawLabPricing(
    order.work_type,
    pricingList,
    order.pricing_id,
    orderCur
  );
  if (pricing) {
    const calc = calculateRawLabPaymentAmount({
      pricing,
      toothNumbers: order.tooth_numbers,
    });
    if (calc && calc.totalAmount > 0) {
      return {
        amount: round2(calc.totalAmount),
        currency: calc.currency,
      };
    }
  }
  return {amount: 0, currency: orderCur};
}

export function resolvePaymentRawLabCost(
  payment: LabPayment,
  pricingList: TreatmentPricing[]
): {amount: number; currency: 'ل.س' | 'USD'} {
  const payCur = normalizeCurrency(payment.currency);
  if (
    payment.unit_lab_cost !== null &&
    payment.unit_lab_cost !== undefined &&
    Number(payment.unit_lab_cost) > 0
  ) {
    const qty =
      payment.quantity && payment.quantity > 0
        ? payment.quantity
        : Math.max(1, extractToothNumbersList(payment.tooth_numbers).length);
    return {
      amount: round2(Number(payment.unit_lab_cost) * qty),
      currency: payCur,
    };
  }
  const pricing = findMatchingRawLabPricing(
    payment.work_type,
    pricingList,
    payment.pricing_id,
    payCur
  );
  if (pricing) {
    const calc = calculateRawLabPaymentAmount({
      pricing,
      toothNumbers: payment.tooth_numbers,
    });
    if (calc && calc.totalAmount > 0) {
      return {
        amount: round2(calc.totalAmount),
        currency: calc.currency,
      };
    }
  }
  return {
    amount: round2(Math.max(0, Number(payment.amount) || 0)),
    currency: payCur,
  };
}

function matchesSearchFilter(
  fields: Array<string | null | undefined>,
  query: string
): boolean {
  const q = toEnglishDigits(query).trim().toLowerCase();
  if (!q) return true;
  return fields.some((f) =>
    toEnglishDigits(f || '')
      .toLowerCase()
      .includes(q)
  );
}

export function computeLabPaymentsSummary(
  params: ComputeLabSummaryParams
): LabSummaryTotals {
  const {
    labOrders,
    labPayments,
    pricingList,
    usdToSyp = null,
    fromDate = '',
    toDate = '',
    searchQuery = '',
    labCurrencyMap = typeof window !== 'undefined'
      ? getCurrencyMap(LAB_CURRENCY_KEY)
      : {},
  } = params;

  const activeOrders = labOrders.filter((order) => {
    if (order.status === 'cancelled') return false;
    const d = extractIsoDatePart(order.created_at);
    if (fromDate && d && d < fromDate) return false;
    if (toDate && d && d > toDate) return false;
    return matchesSearchFilter(
      [
        order.patient?.full_name || '',
        order.work_type,
        order.tooth_numbers,
        order.lab_name,
      ],
      searchQuery
    );
  });

  const filteredPayments = labPayments.filter((item) => {
    const d = item.payment_date || extractIsoDatePart(item.created_at);
    if (fromDate && d && d < fromDate) return false;
    if (toDate && d && d > toDate) return false;
    return matchesSearchFilter(
      [item.patient_name, item.work_type, item.tooth_numbers, item.lab_name],
      searchQuery
    );
  });

  let rawCostSyp = 0;
  let rawCostUsd = 0;

  for (const order of activeOrders) {
    const resolved = resolveOrderRawLabCost(order, pricingList, labCurrencyMap);
    if (resolved.amount <= 0) continue;
    if (resolved.currency === 'USD') {
      rawCostUsd += resolved.amount;
    } else {
      rawCostSyp += resolved.amount;
    }
  }

  let paidSyp = 0;
  let paidUsd = 0;

  for (const pay of filteredPayments) {
    const amt = Math.max(0, Number(pay.amount) || 0);
    if (normalizeCurrency(pay.currency) === 'USD') {
      paidUsd += amt;
    } else {
      paidSyp += amt;
    }

    // Reconcile direct lab payment entries that do not have a corresponding LabOrder
    const hasMatchingOrder = activeOrders.some((order) => {
      const samePatient =
        (pay.patient_id && order.patient_id === pay.patient_id) ||
        (!pay.patient_id &&
          order.patient?.full_name &&
          normalizeLabMatchText(order.patient.full_name) ===
            normalizeLabMatchText(pay.patient_name));
      if (!samePatient) return false;
      const orderRaw = resolveOrderRawLabCost(order, pricingList, labCurrencyMap);
      if (orderRaw.amount <= 0) return false;
      return (
        teethOverlap(order.tooth_numbers, pay.tooth_numbers) ||
        worksOverlap(order.work_type, pay.work_type)
      );
    });

    if (!hasMatchingOrder) {
      const directRaw = resolvePaymentRawLabCost(pay, pricingList);
      if (directRaw.currency === 'USD') {
        rawCostUsd += directRaw.amount;
      } else {
        rawCostSyp += directRaw.amount;
      }
    }
  }

  rawCostSyp = round2(rawCostSyp);
  rawCostUsd = round2(rawCostUsd);
  paidSyp = round2(paidSyp);
  paidUsd = round2(paidUsd);

  const remainingSyp = Math.max(0, round2(rawCostSyp - paidSyp));
  const remainingUsd = Math.max(0, round2(rawCostUsd - paidUsd));

  const hasRate = typeof usdToSyp === 'number' && usdToSyp > 0;
  const toEq = (syp: number, usd: number) =>
    hasRate ? Math.round(syp + usd * (usdToSyp as number)) : null;

  return {
    rawCostSyp,
    rawCostUsd,
    rawCostEqSyp: toEq(rawCostSyp, rawCostUsd),
    paidSyp,
    paidUsd,
    paidEqSyp: toEq(paidSyp, paidUsd),
    remainingSyp,
    remainingUsd,
    remainingEqSyp: toEq(remainingSyp, remainingUsd),
    ordersCount: activeOrders.length,
    paymentsCount: filteredPayments.length,
  };
}

export interface LinkedLabMatchResult {
  linkedOrders: LabOrder[];
  linkedPayments: LabPayment[];
  hasMatches: boolean;
}

export interface FindLinkedLabParams {
  patientId: string;
  patientName?: string;
  toothNumber?: number | null;
  treatmentNames?: Array<string | null | undefined>;
  labOrders: LabOrder[];
  labPayments: LabPayment[];
}

export function findLinkedLabRecords(
  params: FindLinkedLabParams
): LinkedLabMatchResult {
  const {
    patientId,
    patientName = '',
    toothNumber = null,
    treatmentNames = [],
    labOrders,
    labPayments,
  } = params;

  const targetTeeth = new Set<string>();
  if (toothNumber !== null && toothNumber !== undefined && Number.isFinite(toothNumber)) {
    targetTeeth.add(String(toothNumber));
  }
  const cleanTreatmentCandidates: string[] = [];
  for (const rawName of treatmentNames) {
    if (!rawName) continue;
    cleanTreatmentCandidates.push(rawName);
    for (const t of extractToothNumbersList(rawName)) {
      targetTeeth.add(t);
    }
  }

  const normPatientName = normalizeLabMatchText(patientName);

  const recordMatches = (
    recordTeethStr: string | null | undefined,
    workType: string | null | undefined
  ): boolean => {
    const recTeeth = extractToothNumbersList(recordTeethStr);
    if (targetTeeth.size > 0 && recTeeth.some((t) => targetTeeth.has(t))) {
      return true;
    }
    if (workType) {
      for (const candidate of cleanTreatmentCandidates) {
        if (worksOverlap(workType, candidate)) {
          return true;
        }
      }
    }
    return false;
  };

  const linkedOrders = labOrders.filter((order) => {
    if (order.status === 'cancelled') return false;
    if (order.patient_id !== patientId) return false;
    return recordMatches(order.tooth_numbers, order.work_type);
  });

  const linkedPayments = labPayments.filter((pay) => {
    const samePatient =
      pay.patient_id === patientId ||
      (!pay.patient_id &&
        normPatientName.length > 0 &&
        normalizeLabMatchText(pay.patient_name) === normPatientName);
    if (!samePatient) return false;
    return recordMatches(pay.tooth_numbers, pay.work_type);
  });

  return {
    linkedOrders,
    linkedPayments,
    hasMatches: linkedOrders.length > 0 || linkedPayments.length > 0,
  };
}

export function removeToothFromList(
  toothNumbers: string | null | undefined,
  toothToRemove: number | string
): {remainingTeethText: string | null; remainingCount: number} {
  const tokens = extractToothNumbersList(toothNumbers);
  const target = toEnglishDigits(String(toothToRemove)).trim();
  const remaining = tokens.filter((t) => t !== target);
  return {
    remainingTeethText: remaining.length > 0 ? remaining.join(', ') : null,
    remainingCount: remaining.length,
  };
}

export function replaceToothInList(
  toothNumbers: string | null | undefined,
  oldTooth: number | string | null | undefined,
  newTooth: number | string | null | undefined
): string | null {
  const tokens = extractToothNumbersList(toothNumbers);
  const oldStr = oldTooth !== null && oldTooth !== undefined ? toEnglishDigits(String(oldTooth)).trim() : '';
  const newStr = newTooth !== null && newTooth !== undefined ? toEnglishDigits(String(newTooth)).trim() : '';
  if (!newStr) {
    return tokens.length > 0 ? tokens.join(', ') : null;
  }
  if (tokens.length === 0) return newStr;
  const replaced = oldStr
    ? tokens.map((t) => (t === oldStr ? newStr : t))
    : tokens.includes(newStr)
    ? tokens
    : [...tokens, newStr];
  const unique = Array.from(new Set(replaced));
  return unique.join(', ');
}
