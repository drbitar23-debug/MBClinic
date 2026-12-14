import React, {useMemo, useRef, useState} from 'react';
import {
  CheckCircle2,
  Lock,
  Mic,
  MicOff,
  Sparkles,
  Stethoscope,
  X,
} from 'lucide-react';
import {supabase} from '../lib/supabase';
import {
  formatCurrency,
  formatEditableNumberInput,
  getStoredJson,
  INVOICE_CURRENCY_KEY,
  Invoice,
  normalizeCurrency,
  parseSafeNumber,
  Patient,
  PERMANENT_LOWER_LEFT,
  PERMANENT_LOWER_RIGHT,
  PERMANENT_UPPER_LEFT,
  PERMANENT_UPPER_RIGHT,
  PRIMARY_LOWER_LEFT,
  PRIMARY_LOWER_RIGHT,
  PRIMARY_UPPER_LEFT,
  PRIMARY_UPPER_RIGHT,
  saveRecordCurrency,
  setStoredJson,
  TOOTH_CONDITIONS,
  TOOTH_PRICING_META_KEY,
  TOOTH_SURFACES,
  toEnglishDigits,
  ToothCondition,
  ToothPricingMeta,
  ToothSurface,
  TreatmentPricing,
} from '../types/clinic';

const ALL_FDI_TEETH: number[] = [
  ...PERMANENT_UPPER_RIGHT,
  ...PERMANENT_UPPER_LEFT,
  ...PERMANENT_LOWER_RIGHT,
  ...PERMANENT_LOWER_LEFT,
  ...PRIMARY_UPPER_RIGHT,
  ...PRIMARY_UPPER_LEFT,
  ...PRIMARY_LOWER_RIGHT,
  ...PRIMARY_LOWER_LEFT,
];

interface ParsedToothResponse {
  toothNumber: number | null;
  condition: ToothCondition;
  surface: string | null;
  treatmentName: string;
  matchedPricingId: string | null;
  price: number | null;
  currency: 'ل.س' | 'USD';
  confidenceNote: string;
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

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

interface VoiceToothEntryCardProps {
  patientId?: string;
  patients?: Patient[];
  pricingList: TreatmentPricing[];
  isOwner: boolean;
  canManagePayments: boolean;
  onSaveTooth: (payload: {
    patient_id: string;
    tooth_number: number;
    condition: ToothCondition;
    surface: string | null;
    notes: string | null;
  }) => Promise<void>;
  onSaveInvoice?: (
    data: Omit<Invoice, 'id' | 'clinic_id' | 'created_at' | 'patient'>,
    editingId?: string
  ) => Promise<Invoice>;
  onNotify?: (msg: string) => void;
  compact?: boolean;
}

export const VoiceToothEntryCard: React.FC<VoiceToothEntryCardProps> = ({
  patientId: fixedPatientId,
  patients = [],
  pricingList,
  isOwner,
  canManagePayments,
  onSaveTooth,
  onSaveInvoice,
  onNotify,
  compact = false,
}) => {
  const [targetPatientId, setTargetPatientId] = useState(
    fixedPatientId || patients[0]?.id || ''
  );
  const resolvedPatientId = fixedPatientId || targetPatientId;

  const [transcriptInput, setTranscriptInput] = useState('');
  const [listening, setListening] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [savingConfirm, setSavingConfirm] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  // Parsed confirmation card state
  const [draft, setDraft] = useState<{
    toothNumber: number;
    condition: ToothCondition;
    surfaces: ToothSurface[];
    treatmentName: string;
    matchedPricingId: string;
    price: string;
    currency: 'ل.س' | 'USD';
    autoBill: boolean;
    note: string;
    confidenceNote: string;
  } | null>(null);

  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);

