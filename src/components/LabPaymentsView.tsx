import React, {useMemo, useState} from 'react';
import {
  ArrowLeftRight,
  Calendar,
  Check,
  Coins,
  FlaskConical,
  Lock,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  calculateRawLabPaymentAmount,
  countTeethForLabPricing,
  DentalChartEntry,
  extractToothNumbersList,
  findMatchingRawLabPricing,
  formatCurrency,
  formatDateAr,
  formatEditableNumberInput,
  formatNumberEn,
  getLocalTodayDateString,
  LabOrder,
  LabPayment,
  normalizeCurrency,
  parseSafeNumber,
  parseStrictNumber,
  Patient,
  TOOTH_CONDITIONS,
  ToothCondition,
  toEnglishDigits,
  TreatmentPricing,
} from '../types/clinic';
import {
  CurrencyConversionResult,
  CurrencyConverterModal,
} from './CurrencyConverterModal';
import {computeLabPaymentsSummary} from '../lib/labSync';
import {Modal} from './Modal';
import {EmptyState, TableSkeleton} from './StateViews';

type DatePreset = 'all' | 'today' | 'this_month' | 'last_month' | 'custom';

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(d.getDate()).padStart(2, '0')}`;
}

function getPresetRange(preset: DatePreset): {from: string; to: string} {
  const now = new Date();
  if (preset === 'today') {
    const t = toIsoDate(now);
    return {from: t, to: t};
  }
  if (preset === 'this_month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return {from: toIsoDate(start), to: toIsoDate(end)};
  }
  if (preset === 'last_month') {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0);
    return {from: toIsoDate(start), to: toIsoDate(end)};
  }
  if (preset === 'custom') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return {from: toIsoDate(start), to: toIsoDate(now)};
  }
  return {from: '', to: ''};
}

interface LabPaymentsViewProps {
  labPayments: LabPayment[];
  patients: Patient[];
  dentalChartEntries: DentalChartEntry[];
  labOrders: LabOrder[];
  pricingList: TreatmentPricing[];
  isOwner: boolean;
  canViewPatients?: boolean;
  canManagePayments?: boolean;
  usdToSyp?: number | null;
  loading: boolean;
  onSaveLabPayment: (
    data: Omit<LabPayment, 'id' | 'clinic_id' | 'created_at'>,
    editingId?: string
  ) => Promise<LabPayment>;
  onDeleteLabPayment: (id: string) => Promise<void>;
  onOpenPatientProfile?: (patientId: string) => void;
}

export const LabPaymentsView: React.FC<LabPaymentsViewProps> = ({
  labPayments,
  patients,
  dentalChartEntries,
  labOrders,
  pricingList,
  isOwner,
  canViewPatients = true,
  canManagePayments = true,
  usdToSyp = null,
  loading,
  onSaveLabPayment,
  onDeleteLabPayment,
  onOpenPatientProfile,
}) => {
  const [search, setSearch] = useState('');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LabPayment | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Form fields
  const [paymentDate, setPaymentDate] = useState(getLocalTodayDateString());
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(
    null
  );
  const [patientNameInput, setPatientNameInput] = useState('');
  const [patientSuggestOpen, setPatientSuggestOpen] = useState(false);
  const [toothNumbersInput, setToothNumbersInput] = useState('');
  const [workTypeInput, setWorkTypeInput] = useState('');
  const [workSuggestOpen, setWorkSuggestOpen] = useState(false);
  const [selectedPricingId, setSelectedPricingId] = useState<string | null>(
    null
  );
  const [amountInput, setAmountInput] = useState('');
  const [amountManuallyEdited, setAmountManuallyEdited] = useState(false);
  const [currency, setCurrency] = useState<'ل.س' | 'USD'>('ل.س');
  const [labNameInput, setLabNameInput] = useState('');
  const [notesInput, setNotesInput] = useState('');

  // Currency converter state
  const [converterOpen, setConverterOpen] = useState(false);
  const [converterAmount, setConverterAmount] = useState(0);
  const [converterFrom, setConverterFrom] = useState<'ل.س' | 'USD'>('USD');
  const [converterContext, setConverterContext] = useState('دفعة مخبر');
  const [converterTarget, setConverterTarget] = useState<'form' | 'preview'>(
    'preview'
  );

  // Strict privacy: summary totals & raw lab_cost pricing belong exclusively to the owner
  const canSeeFinancialTotals = isOwner;
  const canSeeAmounts = isOwner || canManagePayments;

  const patientById = useMemo(
    () => new Map(patients.map((p) => [p.id, p])),
    [patients]
  );

  // Filter patient autocomplete suggestions
  const matchingPatients = useMemo(() => {
    const q = toEnglishDigits(patientNameInput).trim().toLowerCase();
    const list = q
      ? patients.filter(
          (p) =>
            p.full_name.toLowerCase().includes(q) ||
            toEnglishDigits(p.phone || '').includes(q)
        )
      : patients;
    return list.slice(0, 8);
  }, [patients, patientNameInput]);

  // Resolve effective matched patient (explicit selection or exact name match)
  const resolvedPatient = useMemo(() => {
    if (selectedPatientId) {
      const p = patientById.get(selectedPatientId);
      if (p) return p;
    }
    const clean = patientNameInput.trim().toLowerCase();
    if (!clean) return null;
    return (
      patients.find((p) => p.full_name.trim().toLowerCase() === clean) || null
    );
  }, [selectedPatientId, patientById, patientNameInput, patients]);

  // Smart Tooth Suggestions for the selected patient (from Dental Chart & Lab Orders)
  const patientToothSuggestions = useMemo(() => {
    if (!resolvedPatient) return [];
    const map = new Map<
      string,
      {tooth: string; label: string; source: 'chart' | 'lab'}
    >();

    const patChart = dentalChartEntries
      .filter(
        (c) =>
          c.patient_id === resolvedPatient.id &&
          (c.condition !== 'healthy' || Boolean(c.notes?.trim()))
      )
      .sort((a, b) => Number(a.tooth_number) - Number(b.tooth_number));

    for (const entry of patChart) {
      const tooth = toEnglishDigits(String(entry.tooth_number));
      const condMeta =
        TOOTH_CONDITIONS[(entry.condition as ToothCondition) || 'healthy'] ||
        TOOTH_CONDITIONS.healthy;
      map.set(tooth, {
        tooth,
        label: `${tooth} · ${condMeta.short}`,
        source: 'chart',
      });
    }

    const patOrders = labOrders.filter(
      (o) => o.patient_id === resolvedPatient.id && o.status !== 'cancelled'
    );
    for (const order of patOrders) {
      const tokens = extractToothNumbersList(order.tooth_numbers);
      for (const tooth of tokens) {
        if (!map.has(tooth)) {
          map.set(tooth, {
            tooth,
            label: `${tooth} · طلب مخبر`,
            source: 'lab',
          });
        }
      }
    }

    return Array.from(map.values());
  }, [resolvedPatient, dentalChartEntries, labOrders]);

  // Selected patient's lab orders (for quick 1-click fill of work, teeth, lab, and pricing)
  const patientLabOrderSuggestions = useMemo(() => {
    if (!resolvedPatient) return [];
    return labOrders
      .filter(
        (o) => o.patient_id === resolvedPatient.id && o.status !== 'cancelled'
      )
      .slice(0, 6);
  }, [resolvedPatient, labOrders]);

  // Settings Lab Works & Pricing items (strictly ordered with lab_work first)
  const labWorkPricingOptions = useMemo(() => {
    const labFirst = [...pricingList].sort((a, b) => {
      const aScore = a.category === 'lab_work' ? 0 : 1;
      const bScore = b.category === 'lab_work' ? 0 : 1;
      if (aScore !== bScore) return aScore - bScore;
      return a.name.localeCompare(b.name, 'ar');
    });
    const q = toEnglishDigits(workTypeInput).trim().toLowerCase();
    if (!q) return labFirst.slice(0, 12);
    return labFirst
      .filter((item) => item.name.toLowerCase().includes(q))
      .slice(0, 12);
  }, [pricingList, workTypeInput]);

  // Raw Lab Cost Calculation from Settings ("بدون ربح")
  const matchedPricing = useMemo(() => {
    if (!isOwner) return null;
    return findMatchingRawLabPricing(
      workTypeInput,
      pricingList,
      selectedPricingId,
      currency
    );
  }, [isOwner, workTypeInput, pricingList, selectedPricingId, currency]);

  const autoRawCalculation = useMemo(() => {
    if (!isOwner || !matchedPricing) return null;
    return calculateRawLabPaymentAmount({
      pricing: matchedPricing,
      toothNumbers: toothNumbersInput,
    });
  }, [isOwner, matchedPricing, toothNumbersInput]);

  const applyCalculatedPriceIfAuto = (
    nextWork: string,
    nextTeeth: string,
    nextPricingId: string | null,
    forceApply = false
  ) => {
    if (!isOwner) return;
    const pricing = findMatchingRawLabPricing(
      nextWork,
      pricingList,
      nextPricingId
    );
    if (!pricing) return;
    const calc = calculateRawLabPaymentAmount({
      pricing,
      toothNumbers: nextTeeth,
    });
    if (!calc) return;
    setCurrency(calc.currency);
    if (forceApply || !amountManuallyEdited || amountInput.trim() === '') {
      setAmountInput(formatEditableNumberInput(calc.totalAmount));
    }
  };

  const openCreateModal = () => {
    setEditing(null);
    setPaymentDate(getLocalTodayDateString());
    setSelectedPatientId(null);
    setPatientNameInput('');
    setPatientSuggestOpen(false);
    setToothNumbersInput('');
    setWorkTypeInput('');
    setWorkSuggestOpen(false);
    setSelectedPricingId(null);
    setAmountInput('');
    setAmountManuallyEdited(false);
    setCurrency('ل.س');
    setLabNameInput('');
    setNotesInput('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (entry: LabPayment) => {
    setEditing(entry);
    setPaymentDate(entry.payment_date || getLocalTodayDateString());
    setSelectedPatientId(entry.patient_id || null);
    setPatientNameInput(entry.patient_name || '');
    setPatientSuggestOpen(false);
    setToothNumbersInput(toEnglishDigits(entry.tooth_numbers || ''));
    setWorkTypeInput(entry.work_type || '');
    setWorkSuggestOpen(false);
    setSelectedPricingId(entry.pricing_id || null);
    setAmountInput(
      entry.amount !== null && entry.amount !== undefined
        ? formatEditableNumberInput(entry.amount)
        : ''
    );
    setAmountManuallyEdited(true);
    setCurrency(normalizeCurrency(entry.currency));
    setLabNameInput(entry.lab_name || '');
    setNotesInput(entry.notes || '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleSelectPatient = (p: Patient) => {
    setSelectedPatientId(p.id);
    setPatientNameInput(p.full_name);
    setPatientSuggestOpen(false);

    // If this patient has an existing lab order and teeth/work are empty, offer a helpful prefill
    const latestOrder = labOrders.find(
      (o) => o.patient_id === p.id && o.status !== 'cancelled'
    );
    if (latestOrder && !workTypeInput.trim() && !toothNumbersInput.trim()) {
      const nextTeeth = toEnglishDigits(latestOrder.tooth_numbers || '');
      const nextWork = latestOrder.work_type || '';
      setToothNumbersInput(nextTeeth);
      setWorkTypeInput(nextWork);
      if (latestOrder.lab_name && !labNameInput.trim()) {
        setLabNameInput(latestOrder.lab_name);
      }
      const nextPricing = latestOrder.pricing_id || null;
      setSelectedPricingId(nextPricing);
      if (isOwner) {
        const matched = findMatchingRawLabPricing(
          nextWork,
          pricingList,
          nextPricing
        );
        if (matched) {
          applyCalculatedPriceIfAuto(nextWork, nextTeeth, matched.id, true);
        } else if (
          latestOrder.cost !== null &&
          latestOrder.cost !== undefined &&
          Number(latestOrder.cost) >= 0
        ) {
          setCurrency(normalizeCurrency(latestOrder.currency));
          setAmountInput(formatEditableNumberInput(latestOrder.cost));
        }
      }
    }
  };

  const handleToggleToothSuggestion = (tooth: string) => {
    const currentTokens = extractToothNumbersList(toothNumbersInput);
    const exists = currentTokens.includes(tooth);
    const nextTokens = exists
      ? currentTokens.filter((t) => t !== tooth)
      : [...currentTokens, tooth];
    const nextTeeth = nextTokens.join(', ');
    setToothNumbersInput(nextTeeth);
    applyCalculatedPriceIfAuto(workTypeInput, nextTeeth, selectedPricingId);
  };

  const handleSelectAllPatientTeeth = () => {
    const allTeeth = patientToothSuggestions.map((t) => t.tooth).join(', ');
    setToothNumbersInput(allTeeth);
    applyCalculatedPriceIfAuto(workTypeInput, allTeeth, selectedPricingId);
  };

  const handleSelectPatientLabOrder = (order: LabOrder) => {
    const nextTeeth = toEnglishDigits(order.tooth_numbers || '');
    const nextWork = order.work_type || '';
    if (nextTeeth) setToothNumbersInput(nextTeeth);
    setWorkTypeInput(nextWork);
    setWorkSuggestOpen(false);
    if (order.lab_name) setLabNameInput(order.lab_name);

    const matched = isOwner
      ? findMatchingRawLabPricing(nextWork, pricingList, order.pricing_id || null)
      : null;
    setSelectedPricingId(matched?.id || order.pricing_id || null);

    if (isOwner) {
      if (matched) {
        const calc = calculateRawLabPaymentAmount({
          pricing: matched,
          toothNumbers: nextTeeth || toothNumbersInput,
        });
        if (calc) {
          setCurrency(calc.currency);
          setAmountInput(formatEditableNumberInput(calc.totalAmount));
          setAmountManuallyEdited(false);
          return;
        }
      }
      if (
        order.cost !== null &&
        order.cost !== undefined &&
        Number(order.cost) >= 0
      ) {
        setCurrency(normalizeCurrency(order.currency));
        setAmountInput(formatEditableNumberInput(order.cost));
        setAmountManuallyEdited(false);
      }
    }
  };

  const handleSelectPricingOption = (item: TreatmentPricing) => {
    setSelectedPricingId(item.id);
    setWorkTypeInput(item.name);
    setWorkSuggestOpen(false);
    setAmountManuallyEdited(false);

    if (isOwner) {
      const calc = calculateRawLabPaymentAmount({
        pricing: item,
        toothNumbers: toothNumbersInput,
      });
      if (calc) {
        setCurrency(calc.currency);
        setAmountInput(formatEditableNumberInput(calc.totalAmount));
      }
    }
  };

  const handlePresetChange = (preset: DatePreset) => {
    setDatePreset(preset);
    if (preset !== 'custom') {
      const range = getPresetRange(preset);
      setFromDate(range.from);
      setToDate(range.to);
    } else if (!fromDate && !toDate) {
      const range = getPresetRange('this_month');
      setFromDate(range.from);
      setToDate(range.to);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPatient = patientNameInput.trim();
    const cleanWork = workTypeInput.trim();
    const cleanTeeth = toEnglishDigits(toothNumbersInput).trim();
    const cleanDate = toEnglishDigits(paymentDate).trim() || getLocalTodayDateString();
    const parsedAmount = parseStrictNumber(amountInput);

    if (!cleanPatient) {
      setFormError('يرجى اختيار المريض أو إدخال اسمه.');
      return;
    }
    if (!cleanWork) {
      setFormError('يرجى اختيار العمل المخبري أو إدخاله.');
      return;
    }
    if (!canSeeAmounts && !editing) {
      setFormError('ليس لديك صلاحية تسجيل مبالغ مالية.');
      return;
    }
    if (
      canSeeAmounts &&
      (amountInput.trim() === '' ||
        Number.isNaN(parsedAmount) ||
        parsedAmount < 0)
    ) {
      setFormError('يرجى إدخال مبلغ صحيح.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const qty = countTeethForLabPricing(cleanTeeth);
      const safeUnitCost =
        isOwner && autoRawCalculation
          ? autoRawCalculation.unitLabCost
          : editing?.unit_lab_cost ?? null;

      await onSaveLabPayment(
        {
          payment_date: cleanDate,
          patient_id: resolvedPatient?.id ?? selectedPatientId ?? null,
          patient_name: toEnglishDigits(cleanPatient),
          tooth_numbers: cleanTeeth || null,
          work_type: toEnglishDigits(cleanWork),
          pricing_id: selectedPricingId || matchedPricing?.id || null,
          unit_lab_cost: safeUnitCost,
          quantity: qty,
          amount: canSeeAmounts ? Math.round(parsedAmount * 100) / 100 : 0,
          currency,
          lab_name: labNameInput.trim() || null,
          notes: notesInput.trim() || null,
          created_by: editing?.created_by ?? null,
          created_by_name: editing?.created_by_name ?? null,
        },
        editing?.id
      );
      setModalOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'تعذر حفظ دفعة المخبر.'
      );
    } finally {
      setSaving(false);
    }
  };

  const filteredPayments = useMemo(() => {
    const q = toEnglishDigits(search).trim().toLowerCase();
    return labPayments.filter((item) => {
      const d = (item.payment_date || '').slice(0, 10);
      if (fromDate && d && d < fromDate) return false;
      if (toDate && d && d > toDate) return false;
      if (!q) return true;
      return (
        item.patient_name.toLowerCase().includes(q) ||
        item.work_type.toLowerCase().includes(q) ||
        toEnglishDigits(item.tooth_numbers || '')
          .toLowerCase()
          .includes(q) ||
        (item.lab_name || '').toLowerCase().includes(q)
      );
    });
  }, [labPayments, search, fromDate, toDate]);

  const summaryTotals = useMemo(
    () =>
      computeLabPaymentsSummary({
        labOrders,
        labPayments,
        pricingList,
        usdToSyp,
        fromDate,
        toDate,
        searchQuery: search,
      }),
    [labOrders, labPayments, pricingList, usdToSyp, fromDate, toDate, search]
  );

  const openConverter = (
    amount: number,
    from: 'ل.س' | 'USD',
    context: string,
    target: 'form' | 'preview'
  ) => {
    setConverterAmount(Math.max(0, amount));
    setConverterFrom(from);
    setConverterContext(context);
    setConverterTarget(target);
    setConverterOpen(true);
  };

  const handleApplyConversion = (result: CurrencyConversionResult) => {
    if (converterTarget === 'form') {
      setAmountInput(formatEditableNumberInput(result.convertedAmount));
      setCurrency(result.toCurrency);
      setAmountManuallyEdited(true);
    }
  };

  const selectedTeethTokens = useMemo(
    () => extractToothNumbersList(toothNumbersInput),
    [toothNumbersInput]
  );

  const formatMetricCurrencies = (
    sypVal: number,
    usdVal: number,
    eqSyp: number | null
  ) => {
    const hasSyp = Math.abs(sypVal) > 0.001;
    const hasUsd = Math.abs(usdVal) > 0.001;
    let primary = toEnglishDigits(formatCurrency(0, 'ل.س'));
    if (hasSyp && hasUsd) {
      primary = toEnglishDigits(
        `${formatCurrency(sypVal, 'ل.س')} + ${formatCurrency(usdVal, 'USD')}`
      );
    } else if (hasUsd) {
      primary = toEnglishDigits(formatCurrency(usdVal, 'USD'));
    } else {
      primary = toEnglishDigits(formatCurrency(sypVal, 'ل.س'));
    }
    const secondary =
      eqSyp !== null && hasUsd
        ? `المعادل: ${toEnglishDigits(formatCurrency(eqSyp, 'ل.س'))}`
        : null;
    return {primary, secondary};
  };

  const rawSummaryDisplay = formatMetricCurrencies(
    summaryTotals.rawCostSyp,
    summaryTotals.rawCostUsd,
    summaryTotals.rawCostEqSyp
  );
  const paidSummaryDisplay = formatMetricCurrencies(
    summaryTotals.paidSyp,
    summaryTotals.paidUsd,
    summaryTotals.paidEqSyp
  );
  const remainingSummaryDisplay = formatMetricCurrencies(
    summaryTotals.remainingSyp,
    summaryTotals.remainingUsd,
    summaryTotals.remainingEqSyp
  );
  const hasRemainingDue =
    summaryTotals.remainingSyp > 0.001 || summaryTotals.remainingUsd > 0.001;

  return (
    <div className="space-y-5">
      {/* Top Summary Bar Inside دفعات المخابر (Owner Only; Hidden For Unauthorized Staff) */}
      {canSeeFinancialTotals ? (
        <section
          aria-label="ملخص حسابات المخابر"
          className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                ملخص حسابات المخابر (تكلفة خام بدون ربح)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                طلبات فعالة: {formatNumberEn(summaryTotals.ordersCount)} · دفعات
                مسجلة: {formatNumberEn(summaryTotals.paymentsCount)}
                {usdToSyp && usdToSyp > 0
                  ? ` · 1 USD = ${formatNumberEn(usdToSyp)} ل.س`
                  : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                openConverter(
                  summaryTotals.remainingUsd > 0
                    ? summaryTotals.remainingUsd
                    : summaryTotals.remainingSyp > 0
                    ? summaryTotals.remainingSyp
                    : summaryTotals.paidUsd > 0
                    ? summaryTotals.paidUsd
                    : summaryTotals.paidSyp,
                  summaryTotals.remainingUsd > 0 || summaryTotals.paidUsd > 0
                    ? 'USD'
                    : 'ل.س',
                  'ملخص دفعات المخابر',
                  'preview'
                )
              }
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-teal-200 bg-teal-50 text-teal-800 text-xs font-semibold hover:bg-teal-100 inline-flex items-center gap-1.5 self-start sm:self-auto"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>محوّل العملات ⇄</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-600">
                  إجمالي التكلفة الخام للمخابر
                </p>
                <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 mt-1 break-words">
                  {rawSummaryDisplay.primary}
                </p>
                {rawSummaryDisplay.secondary && (
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                    {rawSummaryDisplay.secondary}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() =>
                  openConverter(
                    summaryTotals.rawCostUsd > 0
                      ? summaryTotals.rawCostUsd
                      : summaryTotals.rawCostSyp,
                    summaryTotals.rawCostUsd > 0 ? 'USD' : 'ل.س',
                    'إجمالي التكلفة الخام للمخابر',
                    'preview'
                  )
                }
                title="تحويل العملة"
                className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 bg-white text-teal-700 hover:bg-teal-50 flex items-center justify-center shrink-0"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-4 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-emerald-800">
                  إجمالي المدفوع للمخابر
                </p>
                <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-emerald-900 mt-1 break-words">
                  {paidSummaryDisplay.primary}
                </p>
                {paidSummaryDisplay.secondary && (
                  <p className="text-[11px] font-mono tabular-nums text-emerald-700 mt-0.5">
                    {paidSummaryDisplay.secondary}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() =>
                  openConverter(
                    summaryTotals.paidUsd > 0
                      ? summaryTotals.paidUsd
                      : summaryTotals.paidSyp,
                    summaryTotals.paidUsd > 0 ? 'USD' : 'ل.س',
                    'إجمالي المدفوع للمخابر',
                    'preview'
                  )
                }
                title="تحويل العملة"
                className="min-h-[36px] min-w-[36px] rounded-lg border border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50 flex items-center justify-center shrink-0"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div
              className={`rounded-xl border p-4 flex items-center justify-between gap-2 ${
                hasRemainingDue
                  ? 'bg-rose-50/75 border-rose-200'
                  : 'bg-teal-50/70 border-teal-200'
              }`}
            >
              <div className="min-w-0">
                <p
                  className={`text-xs font-semibold ${
                    hasRemainingDue ? 'text-rose-800' : 'text-teal-900'
                  }`}
                >
                  الرصيد المتبقي للمخبر
                </p>
                <p
                  className={`text-base sm:text-lg font-bold font-mono tabular-nums mt-1 break-words ${
                    hasRemainingDue ? 'text-rose-900' : 'text-teal-800'
                  }`}
                >
                  {remainingSummaryDisplay.primary}
                </p>
                {remainingSummaryDisplay.secondary && (
                  <p
                    className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                      hasRemainingDue ? 'text-rose-700' : 'text-teal-700'
                    }`}
                  >
                    {remainingSummaryDisplay.secondary}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() =>
                  openConverter(
                    summaryTotals.remainingUsd > 0
                      ? summaryTotals.remainingUsd
                      : summaryTotals.remainingSyp,
                    summaryTotals.remainingUsd > 0 ? 'USD' : 'ل.س',
                    'الرصيد المتبقي للمخبر',
                    'preview'
                  )
                }
                title="تحويل العملة"
                className={`min-h-[36px] min-w-[36px] rounded-lg border bg-white flex items-center justify-center shrink-0 ${
                  hasRemainingDue
                    ? 'border-rose-200 text-rose-700 hover:bg-rose-50'
                    : 'border-teal-200 text-teal-700 hover:bg-teal-50'
                }`}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </section>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 flex items-center gap-3 text-xs text-slate-700">
          <Lock className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            ملخص التكاليف الخام والإجماليات المالية لدفعات المخابر مخصص لمالك العيادة فقط.
          </span>
        </div>
      )}

      {/* Header Controls: Search + Date Filter + Add Button */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث باسم المريض، رقم السن، العمل، أو المخبر..."
              className="w-full min-h-[44px] pr-10 pl-4 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:border-teal-500"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto max-w-full">
            {(
              [
                {key: 'all', label: 'الكل'},
                {key: 'today', label: 'اليوم'},
                {key: 'this_month', label: 'هذا الشهر'},
                {key: 'last_month', label: 'الشهر الماضي'},
                {key: 'custom', label: 'فترة مخصصة'},
              ] as const
            ).map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => handlePresetChange(p.key)}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  datePreset === p.key
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>تسجيل دفعة مخبر</span>
        </button>
      </div>

      {/* Custom Date Range Inputs */}
      {datePreset === 'custom' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-end gap-3">
          <div className="min-w-[160px] flex-1 max-w-xs">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              من تاريخ
            </label>
            <div dir="ltr" lang="en-CA" style={{direction: 'ltr', unicodeBidi: 'isolate'}}>
              <input
                type="date"
                dir="ltr"
                lang="en-CA"
                style={{direction: 'ltr', unicodeBidi: 'isolate'}}
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:border-teal-500"
              />
            </div>
          </div>

          <div className="min-w-[160px] flex-1 max-w-xs">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              إلى تاريخ
            </label>
            <div dir="ltr" lang="en-CA" style={{direction: 'ltr', unicodeBidi: 'isolate'}}>
              <input
                type="date"
                dir="ltr"
                lang="en-CA"
                style={{direction: 'ltr', unicodeBidi: 'isolate'}}
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:border-teal-500"
              />
            </div>
          </div>

          {(fromDate || toDate) && (
            <button
              type="button"
              onClick={() => {
                setFromDate('');
                setToDate('');
              }}
              className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              مسح الفلتر
            </button>
          )}
        </div>
      )}

      {/* Lab Payments Ledger List */}
      {loading ? (
        <TableSkeleton rows={5} />
      ) : filteredPayments.length === 0 ? (
        <EmptyState
          icon={<Coins className="w-6 h-6" />}
          title="لا توجد دفعات مخابر مسجلة"
          description="سجّل دفعات المخابر مع اختيار المريض وأرقام الأسنان والعمل لحساب تكلفة المخبر الصافية (بدون ربح) تلقائياً."
          actionLabel="تسجيل أول دفعة مخبر"
          onAction={openCreateModal}
        />
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-teal-600" />
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                سجل دفعات المخابر ({formatNumberEn(filteredPayments.length)})
              </h3>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {filteredPayments.map((item) => {
              const linkedPatient = item.patient_id
                ? patientById.get(item.patient_id)
                : undefined;
              const displayPatientName =
                linkedPatient?.full_name || item.patient_name;
              const cur = normalizeCurrency(item.currency);

              return (
                <div
                  key={item.id}
                  className="p-4 sm:px-5 sm:py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-center flex-wrap gap-2">
                      <span className="text-sm sm:text-base font-bold text-slate-900">
                        {item.work_type}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      {linkedPatient && canViewPatients && onOpenPatientProfile ? (
                        <button
                          type="button"
                          onClick={() => onOpenPatientProfile(linkedPatient.id)}
                          className="text-sm font-semibold text-teal-700 hover:underline inline-flex items-center gap-1"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>{toEnglishDigits(displayPatientName)}</span>
                        </button>
                      ) : (
                        <span className="text-sm font-semibold text-teal-700">
                          {toEnglishDigits(displayPatientName)}
                        </span>
                      )}
                      {item.tooth_numbers && (
                        <span className="text-xs font-mono font-semibold tabular-nums px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700">
                          السن: {toEnglishDigits(item.tooth_numbers)}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center flex-wrap gap-2 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-600">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        <span>التاريخ: {formatDateAr(item.payment_date)}</span>
                      </span>
                      {item.lab_name && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>المعمل: {item.lab_name}</span>
                        </>
                      )}
                      {item.notes && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{toEnglishDigits(item.notes)}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between lg:justify-end gap-2.5 shrink-0">
                    {canSeeAmounts ? (
                      <div className="text-left">
                        <p className="text-sm sm:text-base font-mono font-bold tabular-nums text-slate-900">
                          {toEnglishDigits(formatCurrency(item.amount, cur))}
                        </p>
                        {isOwner &&
                          item.unit_lab_cost !== null &&
                          item.unit_lab_cost !== undefined &&
                          item.quantity &&
                          item.quantity > 1 && (
                            <p className="text-[11px] font-mono tabular-nums text-slate-500">
                              {toEnglishDigits(
                                `${formatCurrency(
                                  item.unit_lab_cost,
                                  cur
                                )} × ${formatNumberEn(item.quantity)}`
                              )}
                            </p>
                          )}
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200">
                        <Lock className="w-3 h-3" />
                        <span>المبلغ محجوب</span>
                      </span>
                    )}

                    {canSeeAmounts && (
                      <button
                        type="button"
                        onClick={() =>
                          openConverter(
                            item.amount,
                            cur,
                            `دفعة مخبر · ${displayPatientName}`,
                            'preview'
                          )
                        }
                        title="تحويل العملة ⇄"
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-200 text-teal-700 hover:bg-teal-50"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      aria-label="تعديل دفعة المخبر"
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>

                    {isOwner &&
                      (confirmDeleteId === item.id ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteLabPayment(item.id);
                            setConfirmDeleteId(null);
                          }}
                          className="min-h-[40px] px-3 rounded-xl bg-rose-600 text-white text-xs font-semibold"
                        >
                          تأكيد الحذف
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          aria-label="حذف دفعة المخبر"
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Add / Edit Lab Payment Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'تعديل دفعة مخبر' : 'تسجيل دفعة مخبر جديدة'}
        subtitle={
          isOwner
            ? 'يتم احتساب السعر الصافي للمخبر (بدون ربح) تلقائياً من قائمة الأسعار مع إمكانية التعديل'
            : 'اختر المريض ورقم السن والعمل المخبري من السجلات المسجلة'
        }
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {formError}
            </div>
          )}

          {/* Date Input */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="lab-payment-date"
                className="block text-xs font-semibold text-slate-700"
              >
                التاريخ *
              </label>
              <span dir="ltr" className="text-[11px] font-mono text-slate-400">
                YYYY-MM-DD
              </span>
            </div>
            <div dir="ltr" lang="en-CA" style={{direction: 'ltr', unicodeBidi: 'isolate'}}>
              <input
                id="lab-payment-date"
                type="date"
                required
                dir="ltr"
                lang="en-CA"
                style={{direction: 'ltr', unicodeBidi: 'isolate'}}
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:border-teal-500"
              />
            </div>
          </div>

          {/* Patient Autocomplete with Smart Suggestions */}
          <div className="relative">
            <label
              htmlFor="lab-payment-patient"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              اسم المريض *
            </label>
            <input
              id="lab-payment-patient"
              type="text"
              required
              value={patientNameInput}
              onFocus={() => setPatientSuggestOpen(true)}
              onChange={(e) => {
                setPatientNameInput(e.target.value);
                setSelectedPatientId(null);
                setPatientSuggestOpen(true);
              }}
              placeholder="ابحث واختر مريضاً أو اكتب الاسم..."
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
            />

            {patientSuggestOpen && matchingPatients.length > 0 && (
              <div className="mt-1.5 rounded-xl border border-slate-200 bg-white shadow-lg max-h-48 overflow-y-auto divide-y divide-slate-100">
                {matchingPatients.map((p) => {
                  const isPicked = resolvedPatient?.id === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectPatient(p)}
                      className={`w-full px-3.5 py-2.5 text-right text-xs sm:text-sm flex items-center justify-between gap-2 hover:bg-teal-50/60 transition-colors ${
                        isPicked ? 'bg-teal-50 font-semibold text-teal-900' : 'text-slate-800'
                      }`}
                    >
                      <span className="truncate">{toEnglishDigits(p.full_name)}</span>
                      {p.phone && (
                        <span
                          dir="ltr"
                          className="text-[11px] font-mono text-slate-500 shrink-0"
                        >
                          {toEnglishDigits(p.phone)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Quick patient chips when empty */}
            {!patientSuggestOpen && !resolvedPatient && patients.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {patients.slice(0, 5).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPatient(p)}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 hover:border-teal-400 hover:bg-teal-50"
                  >
                    {toEnglishDigits(p.full_name)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Smart Tooth Numbers & Patient Lab Order Shortcuts */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="lab-payment-teeth"
                className="block text-xs font-semibold text-slate-700"
              >
                رقم السن / الأسنان (FDI)
              </label>
              <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                العدد المحتسب: {formatNumberEn(countTeethForLabPricing(toothNumbersInput))}
              </span>
            </div>
            <input
              id="lab-payment-teeth"
              type="text"
              dir="ltr"
              value={toothNumbersInput}
              onChange={(e) => {
                const next = toEnglishDigits(e.target.value);
                setToothNumbersInput(next);
                applyCalculatedPriceIfAuto(
                  workTypeInput,
                  next,
                  selectedPricingId
                );
              }}
              placeholder="مثال: 11, 12"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono text-left focus:outline-none focus:border-teal-500"
            />

            {patientToothSuggestions.length > 0 && (
              <div className="mt-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-teal-800 inline-flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>أسنان مسجلة للمريض:</span>
                  </span>
                  {patientToothSuggestions.length > 1 && (
                    <button
                      type="button"
                      onClick={handleSelectAllPatientTeeth}
                      className="text-[11px] font-semibold text-teal-700 hover:underline"
                    >
                      تحديد جميع الأسنان
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {patientToothSuggestions.map((sug) => {
                    const active = selectedTeethTokens.includes(sug.tooth);
                    return (
                      <button
                        key={sug.tooth}
                        type="button"
                        onClick={() => handleToggleToothSuggestion(sug.tooth)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-xs font-medium tabular-nums inline-flex items-center gap-1 transition-colors ${
                          active
                            ? 'bg-teal-600 border-teal-600 text-white'
                            : 'bg-teal-50/60 border-teal-200 text-teal-900 hover:bg-teal-100'
                        }`}
                      >
                        {active && <Check className="w-3 h-3" />}
                        <span className="font-mono">{sug.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Patient Existing Lab Orders Quick Suggestions */}
          {patientLabOrderSuggestions.length > 0 && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
              <p className="text-[11px] font-bold text-slate-700">
                أعمال مخبرية مسجلة لهذا المريض (اضغط للتعبئة السريعة):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {patientLabOrderSuggestions.map((ord) => (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => handleSelectPatientLabOrder(ord)}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800 hover:border-teal-500 hover:text-teal-800 text-right"
                  >
                    {ord.work_type}
                    {ord.tooth_numbers
                      ? ` (${toEnglishDigits(ord.tooth_numbers)})`
                      : ''}
                    {ord.lab_name ? ` · ${ord.lab_name}` : ''}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Lab Work Input + Settings Pricing Smart Suggestions */}
          <div>
            <label
              htmlFor="lab-payment-work"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              العمل المخبري *
            </label>
            <input
              id="lab-payment-work"
              type="text"
              required
              value={workTypeInput}
              onFocus={() => setWorkSuggestOpen(true)}
              onChange={(e) => {
                const nextWork = e.target.value;
                setWorkTypeInput(nextWork);
                setSelectedPricingId(null);
                setWorkSuggestOpen(true);
                applyCalculatedPriceIfAuto(nextWork, toothNumbersInput, null);
              }}
              placeholder="مثال: تاج زيركون، جسر بورسلين، عدسات إيماكس..."
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
            />

            {labWorkPricingOptions.length > 0 && (
              <div className="mt-2 space-y-1.5">
                <span className="block text-[11px] font-semibold text-slate-600">
                  {workSuggestOpen
                    ? 'اقتراحات الأعمال من الإعدادات:'
                    : 'اختر عملاً من قائمة الإعدادات:'}
                </span>
                <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                  {labWorkPricingOptions.map((item) => {
                    const isPicked =
                      selectedPricingId === item.id ||
                      matchedPricing?.id === item.id;
                    const itemCur = normalizeCurrency(item.currency);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectPricingOption(item)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                          isPicked
                            ? 'bg-teal-600 border-teal-600 text-white'
                            : 'bg-white border-slate-200 text-slate-800 hover:border-teal-400 hover:bg-teal-50/50'
                        }`}
                      >
                        <span>{item.name}</span>
                        {isOwner &&
                          item.lab_cost !== null &&
                          item.lab_cost !== undefined && (
                            <span
                              className={`font-mono tabular-nums text-[11px] ${
                                isPicked ? 'text-teal-100' : 'text-teal-700'
                              }`}
                            >
                              (
                              {toEnglishDigits(
                                formatCurrency(item.lab_cost, itemCur)
                              )}
                              )
                            </span>
                          )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Raw Lab Cost Auto Calculation Banner (Owner Only, No Profit Margin) */}
          {isOwner && autoRawCalculation && (
            <div className="rounded-xl bg-teal-50/80 border border-teal-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="space-y-0.5">
                <p className="font-bold text-teal-950">
                  تكلفة المخبر الصافية من الإعدادات (بدون ربح):
                </p>
                <p className="font-mono tabular-nums text-teal-800">
                  {toEnglishDigits(
                    `${formatCurrency(
                      autoRawCalculation.unitLabCost,
                      autoRawCalculation.currency
                    )} × ${formatNumberEn(
                      autoRawCalculation.quantity
                    )} = ${formatCurrency(
                      autoRawCalculation.totalAmount,
                      autoRawCalculation.currency
                    )}`
                  )}
                </p>
              </div>
              {parseSafeNumber(amountInput, 0) !== autoRawCalculation.totalAmount && (
                <button
                  type="button"
                  onClick={() => {
                    setAmountInput(
                      formatEditableNumberInput(autoRawCalculation.totalAmount)
                    );
                    setCurrency(autoRawCalculation.currency);
                    setAmountManuallyEdited(false);
                  }}
                  className="min-h-[34px] px-3 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 shrink-0"
                >
                  تطبيق السعر الصافي
                </button>
              )}
            </div>
          )}

          {/* Amount & Currency + Lab Name */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {canSeeAmounts ? (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="lab-payment-amount"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    المبلغ الصافي للمخبر ({currency}) *
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      openConverter(
                        parseSafeNumber(amountInput, 0),
                        currency,
                        'مبلغ دفعة المخبر',
                        'form'
                      )
                    }
                    className="text-[11px] font-semibold text-teal-700 hover:underline inline-flex items-center gap-1"
                  >
                    <ArrowLeftRight className="w-3 h-3" />
                    <span>تحويل ⇄</span>
                  </button>
                </div>
                <div className="flex items-stretch gap-1.5">
                  <input
                    id="lab-payment-amount"
                    type="text"
                    inputMode="decimal"
                    required
                    dir="ltr"
                    value={amountInput}
                    onChange={(e) => {
                      setAmountInput(formatEditableNumberInput(e.target.value));
                      setAmountManuallyEdited(true);
                    }}
                    placeholder="0"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums text-left focus:outline-none focus:border-teal-500"
                  />
                  <select
                    aria-label="العملة"
                    value={currency}
                    onChange={(e) =>
                      setCurrency(e.target.value as 'ل.س' | 'USD')
                    }
                    className="min-h-[44px] px-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 focus:outline-none focus:border-teal-500 shrink-0"
                  >
                    <option value="ل.س">ل.س</option>
                    <option value="USD">USD</option>
                  </select>
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex items-center gap-2 text-xs text-slate-600">
                <Lock className="w-4 h-4 text-amber-600 shrink-0" />
                <span>المبلغ المالي محجوب عن هذا الحساب.</span>
              </div>
            )}

            <div>
              <label
                htmlFor="lab-payment-labname"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                اسم المعمل (اختياري)
              </label>
              <input
                id="lab-payment-labname"
                type="text"
                value={labNameInput}
                onChange={(e) => setLabNameInput(e.target.value)}
                placeholder="مثال: معمل النخبة"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
              />
            </div>
          </div>

          {/* Notes */}
          <div>
            <label
              htmlFor="lab-payment-notes"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              ملاحظات (اختياري)
            </label>
            <input
              id="lab-payment-notes"
              type="text"
              value={notesInput}
              onChange={(e) => setNotesInput(e.target.value)}
              placeholder="ملاحظة إضافية حول الدفعة..."
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-60"
            >
              {saving
                ? 'جاري الحفظ...'
                : editing
                ? 'حفظ التعديلات'
                : 'تأكيد وحفظ الدفعة'}
            </button>
          </div>
        </form>
      </Modal>

      <CurrencyConverterModal
        open={converterOpen}
        onClose={() => setConverterOpen(false)}
        initialAmount={converterAmount}
        initialFromCurrency={converterFrom}
        settingsExchangeRate={usdToSyp}
        contextLabel={converterContext}
        onApply={
          converterTarget === 'form' ? handleApplyConversion : undefined
        }
      />
    </div>
  );
};
