import React, {useMemo, useState} from 'react';
import {FlaskConical, Plus, Pencil, Trash2, Search, TrendingUp} from 'lucide-react';
import {
  CurrencyCode,
  formatCurrency,
  formatDateAr,
  formatEditableNumberInput,
  getCurrencyMap,
  getStoredJson,
  LAB_PRICING_META_KEY,
  LAB_STATUS_MAP,
  LabOrder,
  LabOrderStatus,
  LabPricingMeta,
  normalizeCurrency,
  parseSafeNumber,
  parseStrictNumber,
  Patient,
  saveRecordCurrency,
  setStoredJson,
  TreatmentPricing,
} from '../types/clinic';
import {Modal} from './Modal';
import {EmptyState, TableSkeleton} from './StateViews';

const LAB_CURRENCY_KEY = 'mb_lab_currencies';

type LabCurrency = 'ل.س' | 'USD';

const VALID_LAB_STATUSES: LabOrderStatus[] = [
  'pending',
  'in_progress',
  'ready',
  'delivered',
  'cancelled',
];

function normalizeLabStatus(raw: string | null | undefined): LabOrderStatus {
  if (raw && VALID_LAB_STATUSES.includes(raw as LabOrderStatus)) {
    return raw as LabOrderStatus;
  }
  return 'pending';
}

interface LabOrdersViewProps {
  labOrders: LabOrder[];
  patients: Patient[];
  pricingList: TreatmentPricing[];
  isOwner: boolean;
  loading: boolean;
  onSaveLabOrder: (
    data: Omit<LabOrder, 'id' | 'clinic_id' | 'created_at' | 'patient'>,
    editingId?: string
  ) => Promise<LabOrder>;
  onQuickStatus: (id: string, status: string) => Promise<void>;
  onDeleteLabOrder: (id: string) => Promise<void>;
}