  const parseTranscriptWithAi = async (textToParse: string) => {
    const clean = toEnglishDigits(textToParse).trim();
    if (!clean) {
      setErrorMsg('يرجى التحدث أو كتابة رقم السن والمعالجة أولاً (مثال: 64 نخر).');
      return;
    }

    setParsing(true);
    setErrorMsg(null);
    try {
      const {data: sessionData} = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) {
        throw new Error('يرجى تسجيل الدخول لإجراء التحليل الذكي.');
      }

      // Strictly exclude lab_cost and profits from the client payload
      const safePricingOptions = pricingList.map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        patient_price: Number(p.patient_price) || 0,
        currency: normalizeCurrency(p.currency),
      }));

      const res = await fetch('/api/ai/parse-tooth', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          transcript: clean,
          pricingOptions: safePricingOptions,
        }),
      });

      const payload = (await res.json().catch(() => null)) as
        | (ParsedToothResponse & {error?: string})
        | null;
      if (!res.ok || !payload) {
        throw new Error(
          payload?.error || 'الخدمة مشغولة حالياً، يرجى المحاولة بعد ثوانٍ.'
        );
      }

      const matchedPricing = payload.matchedPricingId
        ? pricingList.find((p) => p.id === payload.matchedPricingId)
        : undefined;

      const parsedSurfaces = (payload.surface || '')
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter((s): s is ToothSurface =>
          ['O', 'M', 'D', 'B', 'L'].includes(s)
        );

      const resolvedPrice =
        matchedPricing !== undefined
          ? formatEditableNumberInput(matchedPricing.patient_price ?? 0)
          : payload.price !== null && payload.price !== undefined
          ? formatEditableNumberInput(payload.price)
          : '';

      setDraft({
        toothNumber:
          payload.toothNumber && ALL_FDI_TEETH.includes(payload.toothNumber)
            ? payload.toothNumber
            : 16,
        condition: payload.condition || 'caries',
        surfaces: parsedSurfaces,
        treatmentName: toEnglishDigits(
          matchedPricing?.name || payload.treatmentName || clean
        ),
        matchedPricingId: matchedPricing?.id || '',
        price: resolvedPrice,
        currency: normalizeCurrency(
          matchedPricing?.currency || payload.currency || 'ل.س'
        ),
        autoBill: canManagePayments && parseSafeNumber(resolvedPrice, 0) > 0,
        note: '',
        confidenceNote: toEnglishDigits(
          payload.confidenceNote ||
            (payload.toothNumber
              ? 'يرجى مراجعة البيانات ثم الضغط على تأكيد وإضافة للمخطط.'
              : 'لم يُذكر رقم سن محدد، يرجى اختيار رقم السن يدوياً قبل الحفظ.')
        ),
      });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message.trim() : '';
      const hasArabic = /[\u0600-\u06FF]/.test(rawMsg);
      const looksTechnical =
        !rawMsg ||
        rawMsg.startsWith('{') ||
        rawMsg.startsWith('<') ||
        /UNAVAILABLE|INVALID_ARGUMENT|high demand|Thinking level/i.test(rawMsg);
      setErrorMsg(
        hasArabic && !looksTechnical
          ? rawMsg
          : 'الخدمة مشغولة حالياً، يرجى المحاولة بعد ثوانٍ.'
      );
    } finally {
      setParsing(false);
    }
  };

  const handleToggleMic = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setErrorMsg(
        'الإملاء الصوتي غير مدعوم في هذا المتصفح، يمكنك كتابة النص مباشرة مثل: 64 نخر.'
      );
      return;
    }

    setErrorMsg(null);
    const recognition = new Ctor();
    recognition.lang = 'ar-SA';
    recognition.continuous = false;
    recognition.interimResults = true;

    let finalCaptured = '';
    recognition.onresult = (ev) => {
      let combined = '';
      for (let i = 0; i < ev.results.length; i += 1) {
        const res = ev.results[i];
        combined += res[0]?.transcript || '';
        if (res.isFinal) {
          finalCaptured = toEnglishDigits(combined).trim();
        }
      }
      if (combined.trim()) {
        setTranscriptInput(toEnglishDigits(combined).trim());
      }
    };

    recognition.onerror = (ev) => {
      setListening(false);
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        setErrorMsg(
          'تم رفض إذن الميكروفون. يرجى السماح للمتصفح بالوصول إلى الميكروفون أو استخدام الكتابة.'
        );
      } else if (ev.error !== 'aborted') {
        setErrorMsg('تعذر التقاط الصوت بوضوح، يرجى المحاولة مجدداً أو الكتابة.');
      }
    };

    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
      const toAnalyze = toEnglishDigits(finalCaptured || transcriptInput).trim();
      if (toAnalyze) {
        void parseTranscriptWithAi(toAnalyze);
      }
    };

    recognitionRef.current = recognition;
    setListening(true);
    try {
      recognition.start();
    } catch {
      setListening(false);
      setErrorMsg('تعذر تشغيل الميكروفون على هذا الجهاز.');
    }
  };

  const handleDraftSelectPricing = (pricingId: string) => {
    if (!draft) return;
    const found = pricingList.find((p) => p.id === pricingId);
    if (!found) {
      setDraft({
        ...draft,
        matchedPricingId: '',
      });
      return;
    }
    setDraft({
      ...draft,
      matchedPricingId: found.id,
      treatmentName: found.name,
      price: formatEditableNumberInput(found.patient_price ?? 0),
      currency: normalizeCurrency(found.currency),
      autoBill: canManagePayments && Number(found.patient_price ?? 0) > 0,
    });
  };

  const handleConfirmAdd = async () => {
    if (!draft) return;
    if (!resolvedPatientId) {
      setErrorMsg('يرجى اختيار المريض قبل إضافة المعالجة إلى المخطط.');
      return;
    }

    setSavingConfirm(true);
    setErrorMsg(null);
    try {
      const cleanTreatment = draft.treatmentName.trim();
      const cleanExtraNote = draft.note.trim();
      const mergedNotes = cleanTreatment
        ? cleanExtraNote
          ? `${cleanTreatment} — ${cleanExtraNote}`
          : cleanTreatment
        : cleanExtraNote;

      await onSaveTooth({
        patient_id: resolvedPatientId,
        tooth_number: draft.toothNumber,
        condition: draft.condition,
        surface: draft.surfaces.length > 0 ? draft.surfaces.join(',') : null,
        notes: mergedNotes || null,
      });

      const numericPrice = parseSafeNumber(draft.price, 0);
      let billedInvoiceId: string | undefined;
      if (
        cleanTreatment &&
        canManagePayments &&
        draft.autoBill &&
        numericPrice > 0 &&
        onSaveInvoice
      ) {
        const savedInv = await onSaveInvoice({
          patient_id: resolvedPatientId,
          description: `${cleanTreatment} - سن ${draft.toothNumber}`,
          total_amount: numericPrice,
          paid_amount: 0,
          status: 'unpaid',
        });
        saveRecordCurrency(INVOICE_CURRENCY_KEY, savedInv.id, draft.currency);
        billedInvoiceId = savedInv.id;
      }

      if (cleanTreatment) {
        const metaMap = getStoredJson<Record<string, ToothPricingMeta>>(
          TOOTH_PRICING_META_KEY,
          {}
        );
        const key = `${resolvedPatientId}:${draft.toothNumber}`;
        setStoredJson(TOOTH_PRICING_META_KEY, {
          ...metaMap,
          [key]: {
            pricingId: draft.matchedPricingId || undefined,
            treatmentName: cleanTreatment,
            price: numericPrice,
            currency: draft.currency,
            billedInvoiceId,
            updatedAt: new Date().toISOString(),
          },
        });
      }

      onNotify?.(
        `تمت إضافة ${cleanTreatment || 'معالجة'} على السن ${draft.toothNumber} إلى المخطط بنجاح`
      );
      setDraft(null);
      setTranscriptInput('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر حفظ المعالجة في المخطط.'
      );
    } finally {
      setSavingConfirm(false);
    }
  };

  return (
    <div
      className={`rounded-2xl border border-teal-200 bg-gradient-to-l from-teal-50/60 to-white ${
        compact ? 'p-4' : 'p-4 sm:p-5'
      } space-y-3.5`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-8 h-8 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </span>
          <div>
            <button
              type="button"
              onClick={handleToggleMic}
              className="text-right text-sm font-bold text-slate-900 hover:text-teal-700 transition-colors"
            >
              مساعدك الذكي جاهز — انقر للتحدث بالصوت أو الكتابة
            </button>
            <p className="text-[11px] text-slate-500">
              تحدث أو اكتب مثال: &quot;64 نخر&quot; أو &quot;54 تاج&quot; أو &quot;46 عصب&quot; وسيتم تحليل السن والسعر للمراجعة قبل الحفظ.
            </p>
          </div>
        </div>
      </div>

      {!fixedPatientId && patients.length > 0 && (
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            المريض المستهدف
          </label>
          <select
            value={targetPatientId}
            onChange={(e) => setTargetPatientId(e.target.value)}
            className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-800 focus:outline-none focus:border-teal-500"
          >
            <option value="">-- اختر مريضاً --</option>
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name}
                {p.phone ? ` (${p.phone})` : ''}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
        <div className="flex-1 flex items-center gap-2">
          <button
            type="button"
            onClick={handleToggleMic}
            title={
              speechSupported
                ? 'التحدث لإدخال المعالجة'
                : 'الإملاء الصوتي غير مدعوم'
            }
            className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors ${
              listening
                ? 'bg-rose-600 border-rose-600 text-white animate-pulse'
                : 'bg-white border-teal-200 text-teal-800 hover:bg-teal-50'
            }`}
          >
            {listening ? (
              <>
                <MicOff className="w-4 h-4" />
                <span>إيقاف الاستماع</span>
              </>
            ) : (
              <>
                <Mic className="w-4 h-4" />
                <span>إملاء صوتي</span>
              </>
            )}
          </button>

          <input
            type="text"
            value={transcriptInput}
            onChange={(e) => setTranscriptInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void parseTranscriptWithAi(transcriptInput);
              }
            }}
            placeholder="مثال: 64 نخر، أو 54 تاج، أو 46 معالجة عصب..."
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:border-teal-500"
          />
        </div>

        <button
          type="button"
          disabled={parsing || !transcriptInput.trim()}
          onClick={() => void parseTranscriptWithAi(transcriptInput)}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-teal-600 text-white text-xs sm:text-sm font-semibold hover:bg-teal-700 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Sparkles className="w-4 h-4" />
          <span>{parsing ? 'جاري التحليل...' : 'تحليل وإدراج'}</span>
        </button>
      </div>

      {/* Quick sample chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-slate-500">أمثلة سريعة:</span>
        {['64 نخر', '54 تاج', '46 عصب', '36 خلع'].map((sample) => (
          <button
            key={sample}
            type="button"
            onClick={() => {
              setTranscriptInput(sample);
              void parseTranscriptWithAi(sample);
            }}
            className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-medium text-slate-700 hover:border-teal-400 hover:text-teal-800 transition-colors"
          >
            {sample}
          </button>
        ))}
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
          {errorMsg}
        </div>
      )}

      {/* Confirmation Card before saving */}
      {draft && (
        <div className="rounded-2xl border-2 border-teal-300 bg-white p-4 space-y-3.5 shadow-sm">
          <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div className="flex items-center gap-2">
              <Stethoscope className="w-4 h-4 text-teal-600 shrink-0" />
              <div>
                <h5 className="text-xs sm:text-sm font-bold text-slate-900">
                  مراجعة وتأكيد الإضافة للمخطط
                </h5>
                <p className="text-[11px] text-teal-700 mt-0.5">
                  {draft.confidenceNote}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDraft(null)}
              aria-label="إلغاء البطاقة"
              className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                رقم السن (FDI — دائم أو لبني)
              </label>
              <select
                value={draft.toothNumber}
                onChange={(e) =>
                  setDraft({...draft, toothNumber: Number(e.target.value)})
                }
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-teal-500"
              >
                <optgroup label="الأسنان الدائمة (11-48)">
                  {ALL_FDI_TEETH.filter((n) => n < 50).map((num) => (
                    <option key={num} value={num}>
                      السن #{num}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="الأسنان اللبنية للأطفال (51-85)">
                  {ALL_FDI_TEETH.filter((n) => n >= 50).map((num) => (
                    <option key={num} value={num}>
                      السن اللبني #{num}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                الحالة السريرية
              </label>
              <select
                value={draft.condition}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    condition: e.target.value as ToothCondition,
                  })
                }
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-teal-500"
              >
                {Object.entries(TOOTH_CONDITIONS).map(([k, meta]) => (
                  <option key={k} value={k}>
                    {meta.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Surfaces */}
          <div>
            <span className="block text-[11px] font-semibold text-slate-600 mb-1">
              الأسطح المصابة (اختياري)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {TOOTH_SURFACES.map((s) => {
                const active = draft.surfaces.includes(s.code);
                return (
                  <button
                    key={s.code}
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        surfaces: active
                          ? draft.surfaces.filter((x) => x !== s.code)
                          : [...draft.surfaces, s.code],
                      })
                    }
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                      active
                        ? 'bg-teal-600 border-teal-600 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {pricingList.length > 0 && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  بند التسعير المطابق
                </label>
                <select
                  value={draft.matchedPricingId}
                  onChange={(e) => handleDraftSelectPricing(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-teal-200 bg-teal-50/40 text-xs text-slate-900 focus:outline-none focus:border-teal-500"
                >
                  <option value="">-- بدون بند من القائمة / إدخال يدوي --</option>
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
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                اسم المعالجة
              </label>
              <input
                type="text"
                value={draft.treatmentName}
                onChange={(e) =>
                  setDraft({...draft, treatmentName: e.target.value})
                }
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:border-teal-500"
              />
            </div>
          </div>

          {canManagePayments && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  السعر للمريض ({draft.currency})
                </label>
                <div className="flex items-stretch gap-1.5">
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    readOnly={!isOwner && Boolean(draft.matchedPricingId)}
                    value={draft.price}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        price: formatEditableNumberInput(e.target.value),
                      })
                    }
                    placeholder="0"
                    className={`w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-mono tabular-nums text-left focus:outline-none focus:border-teal-500 ${
                      !isOwner && Boolean(draft.matchedPricingId)
                        ? 'bg-slate-100 text-slate-600 cursor-not-allowed'
                        : ''
                    }`}
                  />
                  <select
                    aria-label="العملة"
                    disabled={!isOwner && Boolean(draft.matchedPricingId)}
                    value={draft.currency}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        currency: e.target.value as 'ل.س' | 'USD',
                      })
                    }
                    className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700"
                  >
                    <option value="ل.س">ل.س</option>
                    <option value="USD">USD</option>
                  </select>
                </div>
                {!isOwner && Boolean(draft.matchedPricingId) && (
                  <p className="text-[10px] text-slate-500 mt-1 flex items-center gap-1">
                    <Lock className="w-3 h-3 text-slate-400" />
                    <span>السعر معتمد من قائمة العيادة.</span>
                  </p>
                )}
              </div>

              {onSaveInvoice && (
                <label className="flex items-center gap-2 text-xs text-slate-700 pb-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.autoBill}
                    onChange={(e) =>
                      setDraft({...draft, autoBill: e.target.checked})
                    }
                    className="w-4 h-4 accent-teal-600 rounded"
                  />
                  <span>إضافة البند لحساب المريض تلقائياً</span>
                </label>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={savingConfirm}
              onClick={handleConfirmAdd}
              className="min-h-[40px] px-4 py-1.5 rounded-xl bg-teal-600 text-white text-xs sm:text-sm font-semibold hover:bg-teal-700 disabled:opacity-60 inline-flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {savingConfirm ? 'جاري الحفظ...' : 'تأكيد وإضافة للمخطط'}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
