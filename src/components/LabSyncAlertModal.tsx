import React, {useState} from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  CheckCircle2,
  FlaskConical,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  formatCurrency,
  formatDateAr,
  LabOrder,
  LabPayment,
  normalizeCurrency,
  toEnglishDigits,
} from '../types/clinic';
import {Modal} from './Modal';

export interface LabSyncPromptContext {
  actionType: 'edit' | 'delete';
  patientName: string;
  toothNumber?: number | null;
  treatmentLabel: string;
  newTreatmentName?: string | null;
  linkedOrders: LabOrder[];
  linkedPayments: LabPayment[];
}

interface LabSyncAlertModalProps {
  open: boolean;
  context: LabSyncPromptContext | null;
  isOwner: boolean;
  onClose: () => void;
  onSyncRecords?: (context: LabSyncPromptContext) => Promise<void>;
  onOpenLabPayments?: () => void;
}

export const LabSyncAlertModal: React.FC<LabSyncAlertModalProps> = ({
  open,
  context,
  isOwner,
  onClose,
  onSyncRecords,
  onOpenLabPayments,
}) => {
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!context) return null;

  const totalMatches =
    context.linkedOrders.length + context.linkedPayments.length;
  const isDelete = context.actionType === 'delete';

  const handleSync = async () => {
    if (!onSyncRecords) return;
    setProcessing(true);
    setError(null);
    try {
      await onSyncRecords(context);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذر تحديث السجلات المخبرية.'
      );
    } finally {
      setProcessing(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!processing) onClose();
      }}
      title="تنبيه ارتباط مع سجلات المخبر"
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs sm:text-sm text-amber-950">
            <p className="font-bold">
              {isDelete
                ? 'تم حذف أو إعادة تعيين إجراء مرتبط بسجل مخبري'
                : 'تم تعديل علاج أو سن مرتبط بسجل مخبري مسجّل'}
            </p>
            <p className="text-xs text-amber-800 leading-relaxed">
              المريض:{' '}
              <span className="font-semibold">
                {toEnglishDigits(context.patientName)}
              </span>
              {context.toothNumber ? (
                <>
                  {' · '}السن:{' '}
                  <span className="font-mono font-bold tabular-nums">
                    {toEnglishDigits(String(context.toothNumber))}
                  </span>
                </>
              ) : null}
              {' · '}الإجراء:{' '}
              <span className="font-semibold">
                {toEnglishDigits(context.treatmentLabel)}
              </span>
            </p>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
            {error}
          </div>
        )}

        <div className="space-y-2.5">
          <p className="text-xs font-bold text-slate-700 tabular-nums">
            السجلات المخبرية المطابقة ({toEnglishDigits(String(totalMatches))}):
          </p>

          <div className="space-y-2 max-h-56 overflow-y-auto">
            {context.linkedPayments.map((pay) => (
              <div
                key={`pay-${pay.id}`}
                className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center flex-wrap gap-1.5">
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200">
                      دفعة مخبر
                    </span>
                    <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                      {toEnglishDigits(pay.work_type)}
                    </p>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                    {pay.tooth_numbers
                      ? `الأسنان: ${toEnglishDigits(pay.tooth_numbers)}`
                      : 'بدون رقم سن محدد'}
                    {pay.lab_name ? ` · ${pay.lab_name}` : ''}
                    {pay.payment_date
                      ? ` · ${formatDateAr(pay.payment_date)}`
                      : ''}
                  </p>
                </div>
                {isOwner && (
                  <span className="text-xs font-mono font-bold tabular-nums text-slate-900 shrink-0">
                    {toEnglishDigits(
                      formatCurrency(
                        pay.amount,
                        normalizeCurrency(pay.currency)
                      )
                    )}
                  </span>
                )}
              </div>
            ))}

            {context.linkedOrders.map((order) => (
              <div
                key={`ord-${order.id}`}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center flex-wrap gap-1.5">
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 inline-flex items-center gap-1">
                      <FlaskConical className="w-3 h-3" />
                      <span>طلب معمل</span>
                    </span>
                    <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                      {toEnglishDigits(order.work_type)}
                    </p>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                    {order.tooth_numbers
                      ? `الأسنان: ${toEnglishDigits(order.tooth_numbers)}`
                      : 'بدون رقم سن محدد'}
                    {order.lab_name ? ` · ${order.lab_name}` : ''}
                    {order.created_at ? ` · ${formatDateAr(order.created_at)}` : ''}
                  </p>
                </div>
                {isOwner &&
                  order.cost !== null &&
                  order.cost !== undefined && (
                    <span className="text-xs font-mono font-bold tabular-nums text-slate-800 shrink-0">
                      {toEnglishDigits(
                        formatCurrency(
                          order.cost,
                          normalizeCurrency(order.currency)
                        )
                      )}
                    </span>
                  )}
              </div>
            ))}
          </div>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed">
          {isDelete
            ? 'يمكنك تحديث أو حذف السجل المخبري المرتبط لتبقى ملفات المريض وحسابات المخابر متطابقة، أو مراجعته مباشرة في قسم دفعات المخابر.'
            : 'يمكنك مزامنة اسم العمل أو رقم السن في سجلات المخابر المرتبطة تلقائياً، أو مراجعتها في قسم دفعات المخابر.'}
        </p>

        <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={processing}
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 order-3 sm:order-1"
          >
            إبقاء كما هو
          </button>

          {onOpenLabPayments && (
            <button
              type="button"
              disabled={processing}
              onClick={() => {
                onClose();
                onOpenLabPayments();
              }}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-teal-200 bg-teal-50 text-xs sm:text-sm font-semibold text-teal-800 hover:bg-teal-100 inline-flex items-center justify-center gap-1.5 order-2"
            >
              <ArrowUpLeft className="w-4 h-4 shrink-0" />
              <span>مراجعة دفعات المخابر</span>
            </button>
          )}

          {onSyncRecords && (isOwner || !isDelete) && (
            <button
              type="button"
              disabled={processing}
              onClick={handleSync}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 order-1 sm:order-3 ${
                isDelete
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-teal-600 hover:bg-teal-700'
              }`}
            >
              {isDelete ? (
                <Trash2 className="w-4 h-4 shrink-0" />
              ) : processing ? (
                <RefreshCw className="w-4 h-4 shrink-0 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span>
                {processing
                  ? 'جاري المزامنة...'
                  : isDelete
                  ? 'تنظيف السجل المخبري المرتبط'
                  : 'مزامنة وتحديث السجل المخبري'}
              </span>
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
};
