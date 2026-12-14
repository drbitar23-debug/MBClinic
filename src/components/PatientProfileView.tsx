import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileDown,
  FlaskConical,
  ImagePlus,
  Images,
  Lock,
  MessageCircle,
  Pencil,
  Percent,
  Phone,
  Plus,
  Receipt,
  Share2,
  Stethoscope,
  Trash2,
  TrendingUp,
  Wallet,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  ActionConfirmationMeta,
  Appointment,
  APPOINTMENT_STATUS_MAP,
  buildWhatsAppTextLink,
  Clinic,
  ClinicSettings,
  DentalChartEntry,
  extractToothNumbersList,
  formatCurrency,
  formatDateAr,
  formatDateTimeAr,
  formatEditableNumberInput,
  formatNumberEn,
  formatTimeAr,
  getCurrencyMap,
  getStoredJson,
  INVOICE_CURRENCY_KEY,
  Invoice,
  LAB_PRICING_META_KEY,
  LAB_STATUS_MAP,
  LabOrder,
  LabOrderStatus,
  LabPayment,
  LabPricingMeta,
  normalizeCurrency,
  parseSafeNumber,
  parseStrictNumber,
  Patient,
  PatientDiscountMap,
  PatientPayment,
  PatientPhoto,
  Profile,
  resolveLabOrderPatientPrice,
  saveRecordCurrency,
  setStoredJson,
  toEnglishDigits,
  ToothCondition,
  TreatmentPricing,
} from '../types/clinic';
import {
  addPatientPhoto,
  canUserConfirmAction,
  deletePatientPhoto,
  loadPatientDiscounts,
  loadPatientPayments,
  loadPatientPhotos,
  resolveRecordAckMeta,
  savePatientDiscount,
  uploadPatientPdfBestEffort,
} from '../lib/clinicStore';
import {
  ACCOUNT_STATEMENT_APPRECIATION,
  ACCOUNT_STATEMENT_AUDIT_NOTE,
  AccountStatementPaymentItem,
  buildAccountStatementText,
  buildPatientWhatsAppSummaryText,
  downloadPdfBlob,
  formatPairText,
  formatStatementPaymentDate,
  generateAccountStatementPdf,
  generatePatientPdfReport,
  PdfFinancialSummary,
} from '../lib/patientPdfExport';
import {
  CurrencyConversionResult,
  CurrencyConverterModal,
} from './CurrencyConverterModal';
import {DentalChartView} from './DentalChartView';
import {findLinkedLabRecords} from '../lib/labSync';
import {LabSyncAlertModal, LabSyncPromptContext} from './LabSyncAlertModal';
import {Modal} from './Modal';
import {VoiceToothEntryCard} from './VoiceToothEntryCard';

const LAB_CURRENCY_KEY = 'mb_lab_currencies';

export type ProfileTabId = 'treatment_chart' | 'billing_payments';

interface PatientProfileViewProps {
  clinicId: string | null;
  clinic?: Clinic | null;
  clinicSettings?: ClinicSettings | null;
  clinicDisplayName?: string;
  currentUserId: string | null;
  currentUserRole: string | null;
  canManagePayments: boolean;
  canManageAppointments: boolean;
  canViewLab: boolean;
  canUseAi?: boolean;
  usdToSyp?: number | null;
  patient: Patient;
  invoices: Invoice[];
  labOrders: LabOrder[];
  appointments: Appointment[];
  pricingList: TreatmentPricing[];
  chartEntries: DentalChartEntry[];
  patientPayments?: PatientPayment[];
  ackMetaMap: Record<string, ActionConfirmationMeta>;
  profileMap: Map<string, Profile>;
  loadingChart: boolean;
  isOwner: boolean;
  doubleConfirmationEnabled?: boolean;
  activeTab?: ProfileTabId;
  onTabChange?: (tab: ProfileTabId) => void;
  backLabel?: string;
  onBack: () => void;
  onOpenChart: (patientId: string) => void;
  onSaveTooth: (payload: {
    patient_id: string;
    tooth_number: number;
    condition: ToothCondition;
    surface: string | null;
    notes: string | null;
  }) => Promise<void>;
  onResetTooth: (patientId: string, toothNumber: number) => Promise<void>;
  onSaveInvoice: (
    data: Omit<Invoice, 'id' | 'clinic_id' | 'created_at' | 'patient'>,
    editingId?: string
  ) => Promise<Invoice>;
  onRecordPayment: (params: {
    patientId: string;
    amount: number;
    currency: 'ل.س' | 'USD';
    notes?: string;
    isFullSettlement?: boolean;
  }) => Promise<PatientPayment>;
  onConfirmAction: (
    type: 'appointment' | 'invoice' | 'payment',
    id: string,
    patientId?: string
  ) => Promise<void>;
  onSaveLabOrder: (
    data: Omit<LabOrder, 'id' | 'clinic_id' | 'created_at' | 'patient'>,
    editingId?: string
  ) => Promise<LabOrder>;
  onQuickLabStatus: (id: string, status: string) => Promise<void>;
  onNotify?: (msg: string) => void;
  labPayments?: LabPayment[];
  onSyncLabRecords?: (context: LabSyncPromptContext) => Promise<void>;
  onOpenLabPayments?: () => void;
}