export const LabOrdersView: React.FC<LabOrdersViewProps> = ({
  labOrders,
  patients,
  pricingList,
  isOwner,
  loading,
  onSaveLabOrder,
  onQuickStatus,
  onDeleteLabOrder,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LabOrder | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [currencyMap, setCurrencyMap] = useState<Record<string, CurrencyCode>>(
    () => getCurrencyMap(LAB_CURRENCY_KEY)
  );

  const [patientId, setPatientId] = useState('');
  const [selectedPricingId, setSelectedPricingId] = useState('');
  const [labName, setLabName] = useState('');
  const [workType, setWorkType] = useState('');
  const [toothNumbers, setToothNumbers] = useState('');
  const [shade, setShade] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [cost, setCost] = useState('');
  const [patientRefPrice, setPatientRefPrice] = useState<number | null>(null);
  const [currency, setCurrency] = useState<LabCurrency>('ل.س');
  const [status, setStatus] = useState<LabOrderStatus>('pending');
  const [notes, setNotes] = useState('');

  const patientMap = useMemo(
    () => new Map(patients.map((p) => [p.id, p])),
    [patients]
  );

  const openCreateModal = () => {
    setEditing(null);
    setPatientId(patients[0]?.id || '');
    setSelectedPricingId('');
    setLabName('');
    setWorkType('');
    setToothNumbers('');
    setShade('A2');
    setDueDate('');
    setCost('');
    setPatientRefPrice(null);
    setCurrency('ل.س');
    setStatus('pending');
    setNotes('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (order: LabOrder) => {
    setEditing(order);
    setPatientId(order.patient_id);
    setSelectedPricingId('');
    setLabName(order.lab_name);
    setWorkType(order.work_type);
    setToothNumbers(order.tooth_numbers || '');
    setShade(order.shade || '');
    setDueDate(order.due_date || '');
    setCost(
      order.cost !== null && order.cost !== undefined
        ? formatEditableNumberInput(order.cost)
        : ''
    );
    setPatientRefPrice(null);
    setCurrency(normalizeCurrency(order.currency || currencyMap[order.id]));
    setStatus(normalizeLabStatus(order.status));
    setNotes(order.notes || '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleSelectPricing = (pricingId: string) => {
    setSelectedPricingId(pricingId);
    const found = pricingList.find((p) => p.id === pricingId);
    if (!found) {
      setPatientRefPrice(null);
      return;
    }
    setWorkType(found.name);
    if (isOwner) {
      setCost(formatEditableNumberInput(found.lab_cost ?? 0));
    }
    setCurrency(normalizeCurrency(found.currency));
    setPatientRefPrice(Number(found.patient_price) || 0);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patientId) {
      setFormError('يرجى اختيار المريض.');
      return;
    }
    if (!labName.trim() || !workType.trim()) {
      setFormError('يرجى إدخال اسم المعمل ونوع العمل.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const normalizedStatus = normalizeLabStatus(status);
      const parsedCost = parseStrictNumber(cost);
      const saved = await onSaveLabOrder(
        {
          patient_id: patientId,
          lab_name: labName.trim(),
          work_type: workType.trim(),
          tooth_numbers: toothNumbers.trim() || null,
          shade: shade.trim() || null,
          due_date: dueDate || null,
          cost:
            cost.trim() !== '' && Number.isFinite(parsedCost)
              ? parsedCost
              : null,
          currency,
          status: normalizedStatus,
          notes: notes.trim() || null,
        },
        editing?.id
      );
      setCurrencyMap(saveRecordCurrency(LAB_CURRENCY_KEY, saved.id, currency));
      if (patientRefPrice !== null) {
        const currentMeta = getStoredJson<Record<string, LabPricingMeta>>(
          LAB_PRICING_META_KEY,
          {}
        );
        setStoredJson(LAB_PRICING_META_KEY, {
          ...currentMeta,
          [saved.id]: {
            pricingId: selectedPricingId || undefined,
            patientPrice: patientRefPrice,
            currency,
          },
        });
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'تعذر حفظ طلب المعمل.'
      );
    } finally {
      setSaving(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return labOrders.filter((order) => {
      const normalizedStatus = normalizeLabStatus(order.status);
      const matchesStatus =
        statusFilter === 'all' || normalizedStatus === statusFilter;
      const patient = order.patient || patientMap.get(order.patient_id);
      const matchesQuery =
        !q ||
        order.lab_name.toLowerCase().includes(q) ||
        order.work_type.toLowerCase().includes(q) ||
        (patient?.full_name || '').toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [labOrders, statusFilter, search, patientMap]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث باسم المعمل، المريض، أو نوع التركيبة..."
              className="w-full min-h-[44px] pr-10 pl-4 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:border-teal-500"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              الكل
            </button>
            {Object.entries(LAB_STATUS_MAP).map(([key, val]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === key
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                {val.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>طلب معمل جديد</span>
        </button>
      </div>

      {loading ? (
        <TableSkeleton rows={5} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<FlaskConical className="w-6 h-6" />}
          title="لا توجد طلبات معمل مسجلة"
          description="سجّل طلبات التركيبات السنية وتابع درجات اللون وتواريخ التسليم والتكاليف مع معامل الأسنان."
          actionLabel={patients.length > 0 ? 'إضافة طلب معمل' : undefined}
          onAction={patients.length > 0 ? openCreateModal : undefined}
        />
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
          {filtered.map((order) => {
            const patient = order.patient || patientMap.get(order.patient_id);
            const cur = normalizeCurrency(
              order.currency || currencyMap[order.id]
            );
            const currentStatus = normalizeLabStatus(order.status);
            const st = LAB_STATUS_MAP[currentStatus] || LAB_STATUS_MAP.pending;

            return (
              <div
                key={order.id}
                className="p-4 sm:px-5 sm:py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center flex-wrap gap-2">
                    <h3 className="text-sm sm:text-base font-bold text-slate-900">
                      {order.work_type}
                    </h3>
                    <span className="text-xs text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-sm font-medium text-teal-700">
                      {patient?.full_name || 'مريض غير معروف'}
                    </span>
                    <span
                      className={`text-xs font-semibold px-2.5 py-0.5 rounded-lg ${st.bgClass} ${st.textClass}`}
                    >
                      {st.label}
                    </span>
                  </div>

                  <div className="flex items-center flex-wrap gap-2 text-xs text-slate-500">
                    <span className="font-medium text-slate-700">
                      المعمل: {order.lab_name}
                    </span>
                    {order.tooth_numbers && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          الأسنان: {order.tooth_numbers}
                        </span>
                      </>
                    )}
                    {order.shade && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">اللون: {order.shade}</span>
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
                    {isOwner && order.cost !== null && order.cost !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-slate-700 font-medium">
                          التكلفة: {formatCurrency(order.cost, cur)}
                        </span>
                      </>
                    )}
                  </div>
                  {order.notes && (
                    <p className="text-xs text-slate-500">{order.notes}</p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <select
                    aria-label="تحديث حالة الطلب"
                    value={currentStatus}
                    onChange={(e) => onQuickStatus(order.id, e.target.value)}
                    className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:border-teal-500"
                  >
                    {Object.entries(LAB_STATUS_MAP).map(([key, val]) => (
                      <option key={key} value={key}>
                        {val.label}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => openEditModal(order)}
                    aria-label="تعديل الطلب"
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>

                  {confirmDeleteId === order.id ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await onDeleteLabOrder(order.id);
                        setConfirmDeleteId(null);
                      }}
                      className="min-h-[40px] px-3 rounded-xl bg-rose-600 text-white text-xs font-medium"
                    >
                      تأكيد
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(order.id)}
                      aria-label="حذف الطلب"
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lab Order Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'تعديل طلب المعمل' : 'إضافة طلب معمل جديد'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {formError}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              المريض *
            </label>
            <select
              required
              value={patientId}
              onChange={(e) => setPatientId(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:border-teal-500"
            >
              <option value="">اختر المريض...</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
            </select>
          </div>

          {pricingList.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                اختيار من قائمة أسعار المخابر (تعبئة تلقائية)
              </label>
              <select
                value={selectedPricingId}
                onChange={(e) => handleSelectPricing(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-teal-200 bg-teal-50/40 text-sm text-slate-900 focus:outline-none focus:border-teal-500"
              >
                <option value="">-- إدخال يدوي أو اختر عملاً مخبرياً --</option>
                {pricingList.map((item) => (
                  <option key={item.id} value={item.id}>
                    {isOwner
                      ? `${item.name} · تكلفة المخبر: ${formatCurrency(
                          item.lab_cost,
                          normalizeCurrency(item.currency)
                        )}`
                      : `${item.name} · السعر للمريض: ${formatCurrency(
                          item.patient_price,
                          normalizeCurrency(item.currency)
                        )}`}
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
                placeholder="مثال: معمل النخبة للتركيبات"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                نوع العمل *
              </label>
              <input
                type="text"
                required
                value={workType}
                onChange={(e) => setWorkType(e.target.value)}
                placeholder="مثال: تاج زيركون، عدسات إيماكس"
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
                placeholder="11, 12, 21"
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {isOwner ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  التكلفة ({currency})
                </label>
                <div className="flex items-stretch gap-1.5">
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    value={cost}
                    onChange={(e) =>
                      setCost(formatEditableNumberInput(e.target.value))
                    }
                    placeholder="0"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums text-left focus:outline-none focus:border-teal-500"
                  />
                  <select
                    aria-label="العملة"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as LabCurrency)}
                    className="min-h-[44px] px-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 focus:outline-none focus:border-teal-500 shrink-0"
                  >
                    <option value="ل.س">ل.س</option>
                    <option value="USD">USD</option>
                  </select>
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  العملة
                </label>
                <select
                  aria-label="العملة"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as LabCurrency)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 focus:outline-none focus:border-teal-500"
                >
                  <option value="ل.س">ل.س (ليرة سورية)</option>
                  <option value="USD">USD (دولار أمريكي)</option>
                </select>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  تاريخ التسليم المتوقع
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

          {isOwner && patientRefPrice !== null && (
            <div className="rounded-xl bg-teal-50/70 border border-teal-200 p-3 flex items-center justify-between text-xs">
              <span className="font-medium text-teal-900 inline-flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5" />
                <span>
                  سعر المريض المعتمد: {formatCurrency(patientRefPrice, currency)} · الربح التقديري:
                </span>
              </span>
              <span className="font-bold font-mono tabular-nums text-emerald-700">
                {formatCurrency(
                  patientRefPrice - parseSafeNumber(cost, 0),
                  currency
                )}
              </span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              الحالة
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as LabOrderStatus)}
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
              ملاحظات للمعمل
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="تعليمات خاصة بالإطباق أو الشكل..."
              className="w-full p-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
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
              className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 disabled:opacity-60"
            >
              {saving
                ? 'جاري الحفظ...'
                : editing
                ? 'حفظ التعديلات'
                : 'إرسال الطلب'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
