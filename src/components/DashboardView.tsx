import React from 'react';
import {
  CalendarCheck,
  Users,
  Receipt,
  PackageOpen,
  ArrowUpLeft,
  MessageCircle,
  AlertTriangle,
  FlaskConical,
  Clock,
  BellRing,
  CheckCircle2,
  UserCheck,
} from 'lucide-react';
import {
  Appointment,
  APPOINTMENT_STATUS_MAP,
  buildWhatsAppReminderLink,
  ClinicSettings,
  DEFAULT_STAFF_PERMISSIONS,
  formatCurrency,
  formatDateAr,
  formatTimeAr,
  getCurrencyMap,
  getLocalTodayDateString,
  getUpcoming1HourAppointments,
  InventoryItem,
  InventoryPurchase,
  Invoice,
  LAB_STATUS_MAP,
  LabOrder,
  LabPayment,
  MemberPermissions,
  NavTab,
  Patient,
} from '../types/clinic';
import {AccountsInventoryChart} from './AccountsInventoryChart';
import {
  buildRenewalWhatsAppMessage,
  buildSupportWhatsAppLink,
  formatRemainingDaysAr,
  ResolvedSubscriptionInfo,
  SUPPORT_WHATSAPP_DISPLAY,
} from '../lib/subscription';

export interface PendingConfirmationAlert {
  key: string;
  type: 'appointment' | 'invoice' | 'payment' | 'inventory_purchase';
  id: string;
  patientId: string;
  title: string;
  subtitle: string;
  creatorName: string;
  createdAt: string;
}