export const PatientProfileView: React.FC<PatientProfileViewProps> = ({
  clinicId,
  clinic = null,
  clinicSettings = null,
  clinicDisplayName = 'MB Clinic',
  currentUserId,
  currentUserRole,
  canManagePayments,
  canManageAppointments,
  canViewLab,
  canUseAi = true,
  usdToSyp = null,
  patient,
  invoices,
  labOrders,
  appointments,
  pricingList,
  chartEntries,
  patientPayments: propPayments,
  ackMetaMap,
  profileMap,
  loadingChart,
  isOwner,
  doubleConfirmationEnabled = false,
  activeTab: controlledTab,
  onTabChange,
  backLabel = 'رجوع',
  onBack,
  onOpenChart,
  onSaveTooth,
  onResetTooth,
  onSaveInvoice,
  onRecordPayment,
  onConfirmAction,
  onSaveLabOrder,
  onQuickLabStatus,
  onNotify,
  labPayments = [],
  onSyncLabRecords,
  onOpenLabPayments,
}) => {
  const [internalTab, setInternalTab] =
    useState<ProfileTabId>('treatment_chart');
  const activeProfileTab = controlledTab ?? internalTab;
  const setActiveProfileTab = (next: ProfileTabId) => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  // Bidirectional Currency Converter State
  const [sessionExchangeRate, setSessionExchangeRate] = useState<number | null>(
    null
  );
  const [preferredConvertedTarget, setPreferredConvertedTarget] = useState<
    'ل.س' | 'USD' | null
  >(null);
  const [converterState, setConverterState] = useState<{
    open: boolean;
    initialAmount: number;
    initialFromCurrency: 'ل.س' | 'USD';
    contextLabel: string;
    target: 'summary' | 'payment_modal';
  }>({
    open: false,
    initialAmount: 0,
    initialFromCurrency: 'USD',
    contextLabel: '',
    target: 'summary',
  });

  const effectiveExchangeRate = useMemo(() => {
    if (sessionExchangeRate && sessionExchangeRate > 0) return sessionExchangeRate;
    if (usdToSyp && usdToSyp > 0) return usdToSyp;
    return null;
  }, [sessionExchangeRate, usdToSyp]);

  useEffect(() => {
    if (!canManagePayments && activeProfileTab === 'billing_payments') {
      setActiveProfileTab('treatment_chart');
    }
  }, [canManagePayments, activeProfileTab]);

  const [invoiceCurrencyMap, setInvoiceCurrencyMap] = useState(() =>
    getCurrencyMap(INVOICE_CURRENCY_KEY)
  );
  useEffect(() => {
    setInvoiceCurrencyMap(getCurrencyMap(INVOICE_CURRENCY_KEY));
  }, [invoices]);

  const [labCurrencyMap, setLabCurrencyMap] = useState(() =>
    getCurrencyMap(LAB_CURRENCY_KEY)
  );
  const [labPricingMetaMap, setLabPricingMetaMap] = useState<
    Record<string, LabPricingMeta>
  >(() =>
    getStoredJson<Record<string, LabPricingMeta>>(LAB_PRICING_META_KEY, {})
  );

  // Clinical Photos State
  const [photos, setPhotos] = useState<PatientPhoto[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoCaption, setPhotoCaption] = useState('');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<PatientPhoto | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingPhotos(true);
    setPhotoError(null);
    loadPatientPhotos(clinicId, patient.id)
      .then((list) => {
        if (active) setPhotos(list);
      })
      .finally(() => {
        if (active) setLoadingPhotos(false);
      });
    return () => {
      active = false;
    };
  }, [clinicId, patient.id]);

  const handlePhotoFilesSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploadingPhoto(true);
    setPhotoError(null);
    try {
      const added: PatientPhoto[] = [];
      for (const file of Array.from(files)) {
        const saved = await addPatientPhoto({
          clinicId,
          patientId: patient.id,
          file,
          caption: photoCaption,
          userId: currentUserId,
        });
        added.push(saved);
      }
      setPhotos((prev) => [...added, ...prev]);
      setPhotoCaption('');
      onNotify?.(
        added.length > 1
          ? `تمت إضافة ${added.length} صور سريرية بنجاح`
          : 'تمت إضافة الصورة السريرية بنجاح'
      );
    } catch (err) {
      setPhotoError(
        err instanceof Error ? err.message : 'تعذر رفع الصورة السريرية.'
      );
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleDeletePhoto = async (photoId: string) => {
    await deletePatientPhoto(clinicId, patient.id, photoId);
    setPhotos((prev) => prev.filter((p) => p.id !== photoId));
    if (lightboxPhoto?.id === photoId) setLightboxPhoto(null);
    onNotify?.('تم حذف الصورة السريرية');
  };

  // Discount & Payments State
  const [discountMap, setDiscountMap] = useState<PatientDiscountMap>(() =>
    loadPatientDiscounts(clinicId, patient.id)
  );
  useEffect(() => {
    setDiscountMap(loadPatientDiscounts(clinicId, patient.id));
  }, [clinicId, patient.id]);

  const localPayments = useMemo(() => {
    if (propPayments) return propPayments;
    return loadPatientPayments(clinicId, patient.id);
  }, [propPayments, clinicId, patient.id]);

  // Add Treatment / Billing Item Modal State
  const [invModalOpen, setInvModalOpen] = useState(false);
  const [editingInv, setEditingInv] = useState<Invoice | null>(null);
  const [selectedPricingIdForInv, setSelectedPricingIdForInv] = useState('');
  const [invDescription, setInvDescription] = useState('');
  const [invTotal, setInvTotal] = useState('');
  const [invCurrency, setInvCurrency] = useState<'ل.س' | 'USD'>('ل.س');
  const [invLabRefCost, setInvLabRefCost] = useState<number>(0);
  const [savingInv, setSavingInv] = useState(false);
  const [invError, setInvError] = useState<string | null>(null);

  // New Overall Payment Modal State
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentAmountInput, setPaymentAmountInput] = useState('');
  const [paymentCurrency, setPaymentCurrency] = useState<'ل.س' | 'USD'>('ل.س');
  const [paymentNotesInput, setPaymentNotesInput] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  // Full Settlement Confirmation Dialog State
  const [settleDialogOpen, setSettleDialogOpen] = useState(false);
  const [settlingFull, setSettlingFull] = useState(false);

  // Patient PDF Export, Account Statement & Instant WhatsApp Send State
  const [exportingPdf, setExportingPdf] = useState(false);
  const [accountStatementOpen, setAccountStatementOpen] = useState(false);
  const [copiedWhatsApp, setCopiedWhatsApp] = useState(false);
  const copyFeedbackTimerRef = useRef<number | null>(null);
  const [labSyncPrompt, setLabSyncPrompt] = useState<LabSyncPromptContext | null>(
    null
  );
  const [exportingStatementPdf, setExportingStatementPdf] = useState(false);
  const [sendingWhatsApp, setSendingWhatsApp] = useState(false);
  const [waSendModal, setWaSendModal] = useState<{
    open: boolean;
    whatsappUrl: string;
    messageText: string;
    filename: string;
    pdfPublicUrl: string | null;
    shareFile?: File | null;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (copyFeedbackTimerRef.current !== null) {
        window.clearTimeout(copyFeedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!accountStatementOpen) {
      setCopiedWhatsApp(false);
    }
  }, [accountStatementOpen]);

  // Lab Order Modal State
  const [labModalOpen, setLabModalOpen] = useState(false);
  const [editingLab, setEditingLab] = useState<LabOrder | null>(null);
  const [selectedPricingIdForLab, setSelectedPricingIdForLab] = useState('');
  const [labName, setLabName] = useState('');
  const [workType, setWorkType] = useState('');
  const [toothNumbers, setToothNumbers] = useState('');
  const [shade, setShade] = useState('A2');
  const [dueDate, setDueDate] = useState('');
  const [labCost, setLabCost] = useState('');
  const [labPatientPriceInput, setLabPatientPriceInput] = useState('');
  const [labCurrency, setLabCurrency] = useState<'ل.س' | 'USD'>('ل.س');
  const [labStatus, setLabStatus] = useState<LabOrderStatus>('pending');
  const [labNotes, setLabNotes] = useState('');
  const [savingLab, setSavingLab] = useState(false);
  const [labError, setLabError] = useState<string | null>(null);

  const patientInvoices = useMemo(
    () => invoices.filter((inv) => inv.patient_id === patient.id),
    [invoices, patient.id]
  );

  const patientLabOrders = useMemo(
    () => labOrders.filter((o) => o.patient_id === patient.id),
    [labOrders, patient.id]
  );

  const patientAppointments = useMemo(
    () =>
      appointments
        .filter((a) => a.patient_id === patient.id)
        .sort(
          (a, b) =>
            new Date(b.appointment_time).getTime() -
            new Date(a.appointment_time).getTime()
        ),
    [appointments, patient.id]
  );

  // Build unified list of billable treatment items per currency without double-counting matched lab orders
  const billingBreakdown = useMemo(() => {
    type BillingLineItem = {
      key: string;
      sourceType: 'invoice' | 'lab';
      sourceId: string;
      description: string;
      sublabel: string;
      price: number;
      currency: 'ل.س' | 'USD';
      createdAt: string;
      invoiceRecord?: Invoice;
      ackMeta?: ActionConfirmationMeta | null;
    };

    const items: BillingLineItem[] = [];
    const matchedInvoiceIds = new Set<string>();
    const invoicePaidByCurrency: Record<'ل.س' | 'USD', number> = {
      'ل.س': 0,
      USD: 0,
    };

    for (const order of patientLabOrders) {
      if (order.status === 'cancelled') continue;
      const resolved = resolveLabOrderPatientPrice(
        order,
        pricingList,
        labPricingMetaMap,
        labCurrencyMap
      );
      if (resolved.price === null || resolved.price <= 0) continue;
      if (!isOwner && !resolved.isPatientPrice) continue;

      const workNorm = (order.work_type || '').trim().toLowerCase();
      const matchedNameNorm = (resolved.matchedPricing?.name || '')
        .trim()
        .toLowerCase();

      const linkedInv = patientInvoices.find((inv) => {
        if (matchedInvoiceIds.has(inv.id)) return false;
        const invCur = normalizeCurrency(invoiceCurrencyMap[inv.id]);
        if (invCur !== resolved.currency) return false;
        const descNorm = (inv.description || '').trim().toLowerCase();
        if (!descNorm) return false;
        return (
          (workNorm !== '' &&
            (descNorm === workNorm || descNorm.includes(workNorm))) ||
          (matchedNameNorm !== '' &&
            (descNorm === matchedNameNorm || descNorm.includes(matchedNameNorm)))
        );
      });

      if (linkedInv) {
        matchedInvoiceIds.add(linkedInv.id);
        const invTot = Number(linkedInv.total_amount) || 0;
        const invPaid = Number(linkedInv.paid_amount) || 0;
        const effectiveTotal =
          resolved.isPatientPrice &&
          order.cost !== null &&
          order.cost !== undefined &&
          invTot === Number(order.cost)
            ? resolved.price
            : invTot;
        invoicePaidByCurrency[resolved.currency] += invPaid;
        items.push({
          key: `inv:${linkedInv.id}`,
          sourceType: 'invoice',
          sourceId: linkedInv.id,
          description: linkedInv.description || order.work_type,
          sublabel: `معمل: ${order.lab_name} · ${formatDateAr(linkedInv.created_at)}`,
          price: effectiveTotal,
          currency: resolved.currency,
          createdAt: linkedInv.created_at,
          invoiceRecord: linkedInv,
          ackMeta: resolveRecordAckMeta(
            linkedInv,
            'invoice',
            ackMetaMap,
            profileMap
          ),
        });
      } else {
        items.push({
          key: `lab:${order.id}`,
          sourceType: 'lab',
          sourceId: order.id,
          description: order.work_type,
          sublabel: `عمل مخبري (${order.lab_name})${
            order.tooth_numbers ? ` · أسنان ${order.tooth_numbers}` : ''
          }`,
          price: resolved.price,
          currency: resolved.currency,
          createdAt: order.created_at,
        });
      }
    }

    for (const inv of patientInvoices) {
      if (matchedInvoiceIds.has(inv.id)) continue;
      const cur = normalizeCurrency(invoiceCurrencyMap[inv.id]);
      invoicePaidByCurrency[cur] += Number(inv.paid_amount) || 0;
      items.push({
        key: `inv:${inv.id}`,
        sourceType: 'invoice',
        sourceId: inv.id,
        description: inv.description || 'معالجة سنية',
        sublabel: formatDateAr(inv.created_at),
        price: Number(inv.total_amount) || 0,
        currency: cur,
        createdAt: inv.created_at,
        invoiceRecord: inv,
        ackMeta: resolveRecordAckMeta(inv, 'invoice', ackMetaMap, profileMap),
      });
    }

    items.sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    const sypItems = items.filter((i) => i.currency === 'ل.س');
    const usdItems = items.filter((i) => i.currency === 'USD');
    const sypPayments = localPayments.filter((p) => p.currency === 'ل.س');
    const usdPayments = localPayments.filter((p) => p.currency === 'USD');

    const subtotalSyp = sypItems.reduce((sum, i) => sum + i.price, 0);
    const subtotalUsd = usdItems.reduce((sum, i) => sum + i.price, 0);

    const rawDiscount =
      discountMap['ل.س'] ?? discountMap.USD ?? 0;
    const discountPercent = Math.min(100, Math.max(0, Number(rawDiscount) || 0));

    const discountValueSyp = subtotalSyp * (discountPercent / 100);
    const discountValueUsd = subtotalUsd * (discountPercent / 100);
    const discountedTotalSyp = Math.max(0, subtotalSyp - discountValueSyp);
    const discountedTotalUsd = Math.max(0, subtotalUsd - discountValueUsd);

    const paymentsRecordedSyp = sypPayments.reduce(
      (sum, p) => sum + (Number(p.amount) || 0),
      0
    );
    const paymentsRecordedUsd = usdPayments.reduce(
      (sum, p) => sum + (Number(p.amount) || 0),
      0
    );

    const legacyInvoicePaidSyp = Math.max(
      0,
      invoicePaidByCurrency['ل.س'] - paymentsRecordedSyp
    );
    const legacyInvoicePaidUsd = Math.max(
      0,
      invoicePaidByCurrency.USD - paymentsRecordedUsd
    );

    const totalPaidSyp = paymentsRecordedSyp + legacyInvoicePaidSyp;
    const totalPaidUsd = paymentsRecordedUsd + legacyInvoicePaidUsd;

    let remainingSyp = Math.max(0, discountedTotalSyp - totalPaidSyp);
    let remainingUsd = Math.max(0, discountedTotalUsd - totalPaidUsd);

    // Cross-currency payment offset when an exchange rate is known (e.g. paid in SYP toward a USD balance)
    if (effectiveExchangeRate && effectiveExchangeRate > 0) {
      const surplusSyp = Math.max(0, totalPaidSyp - discountedTotalSyp);
      const surplusUsd = Math.max(0, totalPaidUsd - discountedTotalUsd);
      if (surplusSyp > 0 && remainingUsd > 0) {
        remainingUsd = Math.max(0, remainingUsd - surplusSyp / effectiveExchangeRate);
      }
      if (surplusUsd > 0 && remainingSyp > 0) {
        remainingSyp = Math.max(0, remainingSyp - surplusUsd * effectiveExchangeRate);
      }
    }

    remainingSyp = Math.round(remainingSyp * 100) / 100;
    remainingUsd = Math.round(remainingUsd * 100) / 100;
    if (remainingSyp < 1 && remainingSyp > 0) remainingSyp = 0;
    if (remainingUsd < 0.01 && remainingUsd > 0) remainingUsd = 0;

    return {
      items,
      payments: localPayments,
      subtotalSyp,
      subtotalUsd,
      discountPercent,
      discountValueSyp,
      discountValueUsd,
      discountedTotalSyp,
      discountedTotalUsd,
      totalPaidSyp,
      totalPaidUsd,
      legacyInvoicePaidSyp,
      legacyInvoicePaidUsd,
      remainingSyp,
      remainingUsd,
      hasAnyRemaining: remainingSyp > 0 || remainingUsd > 0,
    };
  }, [
    ackMetaMap,
    discountMap,
    effectiveExchangeRate,
    invoiceCurrencyMap,
    isOwner,
    labCurrencyMap,
    labPricingMetaMap,
    localPayments,
    patientInvoices,
    patientLabOrders,
    pricingList,
    profileMap,
  ]);

  const openConverterModal = (params: {
    amount: number;
    fromCurrency: 'ل.س' | 'USD';
    contextLabel: string;
    target: 'summary' | 'payment_modal';
  }) => {
    setConverterState({
      open: true,
      initialAmount: params.amount,
      initialFromCurrency: params.fromCurrency,
      contextLabel: params.contextLabel,
      target: params.target,
    });
  };

  const handleApplyConversion = (result: CurrencyConversionResult) => {
    setSessionExchangeRate(result.rateUsed);
    if (converterState.target === 'payment_modal') {
      setPaymentAmountInput(formatEditableNumberInput(result.convertedAmount));
      setPaymentCurrency(result.toCurrency);
      setPaymentError(null);
      onNotify?.(
        `تم تحويل الدفعة إلى ${formatCurrency(
          result.convertedAmount,
          result.toCurrency
        )} بسعر صرف ${formatNumberEn(result.rateUsed)}`
      );
      return;
    }

    setPreferredConvertedTarget(result.toCurrency);
    onNotify?.(
      `${formatCurrency(result.originalAmount, result.fromCurrency)} = ${formatCurrency(
        result.convertedAmount,
        result.toCurrency
      )} (سعر الصرف: ${formatNumberEn(result.rateUsed)})`
    );
  };

  const formatUnifiedPair = (sypVal: number, usdVal: number) => {
    const hasSyp = Math.abs(sypVal) > 0.001;
    const hasUsd = Math.abs(usdVal) > 0.001;
    if (hasSyp && hasUsd) {
      return `${formatCurrency(sypVal, 'ل.س')} + ${formatCurrency(usdVal, 'USD')}`;
    }
    if (hasUsd) {
      return formatCurrency(usdVal, 'USD');
    }
    return formatCurrency(sypVal, 'ل.س');
  };

  const getUnifiedEquivalent = (sypVal: number, usdVal: number) => {
    if (!effectiveExchangeRate || effectiveExchangeRate <= 0) return null;
    const hasSyp = Math.abs(sypVal) > 0.001;
    const hasUsd = Math.abs(usdVal) > 0.001;
    if (!hasSyp && !hasUsd) return null;

    const target: 'ل.س' | 'USD' =
      preferredConvertedTarget || (hasUsd && !hasSyp ? 'ل.س' : 'ل.س');
    if (target === 'USD') {
      const totalInUsd = usdVal + sypVal / effectiveExchangeRate;
      return {
        amount: Math.round(totalInUsd * 100) / 100,
        currency: 'USD' as const,
      };
    }
    const totalInSyp = sypVal + usdVal * effectiveExchangeRate;
    return {
      amount: Math.round(totalInSyp),
      currency: 'ل.س' as const,
    };
  };

  const getPrimarySwapTarget = (sypVal: number, usdVal: number) => {
    if (usdVal > 0 && (preferredConvertedTarget === 'ل.س' || sypVal <= 0)) {
      return {amount: usdVal, currency: 'USD' as const};
    }
    if (sypVal > 0) {
      return {amount: sypVal, currency: 'ل.س' as const};
    }
    return {amount: usdVal > 0 ? usdVal : 0, currency: 'USD' as const};
  };

  const handleDiscountChange = (rawVal: number) => {
    savePatientDiscount(clinicId, patient.id, 'USD', rawVal);
    const next = savePatientDiscount(clinicId, patient.id, 'ل.س', rawVal);
    setDiscountMap(next);
  };

  // --- Treatment Item Modal Handlers ---
  const openCreateInvoice = () => {
    setEditingInv(null);
    setSelectedPricingIdForInv('');
    setInvDescription('');
    setInvTotal('');
    setInvCurrency(
      billingBreakdown.subtotalUsd > 0 && billingBreakdown.subtotalSyp === 0
        ? 'USD'
        : 'ل.س'
    );
    setInvLabRefCost(0);
    setInvError(null);
    setInvModalOpen(true);
  };

  const openEditInvoice = (inv: Invoice) => {
    setEditingInv(inv);
    setSelectedPricingIdForInv('');
    setInvDescription(inv.description || '');
    setInvTotal(formatEditableNumberInput(inv.total_amount ?? 0));
    setInvCurrency(normalizeCurrency(invoiceCurrencyMap[inv.id]));
    setInvLabRefCost(0);
    setInvError(null);
    setInvModalOpen(true);
  };

  const handleSelectInvPricing = (pricingId: string) => {
    setSelectedPricingIdForInv(pricingId);
    const found = pricingList.find((p) => p.id === pricingId);
    if (!found) {
      setInvLabRefCost(0);
      return;
    }
    setInvDescription(found.name);
    setInvTotal(formatEditableNumberInput(found.patient_price ?? 0));
    setInvCurrency(normalizeCurrency(found.currency));
    setInvLabRefCost(isOwner ? Number(found.lab_cost) || 0 : 0);
  };

  const handleInvSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = parseStrictNumber(invTotal);
    if (Number.isNaN(t) || t <= 0) {
      setInvError('يرجى إدخال مبلغ صحيح.');
      return;
    }
    setSavingInv(true);
    setInvError(null);
    const prevEditingInv = editingInv;
    try {
      const nextDescription = invDescription.trim() || null;
      const existingPaid = prevEditingInv
        ? Number(prevEditingInv.paid_amount) || 0
        : 0;
      const derivedStatus =
        existingPaid >= t ? 'paid' : existingPaid > 0 ? 'partial' : 'unpaid';
      const saved = await onSaveInvoice(
        {
          patient_id: patient.id,
          description: nextDescription,
          total_amount: t,
          paid_amount: Math.min(t, existingPaid),
          status: derivedStatus,
        },
        prevEditingInv?.id
      );
      setInvoiceCurrencyMap(
        saveRecordCurrency(INVOICE_CURRENCY_KEY, saved.id, invCurrency)
      );
      setInvModalOpen(false);

      if (prevEditingInv) {
        const descChanged =
          (prevEditingInv.description || '').trim() !== (nextDescription || '');
        const totalChanged =
          Math.abs((Number(prevEditingInv.total_amount) || 0) - t) > 0.001;
        if (descChanged || totalChanged) {
          const toothTokens = extractToothNumbersList(
            `${nextDescription || ''} ${prevEditingInv.description || ''}`
          );
          const firstTooth = toothTokens.length > 0 ? Number(toothTokens[0]) : null;
          const matches = findLinkedLabRecords({
            patientId: patient.id,
            patientName: patient.full_name,
            toothNumber: Number.isFinite(firstTooth) ? firstTooth : null,
            treatmentNames: [prevEditingInv.description, nextDescription],
            labOrders,
            labPayments,
          });
          if (matches.hasMatches) {
            setLabSyncPrompt({
              actionType: 'edit',
              patientName: patient.full_name,
              toothNumber: Number.isFinite(firstTooth) ? firstTooth : null,
              treatmentLabel:
                nextDescription || prevEditingInv.description || 'معالجة سنية',
              newTreatmentName: nextDescription,
              linkedOrders: matches.linkedOrders,
              linkedPayments: matches.linkedPayments,
            });
          }
        }
      }
    } catch (err) {
      setInvError(err instanceof Error ? err.message : 'تعذر حفظ البند.');
    } finally {
      setSavingInv(false);
    }
  };

  // --- Overall Payment & Settlement Handlers ---
  const openNewPaymentModal = () => {
    const preferUsd =
      billingBreakdown.remainingUsd > 0 && billingBreakdown.remainingSyp === 0;
    const defaultCur: 'ل.س' | 'USD' = preferUsd ? 'USD' : 'ل.س';
    const defaultRem = preferUsd
      ? billingBreakdown.remainingUsd
      : billingBreakdown.remainingSyp;
    setPaymentCurrency(defaultCur);
    setPaymentAmountInput(
      defaultRem > 0 ? formatEditableNumberInput(defaultRem) : ''
    );
    setPaymentNotesInput('');
    setPaymentError(null);
    setPaymentModalOpen(true);
  };

  const remainingAllowedInPaymentCurrency = useMemo(() => {
    const rate = effectiveExchangeRate;
    if (paymentCurrency === 'ل.س') {
      return (
        billingBreakdown.remainingSyp +
        (rate && rate > 0 ? billingBreakdown.remainingUsd * rate : 0)
      );
    }
    return (
      billingBreakdown.remainingUsd +
      (rate && rate > 0 ? billingBreakdown.remainingSyp / rate : 0)
    );
  }, [billingBreakdown, effectiveExchangeRate, paymentCurrency]);

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseStrictNumber(paymentAmountInput);
    if (!Number.isFinite(amt) || amt <= 0) {
      setPaymentError('يرجى إدخال قيمة دفعة أكبر من صفر.');
      return;
    }
    if (
      billingBreakdown.hasAnyRemaining &&
      remainingAllowedInPaymentCurrency > 0 &&
      amt > remainingAllowedInPaymentCurrency + (paymentCurrency === 'USD' ? 0.5 : 500)
    ) {
      setPaymentError(
        `المبلغ المدخل يتجاوز إجمالي المتبقي (${formatCurrency(
          Math.round(remainingAllowedInPaymentCurrency * 100) / 100,
          paymentCurrency
        )}).`
      );
      return;
    }
    setSavingPayment(true);
    setPaymentError(null);
    try {
      await onRecordPayment({
        patientId: patient.id,
        amount: amt,
        currency: paymentCurrency,
        notes: paymentNotesInput.trim() || undefined,
        isFullSettlement:
          remainingAllowedInPaymentCurrency > 0 &&
          Math.abs(amt - remainingAllowedInPaymentCurrency) <
            (paymentCurrency === 'USD' ? 0.05 : 10),
      });
      setPaymentModalOpen(false);
    } catch (err) {
      setPaymentError(
        err instanceof Error ? err.message : 'تعذر تسجيل الدفعة.'
      );
    } finally {
      setSavingPayment(false);
    }
  };

  const handleConfirmFullSettlement = async () => {
    if (!billingBreakdown.hasAnyRemaining) return;
    setSettlingFull(true);
    try {
      if (billingBreakdown.remainingSyp > 0) {
        await onRecordPayment({
          patientId: patient.id,
          amount: billingBreakdown.remainingSyp,
          currency: 'ل.س',
          notes: 'تسديد كامل الحساب',
          isFullSettlement: true,
        });
      }
      if (billingBreakdown.remainingUsd > 0) {
        await onRecordPayment({
          patientId: patient.id,
          amount: billingBreakdown.remainingUsd,
          currency: 'USD',
          notes: 'تسديد كامل الحساب',
          isFullSettlement: true,
        });
      }
      setSettleDialogOpen(false);
    } finally {
      setSettlingFull(false);
    }
  };

  // --- Lab Order Quick Modal Handlers ---
  const openCreateLabOrder = () => {
    setEditingLab(null);
    setSelectedPricingIdForLab('');
    setLabName('');
    setWorkType('');
    setToothNumbers('');
    setShade('A2');
    setDueDate('');
    setLabCost('');
    setLabPatientPriceInput('');
    setLabCurrency('ل.س');
    setLabStatus('pending');
    setLabNotes('');
    setLabError(null);
    setLabModalOpen(true);
  };

  const openEditLabOrder = (order: LabOrder) => {
    const resolved = resolveLabOrderPatientPrice(
      order,
      pricingList,
      labPricingMetaMap,
      labCurrencyMap
    );
    const existingMeta = labPricingMetaMap[order.id];
    setEditingLab(order);
    setSelectedPricingIdForLab(
      resolved.matchedPricing?.id || existingMeta?.pricingId || ''
    );
    setLabName(order.lab_name);
    setWorkType(order.work_type);
    setToothNumbers(order.tooth_numbers || '');
    setShade(order.shade || '');
    setDueDate(order.due_date || '');
    setLabCost(
      order.cost !== null && order.cost !== undefined
        ? formatEditableNumberInput(order.cost)
        : ''
    );
    setLabPatientPriceInput(
      resolved.price !== null ? formatEditableNumberInput(resolved.price) : ''
    );
    setLabCurrency(resolved.currency);
    setLabStatus((order.status as LabOrderStatus) || 'pending');
    setLabNotes(order.notes || '');
    setLabError(null);
    setLabModalOpen(true);
  };

  const handleSelectLabPricing = (pricingId: string) => {
    setSelectedPricingIdForLab(pricingId);
    const found = pricingList.find((p) => p.id === pricingId);
    if (!found) return;
    setWorkType(found.name);
    if (isOwner) {
      setLabCost(formatEditableNumberInput(found.lab_cost ?? 0));
    }
    setLabPatientPriceInput(formatEditableNumberInput(found.patient_price ?? 0));
    setLabCurrency(normalizeCurrency(found.currency));
  };

  const handleLabSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!labName.trim() || !workType.trim()) {
      setLabError('يرجى إدخال اسم المعمل ونوع العمل.');
      return;
    }
    setSavingLab(true);
    setLabError(null);
    try {
      const parsedLabCost = parseStrictNumber(labCost);
      const saved = await onSaveLabOrder(
        {
          patient_id: patient.id,
          lab_name: labName.trim(),
          work_type: workType.trim(),
          tooth_numbers: toothNumbers.trim() || null,
          shade: shade.trim() || null,
          due_date: dueDate || null,
          cost:
            isOwner && labCost.trim() !== '' && Number.isFinite(parsedLabCost)
              ? parsedLabCost
              : null,
          currency: labCurrency,
          status: labStatus,
          notes: labNotes.trim() || null,
        },
        editingLab?.id
      );
      setLabCurrencyMap(
        saveRecordCurrency(LAB_CURRENCY_KEY, saved.id, labCurrency)
      );

      const numericPatientPrice = parseStrictNumber(labPatientPriceInput);
      const nextMetaMap = {...labPricingMetaMap};
      if (
        labPatientPriceInput.trim() !== '' &&
        !Number.isNaN(numericPatientPrice) &&
        numericPatientPrice >= 0
      ) {
        nextMetaMap[saved.id] = {
          pricingId: selectedPricingIdForLab || undefined,
          patientPrice: numericPatientPrice,
          currency: labCurrency,
        };
      } else {
        delete nextMetaMap[saved.id];
      }
      setLabPricingMetaMap(nextMetaMap);
      setStoredJson(LAB_PRICING_META_KEY, nextMetaMap);

      setLabModalOpen(false);
    } catch (err) {
      setLabError(
        err instanceof Error ? err.message : 'تعذر حفظ العمل المخبري.'
      );
    } finally {
      setSavingLab(false);
    }
  };

  const invEstimatedProfit = parseSafeNumber(invTotal, 0) - invLabRefCost;
  const labEstimatedProfit =
    labPatientPriceInput.trim() !== '' && labCost.trim() !== ''
      ? parseSafeNumber(labPatientPriceInput, 0) - parseSafeNumber(labCost, 0)
      : null;

  const statementPayments: AccountStatementPaymentItem[] = useMemo(() => {
    if (!canManagePayments) return [];
    const sorted = [...billingBreakdown.payments].sort(
      (a, b) =>
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );
    const list: AccountStatementPaymentItem[] = sorted.map((pay) => ({
      date: pay.created_at,
      amount: Number(pay.amount) || 0,
      currency: pay.currency,
    }));

    // Include any legacy invoice payments not yet logged as standalone PatientPayment entries
    // without exposing treatment descriptions or tooth numbers.
    if (billingBreakdown.legacyInvoicePaidSyp > 0) {
      const firstSypInvDate =
        patientInvoices
          .filter(
            (inv) =>
              normalizeCurrency(invoiceCurrencyMap[inv.id]) === 'ل.س' &&
              Number(inv.paid_amount) > 0
          )
          .sort(
            (a, b) =>
              new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
          )[0]?.created_at || new Date().toISOString();
      list.unshift({
        date: firstSypInvDate,
        amount: billingBreakdown.legacyInvoicePaidSyp,
        currency: 'ل.س',
      });
    }
    if (billingBreakdown.legacyInvoicePaidUsd > 0) {
      const firstUsdInvDate =
        patientInvoices
          .filter(
            (inv) =>
              normalizeCurrency(invoiceCurrencyMap[inv.id]) === 'USD' &&
              Number(inv.paid_amount) > 0
          )
          .sort(
            (a, b) =>
              new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
          )[0]?.created_at || new Date().toISOString();
      list.unshift({
        date: firstUsdInvDate,
        amount: billingBreakdown.legacyInvoicePaidUsd,
        currency: 'USD',
      });
    }

    return list;
  }, [
    billingBreakdown.legacyInvoicePaidSyp,
    billingBreakdown.legacyInvoicePaidUsd,
    billingBreakdown.payments,
    canManagePayments,
    invoiceCurrencyMap,
    patientInvoices,
  ]);

  const statementFinancialSummary: PdfFinancialSummary | null = useMemo(() => {
    if (!canManagePayments) return null;
    return {
      subtotalSyp: billingBreakdown.subtotalSyp,
      subtotalUsd: billingBreakdown.subtotalUsd,
      discountPercent: billingBreakdown.discountPercent,
      discountValueSyp: billingBreakdown.discountValueSyp,
      discountValueUsd: billingBreakdown.discountValueUsd,
      discountedTotalSyp: billingBreakdown.discountedTotalSyp,
      discountedTotalUsd: billingBreakdown.discountedTotalUsd,
      totalPaidSyp: billingBreakdown.totalPaidSyp,
      totalPaidUsd: billingBreakdown.totalPaidUsd,
      remainingSyp: billingBreakdown.remainingSyp,
      remainingUsd: billingBreakdown.remainingUsd,
    };
  }, [billingBreakdown, canManagePayments]);

  const buildPdfPayload = () => ({
    patient,
    clinic,
    clinicSettings,
    clinicDisplayName,
    chartEntries,
    appointments: patientAppointments,
    items: billingBreakdown.items.map((item) => ({
      description: item.description,
      sublabel: item.sublabel,
      price: item.price,
      currency: item.currency,
    })),
    financialSummary: statementFinancialSummary,
  });

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const {blob, filename} = await generatePatientPdfReport(buildPdfPayload());
      downloadPdfBlob(blob, filename);
      onNotify?.(`تم تصدير تقرير PDF للمريض (${filename})`);
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'تعذر إنشاء ملف PDF للمريض.'
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const handleCopyAccountStatement = async () => {
    if (!statementFinancialSummary) return;
    const text = buildAccountStatementText({
      patientName: patient.full_name,
      payments: statementPayments,
      financialSummary: statementFinancialSummary,
    });
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied && typeof document !== 'undefined') {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        textarea.style.pointerEvents = 'none';
        document.body.appendChild(textarea);
        textarea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setCopiedWhatsApp(true);
      if (copyFeedbackTimerRef.current !== null) {
        window.clearTimeout(copyFeedbackTimerRef.current);
      }
      copyFeedbackTimerRef.current = window.setTimeout(() => {
        setCopiedWhatsApp(false);
      }, 2500);
      onNotify?.('تم النسخ');
    } else {
      onNotify?.('تعذر النسخ التلقائي، يمكنك تحديد النص ونسخه.');
    }
  };

  const handleShareAccountStatementWhatsApp = () => {
    if (!statementFinancialSummary) return;
    const text = buildAccountStatementText({
      patientName: patient.full_name,
      payments: statementPayments,
      financialSummary: statementFinancialSummary,
    });
    const directUrl = patient.phone?.trim()
      ? buildWhatsAppTextLink({
          phone: patient.phone,
          text,
          appType: clinicSettings?.whatsapp_app_type || 'auto',
        })
      : null;
    const whatsappUrl =
      directUrl || `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
    launchWhatsAppUrl(whatsappUrl);
  };

  const handleExportAccountStatementPdf = async () => {
    if (!statementFinancialSummary) return;
    setExportingStatementPdf(true);
    try {
      const {blob, filename} = await generateAccountStatementPdf({
        patientName: patient.full_name,
        payments: statementPayments,
        financialSummary: statementFinancialSummary,
      });
      downloadPdfBlob(blob, filename);
      onNotify?.(`تم تصدير كشف الحساب بصيغة PDF (${filename})`);
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'تعذر إنشاء ملف PDF لكشف الحساب.'
      );
    } finally {
      setExportingStatementPdf(false);
    }
  };

  const launchWhatsAppUrl = (url: string) => {
    const link = document.createElement('a');
    link.href = url;
    if (!url.startsWith('intent://') && !url.startsWith('whatsapp://')) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleSendPdfViaWhatsApp = async () => {
    if (!patient.phone?.trim()) {
      onNotify?.('يرجى إضافة رقم هاتف المريض أولاً لإرسال التقرير عبر واتساب.');
      return;
    }
    setSendingWhatsApp(true);
    try {
      const payload = buildPdfPayload();
      const {file, blob, filename} = await generatePatientPdfReport(payload);

      // Immediately download PDF so it is ready on device
      downloadPdfBlob(blob, filename);

      // Best-effort quick storage upload so a direct PDF link can be included if bucket exists
      const publicUrl = await Promise.race([
        uploadPatientPdfBestEffort(clinicId, patient.id, file),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
      ]);

      const messageText = buildPatientWhatsAppSummaryText({
        patient,
        clinicDisplayName,
        clinicPhone: clinicSettings?.whatsapp_number || clinic?.phone,
        clinicAddress: clinicSettings?.clinic_address || clinic?.address,
        chartEntriesCount: chartEntries.length,
        financialSummary: payload.financialSummary,
        pdfPublicUrl: publicUrl,
      });

      const whatsappUrl = buildWhatsAppTextLink({
        phone: patient.phone,
        text: messageText,
        appType: clinicSettings?.whatsapp_app_type || 'auto',
      });

      if (!whatsappUrl) {
        onNotify?.('تم تنزيل ملف PDF بنجاح، ولكن رقم هاتف المريض غير صالح لواتساب.');
        return;
      }

      launchWhatsAppUrl(whatsappUrl);

      setWaSendModal({
        open: true,
        whatsappUrl,
        messageText,
        filename,
        pdfPublicUrl: publicUrl,
        shareFile: file,
      });
      onNotify?.(`تم تنزيل ${filename} وفتح واتساب المريض`);
    } catch (err) {
      onNotify?.(
        err instanceof Error
          ? err.message
          : 'تعذر تجهيز تقرير PDF للإرسال عبر واتساب.'
      );
    } finally {
      setSendingWhatsApp(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Patient Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label={backLabel}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold shrink-0 transition-colors"
            >
              <ArrowRight className="w-4 h-4 text-teal-700" />
              <span>{backLabel}</span>
            </button>
            <div className="min-w-0">
              <h2 className="text-xl font-bold text-slate-900 truncate">
                {patient.full_name}
              </h2>
              <div className="flex items-center flex-wrap gap-2 text-xs text-slate-500 mt-1">
                <span>{patient.gender === 'female' ? 'أنثى' : 'ذكر'}</span>
                {patient.phone && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums inline-flex items-center gap-1 text-slate-700">
                      <Phone className="w-3 h-3 text-teal-600" />
                      {patient.phone}
                    </span>
                  </>
                )}
                {patient.birth_date && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      الميلاد: {formatDateAr(patient.birth_date)}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenChart(patient.id)}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap"
            >
              <Stethoscope className="w-4 h-4 text-teal-600" />
              <span>مخطط الأسنان الكامل</span>
            </button>
            {canViewLab && (
              <button
                type="button"
                onClick={openCreateLabOrder}
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-teal-200 bg-teal-50 text-xs font-semibold text-teal-800 hover:bg-teal-100 flex items-center gap-1.5 whitespace-nowrap"
              >
                <FlaskConical className="w-4 h-4" />
                <span>+ عمل مخبري</span>
              </button>
            )}
            {canManagePayments && (
              <button
                type="button"
                onClick={openCreateInvoice}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة معالجة / بند</span>
              </button>
            )}
          </div>
        </div>

        {/* Prominent PDF Report & Instant WhatsApp Action Bar */}
        <div className="rounded-xl bg-gradient-to-l from-teal-50/80 via-emerald-50/50 to-slate-50 border border-teal-200/80 p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold text-slate-900">
              تقرير المريض الطبي والمالي (PDF)
            </p>
            <p className="text-[11px] text-slate-600 mt-0.5">
              يتضمن شعار وبيانات العيادة، ملاحظات المريض، مخطط الأسنان والعلاجات، والملخص المالي.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={exportingPdf}
              onClick={handleExportPdf}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 text-white text-xs sm:text-sm font-semibold hover:bg-slate-800 disabled:opacity-60 inline-flex items-center gap-2 whitespace-nowrap shadow-xs transition-colors"
            >
              <FileDown className="w-4 h-4 text-teal-300" />
              <span>{exportingPdf ? 'جاري التصدير...' : 'تصدير PDF'}</span>
            </button>
            <button
              type="button"
              disabled={sendingWhatsApp}
              onClick={handleSendPdfViaWhatsApp}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs sm:text-sm font-semibold hover:bg-emerald-700 disabled:opacity-60 inline-flex items-center gap-2 whitespace-nowrap shadow-xs transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              <span>
                {sendingWhatsApp
                  ? 'جاري تجهيز التقرير...'
                  : 'تصدير وإرسال عبر واتساب'}
              </span>
            </button>
          </div>
        </div>

        {(patient.medical_history || patient.notes) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 text-xs">
            {patient.medical_history && (
              <div className="rounded-xl bg-amber-50/70 border border-amber-200/70 p-3 text-amber-900">
                <span className="font-semibold">التاريخ الطبي: </span>
                <span>{patient.medical_history}</span>
              </div>
            )}
            {patient.notes && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-slate-700">
                <span className="font-semibold">ملاحظات: </span>
                <span>{patient.notes}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Two Clean Tabs Navigation */}
      <div
        role="tablist"
        aria-label="أقسام ملف المريض"
        className="bg-white rounded-2xl border border-slate-200 p-1.5 flex items-center gap-1.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeProfileTab === 'treatment_chart'}
          onClick={() => setActiveProfileTab('treatment_chart')}
          className={`flex-1 min-h-[46px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-colors flex items-center justify-center gap-2 ${
            activeProfileTab === 'treatment_chart'
              ? 'bg-teal-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <Stethoscope className="w-4 h-4 shrink-0" />
          <span>المعالجة وتخطيط الأسنان</span>
        </button>

        {canManagePayments && (
          <button
            type="button"
            role="tab"
            aria-selected={activeProfileTab === 'billing_payments'}
            onClick={() => setActiveProfileTab('billing_payments')}
            className={`flex-1 min-h-[46px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-colors flex items-center justify-center gap-2 ${
              activeProfileTab === 'billing_payments'
                ? 'bg-teal-600 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Wallet className="w-4 h-4 shrink-0" />
            <span>الحساب والدفعات</span>
            {billingBreakdown.hasAnyRemaining && (
              <span
                className={`text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-lg ${
                  activeProfileTab === 'billing_payments'
                    ? 'bg-white/20 text-white'
                    : 'bg-rose-50 text-rose-700'
                }`}
              >
                {formatUnifiedPair(
                  billingBreakdown.remainingSyp,
                  billingBreakdown.remainingUsd
                )}
              </span>
            )}
          </button>
        )}
      </div>

      {/* TAB 1: المعالجة وتخطيط الأسنان */}
      {activeProfileTab === 'treatment_chart' && (
        <div className="space-y-6">
          {/* Voice & Smart Text Tooth Treatment Entry via AI */}
          {canUseAi && (
            <VoiceToothEntryCard
              patientId={patient.id}
              pricingList={pricingList}
              isOwner={isOwner}
              canManagePayments={canManagePayments}
              onSaveTooth={onSaveTooth}
              onSaveInvoice={canManagePayments ? onSaveInvoice : undefined}
              onNotify={onNotify}
            />
          )}

          {/* Interactive Dental Chart & Pricing Selector */}
          <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Stethoscope className="w-4 h-4 text-teal-600" />
                <h3 className="text-base font-bold text-slate-900">
                  مخطط الأسنان والعلاجات ({chartEntries.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onOpenChart(patient.id)}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                فتح بملء الشاشة
              </button>
            </div>

            <div className="p-4 sm:p-5">
              <DentalChartView
                embedded
                patients={[patient]}
                selectedPatientId={patient.id}
                onSelectPatient={() => {}}
                chartEntries={chartEntries}
                pricingList={pricingList}
                isOwner={isOwner}
                canManagePayments={canManagePayments}
                loadingChart={loadingChart}
                onSaveTooth={onSaveTooth}
                onResetTooth={onResetTooth}
                onSaveInvoice={canManagePayments ? onSaveInvoice : undefined}
                onNotify={onNotify}
                labOrders={labOrders}
                labPayments={labPayments}
                onSyncLabRecords={onSyncLabRecords}
                onOpenLabPayments={onOpenLabPayments}
              />
            </div>
          </section>

          {/* Clinical Photos Attachment / Import Section */}
          <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Images className="w-4 h-4 text-teal-600" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    الصور السريرية والأشعة ({photos.length})
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    أرفق صور الأسنان أو الأشعة من الهاتف أو الكاميرا مع إمكانية التكبير والمعاينة.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handlePhotoFilesSelected}
                  className="hidden"
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handlePhotoFilesSelected}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => cameraInputRef.current?.click()}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl border border-teal-200 bg-teal-50 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Camera className="w-4 h-4" />
                  <span>التقاط صورة</span>
                </button>
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => galleryInputRef.current?.click()}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ImagePlus className="w-4 h-4" />
                  <span>
                    {uploadingPhoto ? 'جاري الرفع...' : 'استيراد صورة'}
                  </span>
                </button>
              </div>
            </div>

            <div className="p-5 space-y-4">
              <div className="max-w-md">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  وصف اختياري للصورة قبل الاستيراد
                </label>
                <input
                  type="text"
                  value={photoCaption}
                  onChange={(e) => setPhotoCaption(e.target.value)}
                  placeholder="مثال: أشعة بانوراما، قبل العلاج، سن 21..."
                  className="w-full min-h-[40px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-xs focus:outline-none focus:border-teal-500 focus:bg-white"
                />
              </div>

              {photoError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                  {photoError}
                </div>
              )}

              {loadingPhotos ? (
                <div className="py-8 text-center text-xs text-slate-500 animate-pulse">
                  جاري تحميل الصور السريرية...
                </div>
              ) : photos.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 py-10 px-4 text-center">
                  <Images className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                  <p className="text-sm font-medium text-slate-700">
                    لا توجد صور سريرية مرفقة لهذا المريض بعد
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    استخدم أزرار الالتقاط أو الاستيراد أعلاه لإضافة صور الحالات والأشعة.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                  {photos.map((photo) => (
                    <div
                      key={photo.id}
                      className="group relative rounded-xl border border-slate-200 bg-slate-50 overflow-hidden flex flex-col"
                    >
                      <button
                        type="button"
                        onClick={() => setLightboxPhoto(photo)}
                        className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 focus:outline-none"
                      >
                        <img
                          src={photo.image_url}
                          alt={photo.caption || 'صورة سريرية'}
                          className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                        <span className="absolute bottom-2 left-2 w-7 h-7 rounded-lg bg-slate-900/70 text-white flex items-center justify-center opacity-85 group-hover:opacity-100">
                          <ZoomIn className="w-3.5 h-3.5" />
                        </span>
                      </button>

                      <div className="p-2.5 flex items-center justify-between gap-2 bg-white border-t border-slate-100">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-800 truncate">
                            {photo.caption || 'صورة سريرية'}
                          </p>
                          <p className="text-[10px] text-slate-400 tabular-nums mt-0.5">
                            {formatDateAr(photo.created_at)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeletePhoto(photo.id)}
                          aria-label="حذف الصورة"
                          className="min-h-[32px] min-w-[32px] rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 flex items-center justify-center shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Lab Orders & Appointments Summary inside Tab 1 */}
          {(canViewLab || canManageAppointments) && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {canViewLab && (
                <section
                  className={`${
                    canManageAppointments ? 'lg:col-span-7' : 'lg:col-span-12'
                  } bg-white rounded-2xl border border-slate-200 overflow-hidden`}
                >
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <FlaskConical className="w-4 h-4 text-teal-600" />
                      <h3 className="text-base font-bold text-slate-900">
                        أعمال المخبر للمريض ({patientLabOrders.length})
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={openCreateLabOrder}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-teal-50 text-teal-700 text-xs font-semibold hover:bg-teal-100 transition-colors"
                    >
                      + إضافة عمل مخبري
                    </button>
                  </div>

                  {patientLabOrders.length === 0 ? (
                    <p className="px-5 py-8 text-center text-sm text-slate-500">
                      لا توجد تيجان أو جسور أو أعمال مخبرية مسجلة لهذا المريض بعد.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {patientLabOrders.map((order) => {
                        const resolved = resolveLabOrderPatientPrice(
                          order,
                          pricingList,
                          labPricingMetaMap,
                          labCurrencyMap
                        );
                        const st =
                          LAB_STATUS_MAP[order.status] || LAB_STATUS_MAP.pending;
                        return (
                          <div
                            key={order.id}
                            className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center flex-wrap gap-2">
                                <span className="text-sm font-bold text-slate-900">
                                  {order.work_type}
                                </span>
                                <span
                                  className={`text-xs font-semibold px-2.5 py-0.5 rounded-lg ${st.bgClass} ${st.textClass}`}
                                >
                                  {st.label}
                                </span>
                              </div>
                              <div className="flex items-center flex-wrap gap-2 text-xs text-slate-500">
                                <span>المعمل: {order.lab_name}</span>
                                {order.tooth_numbers && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono">
                                      الأسنان: {order.tooth_numbers}
                                    </span>
                                  </>
                                )}
                                {order.shade && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono">
                                      اللون: {order.shade}
                                    </span>
                                  </>
                                )}
                                {order.due_date && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="tabular-nums">
                                      التسليم: {formatDateAr(order.due_date)}
                                    </span>
                                  </>
                                )}
                                {resolved.price !== null &&
                                  (isOwner || resolved.isPatientPrice) && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-mono tabular-nums font-semibold text-slate-800">
                                        السعر:{' '}
                                        {formatCurrency(
                                          resolved.price,
                                          resolved.currency
                                        )}
                                      </span>
                                    </>
                                  )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <select
                                aria-label="تحديث حالة العمل المخبري"
                                value={order.status}
                                onChange={(e) =>
                                  onQuickLabStatus(order.id, e.target.value)
                                }
                                className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:border-teal-500"
                              >
                                {Object.entries(LAB_STATUS_MAP).map(
                                  ([key, val]) => (
                                    <option key={key} value={key}>
                                      {val.label}
                                    </option>
                                  )
                                )}
                              </select>
                              <button
                                type="button"
                                onClick={() => openEditLabOrder(order)}
                                aria-label="تعديل العمل المخبري"
                                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {canManageAppointments && (
                <section
                  className={`${
                    canViewLab ? 'lg:col-span-5' : 'lg:col-span-12'
                  } bg-white rounded-2xl border border-slate-200 overflow-hidden`}
                >
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-teal-600" />
                    <h3 className="text-base font-bold text-slate-900">
                      مواعيد المريض ({patientAppointments.length})
                    </h3>
                  </div>
                  {patientAppointments.length === 0 ? (
                    <p className="px-5 py-8 text-center text-sm text-slate-500">
                      لا توجد مواعيد مسجلة لهذا المريض.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {patientAppointments.slice(0, 6).map((appt) => {
                        const st =
                          APPOINTMENT_STATUS_MAP[appt.status] ||
                          APPOINTMENT_STATUS_MAP.scheduled;
                        const ackMeta = resolveRecordAckMeta(
                          appt,
                          'appointment',
                          ackMetaMap,
                          profileMap
                        );
                        const canConfirm = canUserConfirmAction(
                          ackMeta,
                          currentUserId,
                          currentUserRole
                        );
                        return (
                          <div
                            key={appt.id}
                            className="px-5 py-3 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center flex-wrap gap-2">
                                <p className="text-xs font-semibold text-slate-900 tabular-nums">
                                  {formatDateAr(appt.appointment_time)} ·{' '}
                                  {formatTimeAr(appt.appointment_time)}
                                </p>
                                {doubleConfirmationEnabled && ackMeta && (
                                  <span
                                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-lg ${
                                      ackMeta.ack_status === 'confirmed'
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : 'bg-amber-50 text-amber-800'
                                    }`}
                                  >
                                    {ackMeta.ack_status === 'confirmed'
                                      ? 'مؤكّد'
                                      : 'بانتظار التأكيد'}
                                  </span>
                                )}
                              </div>
                              {appt.reason && (
                                <p className="text-xs text-slate-500 truncate mt-0.5">
                                  {appt.reason}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {doubleConfirmationEnabled && canConfirm && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onConfirmAction(
                                      'appointment',
                                      appt.id,
                                      patient.id
                                    )
                                  }
                                  className="min-h-[32px] px-2.5 py-1 rounded-lg bg-teal-600 text-white text-[11px] font-semibold hover:bg-teal-700"
                                >
                                  تأكيد
                                </button>
                              )}
                              <span
                                className={`text-[11px] font-semibold px-2 py-0.5 rounded-lg shrink-0 ${st.bgClass} ${st.textClass}`}
                              >
                                {st.label}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: الحساب والدفعات (عرض موحّد للعملتين + محوّل عملات ⇄) */}
      {activeProfileTab === 'billing_payments' && canManagePayments && (
        <div className="space-y-6">
          {/* Unified Account Summary + Bidirectional Converter (⇄) + Discount % + Overall Settlement */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  الحساب والدفعات الموحد (ل.س و USD)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  عرض شامل لكافة المعالجات والدفعات بجميع العملات مع إمكانية التحويل الفوري (⇄) بين الدولار والليرة السورية.
                </p>
                {effectiveExchangeRate && (
                  <p className="text-[11px] font-medium text-teal-700 mt-1 font-mono tabular-nums">
                    سعر الصرف المستخدم: 1 USD ={' '}
                    {formatNumberEn(effectiveExchangeRate)} ل.س
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setAccountStatementOpen(true)}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs sm:text-sm font-semibold hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Receipt className="w-4 h-4 text-teal-700" />
                  <span>كشف حساب</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const swapTarget = getPrimarySwapTarget(
                      billingBreakdown.remainingSyp > 0
                        ? billingBreakdown.remainingSyp
                        : billingBreakdown.subtotalSyp,
                      billingBreakdown.remainingUsd > 0
                        ? billingBreakdown.remainingUsd
                        : billingBreakdown.subtotalUsd
                    );
                    openConverterModal({
                      amount: swapTarget.amount,
                      fromCurrency: swapTarget.currency,
                      contextLabel: 'حساب المريض',
                      target: 'summary',
                    });
                  }}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-teal-200 bg-teal-50 text-teal-800 text-xs sm:text-sm font-semibold hover:bg-teal-100 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ArrowLeftRight className="w-4 h-4" />
                  <span>محوّل العملات ⇄</span>
                </button>
                <button
                  type="button"
                  onClick={openNewPaymentModal}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-teal-600 text-white text-xs sm:text-sm font-semibold hover:bg-teal-700 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة دفعة جديدة</span>
                </button>
                <button
                  type="button"
                  disabled={!billingBreakdown.hasAnyRemaining || settlingFull}
                  onClick={() => {
                    if (doubleConfirmationEnabled) {
                      setSettleDialogOpen(true);
                    } else {
                      void handleConfirmFullSettlement();
                    }
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs sm:text-sm font-semibold hover:bg-emerald-100 disabled:opacity-45 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {settlingFull ? 'جاري التسديد...' : 'تسديد كامل الحساب'}
                  </span>
                </button>
              </div>
            </div>

            {/* 4 Unified KPI Figures (SYP + USD Together with ⇄ Button) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {(
                [
                  {
                    label: 'المجموع الكلي',
                    syp: billingBreakdown.subtotalSyp,
                    usd: billingBreakdown.subtotalUsd,
                    boxClass: 'bg-slate-50 border-slate-200',
                    labelClass: 'text-slate-500',
                    valueClass: 'text-slate-900',
                  },
                  {
                    label: `بعد الحسم (${billingBreakdown.discountPercent}%)`,
                    syp: billingBreakdown.discountedTotalSyp,
                    usd: billingBreakdown.discountedTotalUsd,
                    boxClass: 'bg-teal-50/60 border-teal-200',
                    labelClass: 'text-teal-800',
                    valueClass: 'text-teal-900',
                  },
                  {
                    label: 'المدفوع',
                    syp: billingBreakdown.totalPaidSyp,
                    usd: billingBreakdown.totalPaidUsd,
                    boxClass: 'bg-emerald-50/60 border-emerald-200',
                    labelClass: 'text-emerald-700',
                    valueClass: 'text-emerald-700',
                  },
                  {
                    label: 'المتبقي',
                    syp: billingBreakdown.remainingSyp,
                    usd: billingBreakdown.remainingUsd,
                    boxClass: 'bg-rose-50/70 border-rose-200',
                    labelClass: 'text-rose-700',
                    valueClass: 'text-rose-700',
                  },
                ] as const
              ).map((kpi) => {
                const eq = getUnifiedEquivalent(kpi.syp, kpi.usd);
                const swapInit = getPrimarySwapTarget(kpi.syp, kpi.usd);
                return (
                  <div
                    key={kpi.label}
                    className={`rounded-xl border p-4 flex flex-col justify-between gap-2 ${kpi.boxClass}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className={`text-xs font-medium ${kpi.labelClass}`}>
                        {kpi.label}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          openConverterModal({
                            amount: swapInit.amount,
                            fromCurrency: swapInit.currency,
                            contextLabel: kpi.label,
                            target: 'summary',
                          })
                        }
                        title="تحويل العملة ⇄"
                        aria-label={`تحويل ${kpi.label} بين العملات`}
                        className="min-h-[28px] px-2 rounded-lg bg-white/90 border border-slate-200 text-slate-700 hover:border-teal-400 hover:text-teal-800 inline-flex items-center gap-1 text-[11px] font-bold transition-colors shrink-0"
                      >
                        <ArrowLeftRight className="w-3 h-3" />
                        <span>⇄</span>
                      </button>
                    </div>

                    <div>
                      <p
                        className={`text-base sm:text-lg font-bold tabular-nums leading-snug ${kpi.valueClass}`}
                      >
                        {formatUnifiedPair(kpi.syp, kpi.usd)}
                      </p>
                      {eq && (
                        <p className="text-[11px] font-mono tabular-nums text-slate-500 mt-1">
                          المعادل: ≈ {formatCurrency(eq.amount, eq.currency)}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Unified Percentage Discount Control ("حسم %") */}
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-white border border-slate-200 text-teal-700 flex items-center justify-center shrink-0">
                  <Percent className="w-4 h-4" />
                </span>
                <div>
                  <label
                    htmlFor="patient-discount-percent"
                    className="block text-sm font-bold text-slate-900"
                  >
                    حسم % على الحساب الكلي
                  </label>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    قيمة الحسم المخصومة:{' '}
                    <span className="font-semibold text-slate-800">
                      {formatUnifiedPair(
                        billingBreakdown.discountValueSyp,
                        billingBreakdown.discountValueUsd
                      )}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1">
                  {[0, 5, 10, 15, 20].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleDiscountChange(preset)}
                      className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-mono font-bold tabular-nums transition-colors ${
                        billingBreakdown.discountPercent === preset
                          ? 'bg-teal-600 border-teal-600 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {preset}%
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <input
                    id="patient-discount-percent"
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    dir="ltr"
                    value={billingBreakdown.discountPercent}
                    onChange={(e) =>
                      handleDiscountChange(Number(e.target.value))
                    }
                    className="w-20 min-h-[38px] px-2.5 rounded-xl border border-slate-200 bg-white text-sm font-mono font-bold text-center tabular-nums focus:outline-none focus:border-teal-500"
                  />
                  <span className="text-xs font-bold text-slate-600">%</span>
                </div>
              </div>
            </div>
          </section>

          {/* Two-Column Breakdown: Unified Treatments List & Unified Overall Payments Ledger */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Unified Treatments / Items List */}
            <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-teal-600" />
                  <h3 className="text-base font-bold text-slate-900">
                    قائمة المعالجات والبنود ({billingBreakdown.items.length})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={openCreateInvoice}
                  className="min-h-[36px] px-3 py-1 rounded-xl bg-teal-50 text-teal-700 text-xs font-semibold hover:bg-teal-100"
                >
                  + إضافة بند / معالجة
                </button>
              </div>

              {billingBreakdown.items.length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-slate-500">
                  لا توجد معالجات مسجلة لهذا المريض بعد.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {billingBreakdown.items.map((item) => {
                    const ackMeta = item.ackMeta;
                    const canConfirmItem =
                      item.sourceType === 'invoice' &&
                      canUserConfirmAction(
                        ackMeta,
                        currentUserId,
                        currentUserRole
                      );
                    const convertedLine =
                      effectiveExchangeRate && effectiveExchangeRate > 0
                        ? item.currency === 'USD'
                          ? {
                              amount: Math.round(item.price * effectiveExchangeRate),
                              currency: 'ل.س' as const,
                            }
                          : {
                              amount:
                                Math.round(
                                  (item.price / effectiveExchangeRate) * 100
                                ) / 100,
                              currency: 'USD' as const,
                            }
                        : null;

                    return (
                      <div
                        key={item.key}
                        className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/70"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center flex-wrap gap-2">
                            <p className="text-sm font-semibold text-slate-900">
                              {item.description}
                            </p>
                            {doubleConfirmationEnabled && ackMeta && (
                              <span
                                className={`text-[10px] font-semibold px-2 py-0.5 rounded-lg ${
                                  ackMeta.ack_status === 'confirmed'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-amber-50 text-amber-800'
                                }`}
                              >
                                {ackMeta.ack_status === 'confirmed'
                                  ? 'مؤكّد'
                                  : 'بانتظار التأكيد'}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {item.sublabel}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-left">
                            <span className="block text-sm font-mono font-bold text-slate-900 tabular-nums">
                              {formatCurrency(item.price, item.currency)}
                            </span>
                            {convertedLine && (
                              <span className="block text-[10px] font-mono tabular-nums text-slate-400">
                                ≈{' '}
                                {formatCurrency(
                                  convertedLine.amount,
                                  convertedLine.currency
                                )}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              openConverterModal({
                                amount: item.price,
                                fromCurrency: item.currency,
                                contextLabel: item.description,
                                target: 'summary',
                              })
                            }
                            title="تحويل السعر ⇄"
                            aria-label={`تحويل سعر ${item.description}`}
                            className="min-h-[32px] px-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:border-teal-400 hover:text-teal-700 inline-flex items-center justify-center text-xs font-bold"
                          >
                            ⇄
                          </button>
                          {doubleConfirmationEnabled && canConfirmItem && (
                            <button
                              type="button"
                              onClick={() =>
                                onConfirmAction(
                                  'invoice',
                                  item.sourceId,
                                  patient.id
                                )
                              }
                              className="min-h-[32px] px-2.5 py-1 rounded-lg bg-teal-600 text-white text-[11px] font-semibold hover:bg-teal-700"
                            >
                              تأكيد
                            </button>
                          )}
                          {item.invoiceRecord && (
                            <button
                              type="button"
                              onClick={() =>
                                openEditInvoice(item.invoiceRecord!)
                              }
                              aria-label="تعديل البند"
                              className="min-h-[32px] min-w-[32px] rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 flex items-center justify-center"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Unified Overall Payments Ledger with Two-Party Confirmation */}
            <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-teal-600" />
                  <h3 className="text-base font-bold text-slate-900">
                    سجل الدفعات ({billingBreakdown.payments.length})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={openNewPaymentModal}
                  className="text-xs font-semibold text-teal-700 hover:text-teal-800"
                >
                  + دفعة جديدة
                </button>
              </div>

              {billingBreakdown.payments.length === 0 &&
              billingBreakdown.legacyInvoicePaidSyp <= 0 &&
              billingBreakdown.legacyInvoicePaidUsd <= 0 ? (
                <p className="px-5 py-8 text-center text-sm text-slate-500">
                  لم يتم تسجيل دفعات مالية لهذا المريض حتى الآن.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {(billingBreakdown.legacyInvoicePaidSyp > 0 ||
                    billingBreakdown.legacyInvoicePaidUsd > 0) && (
                    <div className="px-5 py-3.5 flex items-center justify-between gap-2 bg-slate-50/70">
                      <div>
                        <p className="text-xs font-semibold text-slate-800">
                          دفعات مسجلة سابقاً على الفواتير
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          مدرجة ضمن إجمالي المدفوع
                        </p>
                      </div>
                      <span className="text-sm font-mono font-bold text-emerald-700 tabular-nums">
                        {formatUnifiedPair(
                          billingBreakdown.legacyInvoicePaidSyp,
                          billingBreakdown.legacyInvoicePaidUsd
                        )}
                      </span>
                    </div>
                  )}

                  {billingBreakdown.payments.map((pay) => {
                    const creatorProf = pay.created_by
                      ? profileMap.get(pay.created_by)
                      : undefined;
                    const ackMeta: ActionConfirmationMeta = {
                      created_by: pay.created_by || '',
                      created_by_name:
                        pay.created_by_name || creatorProf?.full_name || null,
                      created_by_role:
                        pay.created_by_role || creatorProf?.role || null,
                      ack_status: pay.ack_status,
                      acknowledged_by: pay.acknowledged_by,
                      acknowledged_by_name: pay.acknowledged_by_name || null,
                      acknowledged_at: pay.acknowledged_at,
                    };
                    const canConfirmPay = canUserConfirmAction(
                      ackMeta,
                      currentUserId,
                      currentUserRole
                    );

                    return (
                      <div
                        key={pay.id}
                        className="px-5 py-3.5 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center flex-wrap gap-2">
                            <span className="text-sm font-mono font-bold text-emerald-700 tabular-nums">
                              {formatCurrency(pay.amount, pay.currency)}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                openConverterModal({
                                  amount: pay.amount,
                                  fromCurrency: pay.currency,
                                  contextLabel: 'دفعة مالية',
                                  target: 'summary',
                                })
                              }
                              title="تحويل المبلغ ⇄"
                              className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-600 hover:border-teal-400 hover:text-teal-700"
                            >
                              ⇄
                            </button>
                            {pay.is_full_settlement && (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700">
                                تسديد كامل
                              </span>
                            )}
                            {doubleConfirmationEnabled && (
                              <span
                                className={`text-[10px] font-semibold px-2 py-0.5 rounded-lg inline-flex items-center gap-1 ${
                                  pay.ack_status === 'confirmed'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-amber-50 text-amber-800'
                                }`}
                              >
                                {pay.ack_status === 'confirmed' ? (
                                  <>
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>مؤكّد</span>
                                  </>
                                ) : (
                                  <>
                                    <Clock className="w-3 h-3" />
                                    <span>بانتظار التأكيد</span>
                                  </>
                                )}
                              </span>
                            )}
                          </div>
                          {pay.notes && (
                            <p className="text-xs text-slate-600">{pay.notes}</p>
                          )}
                          <p className="text-[11px] text-slate-400">
                            {formatDateTimeAr(pay.created_at)}
                            {ackMeta.created_by_name
                              ? ` · بواسطة ${ackMeta.created_by_name}`
                              : ''}
                          </p>
                        </div>

                        {doubleConfirmationEnabled && canConfirmPay && (
                          <button
                            type="button"
                            onClick={() =>
                              onConfirmAction('payment', pay.id, patient.id)
                            }
                            className="min-h-[34px] px-3 py-1 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 shrink-0"
                          >
                            تأكيد
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* Lightbox Modal for Clinical Photos */}
      {lightboxPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxPhoto(null);
          }}
        >
          <div className="relative max-w-4xl w-full bg-white rounded-2xl overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setLightboxPhoto(null)}
                  className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                >
                  <ArrowRight className="w-3.5 h-3.5 text-teal-600" />
                  <span>رجوع</span>
                </button>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate">
                    {lightboxPhoto.caption || 'صورة سريرية'}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {patient.full_name} · {formatDateTimeAr(lightboxPhoto.created_at)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDeletePhoto(lightboxPhoto.id)}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 hover:bg-rose-100 inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxPhoto(null)}
                  aria-label="إغلاق المعاينة"
                  className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="bg-slate-950 flex items-center justify-center max-h-[78vh]">
              <img
                src={lightboxPhoto.image_url}
                alt={lightboxPhoto.caption || 'صورة سريرية مكبرة'}
                className="max-h-[78vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Treatment Item Modal (No Per-Treatment Payment Split) */}
      <Modal
        open={invModalOpen}
        onClose={() => setInvModalOpen(false)}
        title={
          editingInv
            ? `تعديل بند معالجة — ${patient.full_name}`
            : `إضافة معالجة / بند — ${patient.full_name}`
        }
      >
        <form onSubmit={handleInvSubmit} className="space-y-4">
          {invError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {invError}
            </div>
          )}

          {pricingList.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                اختيار من قائمة الأسعار المعتمدة (تعبئة تلقائية)
              </label>
              <select
                value={selectedPricingIdForInv}
                onChange={(e) => handleSelectInvPricing(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-teal-200 bg-teal-50/40 text-sm text-slate-900 focus:outline-none focus:border-teal-500"
              >
                <option value="">-- إدخال يدوي أو اختر معالجة --</option>
                {pricingList.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} ·{' '}
                    {formatCurrency(
                      item.patient_price,
                      normalizeCurrency(item.currency)
                    )}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              وصف المعالجة / البند *
            </label>
            <input
              type="text"
              required
              value={invDescription}
              onChange={(e) => setInvDescription(e.target.value)}
              placeholder="مثال: حشوة ضوئية، معالجة لبية، تاج زيركون..."
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              سعر المعالجة ({invCurrency}) *
            </label>
            <div className="flex items-stretch gap-1.5">
              <input
                type="text"
                inputMode="decimal"
                dir="ltr"
                required
                readOnly={!isOwner && Boolean(selectedPricingIdForInv)}
                value={invTotal}
                onChange={(e) =>
                  setInvTotal(formatEditableNumberInput(e.target.value))
                }
                placeholder="0"
                className={`w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums text-left focus:outline-none focus:border-teal-500 ${
                  !isOwner && Boolean(selectedPricingIdForInv)
                    ? 'bg-slate-100 text-slate-600 cursor-not-allowed'
                    : ''
                }`}
              />
              <select
                aria-label="العملة"
                disabled={!isOwner && Boolean(selectedPricingIdForInv)}
                value={invCurrency}
                onChange={(e) =>
                  setInvCurrency(e.target.value as 'ل.س' | 'USD')
                }
                className="min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 shrink-0 disabled:opacity-70"
              >
                <option value="ل.س">ل.س</option>
                <option value="USD">USD</option>
              </select>
            </div>
            {!isOwner && Boolean(selectedPricingIdForInv) && (
              <p className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                <span>السعر معتمد من قائمة العيادة (التعديل للمالك فقط).</span>
              </p>
            )}
          </div>

          {isOwner && invLabRefCost > 0 && (
            <div className="rounded-xl bg-teal-50/60 border border-teal-200 p-3 flex items-center justify-between text-xs">
              <span className="text-teal-800 font-medium inline-flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5" />
                <span>الربح الصافي المقدر:</span>
              </span>
              <span className="font-bold font-mono tabular-nums text-emerald-700">
                {formatCurrency(invEstimatedProfit, invCurrency)}
              </span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setInvModalOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingInv}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 disabled:opacity-60"
            >
              {savingInv ? 'جاري الحفظ...' : 'حفظ البند'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add New Overall Payment Modal (with Currency Selector & ⇄ Converter) */}
      <Modal
        open={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        title={`إضافة دفعة جديدة — ${patient.full_name}`}
        subtitle={`تُخصم الدفعة مباشرة من الرصيد المتبقي (${formatUnifiedPair(
          billingBreakdown.remainingSyp,
          billingBreakdown.remainingUsd
        )})`}
      >
        <form onSubmit={handlePaymentSubmit} className="space-y-4">
          {paymentError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {paymentError}
            </div>
          )}

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                مبلغ الدفعة ({paymentCurrency}) *
              </label>
              <button
                type="button"
                onClick={() =>
                  openConverterModal({
                    amount:
                      parseSafeNumber(paymentAmountInput, 0) ||
                      (paymentCurrency === 'USD'
                        ? billingBreakdown.remainingUsd
                        : billingBreakdown.remainingSyp),
                    fromCurrency: paymentCurrency,
                    contextLabel: 'مبلغ الدفعة',
                    target: 'payment_modal',
                  })
                }
                className="px-2.5 py-1 rounded-lg border border-teal-200 bg-teal-50 text-teal-800 text-[11px] font-bold hover:bg-teal-100 inline-flex items-center gap-1"
              >
                <ArrowLeftRight className="w-3 h-3" />
                <span>تحويل العملة ⇄</span>
              </button>
            </div>
            <div className="flex items-stretch gap-2">
              <input
                type="text"
                inputMode="decimal"
                required
                dir="ltr"
                value={paymentAmountInput}
                onChange={(e) =>
                  setPaymentAmountInput(
                    formatEditableNumberInput(e.target.value)
                  )
                }
                placeholder="0"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums text-left focus:outline-none focus:border-teal-500"
              />
              <select
                aria-label="عملة الدفعة"
                value={paymentCurrency}
                onChange={(e) =>
                  setPaymentCurrency(e.target.value as 'ل.س' | 'USD')
                }
                className="min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 shrink-0"
              >
                <option value="ل.س">ل.س</option>
                <option value="USD">USD</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              ملاحظات الدفعة (اختياري)
            </label>
            <input
              type="text"
              value={paymentNotesInput}
              onChange={(e) => setPaymentNotesInput(e.target.value)}
              placeholder="مثال: دفعة أولى، دفعة نقدية..."
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
            />
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex items-center justify-between text-xs">
            <span className="text-slate-600">
              المتبقي التقديري بعملة {paymentCurrency}:
            </span>
            <span className="font-bold font-mono tabular-nums text-slate-900">
              {formatCurrency(
                Math.max(
                  0,
                  Math.round(
                    (remainingAllowedInPaymentCurrency -
                      parseSafeNumber(paymentAmountInput, 0)) *
                      100
                  ) / 100
                ),
                paymentCurrency
              )}
            </span>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setPaymentModalOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingPayment}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 disabled:opacity-60"
            >
              {savingPayment ? 'جاري التسجيل...' : 'تسجيل الدفعة'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Full Settlement Confirmation Dialog */}
      <Modal
        open={settleDialogOpen}
        onClose={() => setSettleDialogOpen(false)}
        title="تأكيد تسديد كامل الحساب"
        subtitle={patient.full_name}
      >
        <div className="space-y-4">
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-2">
            <p className="text-sm font-semibold text-emerald-950">
              هل أنت متأكد من تسجيل تسديد كامل الرصيد المتبقي على حساب المريض؟
            </p>
            <div className="flex items-center justify-between text-xs pt-2 border-t border-emerald-200">
              <span className="text-emerald-800">المبلغ المطلوب تسديده الآن:</span>
              <span className="text-base font-bold font-mono tabular-nums text-emerald-800">
                {formatUnifiedPair(
                  billingBreakdown.remainingSyp,
                  billingBreakdown.remainingUsd
                )}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-emerald-800">المتبقي بعد التسديد:</span>
              <span className="font-bold font-mono tabular-nums text-emerald-800">
                0
              </span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setSettleDialogOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={settlingFull}
              onClick={handleConfirmFullSettlement}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-60"
            >
              {settlingFull ? 'جاري التسديد...' : 'تأكيد تسديد كامل الحساب'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Bidirectional Currency Converter Modal (⇄) */}
      <CurrencyConverterModal
        open={converterState.open}
        onClose={() => setConverterState((prev) => ({...prev, open: false}))}
        initialAmount={converterState.initialAmount}
        initialFromCurrency={converterState.initialFromCurrency}
        settingsExchangeRate={usdToSyp}
        contextLabel={converterState.contextLabel}
        applyButtonLabel={
          converterState.target === 'payment_modal'
            ? 'تطبيق المبلغ على الدفعة'
            : 'اعتماد التحويل'
        }
        onApply={handleApplyConversion}
      />

      {/* Add/Edit Lab Order Modal with Pricing Auto-Fill */}
      <Modal
        open={labModalOpen}
        onClose={() => setLabModalOpen(false)}
        title={
          editingLab
            ? `تعديل عمل مخبري — ${patient.full_name}`
            : `إضافة عمل مخبري — ${patient.full_name}`
        }
      >
        <form onSubmit={handleLabSubmit} className="space-y-4">
          {labError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {labError}
            </div>
          )}

          {pricingList.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                اختيار من قائمة أسعار المخابر (تعبئة تلقائية)
              </label>
              <select
                value={selectedPricingIdForLab}
                onChange={(e) => handleSelectLabPricing(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-teal-200 bg-teal-50/40 text-sm text-slate-900 focus:outline-none focus:border-teal-500"
              >
                <option value="">-- إدخال يدوي أو اختر عملاً مخبرياً --</option>
                {pricingList.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} ·{' '}
                    {formatCurrency(
                      item.patient_price,
                      normalizeCurrency(item.currency)
                    )}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                اسم المعمل *
              </label>
              <input
                type="text"
                required
                value={labName}
                onChange={(e) => setLabName(e.target.value)}
                placeholder="مثال: مخبر النخبة"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                نوع العمل المخبري *
              </label>
              <input
                type="text"
                required
                value={workType}
                onChange={(e) => setWorkType(e.target.value)}
                placeholder="مثال: تاج زيركون، جسر بورسلين"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                أرقام الأسنان (FDI)
              </label>
              <input
                type="text"
                dir="ltr"
                value={toothNumbers}
                onChange={(e) => setToothNumbers(e.target.value)}
                placeholder="11, 12"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono text-left focus:outline-none focus:border-teal-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                درجة اللون (Shade)
              </label>
              <input
                type="text"
                dir="ltr"
                value={shade}
                onChange={(e) => setShade(e.target.value)}
                placeholder="A2"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono text-left focus:outline-none focus:border-teal-500"
              />
            </div>
          </div>

          {isOwner && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                تكلفة المعمل الصافية ({labCurrency}) — للمالك فقط
              </label>
              <input
                type="text"
                inputMode="decimal"
                dir="ltr"
                value={labCost}
                onChange={(e) =>
                  setLabCost(formatEditableNumberInput(e.target.value))
                }
                placeholder="0"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums text-left focus:outline-none focus:border-teal-500"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                السعر للمريض ({labCurrency})
              </label>
              <div className="flex items-stretch gap-1.5">
                <input
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  value={labPatientPriceInput}
                  onChange={(e) =>
                    setLabPatientPriceInput(
                      formatEditableNumberInput(e.target.value)
                    )
                  }
                  placeholder="0"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums text-left focus:outline-none focus:border-teal-500"
                />
                <select
                  aria-label="العملة"
                  value={labCurrency}
                  onChange={(e) =>
                    setLabCurrency(e.target.value as 'ل.س' | 'USD')
                  }
                  className="min-h-[44px] px-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 shrink-0"
                >
                  <option value="ل.س">ل.س</option>
                  <option value="USD">USD</option>
                </select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  تاريخ التسليم
                </label>
                <span dir="ltr" className="text-[11px] font-mono text-slate-400">
                  YYYY-MM-DD
                </span>
              </div>
              <div
                dir="ltr"
                lang="en-CA"
                style={{direction: 'ltr', unicodeBidi: 'isolate'}}
              >
                <input
                  type="date"
                  dir="ltr"
                  lang="en-CA"
                  style={{direction: 'ltr', unicodeBidi: 'isolate'}}
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:border-teal-500"
                />
              </div>
            </div>
          </div>

          {isOwner && labEstimatedProfit !== null && (
            <div className="rounded-xl bg-teal-50/70 border border-teal-200 p-3 flex items-center justify-between text-xs">
              <span className="font-medium text-teal-900 inline-flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5" />
                <span>الربح الصافي المقدر:</span>
              </span>
              <span className="font-bold font-mono tabular-nums text-emerald-700">
                {formatCurrency(labEstimatedProfit, labCurrency)}
              </span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              الحالة
            </label>
            <select
              value={labStatus}
              onChange={(e) => setLabStatus(e.target.value as LabOrderStatus)}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:border-teal-500"
            >
              {Object.entries(LAB_STATUS_MAP).map(([key, val]) => (
                <option key={key} value={key}>
                  {val.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              ملاحظات
            </label>
            <textarea
              rows={2}
              value={labNotes}
              onChange={(e) => setLabNotes(e.target.value)}
              className="w-full p-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setLabModalOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingLab}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 disabled:opacity-60"
            >
              {savingLab ? 'جاري الحفظ...' : 'حفظ العمل المخبري'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Instant WhatsApp Report Send Modal */}
      {waSendModal && (
        <Modal
          open={waSendModal.open}
          onClose={() => setWaSendModal(null)}
          title={`إرسال تقرير المريض عبر واتساب — ${patient.full_name}`}
          subtitle={waSendModal.filename}
        >
          <div className="space-y-4">
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 text-xs text-emerald-900 leading-relaxed">
              {waSendModal.pdfPublicUrl ? (
                <span>
                  تم رفع ملف التقرير وتضمين رابطه المباشر داخل نص الرسالة، كما تم تنزيل نسخة PDF على جهازك.
                </span>
              ) : (
                <span>
                  تم تنزيل ملف التقرير (<strong dir="ltr">{waSendModal.filename}</strong>) على جهازك بنجاح. افتح محادثة واتساب لإرسال الملخص وأرفق الملف المنزل مباشرة عند الحاجة.
                </span>
              )}
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-800 whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto">
              {waSendModal.messageText}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard?.writeText(
                        waSendModal.messageText
                      );
                      onNotify?.('تم نسخ نص رسالة واتساب');
                    } catch {
                      onNotify?.('تعذر النسخ التلقائي، يمكنك تحديد النص ونسخه.');
                    }
                  }}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
                >
                  <Copy className="w-4 h-4" />
                  <span>نسخ الرسالة</span>
                </button>
                {waSendModal.shareFile &&
                  typeof navigator !== 'undefined' &&
                  typeof (
                    navigator as Navigator & {
                      canShare?: (d: ShareData) => boolean;
                    }
                  ).canShare === 'function' &&
                  (
                    navigator as Navigator & {
                      canShare: (d: ShareData) => boolean;
                    }
                  ).canShare({files: [waSendModal.shareFile]}) && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.share({
                            files: [waSendModal.shareFile!],
                            title: `تقرير ${patient.full_name}`,
                            text: waSendModal.messageText,
                          });
                        } catch {
                          // User cancelled share sheet
                        }
                      }}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl border border-teal-200 bg-teal-50 text-xs font-semibold text-teal-800 hover:bg-teal-100 inline-flex items-center gap-1.5"
                    >
                      <Share2 className="w-4 h-4" />
                      <span>مشاركة ملف PDF</span>
                    </button>
                  )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setWaSendModal(null)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  إغلاق
                </button>
                <a
                  href={waSendModal.whatsappUrl}
                  target={
                    waSendModal.whatsappUrl.startsWith('intent://') ||
                    waSendModal.whatsappUrl.startsWith('whatsapp://')
                      ? undefined
                      : '_blank'
                  }
                  rel={
                    waSendModal.whatsappUrl.startsWith('intent://') ||
                    waSendModal.whatsappUrl.startsWith('whatsapp://')
                      ? undefined
                      : 'noopener noreferrer'
                  }
                  onClick={() => setWaSendModal(null)}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 inline-flex items-center gap-2"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>فتح واتساب وإرسال الرسالة</span>
                </a>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* Minimal Account Statement Modal ("كشف حساب") */}
      {canManagePayments && statementFinancialSummary && (
        <Modal
          open={accountStatementOpen}
          onClose={() => setAccountStatementOpen(false)}
          title="كشف حساب"
        >
          <div className="space-y-4">
            <div
              data-testid="account-statement-card"
              className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3.5"
            >
              <div className="pb-3 border-b-2 border-teal-600 text-center">
                <h4 className="text-lg font-bold text-slate-900">كشف حساب</h4>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-xs sm:text-sm font-semibold text-slate-500">
                  اسم المريض
                </span>
                <span className="text-sm sm:text-base font-bold text-slate-900">
                  {toEnglishDigits(patient.full_name)}
                </span>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs sm:text-sm font-bold text-slate-800">
                    الدفعات المستلمة
                  </span>
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    ({toEnglishDigits(String(statementPayments.length))})
                  </span>
                </div>

                {statementPayments.length === 0 ? (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 text-center text-xs text-slate-500">
                    لا توجد دفعات مسجلة حتى الآن.
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-56 overflow-y-auto">
                    {statementPayments.map((pay, idx) => (
                      <div
                        key={`${pay.date}-${pay.amount}-${pay.currency}-${idx}`}
                        className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-2.5 flex items-center justify-between gap-3"
                      >
                        <span className="text-xs sm:text-sm font-medium text-slate-600 font-mono tabular-nums">
                          {formatStatementPaymentDate(pay.date)}
                        </span>
                        <span className="text-xs sm:text-sm font-bold text-emerald-700 font-mono tabular-nums">
                          {toEnglishDigits(
                            formatCurrency(pay.amount, pay.currency)
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-xs sm:text-sm font-semibold text-slate-600">
                    الإجمالي
                  </span>
                  <span className="text-sm sm:text-base font-bold text-slate-900 font-mono tabular-nums">
                    {formatPairText(
                      statementFinancialSummary.subtotalSyp,
                      statementFinancialSummary.subtotalUsd
                    )}
                  </span>
                </div>

                {statementFinancialSummary.discountPercent > 0 && (
                  <div className="rounded-xl bg-teal-50/70 border border-teal-200 px-4 py-3 flex items-center justify-between gap-3">
                    <span className="text-xs sm:text-sm font-semibold text-teal-800">
                      الحسم (
                      {toEnglishDigits(
                        String(statementFinancialSummary.discountPercent)
                      )}
                      %)
                    </span>
                    <span className="text-sm sm:text-base font-bold text-teal-900 font-mono tabular-nums">
                      {formatPairText(
                        statementFinancialSummary.discountValueSyp,
                        statementFinancialSummary.discountValueUsd
                      )}
                    </span>
                  </div>
                )}

                <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-xs sm:text-sm font-semibold text-emerald-700">
                    مجموع المدفوع
                  </span>
                  <span className="text-sm sm:text-base font-bold text-emerald-800 font-mono tabular-nums">
                    {formatPairText(
                      statementFinancialSummary.totalPaidSyp,
                      statementFinancialSummary.totalPaidUsd
                    )}
                  </span>
                </div>

                <div
                  className={`rounded-xl border px-4 py-3.5 flex items-center justify-between gap-3 ${
                    Math.abs(statementFinancialSummary.remainingSyp) > 0.001 ||
                    Math.abs(statementFinancialSummary.remainingUsd) > 0.001
                      ? 'bg-rose-50/80 border-rose-200'
                      : 'bg-emerald-50/70 border-emerald-200'
                  }`}
                >
                  <span
                    className={`text-sm font-bold ${
                      Math.abs(statementFinancialSummary.remainingSyp) > 0.001 ||
                      Math.abs(statementFinancialSummary.remainingUsd) > 0.001
                        ? 'text-rose-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    المتبقي
                  </span>
                  <span
                    className={`text-base font-bold font-mono tabular-nums ${
                      Math.abs(statementFinancialSummary.remainingSyp) > 0.001 ||
                      Math.abs(statementFinancialSummary.remainingUsd) > 0.001
                        ? 'text-rose-800'
                        : 'text-emerald-800'
                    }`}
                  >
                    {formatPairText(
                      statementFinancialSummary.remainingSyp,
                      statementFinancialSummary.remainingUsd
                    )}
                  </span>
                </div>
              </div>

              <div className="rounded-xl bg-teal-50/70 border border-teal-200 px-4 py-3 text-center text-xs sm:text-sm font-semibold text-teal-900 leading-relaxed">
                {ACCOUNT_STATEMENT_APPRECIATION}
              </div>

              <div className="pt-2 border-t border-dashed border-slate-200 text-center text-xs font-semibold text-slate-600 font-mono">
                {toEnglishDigits(ACCOUNT_STATEMENT_AUDIT_NOTE)}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-between gap-2 pt-1">
              <div className="contents sm:flex sm:items-center sm:gap-2">
                <button
                  type="button"
                  onClick={handleCopyAccountStatement}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                    copiedWhatsApp
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100'
                  }`}
                >
                  {copiedWhatsApp ? (
                    <>
                      <Check className="w-4 h-4 shrink-0" />
                      <span>تم النسخ</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 shrink-0" />
                      <span>نسخ للواتساب</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleShareAccountStatementWhatsApp}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  <span>إرسال عبر واتساب</span>
                </button>
                <button
                  type="button"
                  disabled={exportingStatementPdf}
                  onClick={handleExportAccountStatementPdf}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 disabled:opacity-60 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <FileDown className="w-4 h-4 shrink-0" />
                  <span>
                    {exportingStatementPdf ? 'جاري التصدير...' : 'تصدير PDF'}
                  </span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setAccountStatementOpen(false)}
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center whitespace-nowrap"
              >
                إغلاق
              </button>
            </div>
          </div>
        </Modal>
      )}

      <LabSyncAlertModal
        open={Boolean(labSyncPrompt)}
        context={labSyncPrompt}
        isOwner={isOwner}
        onClose={() => setLabSyncPrompt(null)}
        onSyncRecords={onSyncLabRecords}
        onOpenLabPayments={onOpenLabPayments}
      />
    </div>
  );
};
