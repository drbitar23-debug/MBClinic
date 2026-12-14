import React, {useMemo, useRef, useState} from 'react';
import {
  Bot,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Stethoscope,
} from 'lucide-react';
import {supabase} from '../lib/supabase';
import {
  loadPatientDiscounts,
  loadPatientPayments,
} from '../lib/clinicStore';
import {
  Appointment,
  APPOINTMENT_STATUS_MAP,
  formatCurrency,
  formatCurrencyAmountsInText,
  formatDateAr,
  formatNumberEn,
  formatTimeAr,
  getCurrencyMap,
  getLocalTodayDateString,
  getStoredJson,
  INVOICE_CURRENCY_KEY,
  InventoryItem,
  InventoryPurchase,
  Invoice,
  LAB_PRICING_META_KEY,
  LAB_STATUS_MAP,
  LabOrder,
  LabPricingMeta,
  MemberPermissions,
  normalizeCurrency,
  Patient,
  PatientPayment,
  resolveLabOrderPatientPrice,
  toEnglishDigits,
  ToothCondition,
  TreatmentPricing,
} from '../types/clinic';
import {VoiceToothEntryCard} from './VoiceToothEntryCard';

const LAB_CURRENCY_KEY = 'mb_lab_currencies';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  createdAt: string;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function getLocalDateYmd(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return getLocalTodayDateString(d);
}

interface AiAssistantViewProps {
  clinicId: string | null;
  clinicDisplayName: string;
  isOwner: boolean;
  permissions: MemberPermissions;
  patients: Patient[];
  appointments: Appointment[];
  invoices: Invoice[];
  labOrders: LabOrder[];
  inventory: InventoryItem[];
  inventoryPurchases: InventoryPurchase[];
  pricingList: TreatmentPricing[];
  clinicPayments: PatientPayment[];
  usdToSyp: number | null;
  onSaveTooth: (payload: {
    patient_id: string;
    tooth_number: number;
    condition: ToothCondition;
    surface: string | null;
    notes: string | null;
  }) => Promise<void>;
  onSaveInvoice: (
    data: Omit<Invoice, 'id' | 'clinic_id' | 'created_at' | 'patient'>,
    editingId?: string
  ) => Promise<Invoice>;
  onNotify?: (msg: string) => void;
}

