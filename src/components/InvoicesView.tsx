import React, {useEffect, useMemo, useState} from 'react';
import {
  CheckCircle2,
  Plus,
  Receipt,
  Pencil,
  Trash2,
  Search,
  TrendingUp,
} from 'lucide-react';
import {
  ActionConfirmationMeta,
  CurrencyCode,
  extractToothNumbersList,
  formatCurrency,
  formatDateAr,
  formatEditableNumberInput,
  getCurrencyMap,
  INVOICE_CURRENCY_KEY,
  Invoice,
  InvoiceStatus,
  INVOICE_STATUS_MAP,
  LabOrder,
  LabPayment,
  normalizeCurrency,
  parseSafeNumber,
  parseStrictNumber,
  Patient,
  Profile,
  saveRecordCurrency,
  TreatmentPricing,
} from '../types/clinic';
import {canUserConfirmAction, resolveRecordAckMeta} from '../lib/clinicStore';
import {findLinkedLabRecords} from '../lib/labSync';
import {LabSyncAlertModal, LabSyncPromptContext} from './LabSyncAlertModal';
import {Modal} from './Modal';
import {EmptyState, TableSkeleton} from './StateViews';

interface InvoicesViewProps {
  invoices: Invoice[];
  patients: Patient[];
  pricingList: TreatmentPricing[];
  isOwner: boolean;
  loading: boolean;
  currentUserId?: string | null;
  currentUserRole?: string | null;
  ackMetaMap?: Record<string, ActionConfirmationMeta>;
  profileMap?: Map<string, Profile>;
  doubleConfirmationEnabled?: boolean;
  onConfirmAction?: (id: string, patientId: string) => Promise<void>;
  onSaveInvoice: (
    data: Omit<Invoice, 'id' | 'clinic_id' | 'created_at' | 'patient'>,
    editingId?: string
  ) => Promise<Invoice>;
  onDeleteInvoice: (id: string) => Promise<void>;
  labOrders?: LabOrder[];
  labPayments?: LabPayment[];
  onSyncLabRecords?: (context: LabSyncPromptContext) => Promise<void>;
  onOpenLabPayments?: () => void;
}

function deriveInvoiceStatus(total: number, paid: number): InvoiceStatus {
  if (total > 0 && paid >= total) return 'paid';
  if (paid > 0 && paid < total) return 'partial';
  return 'unpaid';
}