interface DashboardViewProps {
  clinicName: string;
  whatsappSettings?: ClinicSettings | null;
  patients: Patient[];
  appointments: Appointment[];
  invoices: Invoice[];
  labOrders: LabOrder[];
  inventory: InventoryItem[];
  labPayments?: LabPayment[];
  inventoryPurchases?: InventoryPurchase[];
  usdToSyp?: number | null;
  isOwner?: boolean;
  loading: boolean;
  nowMs?: number;
  permissions?: MemberPermissions;
  pendingConfirmations?: PendingConfirmationAlert[];
  onConfirmAction?: (
    type: 'appointment' | 'invoice' | 'payment' | 'inventory_purchase',
    id: string,
    patientId?: string
  ) => Promise<void>;
  subscriptionInfo?: ResolvedSubscriptionInfo | null;
  onOpenSubscriptionSettings?: () => void;
  onNavigate: (tab: NavTab) => void;
  onOpenPatientProfile?: (patientId: string) => void;
  onTrigger1hReminder?: (appt: Appointment) => Promise<void>;
  onMarkWhatsAppReminded?: (appointmentId: string) => Promise<void> | void;
  onNewAppointment: () => void;
  onNewPatient: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  clinicName,
  whatsappSettings,
  patients,
  appointments,
  invoices,
  labOrders,
  inventory,
  labPayments = [],
  inventoryPurchases = [],
  usdToSyp = null,
  isOwner = false,
  loading,
  nowMs,
  permissions = DEFAULT_STAFF_PERMISSIONS,
  pendingConfirmations = [],
  onConfirmAction,
  subscriptionInfo = null,
  onOpenSubscriptionSettings,
  onNavigate,
  onOpenPatientProfile,
  onTrigger1hReminder,
  onMarkWhatsAppReminded,
  onNewAppointment,
  onNewPatient,
}) => {
  const [triggeringId, setTriggeringId] = React.useState<string | null>(null);
  const todayStr = getLocalTodayDateString();
  const upcoming1h = getUpcoming1HourAppointments(appointments, nowMs ?? Date.now());

  const todaysAppointments = appointments
    .filter((a) => {
      if (!a.appointment_time) return false;
      const d = new Date(a.appointment_time);
      if (Number.isNaN(d.getTime())) return false;
      return getLocalTodayDateString(d) === todayStr;
    })
    .sort(
      (a, b) =>
        new Date(a.appointment_time).getTime() -
        new Date(b.appointment_time).getTime()
    );

  const unpaidInvoices = invoices.filter((inv) => inv.status !== 'paid');
  const invoiceCurrencies = getCurrencyMap('mb_invoice_currencies');
  let outstandingSyp = 0;
  let outstandingUsd = 0;
  for (const inv of unpaidInvoices) {
    const rem = Math.max(0, Number(inv.total_amount) - Number(inv.paid_amount));
    const cur = invoiceCurrencies[inv.id];
    if (cur === 'USD' || cur === '$') {
      outstandingUsd += rem;
    } else {
      outstandingSyp += rem;
    }
  }
  const outstandingDisplay =
    outstandingUsd > 0 && outstandingSyp > 0
      ? `${formatCurrency(outstandingSyp, 'ل.س')} + ${formatCurrency(
          outstandingUsd,
          'USD'
        )}`
      : outstandingUsd > 0
      ? formatCurrency(outstandingUsd, 'USD')
      : formatCurrency(outstandingSyp, 'ل.س');

  const nextAppointmentId =
    todaysAppointments.find(
      (a) => a.status !== 'completed' && a.status !== 'cancelled'
    )?.id ?? null;

  const lowStockItems = inventory.filter(
    (item) => Number(item.quantity) < Number(item.min_threshold)
  );

  const activeLabOrders = labOrders.filter(
    (o) => o.status === 'pending' || o.status === 'in_progress' || o.status === 'ready'
  );

  const patientMap = new Map(patients.map((p) => [p.id, p]));

  return (
    <div className="space-y-6">
      {/* Prominent RED 15-Day Subscription Renewal Alert Card */}
      {!loading &&
        subscriptionInfo &&
        !subscriptionInfo.isLifetime &&
        subscriptionInfo.needs15DayWarning && (
          <section
            role="alert"
            aria-label="تنبيه تجديد الاشتراك باللون الأحمر"
            className="rounded-2xl border-2 border-rose-600 bg-rose-50 p-4 sm:p-5 shadow-sm space-y-3"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <span className="w-10 h-10 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </span>
                <div className="space-y-1">
                  <div className="flex items-center flex-wrap gap-2">
                    <h2 className="text-sm sm:text-base font-bold text-rose-950">
                      تنبيه هام باللون الأحمر: اقترب انتهاء اشتراك العيادة
                    </h2>
                    <span className="px-2.5 py-0.5 rounded-lg bg-rose-600 text-white text-xs font-bold tabular-nums">
                      {formatRemainingDaysAr(subscriptionInfo.remainingDays)}
                    </span>
                  </div>
                  <p className="text-xs text-rose-900">
                    الخطة الحالية: <strong>{subscriptionInfo.planLabel}</strong>{' '}
                    · تاريخ الانتهاء:{' '}
                    <strong>{formatDateAr(subscriptionInfo.expiresAt)}</strong>.
                    بيانات العيادة والمرضى محفوظة بأمان ولن يتم حذف أي سجل عند الانتهاء.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <a
                  href={buildSupportWhatsAppLink(
                    buildRenewalWhatsAppMessage({
                      clinicName,
                      remainingDays: subscriptionInfo.remainingDays,
                      expiresAt: subscriptionInfo.expiresAt,
                      isExpired: false,
                    })
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  <span>
                    تجديد عبر واتساب (
                    <span dir="ltr" className="font-mono">
                      {SUPPORT_WHATSAPP_DISPLAY}
                    </span>
                    )
                  </span>
                </a>
                {onOpenSubscriptionSettings && (
                  <button
                    type="button"
                    onClick={onOpenSubscriptionSettings}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl border border-rose-300 bg-white text-rose-800 text-xs font-semibold hover:bg-rose-100 transition-colors whitespace-nowrap"
                  >
                    إدخال كود التجديد
                  </button>
                )}
              </div>
            </div>
          </section>
        )}

      {/* Two-Party Action Confirmations ("بانتظار التأكيد") */}
      {!loading && pendingConfirmations.length > 0 && onConfirmAction && (
        <section
          aria-label="إجراءات بانتظار التأكيد"
          className="rounded-2xl border border-teal-200 bg-teal-50/70 p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </span>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-teal-950">
                  إجراءات بانتظار تأكيدك ({pendingConfirmations.length})
                </h2>
                <p className="text-xs text-teal-800">
                  أُضيفت بواسطة الطرف الآخر وتحتاج إلى الضغط على «تأكيد» لإثبات الاطلاع
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {pendingConfirmations.slice(0, 6).map((item) => (
              <div
                key={item.key}
                className="bg-white rounded-xl border border-teal-200 p-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center flex-wrap gap-2">
                    <span className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                      {item.title}
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-amber-50 text-amber-800">
                      بانتظار التأكيد
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5 truncate">
                    {item.subtitle}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    بواسطة: {item.creatorName} · {formatTimeAr(item.createdAt)}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onConfirmAction(item.type, item.id, item.patientId)
                    }
                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 whitespace-nowrap"
                  >
                    تأكيد
                  </button>
                  {item.type === 'inventory_purchase'
                    ? permissions.can_view_inventory && (
                        <button
                          type="button"
                          onClick={() => onNavigate('inventory')}
                          className="min-h-[36px] px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                        >
                          المخزون
                        </button>
                      )
                    : item.patientId &&
                      permissions.can_view_patients &&
                      onOpenPatientProfile && (
                        <button
                          type="button"
                          onClick={() => onOpenPatientProfile(item.patientId)}
                          className="min-h-[36px] px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                        >
                          الملف
                        </button>
                      )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* High-Priority Upcoming 1-Hour Appointments Banner */}
      {!loading &&
        permissions.can_manage_appointments &&
        upcoming1h.length > 0 && (
        <section
          aria-label="تنبيهات المواعيد خلال ساعة"
          className="rounded-2xl border-2 border-amber-300 bg-amber-50/90 p-4 sm:p-5 space-y-3"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                <BellRing className="w-5 h-5" />
              </span>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-amber-950">
                  تنبيه مواعيد قادمة خلال ساعة ({upcoming1h.length})
                </h2>
                <p className="text-xs text-amber-800">
                  مواعيد مجدولة تبدأ خلال أقل من 60 دقيقة بتوقيت العيادة
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('appointments')}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white border border-amber-300 text-xs font-semibold text-amber-900 hover:bg-amber-100 transition-colors self-start sm:self-auto whitespace-nowrap"
            >
              فتح جدول المواعيد
            </button>
          </div>

          <div className="space-y-2.5">
            {upcoming1h.map(({appointment, remainingMinutes}) => {
              const patient =
                appointment.patient || patientMap.get(appointment.patient_id);
              const statusInfo =
                APPOINTMENT_STATUS_MAP[appointment.status] ||
                APPOINTMENT_STATUS_MAP.scheduled;

              return (
                <div
                  key={appointment.id}
                  className="bg-white rounded-xl border border-amber-200 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center flex-wrap gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        {patient?.full_name || 'مريض غير معروف'}
                      </span>
                      <span className="text-xs font-bold px-2.5 py-0.5 rounded-lg bg-amber-100 text-amber-900 tabular-nums">
                        {remainingMinutes <= 1
                          ? 'يبدأ الآن'
                          : `متبقي ${remainingMinutes} دقيقة`}
                      </span>
                      <span
                        className={`text-xs font-medium px-2 py-0.5 rounded-lg ${statusInfo.bgClass} ${statusInfo.textClass}`}
                      >
                        {statusInfo.label}
                      </span>
                      {appointment.reminder_1h_sent && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-lg">
                          <CheckCircle2 className="w-3 h-3" />
                          تم إرسال التذكير
                        </span>
                      )}
                    </div>
                    <div className="flex items-center flex-wrap gap-2 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1 font-mono font-semibold text-slate-800 tabular-nums">
                        <Clock className="w-3.5 h-3.5 text-teal-600" />
                        {formatTimeAr(appointment.appointment_time)}
                      </span>
                      {appointment.reason && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-700">{appointment.reason}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center flex-wrap gap-2 shrink-0">
                    {!appointment.reminder_1h_sent && onTrigger1hReminder && (
                      <button
                        type="button"
                        disabled={triggeringId === appointment.id}
                        onClick={async () => {
                          setTriggeringId(appointment.id);
                          try {
                            await onTrigger1hReminder(appointment);
                          } finally {
                            setTriggeringId(null);
                          }
                        }}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 disabled:opacity-60 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <BellRing className="w-3.5 h-3.5" />
                        <span>
                          {triggeringId === appointment.id
                            ? 'جاري التفعيل...'
                            : 'إرسال إشعار التذكير'}
                        </span>
                      </button>
                    )}
                    {onOpenPatientProfile && (
                      <button
                        type="button"
                        onClick={() => onOpenPatientProfile(appointment.patient_id)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 text-xs font-semibold hover:bg-teal-100 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>ملف المريض</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onNavigate('appointments')}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 transition-colors whitespace-nowrap"
                    >
                      المواعيد
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* KPI Summary Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {permissions.can_manage_appointments && (
          <button
            type="button"
            onClick={() => onNavigate('appointments')}
            className="text-right bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 hover:border-teal-300 transition-colors flex flex-col justify-between min-h-[120px]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs sm:text-sm font-medium text-slate-500">
                مواعيد اليوم
              </span>
              <span className="w-9 h-9 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center shrink-0">
                <CalendarCheck className="w-4 h-4" />
              </span>
            </div>
            <div className="mt-3">
              <p className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">
                {loading ? '—' : todaysAppointments.length}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                من أصل {appointments.length} موعد مسجل
              </p>
            </div>
          </button>
        )}

        {permissions.can_view_patients && (
          <button
            type="button"
            onClick={() => onNavigate('patients')}
            className="text-right bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 hover:border-teal-300 transition-colors flex flex-col justify-between min-h-[120px]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs sm:text-sm font-medium text-slate-500">
                إجمالي المرضى
              </span>
              <span className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </span>
            </div>
            <div className="mt-3">
              <p className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">
                {loading ? '—' : patients.length}
              </p>
              <p className="text-xs text-slate-500 mt-1">ملف مريض نشط بالعيادة</p>
            </div>
          </button>
        )}

        {permissions.can_manage_payments && (
          <button
            type="button"
            onClick={() => onNavigate('invoices')}
            className="text-right bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 hover:border-teal-300 transition-colors flex flex-col justify-between min-h-[120px]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs sm:text-sm font-medium text-slate-500">
                فواتير غير مسددة
              </span>
              <span className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                <Receipt className="w-4 h-4" />
              </span>
            </div>
            <div className="mt-3">
              <p className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">
                {loading ? '—' : unpaidInvoices.length}
              </p>
              <p className="text-xs text-amber-700 mt-1 tabular-nums font-medium">
                المتبقي: {outstandingDisplay}
              </p>
            </div>
          </button>
        )}

        {permissions.can_view_inventory && (
          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="text-right bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 hover:border-teal-300 transition-colors flex flex-col justify-between min-h-[120px]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs sm:text-sm font-medium text-slate-500">
                تنبيهات المخزون
              </span>
              <span
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  lowStockItems.length > 0
                    ? 'bg-rose-50 text-rose-600'
                    : 'bg-emerald-50 text-emerald-600'
                }`}
              >
                <PackageOpen className="w-4 h-4" />
              </span>
            </div>
            <div className="mt-3">
              <p className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">
                {loading ? '—' : lowStockItems.length}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {lowStockItems.length > 0
                  ? 'مواد ناقصة عن الحد المطلوب'
                  : 'جميع المستلزمات متوفرة'}
              </p>
            </div>
          </button>
        )}
      </div>

      {/* Main Content Two-Column Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Today's Appointments Column */}
        {permissions.can_manage_appointments && (
          <section
            className={`${
              permissions.can_view_inventory || permissions.can_view_lab
                ? 'lg:col-span-7'
                : 'lg:col-span-12'
            } bg-white rounded-2xl border border-slate-200 overflow-hidden`}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">جدول مواعيد اليوم</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {formatDateAr(new Date().toISOString())}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onNewAppointment}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-teal-600 text-white text-xs font-medium hover:bg-teal-700 transition-colors whitespace-nowrap"
                >
                  + حجز موعد
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('appointments')}
                  className="min-h-[40px] px-3 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors flex items-center gap-1 whitespace-nowrap"
                >
                  <span>عرض الكل</span>
                  <ArrowUpLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {loading ? (
              <div className="divide-y divide-slate-100">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="p-4 animate-pulse flex justify-between">
                    <div className="space-y-2 w-1/2">
                      <div className="h-4 bg-slate-200 rounded w-2/3" />
                      <div className="h-3 bg-slate-100 rounded w-1/2" />
                    </div>
                    <div className="h-8 w-24 bg-slate-100 rounded-lg" />
                  </div>
                ))}
              </div>
            ) : todaysAppointments.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <Clock className="w-9 h-9 text-slate-300 mx-auto mb-3" />
                <p className="text-sm font-medium text-slate-700">
                  لا توجد مواعيد مجدولة لليوم
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  يمكنك إضافة موعد جديد أو استعراض المواعيد القادمة.
                </p>
                <div className="mt-4 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={onNewAppointment}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-medium hover:bg-teal-700 transition-colors"
                  >
                    إضافة موعد الآن
                  </button>
                  {permissions.can_view_patients && (
                    <button
                      type="button"
                      onClick={onNewPatient}
                      className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                    >
                      تسجيل مريض جديد
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {todaysAppointments.map((appt) => {
                  const patient = appt.patient || patientMap.get(appt.patient_id);
                  const statusInfo =
                    APPOINTMENT_STATUS_MAP[appt.status] || APPOINTMENT_STATUS_MAP.scheduled;
                  const waLink = buildWhatsAppReminderLink({
                    phone: patient?.phone,
                    patientName: patient?.full_name || 'مريضنا العزيز',
                    appointmentIso: appt.appointment_time,
                    clinicName,
                    template: whatsappSettings?.whatsapp_reminder_template,
                    appType: whatsappSettings?.whatsapp_app_type,
                  });

                  const isNextAppt = appt.id === nextAppointmentId;
                  return (
                    <div
                      key={appt.id}
                      className={`px-5 py-3.5 flex items-center justify-between gap-3 transition-colors ${
                        isNextAppt
                          ? 'bg-teal-50/50 hover:bg-teal-50/80'
                          : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center flex-wrap gap-2">
                          <span className="text-sm font-semibold text-slate-900 truncate">
                            {patient?.full_name || 'مريض غير معروف'}
                          </span>
                          {isNextAppt && (
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-teal-600 text-white">
                              الموعد التالي
                            </span>
                          )}
                          <span className="text-xs text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <span
                            className={`text-xs font-medium ${statusInfo.textClass}`}
                          >
                            {statusInfo.label}
                          </span>
                          {appt.status === 'completed' && appt.auto_completed && (
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600">
                              إنجاز تلقائي
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-slate-500 mt-1">
                          <span className="font-mono tabular-nums text-slate-700">
                            {formatTimeAr(appt.appointment_time)}
                          </span>
                          {appt.duration_minutes && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                {appt.duration_minutes} دقيقة
                              </span>
                            </>
                          )}
                          {appt.reason && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{appt.reason}</span>
                            </>
                          )}
                        </div>
                      </div>

                      {waLink && (
                        <a
                          href={waLink}
                          target={waLink.startsWith('intent://') ? undefined : '_blank'}
                          rel={
                            waLink.startsWith('intent://')
                              ? undefined
                              : 'noopener noreferrer'
                          }
                          onClick={() => {
                            void onMarkWhatsAppReminded?.(appt.id);
                          }}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-medium hover:bg-emerald-100 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>تذكير واتساب</span>
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Alerts & Operational Feed Column */}
        {(permissions.can_view_inventory || permissions.can_view_lab) && (
          <div
            className={`${
              permissions.can_manage_appointments
                ? 'lg:col-span-5'
                : 'lg:col-span-12'
            } space-y-6`}
          >
            {/* Low Inventory Alerts */}
            {permissions.can_view_inventory && (
              <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    <h2 className="text-base font-bold text-slate-900">
                      نواقص المخزون
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('inventory')}
                    className="text-xs font-medium text-teal-600 hover:text-teal-700 whitespace-nowrap"
                  >
                    إدارة المخزون
                  </button>
                </div>
                {lowStockItems.length === 0 ? (
                  <p className="px-5 py-6 text-sm text-slate-500 text-center">
                    لا توجد مواد ناقصة عن الحد المطلوب حالياً.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {lowStockItems.slice(0, 4).map((item) => (
                      <div
                        key={item.id}
                        className="px-5 py-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 truncate">
                            {item.item_name}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {item.category || 'مستلزمات عامة'} · الحد الأدنى{' '}
                            <span className="tabular-nums">{item.min_threshold}</span>
                          </p>
                        </div>
                        <span className="text-xs font-semibold text-rose-700 bg-rose-50 px-2.5 py-1 rounded-lg tabular-nums shrink-0">
                          {item.quantity} {item.unit || 'وحدة'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Active Lab Orders */}
            {permissions.can_view_lab && (
              <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FlaskConical className="w-4 h-4 text-teal-600" />
                    <h2 className="text-base font-bold text-slate-900">
                      طلبات المعمل النشطة
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('lab_orders')}
                    className="text-xs font-medium text-teal-600 hover:text-teal-700 whitespace-nowrap"
                  >
                    عرض الكل
                  </button>
                </div>
                {activeLabOrders.length === 0 ? (
                  <p className="px-5 py-6 text-sm text-slate-500 text-center">
                    لا توجد طلبات معمل قيد التنفيذ.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {activeLabOrders.slice(0, 4).map((order) => {
                      const patient = order.patient || patientMap.get(order.patient_id);
                      const st = LAB_STATUS_MAP[order.status] || LAB_STATUS_MAP.pending;
                      return (
                        <div
                          key={order.id}
                          className="px-5 py-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 truncate">
                              {order.work_type} — {patient?.full_name || 'مريض'}
                            </p>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {order.lab_name}
                              {order.due_date ? ` · التسليم ${formatDateAr(order.due_date)}` : ''}
                            </p>
                          </div>
                          <span
                            className={`text-xs font-medium px-2.5 py-1 rounded-lg shrink-0 ${st.bgClass} ${st.textClass}`}
                          >
                            {st.label}
                          </span>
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

      {/* Owner-Only Monthly & Yearly Accounts and Inventory Chart */}
      {isOwner && (
        <AccountsInventoryChart
          compact
          isOwner={isOwner}
          invoices={invoices}
          labOrders={labOrders}
          labPayments={labPayments}
          inventory={inventory}
          inventoryPurchases={inventoryPurchases}
          usdToSyp={usdToSyp}
          onOpenInventory={() => onNavigate('inventory')}
          onOpenFinancialReport={() => onNavigate('financial_report')}
        />
      )}
    </div>
  );
};
