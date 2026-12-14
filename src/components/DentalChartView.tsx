import React, {useEffect, useMemo, useState} from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Lock,
  Receipt,
  RotateCcw,
  Stethoscope,
  Tag,
  UserCheck,
} from 'lucide-react';
import {
  DentalChartEntry,
  formatCurrency,
  formatEditableNumberInput,
  getStoredJson,
  INVOICE_CURRENCY_KEY,
  Invoice,
  LabOrder,
  LabPayment,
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
  ToothCondition,
  ToothPricingMeta,
  ToothSurface,
  TreatmentPricing,
} from '../types/clinic';
import {findLinkedLabRecords} from '../lib/labSync';
import {LabSyncAlertModal, LabSyncPromptContext} from './LabSyncAlertModal';
import {Modal} from './Modal';
import {EmptyState} from './StateViews';

function inferConditionFromTreatment(name: string): ToothCondition | null {
  const n = name.trim().toLowerCase();
  if (!n) return null;
  if (/عصب|لبي|لب|rct|سحب/.test(n)) return 'rct';
  if (/تاج|تلبيس|زيركون|بورسلين|إيماكس|ايماكس|جسر|crown|فينير/.test(n)) {
    return 'crown';
  }
  if (/زراع|زرع|implant/.test(n)) return 'implant';
  if (/قلع|خلع|extract|missing/.test(n)) return 'missing';
  if (/حشو|كمبوزيت|أملغم|املغم|ضوئية|ضوئيه|filling/.test(n)) return 'filling';
  return null;
}

interface DentalChartViewProps {
  patients: Patient[];
  selectedPatientId: string;
  onSelectPatient: (id: string) => void;
  chartEntries: DentalChartEntry[];
  pricingList: TreatmentPricing[];
  isOwner: boolean;
  canManagePayments?: boolean;
  loadingChart: boolean;
  embedded?: boolean;
  onBack?: () => void;
  backLabel?: string;
  onSaveTooth: (payload: {
    patient_id: string;
    tooth_number: number;
    condition: ToothCondition;
    surface: string | null;
    notes: string | null;
  }) => Promise<void>;
  onResetTooth: (patientId: string, toothNumber: number) => Promise<void>;
  onSaveInvoice?: (
    data: Omit<Invoice, 'id' | 'clinic_id' | 'created_at' | 'patient'>,
    editingId?: string
  ) => Promise<Invoice>;
  onNotify?: (msg: string) => void;
  labOrders?: LabOrder[];
  labPayments?: LabPayment[];
  onSyncLabRecords?: (context: LabSyncPromptContext) => Promise<void>;
  onOpenLabPayments?: () => void;
}