export const InvoicesView: React.FC<InvoicesViewProps> = ({
  invoices,
  patients,
  pricingList,
  isOwner,
  loading,
  currentUserId = null,
  currentUserRole = null,
  ackMetaMap = {},
  profileMap,
  doubleConfirmationEnabled = false,
  onConfirmAction,
  onSaveInvoice,
  onDeleteInvoice,
  labOrders = [],
  labPayments = [],
  onSyncLabRecords,
  onOpenLabPayments,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | InvoiceStatus>('all');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Invoice | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [labSyncPrompt, setLabSyncPrompt] = useState<LabSyncPromptContext | null>(
    null
  );

  const [currencyMap, setCurrencyMap] = useState<Record<string, CurrencyCode>>(
    () => getCurrencyMap(INVOICE_CURRENCY_KEY)
  );
  useEffect(() => {
    setCurrencyMap(getCurrencyMap(INVOICE_CURRENCY_KEY));
  }, [invoices]);

  const [patientId, setPatientId] = useState('');
  const [selectedPricingId, setSelectedPricingId] = useState('');
  const [description, setDescription] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [paidAmount, setPaidAmount] = useState('0');
  const [currency, setCurrency] = useState<'ل.س' | 'USD'>('ل.س');
  const [status, setStatus] = useState<InvoiceStatus>('unpaid');
  const [labRefCost, setLabRefCost] = useState<number>(0);

  const patientMap = useMemo(
    () => new Map(patients.map((p) => [p.id, p])),
    [patients]
  );

  const totals = useMemo(() => {
    const syp = {total: 0, paid: 0, remaining: 0};
    const usd = {total: 0, paid: 0, remaining: 0};
    for (const inv of invoices) {
      const cur = normalizeCurrency(currencyMap[inv.id]);
      const tot = Number(inv.total_amount) || 0;
      const paid = Number(inv.paid_amount) || 0;
      const rem = Math.max(0, tot - paid);
      const bucket = cur === 'USD' ? usd : syp;
      bucket.total += tot;
      bucket.paid += paid;
      bucket.remaining += rem;
    }
    return {syp, usd};
  }, [invoices, currencyMap]);

  const formatSummarySplit = (sypVal: number, usdVal: number) => {
    if (usdVal > 0 && sypVal > 0) {
      return `${formatCurrency(sypVal, 'ل.س')} + ${formatCurrency(usdVal, 'USD')}`;
    }
    if (usdVal > 0) {
      return formatCurrency(usdVal, 'USD');
    }
    return formatCurrency(sypVal, 'ل.س');
  };

  const openCreateModal = () => {
    setEditing(null);
    setPatientId(patients[0]?.id || '');
    setSelectedPricingId('');
    setDescription('');
    setTotalAmount('');
    setPaidAmount('0');
    setCurrency('ل.س');
    setStatus('unpaid');
    setLabRefCost(0);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (inv: Invoice) => {
    setEditing(inv);
    setPatientId(inv.patient_id);
    setSelectedPricingId('');
    setDescription(inv.description || '');
    setTotalAmount(formatEditableNumberInput(inv.total_amount ?? 0));
    setPaidAmount(formatEditableNumberInput(inv.paid_amount ?? 0));
    setCurrency(normalizeCurrency(currencyMap[inv.id]));
    setStatus(inv.status);
    setLabRefCost(0);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSelectPricing = (pricingId: string) => {
    setSelectedPricingId(pricingId);
    const found = pricingList.find((p) => p.id === pricingId);
    if (!found) {
      setLabRefCost(0);
      return;
    }
    setDescription(found.name);
    const nextPrice = formatEditableNumberInput(found.patient_price ?? 0);
    setTotalAmount(nextPrice);
    setCurrency(normalizeCurrency(found.currency));
    setLabRefCost(isOwner ? Number(found.lab_cost) || 0 : 0);
    setStatus(
      deriveInvoiceStatus(
        parseSafeNumber(nextPrice, 0),
        parseSafeNumber(paidAmount, 0)
      )
    );
  };

  const handleAmountChange = (nextTotal: string, nextPaid: string) => {
    const formattedTotal = formatEditableNumberInput(nextTotal);
    const formattedPaid = formatEditableNumberInput(nextPaid);
    setTotalAmount(formattedTotal);
    setPaidAmount(formattedPaid);
    const t = parseSafeNumber(formattedTotal, 0);
    const p = parseSafeNumber(formattedPaid, 0);
    setStatus(deriveInvoiceStatus(t, p));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = parseStrictNumber(totalAmount);
    const p = parseSafeNumber(paidAmount, 0);
    if (!patientId) {
      setFormError('يرجى اختيار المريض.');
      return;
    }
    if (Number.isNaN(t) || t <= 0) {
      setFormError('يرجى إدخال مبلغ إجمالي صحيح.');
      return;
    }
    if (p < 0 || p > t) {
      setFormError('المبلغ المدفوع يجب أن يكون بين 0 والمبلغ الإجمالي.');
      return;
    }
    setSaving(true);
    setFormError(null);
    const prevEditing = editing;
    try {
      const nextDescription = description.trim() || null;
      const saved = await onSaveInvoice(
        {
          patient_id: patientId,
          description: nextDescription,
          total_amount: t,
          paid_amount: p,
          status,
        },
        prevEditing?.id
      );
      setCurrencyMap(saveRecordCurrency(INVOICE_CURRENCY_KEY, saved.id, currency));
      setModalOpen(false);

      if (prevEditing) {
        const descChanged =
          (prevEditing.description || '').trim() !== (nextDescription || '');
        const totalChanged = Math.abs((Number(prevEditing.total_amount) || 0) - t) > 0.001;
        if (descChanged || totalChanged) {
          const patName =
            prevEditing.patient?.full_name ||
            patientMap.get(patientId)?.full_name ||
            'مريض';
          const toothTokens = extractToothNumbersList(
            `${nextDescription || ''} ${prevEditing.description || ''}`
          );
          const firstTooth = toothTokens.length > 0 ? Number(toothTokens[0]) : null;
          const matches = findLinkedLabRecords({
            patientId,
            patientName: patName,
            toothNumber: Number.isFinite(firstTooth) ? firstTooth : null,
            treatmentNames: [prevEditing.description, nextDescription],
            labOrders,
            labPayments,
          });
          if (matches.hasMatches) {
            setLabSyncPrompt({
              actionType: 'edit',
              patientName: patName,
              toothNumber: Number.isFinite(firstTooth) ? firstTooth : null,
              treatmentLabel:
                nextDescription || prevEditing.description || 'معالجة سنية',
              newTreatmentName: nextDescription,
              linkedOrders: matches.linkedOrders,
              linkedPayments: matches.linkedPayments,
            });
          }
        }
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر حفظ الفاتورة.');
    } finally {
      setSaving(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((inv) => {
      const matchesStatus = statusFilter === 'all' || inv.status === statusFilter;
      const patient = inv.patient || patientMap.get(inv.patient_id);
      const matchesQuery =
        !q ||
        (patient?.full_name || '').toLowerCase().includes(q) ||
        (inv.description || '').toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [invoices, statusFilter, search, patientMap]);

  const formRemaining = Math.max(
    0,
    parseSafeNumber(totalAmount, 0) - parseSafeNumber(paidAmount, 0)
  );
  const estimatedProfit = parseSafeNumber(totalAmount, 0) - labRefCost;

  return (
    <div className="space-y-5">
      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">إجمالي الفواتير</p>
          <p className="text-lg sm:text-xl font-bold text-slate-900 mt-1 tabular-nums">
            {formatSummarySplit(totals.syp.total, totals.usd.total)}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">المبالغ المحصلة</p>
          <p className="text-lg sm:text-xl font-bold text-emerald-700 mt-1 tabular-nums">
            {formatSummarySplit(totals.syp.paid, totals.usd.paid)}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">الرصيد المتبقي</p>
          <p className="text-lg sm:text-xl font-bold text-rose-700 mt-1 tabular-nums">
            {formatSummarySplit(totals.syp.remaining, totals.usd.remaining)}
          </p>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث باسم المريض أو وصف العلاج..."
              className="w-full min-h-[44px] pr-10 pl-4 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:border-teal-500"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start sm:self-auto">
            {(
              [
                {key: 'all', label: 'الكل'},
                {key: 'unpaid', label: 'غير مدفوعة'},
                {key: 'partial', label: 'جزئي'},
                {key: 'paid', label: 'مدفوعة'},
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setStatusFilter(t.key)}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  statusFilter === t.key
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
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
          <span>إنشاء فاتورة</span>
        </button>
      </div>

      {/* Invoices List */}
      {loading ? (
        <TableSkeleton rows={5} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Receipt className="w-6 h-6" />}
          title="لا توجد فواتير مسجلة"
          description="أنشئ فواتير المرضى وتابع الدفعات والمبالغ المتبقية بسهولة."
          actionLabel={patients.length > 0 ? 'إنشاء أول فاتورة' : undefined}
          onAction={patients.length > 0 ? openCreateModal : undefined}
        />
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="py-3.5 px-5">المريض / البيان</th>
                  <th className="py-3.5 px-4">الإجمالي</th>
                  <th className="py-3.5 px-4">المدفوع</th>
                  <th className="py-3.5 px-4">المتبقي</th>
                  <th className="py-3.5 px-4">الحالة</th>
                  <th className="py-3.5 px-5 text-left">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((inv) => {
                  const patient = inv.patient || patientMap.get(inv.patient_id);
                  const cur = normalizeCurrency(currencyMap[inv.id]);
                  const total = Number(inv.total_amount) || 0;
                  const paid = Number(inv.paid_amount) || 0;
                  const remaining = Math.max(0, total - paid);
                  const st =
                    INVOICE_STATUS_MAP[inv.status] || INVOICE_STATUS_MAP.unpaid;
                  const ackMeta = resolveRecordAckMeta(
                    inv,
                    'invoice',
                    ackMetaMap,
                    profileMap ?? new Map<string, Profile>()
                  );
                  const canConfirm = canUserConfirmAction(
                    ackMeta,
                    currentUserId,
                    currentUserRole
                  );

                  return (
                    <tr key={inv.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-5">
                        <div className="flex items-center flex-wrap gap-2">
                          <p className="font-semibold text-slate-900">
                            {patient?.full_name || 'مريض غير معروف'}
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
                          {inv.description || 'خدمات علاجية'} ·{' '}
                          {formatDateAr(inv.created_at)}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                        {formatCurrency(total, cur)}
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                        {formatCurrency(paid, cur)}
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums font-semibold text-rose-700 whitespace-nowrap">
                        {formatCurrency(remaining, cur)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`text-xs font-semibold px-2.5 py-1 rounded-lg ${st.bgClass} ${st.textClass}`}
                        >
                          {st.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-5">
                        <div className="flex items-center justify-end gap-1.5">
                          {doubleConfirmationEnabled && canConfirm && onConfirmAction && (
                            <button
                              type="button"
                              onClick={() => onConfirmAction(inv.id, inv.patient_id)}
                              className="min-h-[36px] px-3 py-1 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 flex items-center gap-1 whitespace-nowrap"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>تأكيد</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(inv)}
                            className="min-h-[36px] px-3 py-1 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 flex items-center gap-1 whitespace-nowrap"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>تعديل / سداد</span>
                          </button>
                          {confirmDeleteId === inv.id ? (
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteInvoice(inv.id);
                                setConfirmDeleteId(null);
                                const patName = patient?.full_name || 'مريض';
                                const toothTokens = extractToothNumbersList(
                                  inv.description
                                );
                                const firstTooth =
                                  toothTokens.length > 0
                                    ? Number(toothTokens[0])
                                    : null;
                                const matches = findLinkedLabRecords({
                                  patientId: inv.patient_id,
                                  patientName: patName,
                                  toothNumber: Number.isFinite(firstTooth)
                                    ? firstTooth
                                    : null,
                                  treatmentNames: [inv.description],
                                  labOrders,
                                  labPayments,
                                });
                                if (matches.hasMatches) {
                                  setLabSyncPrompt({
                                    actionType: 'delete',
                                    patientName: patName,
                                    toothNumber: Number.isFinite(firstTooth)
                                      ? firstTooth
                                      : null,
                                    treatmentLabel:
                                      inv.description || 'معالجة سنية',
                                    linkedOrders: matches.linkedOrders,
                                    linkedPayments: matches.linkedPayments,
                                  });
                                }
                              }}
                              className="min-h-[36px] px-2.5 rounded-lg bg-rose-600 text-white text-xs font-medium"
                            >
                              تأكيد
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(inv.id)}
                              aria-label="حذف الفاتورة"
                              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Invoice Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'تحديث الفاتورة وتسجيل الدفعة' : 'إنشاء فاتورة جديدة'}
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
                اختيار من قائمة الأسعار المعتمدة (تعبئة تلقائية)
              </label>
              <select
                value={selectedPricingId}
                onChange={(e) => handleSelectPricing(e.target.value)}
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
              وصف الإجراء العلاجي
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="مثال: علاج عصب + تاج زيركون للضرس 36"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                المبلغ الإجمالي ({currency}) *
              </label>
              <div className="flex items-stretch gap-1.5">
                <input
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  required
                  readOnly={!isOwner && Boolean(selectedPricingId)}
                  value={totalAmount}
                  onChange={(e) => handleAmountChange(e.target.value, paidAmount)}
                  placeholder="0"
                  className={`w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums text-left focus:outline-none focus:border-teal-500 ${
                    !isOwner && Boolean(selectedPricingId)
                      ? 'bg-slate-100 text-slate-600 cursor-not-allowed'
                      : ''
                  }`}
                />
                <select
                  aria-label="العملة"
                  disabled={!isOwner && Boolean(selectedPricingId)}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as 'ل.س' | 'USD')}
                  className="min-h-[44px] px-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 focus:outline-none focus:border-teal-500 shrink-0 disabled:opacity-70"
                >
                  <option value="ل.س">ل.س</option>
                  <option value="USD">USD</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                المبلغ المدفوع ({currency})
              </label>
              <div className="flex items-stretch gap-1.5">
                <input
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  value={paidAmount}
                  onChange={(e) => handleAmountChange(totalAmount, e.target.value)}
                  placeholder="0"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums text-left focus:outline-none focus:border-teal-500"
                />
                <select
                  aria-label="العملة"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as 'ل.س' | 'USD')}
                  className="min-h-[44px] px-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 focus:outline-none focus:border-teal-500 shrink-0"
                >
                  <option value="ل.س">ل.س</option>
                  <option value="USD">USD</option>
                </select>
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-600">
                الرصيد المتبقي المحسوب:
              </span>
              <span className="text-base font-bold font-mono tabular-nums text-slate-900">
                {formatCurrency(formRemaining, currency)}
              </span>
            </div>
            {isOwner && labRefCost > 0 && (
              <div className="flex items-center justify-between text-xs pt-1.5 border-t border-slate-200">
                <span className="text-teal-800 font-medium inline-flex items-center gap-1">
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>
                    الربح المقدر (بعد تكلفة المخبر {formatCurrency(labRefCost, currency)}):
                  </span>
                </span>
                <span className="font-bold font-mono tabular-nums text-emerald-700">
                  {formatCurrency(estimatedProfit, currency)}
                </span>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              حالة الفاتورة
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as InvoiceStatus)}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:border-teal-500"
            >
              {(Object.keys(INVOICE_STATUS_MAP) as InvoiceStatus[]).map((k) => (
                <option key={k} value={k}>
                  {INVOICE_STATUS_MAP[k].label}
                </option>
              ))}
            </select>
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
              {saving ? 'جاري الحفظ...' : editing ? 'تحديث الفاتورة' : 'حفظ الفاتورة'}
            </button>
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