export const AiAssistantView: React.FC<AiAssistantViewProps> = ({
  clinicId,
  clinicDisplayName,
  isOwner,
  permissions,
  patients,
  appointments,
  invoices,
  labOrders,
  inventory,
  inventoryPurchases,
  pricingList,
  clinicPayments,
  usdToSyp,
  onSaveTooth,
  onSaveInvoice,
  onNotify,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'welcome',
      role: 'model',
      text: isOwner
        ? `مرحباً بك في المساعد الذكي لعيادة ${clinicDisplayName}. يمكنك سؤالي عن مواعيد اليوم وغداً، المرضى الذين لديهم دفعات متبقية، نواقص المخزون، وكذلك الوارد وتكاليف المخابر والمرابح، أو استخدام الإدخال الصوتي لإضافة معالجة سن.`
        : `مرحباً بك في المساعد الذكي لعيادة ${clinicDisplayName}. يمكنك سؤالي عن مواعيد اليوم وغداً، نواقص المخزون، والبيانات المسموحة وفق صلاحياتك، أو استخدام الإدخال الصوتي لإضافة معالجة سن.`,
      createdAt: new Date().toISOString(),
    },
  ]);

  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [showVoiceEntry, setShowVoiceEntry] = useState(false);
  const [listeningChatMic, setListeningChatMic] = useState(false);
  const chatMicRef = useRef<SpeechRecognitionLike | null>(null);
  const scrollAnchorRef = useRef<HTMLDivElement | null>(null);

  const canViewPatients = isOwner || permissions.can_view_patients;
  const canManagePayments = isOwner || permissions.can_manage_payments;
  const canManageAppointments = isOwner || permissions.can_manage_appointments;
  const canViewInventory = isOwner || permissions.can_view_inventory;
  const canViewLab = isOwner || permissions.can_view_lab;

  const suggestionChips = useMemo(() => {
    const chips: string[] = [];
    if (canManageAppointments) {
      chips.push('شو مواعيد اليوم؟');
      chips.push('شو مواعيد بكرا؟');
    }
    if (canManagePayments) {
      chips.push('مين عليه دفعات متبقية؟');
    }
    if (canViewInventory) {
      chips.push('شو المواد الناقصة بالمخزون؟');
    }
    if (isOwner) {
      chips.push('شو إجمالي الوارد والمرابح؟');
      chips.push('قديش تكاليف المخبر والمشتريات؟');
    }
    return chips;
  }, [canManageAppointments, canManagePayments, canViewInventory, isOwner]);

  // Build strictly role-filtered clinic context BEFORE sending to server
  const roleScopedClinicContext = useMemo(() => {
    const now = new Date();
    const todayYmd = getLocalTodayDateString(now);
    const tomorrowDate = new Date(now);
    tomorrowDate.setDate(now.getDate() + 1);
    const tomorrowYmd = getLocalTodayDateString(tomorrowDate);

    const patientMap = new Map(patients.map((p) => [p.id, p]));
    const invCurrencyMap = getCurrencyMap(INVOICE_CURRENCY_KEY);
    const labCurrencyMap = getCurrencyMap(LAB_CURRENCY_KEY);
    const labMetaMap = getStoredJson<Record<string, LabPricingMeta>>(
      LAB_PRICING_META_KEY,
      {}
    );

    const appointmentsSummary = canManageAppointments
      ? appointments
          .filter((a) => {
            const d = getLocalDateYmd(a.appointment_time);
            return d >= todayYmd || a.status === 'scheduled' || a.status === 'confirmed';
          })
          .slice(0, 60)
          .map((a) => ({
            patientName:
              a.patient?.full_name ||
              patientMap.get(a.patient_id)?.full_name ||
              'مريض',
            phone:
              a.patient?.phone ||
              patientMap.get(a.patient_id)?.phone ||
              null,
            localDate: getLocalDateYmd(a.appointment_time),
            dateArabic: formatDateAr(a.appointment_time),
            timeArabic: formatTimeAr(a.appointment_time),
            status:
              APPOINTMENT_STATUS_MAP[a.status]?.label || a.status,
            reason: a.reason || null,
          }))
      : null;

    // Patient remaining balances (strictly no lab_cost or owner profits)
    let patientsWithBalances: Array<{
      patientName: string;
      phone: string | null;
      remainingSyp: number;
      remainingUsd: number;
      remainingFormatted: string;
      totalDueSyp: number;
      totalDueUsd: number;
      paidSyp: number;
      paidUsd: number;
    }> | null = null;

    if (canManagePayments) {
      const balances: Array<{
        patientName: string;
        phone: string | null;
        remainingSyp: number;
        remainingUsd: number;
        remainingFormatted: string;
        totalDueSyp: number;
        totalDueUsd: number;
        paidSyp: number;
        paidUsd: number;
      }> = [];

      for (const pat of patients) {
        const patInvoices = invoices.filter((i) => i.patient_id === pat.id);
        const patLabs = labOrders.filter(
          (o) => o.patient_id === pat.id && o.status !== 'cancelled'
        );
        const patPayments = clinicPayments.filter((p) => p.patient_id === pat.id);
        const discMap = loadPatientDiscounts(clinicId, pat.id);
        const discPct = Math.min(
          100,
          Math.max(0, Number(discMap['ل.س'] ?? discMap.USD ?? 0) || 0)
        );

        let subSyp = 0;
        let subUsd = 0;
        let invPaidSyp = 0;
        let invPaidUsd = 0;

        for (const inv of patInvoices) {
          const cur = normalizeCurrency(invCurrencyMap[inv.id]);
          if (cur === 'USD') {
            subUsd += Number(inv.total_amount) || 0;
            invPaidUsd += Number(inv.paid_amount) || 0;
          } else {
            subSyp += Number(inv.total_amount) || 0;
            invPaidSyp += Number(inv.paid_amount) || 0;
          }
        }

        // Add unbilled lab orders with patient prices only
        for (const order of patLabs) {
          const resolved = resolveLabOrderPatientPrice(
            order,
            pricingList,
            labMetaMap,
            labCurrencyMap
          );
          if (resolved.price === null || resolved.price <= 0) continue;
          if (!isOwner && !resolved.isPatientPrice) continue;
          const workNorm = (order.work_type || '').trim().toLowerCase();
          const hasMatchingInv = patInvoices.some((inv) => {
            const d = (inv.description || '').trim().toLowerCase();
            return workNorm && d && (d === workNorm || d.includes(workNorm));
          });
          if (!hasMatchingInv) {
            if (resolved.currency === 'USD') subUsd += resolved.price;
            else subSyp += resolved.price;
          }
        }

        const discTotalSyp = Math.max(0, subSyp * (1 - discPct / 100));
        const discTotalUsd = Math.max(0, subUsd * (1 - discPct / 100));

        const recordedSyp = patPayments
          .filter((p) => p.currency === 'ل.س')
          .reduce((s, p) => s + (Number(p.amount) || 0), 0);
        const recordedUsd = patPayments
          .filter((p) => p.currency === 'USD')
          .reduce((s, p) => s + (Number(p.amount) || 0), 0);

        const totalPaidSyp = Math.max(recordedSyp, invPaidSyp);
        const totalPaidUsd = Math.max(recordedUsd, invPaidUsd);

        let remSyp = Math.max(0, discTotalSyp - totalPaidSyp);
        let remUsd = Math.max(0, discTotalUsd - totalPaidUsd);
        if (usdToSyp && usdToSyp > 0) {
          const surplusSyp = Math.max(0, totalPaidSyp - discTotalSyp);
          const surplusUsd = Math.max(0, totalPaidUsd - discTotalUsd);
          if (surplusSyp > 0 && remUsd > 0) {
            remUsd = Math.max(0, remUsd - surplusSyp / usdToSyp);
          }
          if (surplusUsd > 0 && remSyp > 0) {
            remSyp = Math.max(0, remSyp - surplusUsd * usdToSyp);
          }
        }
        remSyp = Math.round(remSyp);
        remUsd = Math.round(remUsd * 100) / 100;

        if (remSyp > 0 || remUsd > 0) {
          const totalDueSyp = Math.round(discTotalSyp);
          const totalDueUsd = Math.round(discTotalUsd * 100) / 100;
          const paidSypRounded = Math.round(totalPaidSyp);
          const paidUsdRounded = Math.round(totalPaidUsd * 100) / 100;
          balances.push({
            patientName: pat.full_name,
            phone: pat.phone,
            remainingSyp: remSyp,
            remainingUsd: remUsd,
            remainingFormatted: [
              remSyp > 0 ? formatCurrency(remSyp, 'ل.س') : '',
              remUsd > 0 ? formatCurrency(remUsd, 'USD') : '',
            ]
              .filter(Boolean)
              .join(' + '),
            totalDueSyp,
            totalDueUsd,
            paidSyp: paidSypRounded,
            paidUsd: paidUsdRounded,
          });
        }
      }

      patientsWithBalances = balances.slice(0, 60);
    }

    const inventorySummary = canViewInventory
      ? inventory.map((item) => ({
          itemName: item.item_name,
          category: item.category || 'عام',
          quantity: Number(item.quantity),
          minThreshold: Number(item.min_threshold),
          unit: item.unit || 'وحدة',
          isShortage: Number(item.quantity) < Number(item.min_threshold),
        }))
      : null;

    const labOrdersSummary = canViewLab
      ? labOrders.slice(0, 40).map((o) => ({
          patientName:
            o.patient?.full_name ||
            patientMap.get(o.patient_id)?.full_name ||
            'مريض',
          labName: o.lab_name,
          workType: o.work_type,
          status: LAB_STATUS_MAP[o.status]?.label || o.status,
          dueDate: o.due_date || null,
          ...(isOwner ? {labCost: o.cost ?? null} : {}),
        }))
      : null;

    const pricingCatalog = pricingList.slice(0, 80).map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      patient_price: Number(p.patient_price) || 0,
      patient_price_formatted: formatCurrency(
        Number(p.patient_price) || 0,
        normalizeCurrency(p.currency)
      ),
      currency: normalizeCurrency(p.currency),
    }));

    // Owner-ONLY financial summary
    let ownerFinancials: Record<string, unknown> | null = null;
    if (isOwner) {
      let collectedSyp = 0;
      let collectedUsd = 0;

      // Combine patient payment ledger & legacy invoice paid amounts
      for (const pat of patients) {
        const patInvoices = invoices.filter((i) => i.patient_id === pat.id);
        const patPayments = clinicPayments.filter((p) => p.patient_id === pat.id);
        const invPaidSyp = patInvoices
          .filter((i) => normalizeCurrency(invCurrencyMap[i.id]) === 'ل.س')
          .reduce((s, i) => s + (Number(i.paid_amount) || 0), 0);
        const invPaidUsd = patInvoices
          .filter((i) => normalizeCurrency(invCurrencyMap[i.id]) === 'USD')
          .reduce((s, i) => s + (Number(i.paid_amount) || 0), 0);
        const recSyp = patPayments
          .filter((p) => p.currency === 'ل.س')
          .reduce((s, p) => s + (Number(p.amount) || 0), 0);
        const recUsd = patPayments
          .filter((p) => p.currency === 'USD')
          .reduce((s, p) => s + (Number(p.amount) || 0), 0);
        collectedSyp += Math.max(invPaidSyp, recSyp);
        collectedUsd += Math.max(invPaidUsd, recUsd);
      }

      let labCostsSyp = 0;
      let labCostsUsd = 0;
      for (const order of labOrders) {
        if (order.status === 'cancelled' || order.cost == null) continue;
        const cur = normalizeCurrency(order.currency || labCurrencyMap[order.id]);
        if (cur === 'USD') labCostsUsd += Number(order.cost) || 0;
        else labCostsSyp += Number(order.cost) || 0;
      }

      let purchasesSyp = 0;
      let purchasesUsd = 0;
      for (const pur of inventoryPurchases) {
        const cur = normalizeCurrency(pur.currency);
        if (cur === 'USD') purchasesUsd += Number(pur.total_price) || 0;
        else purchasesSyp += Number(pur.total_price) || 0;
      }

      const netProfitSyp = collectedSyp - labCostsSyp - purchasesSyp;
      const netProfitUsd = collectedUsd - labCostsUsd - purchasesUsd;
      const unifiedNetSyp =
        usdToSyp && usdToSyp > 0
          ? Math.round(netProfitSyp + netProfitUsd * usdToSyp)
          : null;

      ownerFinancials = {
        totalCollectedFormatted: `${formatCurrency(collectedSyp, 'ل.س')} + ${formatCurrency(collectedUsd, 'USD')}`,
        totalCollectedSyp: collectedSyp,
        totalCollectedUsd: collectedUsd,
        labCostsFormatted: `${formatCurrency(labCostsSyp, 'ل.س')} + ${formatCurrency(labCostsUsd, 'USD')}`,
        labCostsSyp,
        labCostsUsd,
        inventoryPurchasesFormatted: `${formatCurrency(purchasesSyp, 'ل.س')} + ${formatCurrency(purchasesUsd, 'USD')}`,
        inventoryPurchasesSyp: purchasesSyp,
        inventoryPurchasesUsd: purchasesUsd,
        netProfitFormatted: `${formatCurrency(netProfitSyp, 'ل.س')} + ${formatCurrency(netProfitUsd, 'USD')}`,
        netProfitSyp,
        netProfitUsd,
        unifiedEstimatedNetProfitFormatted:
          unifiedNetSyp !== null ? formatCurrency(unifiedNetSyp, 'ل.س') : null,
        unifiedEstimatedNetProfitSyp: unifiedNetSyp,
        patientCount: patients.length,
      };
    }

    return {
      clinicName: clinicDisplayName,
      todayDate: todayYmd,
      tomorrowDate: tomorrowYmd,
      appointmentsSummary,
      patientsWithBalances,
      inventorySummary,
      labOrdersSummary,
      pricingCatalog,
      ...(isOwner
        ? {
            ownerFinancials,
            exchangeRateUsdToSyp: usdToSyp,
            exchangeRateFormatted:
              usdToSyp && usdToSyp > 0
                ? `1 USD = ${formatNumberEn(usdToSyp)} ل.س`
                : null,
          }
        : {}),
    };
  }, [
    appointments,
    canManageAppointments,
    canManagePayments,
    canViewInventory,
    canViewLab,
    clinicDisplayName,
    clinicId,
    clinicPayments,
    inventory,
    inventoryPurchases,
    invoices,
    isOwner,
    labOrders,
    patients,
    pricingList,
    usdToSyp,
  ]);

  const sendQuestion = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || sending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: clean,
      createdAt: new Date().toISOString(),
    };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInputText('');
    setChatError(null);
    setSending(true);

    requestAnimationFrame(() => {
      scrollAnchorRef.current?.scrollIntoView({behavior: 'smooth'});
    });

    try {
      const {data: sessionData} = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) {
        throw new Error('يرجى تسجيل الدخول لاستخدام المساعد الذكي.');
      }

      const historyPayload = nextMessages
        .filter((m) => m.id !== 'welcome')
        .slice(0, -1)
        .slice(-8)
        .map((m) => ({role: m.role, text: m.text}));

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          question: clean,
          history: historyPayload,
          clinicContext: roleScopedClinicContext,
        }),
      });

      const payload = (await res.json().catch(() => null)) as {
        answer?: string;
        error?: string;
      } | null;
      if (!res.ok || !payload?.answer) {
        throw new Error(
          payload?.error || 'الخدمة مشغولة حالياً، يرجى المحاولة بعد ثوانٍ.'
        );
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: 'model',
          text: formatCurrencyAmountsInText(toEnglishDigits(payload.answer!)),
          createdAt: new Date().toISOString(),
        },
      ]);
      requestAnimationFrame(() => {
        scrollAnchorRef.current?.scrollIntoView({behavior: 'smooth'});
      });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message.trim() : '';
      const hasArabic = /[\u0600-\u06FF]/.test(rawMsg);
      const looksTechnical =
        !rawMsg ||
        rawMsg.startsWith('{') ||
        rawMsg.startsWith('<') ||
        /UNAVAILABLE|INVALID_ARGUMENT|high demand|Thinking level/i.test(rawMsg);
      setChatError(
        hasArabic && !looksTechnical
          ? rawMsg
          : 'الخدمة مشغولة حالياً، يرجى المحاولة بعد ثوانٍ.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleToggleChatMic = () => {
    if (listeningChatMic && chatMicRef.current) {
      chatMicRef.current.stop();
      setListeningChatMic(false);
      return;
    }
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setChatError(
        'الإملاء الصوتي غير مدعوم في هذا المتصفح، يمكنك كتابة سؤالك مباشرة.'
      );
      return;
    }
    setChatError(null);
    const recognition = new Ctor();
    recognition.lang = 'ar-SA';
    recognition.continuous = false;
    recognition.interimResults = true;

    let finalText = '';
    recognition.onresult = (ev) => {
      let combined = '';
      for (let i = 0; i < ev.results.length; i += 1) {
        const res = ev.results[i];
        combined += res[0]?.transcript || '';
        if (res.isFinal) finalText = toEnglishDigits(combined).trim();
      }
      if (combined.trim()) setInputText(toEnglishDigits(combined).trim());
    };
    recognition.onerror = () => {
      setListeningChatMic(false);
    };
    recognition.onend = () => {
      setListeningChatMic(false);
      chatMicRef.current = null;
      const text = toEnglishDigits(finalText || inputText).trim();
      if (text) {
        void sendQuestion(text);
      }
    };

    chatMicRef.current = recognition;
    setListeningChatMic(true);
    try {
      recognition.start();
    } catch {
      setListeningChatMic(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Role Privacy Banner */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="w-11 h-11 rounded-2xl bg-teal-600 text-white flex items-center justify-center shrink-0">
            <Bot className="w-5 h-5" />
          </span>
          <div>
            <div className="flex items-center flex-wrap gap-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                المساعد الذكي للعيادة
              </h2>
              <span
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-lg inline-flex items-center gap-1 ${
                  isOwner
                    ? 'bg-teal-50 text-teal-800 border border-teal-200'
                    : 'bg-slate-100 text-slate-700 border border-slate-200'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>
                  {isOwner
                    ? 'صلاحيات المالك الكاملة'
                    : 'صلاحيات الطاقم (بيانات المالك المالية محمية)'}
                </span>
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              اسأل عن مواعيد اليوم وغداً، الدفعات المتبقية، نواقص المخزون، أو أضف معالجة سن بالصوت مع مراجعة وتأكيد قبل الحفظ.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canViewPatients && (
            <button
              type="button"
              onClick={() => setShowVoiceEntry((prev) => !prev)}
              className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                showVoiceEntry
                  ? 'bg-teal-600 border-teal-600 text-white'
                  : 'bg-teal-50 border-teal-200 text-teal-800 hover:bg-teal-100'
              }`}
            >
              <Stethoscope className="w-4 h-4" />
              <span>إدخال معالجة سن بالصوت</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setMessages((prev) => prev.slice(0, 1));
              setChatError(null);
            }}
            className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>محادثة جديدة</span>
          </button>
        </div>
      </section>

      {/* Optional Voice Tooth Entry Panel inside AI Assistant */}
      {showVoiceEntry && canViewPatients && (
        <VoiceToothEntryCard
          patients={patients}
          pricingList={pricingList}
          isOwner={isOwner}
          canManagePayments={canManagePayments}
          onSaveTooth={onSaveTooth}
          onSaveInvoice={canManagePayments ? onSaveInvoice : undefined}
          onNotify={onNotify}
        />
      )}

      {/* Main Chat Container */}
      <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col min-h-[480px] max-h-[72vh]">
        {/* Suggestion Chips */}
        {suggestionChips.length > 0 && (
          <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-500 inline-flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-teal-600" />
              <span>أسئلة سريعة:</span>
            </span>
            {suggestionChips.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={sending}
                onClick={() => void sendQuestion(chip)}
                className="min-h-[34px] px-3 py-1 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:border-teal-400 hover:text-teal-800 hover:bg-teal-50/40 disabled:opacity-50 transition-colors"
              >
                {chip}
              </button>
            ))}
          </div>
        )}

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex items-start gap-2.5 ${
                  isUser ? 'justify-start' : 'justify-end'
                }`}
              >
                {!isUser && (
                  <span className="w-8 h-8 rounded-xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0 mt-0.5">
                    <Bot className="w-4 h-4" />
                  </span>
                )}
                <div
                  className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    isUser
                      ? 'bg-teal-600 text-white rounded-tr-sm'
                      : 'bg-slate-50 border border-slate-200 text-slate-800 rounded-tl-sm'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            );
          })}

          {sending && (
            <div className="flex items-center justify-end gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4 animate-pulse" />
              </span>
              <div className="rounded-2xl bg-slate-50 border border-slate-200 px-4 py-2.5 text-xs text-slate-500 animate-pulse">
                جاري تحليل بيانات العيادة وإعداد الإجابة...
              </div>
            </div>
          )}

          {chatError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {chatError}
            </div>
          )}

          <div ref={scrollAnchorRef} />
        </div>

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendQuestion(inputText);
          }}
          className="p-3 sm:p-4 border-t border-slate-200 bg-white flex items-center gap-2"
        >
          <button
            type="button"
            onClick={handleToggleChatMic}
            title="إدخال السؤال بالصوت"
            className={`min-h-[44px] min-w-[44px] px-3 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
              listeningChatMic
                ? 'bg-rose-600 border-rose-600 text-white animate-pulse'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            {listeningChatMic ? (
              <MicOff className="w-4 h-4" />
            ) : (
              <Mic className="w-4 h-4" />
            )}
          </button>

          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="اكتب سؤالك هنا (مثال: شو مواعيد اليوم؟ أو مين عليه دفعات متبقية؟)..."
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:border-teal-500 focus:bg-white"
          />

          <button
            type="submit"
            disabled={sending || !inputText.trim()}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-teal-600 text-white text-xs sm:text-sm font-semibold hover:bg-teal-700 disabled:opacity-50 inline-flex items-center gap-1.5 shrink-0"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">إرسال</span>
          </button>
        </form>
      </section>
    </div>
  );
};