const ToothButton: React.FC<{
  toothNumber: number;
  entry?: DentalChartEntry;
  isUpper: boolean;
  isPrimary?: boolean;
  onClick: () => void;
}> = ({toothNumber, entry, isUpper, isPrimary = false, onClick}) => {
  const condition = (entry?.condition as ToothCondition) || 'healthy';
  const meta = TOOTH_CONDITIONS[condition] || TOOTH_CONDITIONS.healthy;
  const surfaces = entry?.surface
    ? entry.surface
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const isMissing = condition === 'missing';

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group flex flex-col items-center justify-between p-1.5 rounded-xl border transition-all min-w-[42px] sm:min-w-[48px] ${
        isPrimary ? 'min-h-[68px]' : 'min-h-[76px]'
      } ${meta.bg} ${meta.border} hover:ring-2 hover:ring-teal-500/30`}
      title={`السن ${toothNumber} - ${meta.label}`}
    >
      {!isUpper && (
        <span className="text-[11px] font-mono font-semibold tabular-nums text-slate-700">
          {toothNumber}
        </span>
      )}

      {/* Clean anatomical crown SVG */}
      <div className="relative flex items-center justify-center my-0.5">
        <svg
          viewBox="0 0 32 36"
          className={`w-6 h-7 transition-transform group-hover:scale-105 ${
            isUpper ? '' : 'rotate-180'
          }`}
        >
          <path
            d="M7 10c0-4 3-7 7-7 1.2 0 1.8.6 2 .6s.8-.6 2-.6c4 0 7 3 7 7 0 5-2 9-3 14-.8 4-1.5 9-3.5 9-1.4 0-2-3.5-2.5-7-.5 3.5-1.1 7-2.5 7-2 0-2.7-5-3.5-9-1-5-3-9-3-14z"
            fill={isMissing ? '#e2e8f0' : '#ffffff'}
            stroke={meta.color}
            strokeWidth={condition === 'healthy' ? '1.5' : '2'}
            strokeDasharray={isMissing ? '2 2' : undefined}
          />
          {condition === 'rct' && (
            <path
              d="M14 10v18M18 10v18"
              stroke={meta.color}
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          )}
          {condition === 'implant' && (
            <path
              d="M13 14h6M13 18h6M14 22h4M16 10v18"
              stroke={meta.color}
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          )}
          {condition === 'caries' && (
            <circle cx="16" cy="11" r="3.2" fill={meta.color} />
          )}
          {condition === 'filling' && (
            <rect x="12.5" y="8" width="7" height="5" rx="1.5" fill={meta.color} />
          )}
          {condition === 'crown' && (
            <path
              d="M8.5 11.5c0-4 2.5-6.5 6-6.5h3c3.5 0 6 2.5 6 6.5v2H8.5v-2z"
              fill={meta.color}
              fillOpacity="0.35"
              stroke={meta.color}
              strokeWidth="1.5"
            />
          )}
          {isMissing && (
            <path
              d="M10 10l12 14M22 10L10 24"
              stroke="#64748b"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          )}
        </svg>
      </div>

      <div className="flex flex-col items-center gap-0.5">
        {surfaces.length > 0 && (
          <span className="text-[9px] font-mono font-semibold text-slate-600 leading-none">
            {surfaces.join('')}
          </span>
        )}
        {condition !== 'healthy' && (
          <span className={`text-[9px] font-semibold leading-none ${meta.text}`}>
            {meta.short}
          </span>
        )}
      </div>

      {isUpper && (
        <span className="text-[11px] font-mono font-semibold tabular-nums text-slate-700">
          {toothNumber}
        </span>
      )}
    </button>
  );
};

export const DentalChartView: React.FC<DentalChartViewProps> = ({
  patients,
  selectedPatientId,
  onSelectPatient,
  chartEntries,
  pricingList,
  isOwner,
  canManagePayments = true,
  loadingChart,
  embedded = false,
  onBack,
  backLabel = 'رجوع',
  onSaveTooth,
  onResetTooth,
  onSaveInvoice,
  onNotify,
  labOrders = [],
  labPayments = [],
  onSyncLabRecords,
  onOpenLabPayments,
}) => {
  const [dentitionTab, setDentitionTab] = useState<'permanent' | 'primary' | 'both'>(
    'permanent'
  );
  const [activeTooth, setActiveTooth] = useState<number | null>(null);
  const [condition, setCondition] = useState<ToothCondition>('caries');
  const [surfaces, setSurfaces] = useState<ToothSurface[]>([]);
  const [notes, setNotes] = useState('');
  const [selectedPricingId, setSelectedPricingId] = useState('');
  const [treatmentName, setTreatmentName] = useState('');
  const [treatmentPrice, setTreatmentPrice] = useState('');
  const [treatmentCurrency, setTreatmentCurrency] = useState<'ل.س' | 'USD'>('ل.س');
  const [autoBill, setAutoBill] = useState(true);
  const [toothPricingMap, setToothPricingMap] = useState<
    Record<string, ToothPricingMeta>
  >(() => getStoredJson<Record<string, ToothPricingMeta>>(TOOTH_PRICING_META_KEY, {}));
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [labSyncPrompt, setLabSyncPrompt] = useState<LabSyncPromptContext | null>(
    null
  );

  const entryMap = useMemo(() => {
    const map = new Map<number, DentalChartEntry>();
    for (const entry of chartEntries) {
      map.set(Number(entry.tooth_number), entry);
    }
    return map;
  }, [chartEntries]);

  const selectedPatient = patients.find((p) => p.id === selectedPatientId);

  const activeToothKey =
    selectedPatientId && activeTooth !== null
      ? `${selectedPatientId}:${activeTooth}`
      : '';
  const activeToothMeta = activeToothKey
    ? toothPricingMap[activeToothKey]
    : undefined;

  useEffect(() => {
    if (activeTooth === null) return;
    setFormError(null);
    setSelectedPricingId('');
    setTreatmentName('');
    setTreatmentPrice('');
    setTreatmentCurrency('ل.س');
    setAutoBill(true);

    const existing = entryMap.get(activeTooth);
    if (existing) {
      setCondition((existing.condition as ToothCondition) || 'caries');
      const parsed = (existing.surface || '')
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter((s): s is ToothSurface =>
          ['O', 'M', 'D', 'B', 'L'].includes(s)
        );
      setSurfaces(parsed);
      setNotes(existing.notes || '');
    } else {
      setCondition('caries');
      setSurfaces([]);
      setNotes('');
    }
  }, [activeTooth, entryMap]);

  const handleSelectPricing = (pricingId: string) => {
    setSelectedPricingId(pricingId);
    const found = pricingList.find((p) => p.id === pricingId);
    if (!found) {
      setTreatmentName('');
      setTreatmentPrice('');
      setTreatmentCurrency('ل.س');
      return;
    }
    setTreatmentName(found.name);
    setTreatmentPrice(formatEditableNumberInput(found.patient_price ?? 0));
    setTreatmentCurrency(normalizeCurrency(found.currency));
    setAutoBill(true);

    const inferred = inferConditionFromTreatment(found.name);
    if (inferred) {
      setCondition(inferred);
    }
  };

  const toggleSurface = (code: ToothSurface) => {
    setSurfaces((prev) =>
      prev.includes(code) ? prev.filter((s) => s !== code) : [...prev, code]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId || activeTooth === null) return;
    setSaving(true);
    setFormError(null);
    const currentTooth = activeTooth;
    const previousEntry = entryMap.get(currentTooth);
    const previousMeta = activeToothMeta;
    const hadPrevious = Boolean(previousEntry || previousMeta);
    try {
      const cleanNotes = notes.trim();
      const chosenTreatment = treatmentName.trim();
      const mergedNotes = chosenTreatment
        ? cleanNotes
          ? cleanNotes.includes(chosenTreatment)
            ? cleanNotes
            : `${chosenTreatment} — ${cleanNotes}`
          : chosenTreatment
        : cleanNotes;

      if (
        condition === 'healthy' &&
        surfaces.length === 0 &&
        !mergedNotes &&
        !selectedPricingId
      ) {
        await onResetTooth(selectedPatientId, currentTooth);
        setActiveTooth(null);
        const matches = findLinkedLabRecords({
          patientId: selectedPatientId,
          patientName: selectedPatient?.full_name,
          toothNumber: currentTooth,
          treatmentNames: [previousMeta?.treatmentName, previousEntry?.notes],
          labOrders,
          labPayments,
        });
        if (matches.hasMatches) {
          setLabSyncPrompt({
            actionType: 'delete',
            patientName: selectedPatient?.full_name || 'مريض',
            toothNumber: currentTooth,
            treatmentLabel:
              previousMeta?.treatmentName ||
              previousEntry?.notes ||
              `سن ${currentTooth}`,
            linkedOrders: matches.linkedOrders,
            linkedPayments: matches.linkedPayments,
          });
        }
        return;
      }

      await onSaveTooth({
        patient_id: selectedPatientId,
        tooth_number: currentTooth,
        condition,
        surface: surfaces.length > 0 ? surfaces.join(',') : null,
        notes: mergedNotes || null,
      });

      const numericPrice = parseSafeNumber(treatmentPrice, 0);
      let billedInvoiceId: string | undefined = activeToothMeta?.billedInvoiceId;

      if (
        chosenTreatment &&
        canManagePayments &&
        autoBill &&
        numericPrice > 0 &&
        onSaveInvoice
      ) {
        const savedInvoice = await onSaveInvoice({
          patient_id: selectedPatientId,
          description: `${chosenTreatment} - سن ${currentTooth}`,
          total_amount: numericPrice,
          paid_amount: 0,
          status: 'unpaid',
        });
        saveRecordCurrency(INVOICE_CURRENCY_KEY, savedInvoice.id, treatmentCurrency);
        billedInvoiceId = savedInvoice.id;
        onNotify?.(
          `تم تسجيل ${chosenTreatment} على السن ${currentTooth} وإضافة ${formatCurrency(
            numericPrice,
            treatmentCurrency
          )} لحساب المريض`
        );
      }

      if (chosenTreatment && activeToothKey) {
        const nextMap: Record<string, ToothPricingMeta> = {
          ...toothPricingMap,
          [activeToothKey]: {
            pricingId: selectedPricingId || undefined,
            treatmentName: chosenTreatment,
            price: numericPrice,
            currency: treatmentCurrency,
            billedInvoiceId,
            updatedAt: new Date().toISOString(),
          },
        };
        setToothPricingMap(nextMap);
        setStoredJson(TOOTH_PRICING_META_KEY, nextMap);
      }

      setActiveTooth(null);

      if (hadPrevious || chosenTreatment) {
        const matches = findLinkedLabRecords({
          patientId: selectedPatientId,
          patientName: selectedPatient?.full_name,
          toothNumber: currentTooth,
          treatmentNames: [
            chosenTreatment,
            previousMeta?.treatmentName,
            previousEntry?.notes,
            mergedNotes,
          ],
          labOrders,
          labPayments,
        });
        const meaningfulEdit =
          hadPrevious &&
          (previousEntry?.condition !== condition ||
            (previousEntry?.notes || '') !== (mergedNotes || '') ||
            Boolean(chosenTreatment));
        if (matches.hasMatches && meaningfulEdit) {
          setLabSyncPrompt({
            actionType: 'edit',
            patientName: selectedPatient?.full_name || 'مريض',
            toothNumber: currentTooth,
            treatmentLabel:
              chosenTreatment ||
              previousMeta?.treatmentName ||
              mergedNotes ||
              `سن ${currentTooth}`,
            newTreatmentName: chosenTreatment || null,
            linkedOrders: matches.linkedOrders,
            linkedPayments: matches.linkedPayments,
          });
        }
      }
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'تعذر حفظ حالة السن.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!selectedPatientId || activeTooth === null) return;
    setSaving(true);
    setFormError(null);
    const currentTooth = activeTooth;
    const previousEntry = entryMap.get(currentTooth);
    const previousMeta = activeToothMeta;
    try {
      await onResetTooth(selectedPatientId, currentTooth);
      if (activeToothKey && toothPricingMap[activeToothKey]) {
        const nextMap = {...toothPricingMap};
        delete nextMap[activeToothKey];
        setToothPricingMap(nextMap);
        setStoredJson(TOOTH_PRICING_META_KEY, nextMap);
      }
      setActiveTooth(null);

      const matches = findLinkedLabRecords({
        patientId: selectedPatientId,
        patientName: selectedPatient?.full_name,
        toothNumber: currentTooth,
        treatmentNames: [previousMeta?.treatmentName, previousEntry?.notes],
        labOrders,
        labPayments,
      });
      if (matches.hasMatches) {
        setLabSyncPrompt({
          actionType: 'delete',
          patientName: selectedPatient?.full_name || 'مريض',
          toothNumber: currentTooth,
          treatmentLabel:
            previousMeta?.treatmentName ||
            previousEntry?.notes ||
            `سن ${currentTooth}`,
          linkedOrders: matches.linkedOrders,
          linkedPayments: matches.linkedPayments,
        });
      }
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'تعذر إعادة تعيين حالة السن.'
      );
    } finally {
      setSaving(false);
    }
  };

  if (patients.length === 0) {
    return (
      <EmptyState
        icon={<Stethoscope className="w-6 h-6" />}
        title="لا يوجد مرضى لعرض مخطط الأسنان"
        description="قم بإضافة مريض أولاً من صفحة المرضى لتتمكن من تسجيل حالات الأسنان حسب ترقيم FDI."
      />
    );
  }

  return (
    <div className="space-y-5">
      {!embedded && onBack && (
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2 text-xs sm:text-sm font-semibold transition-colors"
          >
            <ArrowRight className="w-4 h-4 text-teal-700" />
            <span>{backLabel}</span>
          </button>
          {selectedPatient && (
            <span className="text-xs font-medium text-slate-500 truncate">
              ملف المريض: <strong className="text-slate-800">{selectedPatient.full_name}</strong>
            </span>
          )}
        </div>
      )}

      {/* Patient Selector & Dentition Switch */}
      <div
        className={`${
          embedded
            ? 'flex flex-col sm:flex-row sm:items-center justify-between gap-3'
            : 'bg-white rounded-2xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4'
        }`}
      >
        {!embedded ? (
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-700 shrink-0">
              <UserCheck className="w-4 h-4 text-teal-600" />
              <span>المريض المحدد:</span>
            </div>
            <select
              value={selectedPatientId}
              onChange={(e) => onSelectPatient(e.target.value)}
              className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 focus:outline-none focus:border-teal-500 flex-1 max-w-md"
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} {p.phone ? `(${p.phone})` : ''}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            اضغط على أي سن لاختيار العلاج من قائمة الأسعار وإضافته مباشرة لحساب المريض.
          </p>
        )}

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start lg:self-auto">
          {(
            [
              {key: 'permanent', label: 'الأسنان الدائمة (11-48)'},
              {key: 'primary', label: 'الأسنان اللبنية (51-85)'},
              {key: 'both', label: 'عرض الكل'},
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setDentitionTab(tab.key)}
              className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                dentitionTab === tab.key
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Color Legend */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-1 text-xs text-slate-600">
        {(Object.keys(TOOTH_CONDITIONS) as ToothCondition[]).map((key) => {
          const info = TOOTH_CONDITIONS[key];
          return (
            <div key={key} className="flex items-center gap-1.5">
              <span
                className="w-3 h-3 rounded-sm border"
                style={{backgroundColor: info.color, borderColor: info.color}}
              />
              <span>{info.label}</span>
            </div>
          );
        })}
      </div>

      {/* FDI Dental Arch Diagram */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 space-y-6">
        {loadingChart ? (
          <div className="py-12 text-center text-sm text-slate-500 animate-pulse">
            جاري تحميل مخطط الأسنان للمريض {selectedPatient?.full_name}...
          </div>
        ) : (
          <>
            {(dentitionTab === 'permanent' || dentitionTab === 'both') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                  <span>الأسنان الدائمة (FDI 11–48)</span>
                  <span>يمين المريض / يسار المريض</span>
                </div>

                {/* Upper Permanent Arch */}
                <div className="overflow-x-auto pb-2">
                  <div
                    dir="ltr"
                    className="min-w-[760px] flex items-center justify-center gap-1.5"
                  >
                    <div className="flex items-center gap-1">
                      {PERMANENT_UPPER_RIGHT.map((num) => (
                        <ToothButton
                          key={num}
                          toothNumber={num}
                          entry={entryMap.get(num)}
                          isUpper
                          onClick={() => setActiveTooth(num)}
                        />
                      ))}
                    </div>
                    <div className="w-px h-16 bg-slate-200 mx-1.5 shrink-0" />
                    <div className="flex items-center gap-1">
                      {PERMANENT_UPPER_LEFT.map((num) => (
                        <ToothButton
                          key={num}
                          toothNumber={num}
                          entry={entryMap.get(num)}
                          isUpper
                          onClick={() => setActiveTooth(num)}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div className="border-t border-dashed border-slate-200" />

                {/* Lower Permanent Arch */}
                <div className="overflow-x-auto pb-2">
                  <div
                    dir="ltr"
                    className="min-w-[760px] flex items-center justify-center gap-1.5"
                  >
                    <div className="flex items-center gap-1">
                      {PERMANENT_LOWER_RIGHT.map((num) => (
                        <ToothButton
                          key={num}
                          toothNumber={num}
                          entry={entryMap.get(num)}
                          isUpper={false}
                          onClick={() => setActiveTooth(num)}
                        />
                      ))}
                    </div>
                    <div className="w-px h-16 bg-slate-200 mx-1.5 shrink-0" />
                    <div className="flex items-center gap-1">
                      {PERMANENT_LOWER_LEFT.map((num) => (
                        <ToothButton
                          key={num}
                          toothNumber={num}
                          entry={entryMap.get(num)}
                          isUpper={false}
                          onClick={() => setActiveTooth(num)}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {dentitionTab === 'both' && (
              <div className="border-t border-slate-200 my-2" />
            )}

            {(dentitionTab === 'primary' || dentitionTab === 'both') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                  <span>الأسنان اللبنية (FDI 51–85)</span>
                  <span>يمين المريض / يسار المريض</span>
                </div>

                {/* Upper Primary Arch */}
                <div className="overflow-x-auto pb-2">
                  <div
                    dir="ltr"
                    className="min-w-[500px] flex items-center justify-center gap-1.5"
                  >
                    <div className="flex items-center gap-1">
                      {PRIMARY_UPPER_RIGHT.map((num) => (
                        <ToothButton
                          key={num}
                          toothNumber={num}
                          entry={entryMap.get(num)}
                          isUpper
                          isPrimary
                          onClick={() => setActiveTooth(num)}
                        />
                      ))}
                    </div>
                    <div className="w-px h-14 bg-slate-200 mx-1.5 shrink-0" />
                    <div className="flex items-center gap-1">
                      {PRIMARY_UPPER_LEFT.map((num) => (
                        <ToothButton
                          key={num}
                          toothNumber={num}
                          entry={entryMap.get(num)}
                          isUpper
                          isPrimary
                          onClick={() => setActiveTooth(num)}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div className="border-t border-dashed border-slate-200" />

                {/* Lower Primary Arch */}
                <div className="overflow-x-auto pb-2">
                  <div
                    dir="ltr"
                    className="min-w-[500px] flex items-center justify-center gap-1.5"
                  >
                    <div className="flex items-center gap-1">
                      {PRIMARY_LOWER_RIGHT.map((num) => (
                        <ToothButton
                          key={num}
                          toothNumber={num}
                          entry={entryMap.get(num)}
                          isUpper={false}
                          isPrimary
                          onClick={() => setActiveTooth(num)}
                        />
                      ))}
                    </div>
                    <div className="w-px h-14 bg-slate-200 mx-1.5 shrink-0" />
                    <div className="flex items-center gap-1">
                      {PRIMARY_LOWER_LEFT.map((num) => (
                        <ToothButton
                          key={num}
                          toothNumber={num}
                          entry={entryMap.get(num)}
                          isUpper={false}
                          isPrimary
                          onClick={() => setActiveTooth(num)}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Recorded Clinical Findings Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">
            سجل الحالات السريرية للأسنان ({chartEntries.length})
          </h3>
          <span className="text-xs text-slate-500">
            اضغط على أي سن في المخطط أعلاه لتحديث حالته
          </span>
        </div>

        {chartEntries.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-500">
            لم يتم تسجيل أي حالات علاجية على أسنان هذا المريض حتى الآن.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {chartEntries
              .slice()
              .sort((a, b) => Number(a.tooth_number) - Number(b.tooth_number))
              .map((entry) => {
                const info =
                  TOOTH_CONDITIONS[entry.condition as ToothCondition] ||
                  TOOTH_CONDITIONS.healthy;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => setActiveTooth(Number(entry.tooth_number))}
                    className="w-full text-right px-5 py-3 flex items-center justify-between gap-4 hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-9 h-9 rounded-xl bg-slate-100 font-mono font-bold text-sm text-slate-800 flex items-center justify-center tabular-nums shrink-0">
                        {entry.tooth_number}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm">
                          <span className={`font-semibold ${info.text}`}>
                            {info.label}
                          </span>
                          {entry.surface && (
                            <>
                              <span className="text-slate-300" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-xs font-mono text-slate-600">
                                السطح: {entry.surface}
                              </span>
                            </>
                          )}
                        </div>
                        {entry.notes && (
                          <p className="text-xs text-slate-500 truncate mt-0.5">
                            {entry.notes}
                          </p>
                        )}
                      </div>
                    </div>
                    <span className="text-xs text-teal-600 font-medium shrink-0">
                      تعديل
                    </span>
                  </button>
                );
              })}
          </div>
        )}
      </div>

      {/* Tooth Edit Modal */}
      <Modal
        open={activeTooth !== null}
        onClose={() => setActiveTooth(null)}
        title={`علاج وحالة السن رقم ${activeTooth ?? ''}`}
        subtitle={
          selectedPatient
            ? `المريض: ${selectedPatient.full_name} · نظام الترقيم FDI`
            : undefined
        }
      >
        <form onSubmit={handleSave} className="space-y-5">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {formError}
            </div>
          )}

          {/* Direct One-Click Pricing Selector */}
          <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-teal-950 inline-flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-teal-700" />
                <span>اختيار العلاج من قائمة أسعار العيادة</span>
              </label>
              {activeToothMeta && (
                <span className="text-[11px] font-medium text-teal-800 bg-white px-2 py-0.5 rounded-lg border border-teal-200">
                  المسجل سابقاً: {activeToothMeta.treatmentName}
                </span>
              )}
            </div>

            {pricingList.length === 0 ? (
              <p className="text-xs text-slate-600">
                لا توجد بنود تسعير مضافة بعد في قائمة الأسعار. يمكنك تسجيل الحالة السريرية أدناه.
              </p>
            ) : (
              <select
                value={selectedPricingId}
                onChange={(e) => handleSelectPricing(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-teal-200 bg-white text-sm text-slate-900 focus:outline-none focus:border-teal-500"
              >
                <option value="">
                  -- تسجيل حالة سريرية فقط (أو اختر علاجاً للفوترة التلقائية) --
                </option>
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
            )}

            {selectedPricingId && (
              <div className="space-y-3 pt-1">
                {activeToothMeta?.billedInvoiceId && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      تم احتساب فاتورة سابقة لهذا السن ({activeToothMeta.treatmentName}). أبقِ التحديد مفعلاً لإضافة علاج جديد، أو أزله لتحديث السجل فقط دون تكرار الفاتورة.
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      سعر العلاج ({treatmentCurrency})
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      dir="ltr"
                      readOnly={!isOwner}
                      value={treatmentPrice}
                      onChange={(e) =>
                        setTreatmentPrice(
                          formatEditableNumberInput(e.target.value)
                        )
                      }
                      placeholder="0"
                      className={`w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-mono tabular-nums text-left focus:outline-none focus:border-teal-500 ${
                        !isOwner
                          ? 'bg-slate-100 text-slate-600 cursor-not-allowed'
                          : 'bg-white text-slate-900'
                      }`}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      العملة
                    </label>
                    <select
                      aria-label="العملة"
                      disabled={!isOwner}
                      value={treatmentCurrency}
                      onChange={(e) =>
                        setTreatmentCurrency(e.target.value as 'ل.س' | 'USD')
                      }
                      className={`w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-semibold focus:outline-none focus:border-teal-500 ${
                        !isOwner
                          ? 'bg-slate-100 text-slate-600 cursor-not-allowed'
                          : 'bg-white text-slate-900'
                      }`}
                    >
                      <option value="ل.س">ل.س</option>
                      <option value="USD">USD</option>
                    </select>
                  </div>
                </div>

                {!isOwner && (
                  <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                    <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                    <span>السعر معتمد تلقائياً من قائمة العيادة (تعديل السعر مقتصر على المالك).</span>
                  </p>
                )}

                {canManagePayments && onSaveInvoice && (
                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-teal-200 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoBill}
                      onChange={(e) => setAutoBill(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded accent-teal-600 shrink-0"
                    />
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                        <Receipt className="w-3.5 h-3.5 text-teal-600" />
                        <span>إضافة التكلفة تلقائياً لحساب المريض</span>
                      </span>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {autoBill && parseSafeNumber(treatmentPrice, 0) > 0
                          ? `سيتم إنشاء بند فاتورة باسم "${treatmentName} - سن ${activeTooth}" بقيمة ${formatCurrency(
                              parseSafeNumber(treatmentPrice, 0),
                              treatmentCurrency
                            )}.`
                          : autoBill
                          ? 'القيمة 0 — لن يتم إنشاء فاتورة مالية.'
                          : 'لن يتم إضافة أي مبلغ على حساب المريض (مناسب للعلاجات القديمة أو المتابعات المجانية).'}
                      </p>
                    </div>
                  </label>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              الحالة السريرية
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(TOOTH_CONDITIONS) as ToothCondition[]).map((key) => {
                const info = TOOTH_CONDITIONS[key];
                const active = condition === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCondition(key)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-right text-xs font-medium flex items-center justify-between transition-all ${
                      active
                        ? `${info.bg} ${info.border} ${info.text} ring-2 ring-teal-500/20`
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>{info.label}</span>
                    {active && <Check className="w-4 h-4 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              أسطح السن المصابة / المعالجة (O, M, D, B, L)
            </label>
            <div className="grid grid-cols-5 gap-2">
              {TOOTH_SURFACES.map((s) => {
                const selected = surfaces.includes(s.code);
                return (
                  <button
                    key={s.code}
                    type="button"
                    onClick={() => toggleSurface(s.code)}
                    className={`min-h-[48px] px-2 py-2 rounded-xl border flex flex-col items-center justify-center gap-0.5 transition-colors ${
                      selected
                        ? 'bg-teal-600 border-teal-600 text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="font-mono text-sm font-bold">{s.code}</span>
                    <span
                      className={`text-[10px] ${
                        selected ? 'text-teal-100' : 'text-slate-500'
                      }`}
                    >
                      {s.label.split(' ')[0]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              ملاحظات سريرية
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="مثال: حشوة كمبوزيت، متابعة بعد أسبوعين..."
              className="w-full p-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15"
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-2">
            {activeTooth !== null && entryMap.has(activeTooth) ? (
              <button
                type="button"
                onClick={handleReset}
                disabled={saving}
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>مسح الحالة</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTooth(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 disabled:opacity-60 transition-colors"
              >
                {saving
                  ? 'جاري الحفظ...'
                  : selectedPricingId &&
                    canManagePayments &&
                    autoBill &&
                    Number(treatmentPrice) > 0 &&
                    onSaveInvoice
                  ? 'حفظ العلاج والفوترة'
                  : 'حفظ التغييرات'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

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
