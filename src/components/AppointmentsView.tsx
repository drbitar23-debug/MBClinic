import React, {useMemo, useState} from 'react';
import {
  BellRing,
  CalendarPlus,
  Calendar,
  CalendarCheck2,
  CheckCircle2,
  MessageCircle,
  Pencil,
  RotateCcw,
  Trash2,
  Search,
  Clock,
} from 'lucide-react';
import {
  ActionConfirmationMeta,
  Appointment,
  AppointmentStatus,
  APPOINTMENT_STATUS_MAP,
  buildWhatsAppReminderLink,
  ClinicSettings,
  formatDateAr,
  formatDateTimeAr,
  formatTimeAr,
  getLocalTodayDateString,
  getUpcoming1HourAppointments,
  localDateTimeInputToIsoWithOffset,
  Patient,
  Profile,
  toLocalDateTimeInput,
} from '../types/clinic';
import {
  canUserConfirmAction,
  resolveRecordAckMeta,
  WhatsAppReminderMeta,
} from '../lib/clinicStore';
import {
  AppointmentDateScope,
  computeAppointmentSummaryCounts,
  filterAndSortAppointments,
  isAppointmentEffectivelyCompleted,
  isAppointmentWhatsAppReminded,
} from '../lib/appointmentStats';
import {Modal} from './Modal';
import {EmptyState, TableSkeleton} from './StateViews';

interface AppointmentsViewProps {
  clinicName: string;
  whatsappSettings?: ClinicSettings | null;
  appointments: Appointment[];
  patients: Patient[];
  profiles: Profile[];
  loading: boolean;
  nowMs?: number;
  currentUserId?: string | null;
  currentUserRole?: string | null;
  ackMetaMap?: Record<string, ActionConfirmationMeta>;
  profileMap?: Map<string, Profile>;
  doubleConfirmationEnabled?: boolean;
  whatsappRemindedMap?: Record<string, WhatsAppReminderMeta>;
  manualOverrides?: Record<string, boolean>;
  onToggleWhatsAppReminder?: (
    appointmentId: string,
    nextReminded: boolean,
    options?: {silent?: boolean}
  ) => Promise<void> | void;
  onConfirmAction?: (id: string, patientId: string) => Promise<void>;
  onSaveAppointment: (
    data: Omit<Appointment, 'id' | 'clinic_id' | 'created_at' | 'patient'>,
    editingId?: string
  ) => Promise<void>;
  onQuickStatus: (id: string, status: AppointmentStatus) => Promise<void>;
  onDeleteAppointment: (id: string) => Promise<void>;
  onOpenPatientProfile?: (patientId: string) => void;
  onTrigger1hReminder?: (appt: Appointment) => Promise<void>;
  externalModalOpen?: boolean;
  onCloseExternalModal?: () => void;
}

export const AppointmentsView: React.FC<AppointmentsViewProps> = ({
  clinicName,
  whatsappSettings,
  appointments,
  patients,
  profiles,
  loading,
  nowMs,
  currentUserId = null,
  currentUserRole = null,
  ackMetaMap = {},
  profileMap,
  doubleConfirmationEnabled = false,
  whatsappRemindedMap = {},
  manualOverrides = {},
  onToggleWhatsAppReminder,
  onConfirmAction,
  onSaveAppointment,
  onQuickStatus,
  onDeleteAppointment,
  onOpenPatientProfile,
  onTrigger1hReminder,
  externalModalOpen = false,
  onCloseExternalModal,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | AppointmentStatus>('all');
  const [dateScope, setDateScope] = useState<AppointmentDateScope>('all');
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    getLocalTodayDateString()
  );
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Appointment | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [triggeringId, setTriggeringId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [patientId, setPatientId] = useState('');
  const [dentistId, setDentistId] = useState('');
  const [appointmentTime, setAppointmentTime] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [status, setStatus] = useState<AppointmentStatus>('scheduled');
  const [reason, setReason] = useState('');
  const [whatsappReminded, setWhatsappReminded] = useState(false);

  const isDialogOpen = modalOpen || externalModalOpen;
  const effectiveNowMs = nowMs ?? Date.now();

  const patientMap = useMemo(
    () => new Map(patients.map((p) => [p.id, p])),
    [patients]
  );

  const resolvedProfileMap = useMemo(
    () => profileMap ?? new Map(profiles.map((p) => [p.id, p])),
    [profileMap, profiles]
  );

  const upcoming1hMap = useMemo(() => {
    const list = getUpcoming1HourAppointments(appointments, effectiveNowMs);
    return new Map(list.map((item) => [item.appointment.id, item.remainingMinutes]));
  }, [appointments, effectiveNowMs]);

  const openCreateModal = () => {
    setEditing(null);
    setPatientId(patients[0]?.id || '');
    setDentistId(profiles[0]?.id || '');
    const nextHour = new Date();
    nextHour.setMinutes(0, 0, 0);
    nextHour.setHours(nextHour.getHours() + 1);
    setAppointmentTime(toLocalDateTimeInput(nextHour.toISOString()));
    setDurationMinutes(30);
    setStatus('scheduled');
    setReason('');
    setWhatsappReminded(false);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (appt: Appointment) => {
    setEditing(appt);
    setPatientId(appt.patient_id);
    setDentistId(appt.dentist_id || '');
    setAppointmentTime(toLocalDateTimeInput(appt.appointment_time));
    setDurationMinutes(appt.duration_minutes || 30);
    setStatus(appt.status);
    setReason(appt.reason || '');
    setWhatsappReminded(
      isAppointmentWhatsAppReminded(appt, whatsappRemindedMap)
    );
    setFormError(null);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditing(null);
    setFormError(null);
    onCloseExternalModal?.();
  };

  // Sync default fields when opened externally
  React.useEffect(() => {
    if (externalModalOpen && !editing) {
      setPatientId((prev) => prev || patients[0]?.id || '');
      setDentistId((prev) => prev || profiles[0]?.id || '');
      setAppointmentTime((prev) => prev || toLocalDateTimeInput());
      setWhatsappReminded(false);
    }
  }, [externalModalOpen, editing, patients, profiles]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patientId) {
      setFormError('يرجى اختيار المريض أولاً.');
      return;
    }
    if (!appointmentTime) {
      setFormError('يرجى تحديد تاريخ ووقت الموعد.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const isoWithOffset = localDateTimeInputToIsoWithOffset(appointmentTime);
      const timeChanged =
        !editing ||
        toLocalDateTimeInput(editing.appointment_time) !== appointmentTime;

      await onSaveAppointment(
        {
          patient_id: patientId,
          dentist_id: dentistId || null,
          appointment_time: isoWithOffset,
          duration_minutes: Number(durationMinutes) || 30,
          status,
          reason: reason.trim() || null,
          reminder_1h_sent: timeChanged
            ? false
            : Boolean(editing?.reminder_1h_sent),
          whatsapp_reminded: whatsappReminded,
          reminded: whatsappReminded,
          reminder_sent: whatsappReminded,
        },
        editing?.id
      );
      closeModal();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر حفظ الموعد.');
    } finally {
      setSaving(false);
    }
  };

  const filtered = useMemo(
    () =>
      filterAndSortAppointments({
        appointments,
        statusFilter,
        dateScope,
        selectedDate,
        search,
        patientMap,
      }),
    [appointments, statusFilter, dateScope, selectedDate, search, patientMap]
  );

  const summaryCounts = useMemo(
    () =>
      computeAppointmentSummaryCounts(
        filtered,
        effectiveNowMs,
        manualOverrides
      ),
    [filtered, effectiveNowMs, manualOverrides]
  );

  return (
    <div className="space-y-5">
      {/* Three Top Summary Counters */}
      <section
        aria-label="ملخص المواعيد"
        className="grid grid-cols-3 gap-2 sm:gap-4"
      >
        <div
          data-testid="appt-stat-total"
          className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 flex items-center justify-between gap-2 sm:gap-3"
        >
          <div className="min-w-0">
            <p className="text-[11px] sm:text-sm font-medium text-slate-500 leading-snug">
              عدد المواعيد
            </p>
            <p className="text-xl sm:text-3xl font-bold text-slate-900 tabular-nums mt-1">
              {loading ? '—' : summaryCounts.total}
            </p>
          </div>
          <span className="hidden sm:flex w-10 h-10 rounded-xl bg-teal-50 text-teal-600 items-center justify-center shrink-0">
            <Calendar className="w-5 h-5" />
          </span>
        </div>

        <div
          data-testid="appt-stat-upcoming"
          className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 flex items-center justify-between gap-2 sm:gap-3"
        >
          <div className="min-w-0">
            <p className="text-[11px] sm:text-sm font-medium text-slate-500 leading-snug">
              المواعيد القادمة المتبقية
            </p>
            <p className="text-xl sm:text-3xl font-bold text-sky-700 tabular-nums mt-1">
              {loading ? '—' : summaryCounts.upcomingRemaining}
            </p>
          </div>
          <span className="hidden sm:flex w-10 h-10 rounded-xl bg-sky-50 text-sky-600 items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </span>
        </div>

        <div
          data-testid="appt-stat-completed"
          className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 flex items-center justify-between gap-2 sm:gap-3"
        >
          <div className="min-w-0">
            <p className="text-[11px] sm:text-sm font-medium text-slate-500 leading-snug">
              المواعيد المنجزة
            </p>
            <p className="text-xl sm:text-3xl font-bold text-emerald-700 tabular-nums mt-1">
              {loading ? '—' : summaryCounts.completed}
            </p>
          </div>
          <span className="hidden sm:flex w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 items-center justify-center shrink-0">
            <CalendarCheck2 className="w-5 h-5" />
          </span>
        </div>
      </section>

      {/* Toolbar */}
      <div className="space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث باسم المريض أو سبب الزيارة..."
                className="w-full min-h-[44px] pr-10 pl-4 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-full sm:w-auto shrink-0">
              <button
                type="button"
                onClick={() => setDateScope('all')}
                className={`flex-1 sm:flex-none min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  dateScope === 'all'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                كل التواريخ
              </button>
              <button
                type="button"
                onClick={() => setDateScope('today')}
                className={`flex-1 sm:flex-none min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  dateScope === 'today'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                اليوم
              </button>
              <button
                type="button"
                onClick={() => setDateScope('date')}
                className={`flex-1 sm:flex-none min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  dateScope === 'date'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                تاريخ محدد
              </button>
            </div>

            {dateScope === 'date' && (
              <input
                type="date"
                aria-label="تصفية حسب التاريخ"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm font-mono text-slate-900 focus:outline-none focus:border-teal-500"
              />
            )}
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            <CalendarPlus className="w-4 h-4" />
            <span>حجز موعد</span>
          </button>
        </div>

        <div className="flex items-center justify-start">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              الكل
            </button>
            {(Object.keys(APPOINTMENT_STATUS_MAP) as AppointmentStatus[]).map(
              (key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === key
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {APPOINTMENT_STATUS_MAP[key].label}
                </button>
              )
            )}
          </div>
        </div>
      </div>

      {/* Appointments List */}
      {loading ? (
        <TableSkeleton rows={5} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Calendar className="w-6 h-6" />}
          title="لا توجد مواعيد مطابقة"
          description={
            patients.length === 0
              ? 'قم بإضافة مريض أولاً لتتمكن من حجز المواعيد وإرسال تذكيرات الواتساب.'
              : 'أضف موعداً جديداً لتنظيم جدول العيادة وإرسال تذكير سريع للمريض.'
          }
          actionLabel={patients.length > 0 ? 'حجز موعد جديد' : undefined}
          onAction={patients.length > 0 ? openCreateModal : undefined}
        />
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
          {filtered.map((appt) => {
            const patient = appt.patient || patientMap.get(appt.patient_id);
            const effectivelyCompleted = isAppointmentEffectivelyCompleted(
              appt,
              effectiveNowMs,
              manualOverrides
            );
            const effectiveStatus: AppointmentStatus =
              effectivelyCompleted && appt.status !== 'completed'
                ? 'completed'
                : appt.status;
            const isAutoCompleted =
              effectiveStatus === 'completed' &&
              (Boolean(appt.auto_completed) || appt.status !== 'completed');

            const st =
              APPOINTMENT_STATUS_MAP[effectiveStatus] ||
              APPOINTMENT_STATUS_MAP.scheduled;
            const waLink = buildWhatsAppReminderLink({
              phone: patient?.phone,
              patientName: patient?.full_name || 'مريضنا العزيز',
              appointmentIso: appt.appointment_time,
              clinicName,
              template: whatsappSettings?.whatsapp_reminder_template,
              appType: whatsappSettings?.whatsapp_app_type,
            });
            const waReminded = isAppointmentWhatsAppReminded(
              appt,
              whatsappRemindedMap
            );

            const upcomingMinutes = upcoming1hMap.get(appt.id);
            const ackMeta = resolveRecordAckMeta(
              appt,
              'appointment',
              ackMetaMap,
              resolvedProfileMap
            );
            const canConfirm = canUserConfirmAction(
              ackMeta,
              currentUserId,
              currentUserRole
            );

            return (
              <div
                key={appt.id}
                data-testid={`appointment-row-${appt.id}`}
                className={`p-4 sm:px-5 sm:py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors ${
                  upcomingMinutes !== undefined ? 'bg-amber-50/40' : ''
                }`}
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex items-center flex-wrap gap-2">
                    {onOpenPatientProfile ? (
                      <button
                        type="button"
                        onClick={() => onOpenPatientProfile(appt.patient_id)}
                        className="text-sm sm:text-base font-bold text-slate-900 hover:text-teal-700 transition-colors text-right"
                      >
                        {patient?.full_name || 'مريض غير معروف'}
                      </button>
                    ) : (
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        {patient?.full_name || 'مريض غير معروف'}
                      </h3>
                    )}

                    <span
                      className={`text-xs font-semibold px-2.5 py-0.5 rounded-lg whitespace-nowrap ${st.bgClass} ${st.textClass}`}
                    >
                      {st.label}
                    </span>

                    {isAutoCompleted && (
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 whitespace-nowrap">
                        إنجاز تلقائي
                      </span>
                    )}

                    {/* WhatsApp Reminder Status Badge (تم التذكير / لم يتم التذكير) */}
                    <button
                      type="button"
                      onClick={() =>
                        onToggleWhatsAppReminder?.(appt.id, !waReminded)
                      }
                      aria-pressed={waReminded}
                      aria-label={
                        waReminded
                          ? `حالة تذكير واتساب للمريض ${patient?.full_name || 'المريض'}: تم التذكير، اضغط لإعادة التعيين`
                          : `حالة تذكير واتساب للمريض ${patient?.full_name || 'المريض'}: لم يتم التذكير، اضغط للتعليم كتم التذكير`
                      }
                      title={
                        waReminded
                          ? 'اضغط لإعادة تعيين حالة التذكير إلى لم يتم التذكير'
                          : 'اضغط لتسجيل الموعد كـ تم التذكير'
                      }
                      data-testid={`wa-reminder-badge-${appt.id}`}
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-lg border transition-colors whitespace-nowrap ${
                        waReminded
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                          : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200/70'
                      }`}
                    >
                      {waReminded ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                      )}
                      <span>{waReminded ? 'تم التذكير' : 'لم يتم التذكير'}</span>
                      {waReminded && (
                        <RotateCcw className="w-3 h-3 opacity-60 shrink-0" />
                      )}
                    </button>

                    {doubleConfirmationEnabled && ackMeta && (
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-lg whitespace-nowrap ${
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

                    {upcomingMinutes !== undefined && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-lg bg-amber-100 text-amber-900 tabular-nums whitespace-nowrap">
                        <BellRing className="w-3 h-3" />
                        {upcomingMinutes <= 1
                          ? 'يبدأ الآن'
                          : `متبقي ${upcomingMinutes} دقيقة`}
                      </span>
                    )}

                    {appt.reminder_1h_sent && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 whitespace-nowrap">
                        <CheckCircle2 className="w-3 h-3" />
                        تم إرسال تذكير الساعة
                      </span>
                    )}
                  </div>

                  <div className="flex items-center flex-wrap gap-2 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1 font-medium text-slate-700 tabular-nums">
                      <Clock className="w-3.5 h-3.5 text-teal-600" />
                      {formatDateAr(appt.appointment_time)} ·{' '}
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
                        <span className="text-slate-600">{appt.reason}</span>
                      </>
                    )}
                    {ackMeta?.created_by_name && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-500">
                          أضافه: {ackMeta.created_by_name}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center flex-wrap gap-2 shrink-0">
                  {doubleConfirmationEnabled && canConfirm && onConfirmAction && (
                    <button
                      type="button"
                      onClick={() => onConfirmAction(appt.id, appt.patient_id)}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>تأكيد</span>
                    </button>
                  )}

                  {upcomingMinutes !== undefined &&
                    !appt.reminder_1h_sent &&
                    onTrigger1hReminder && (
                      <button
                        type="button"
                        disabled={triggeringId === appt.id}
                        onClick={async () => {
                          setTriggeringId(appt.id);
                          try {
                            await onTrigger1hReminder(appt);
                          } finally {
                            setTriggeringId(null);
                          }
                        }}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold hover:bg-amber-100 disabled:opacity-60 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <BellRing className="w-3.5 h-3.5" />
                        <span>
                          {triggeringId === appt.id ? 'جاري الإرسال...' : 'إرسال تذكير'}
                        </span>
                      </button>
                    )}

                  <select
                    aria-label={`تغيير حالة موعد ${patient?.full_name || ''}`}
                    value={effectiveStatus}
                    onChange={(e) =>
                      onQuickStatus(appt.id, e.target.value as AppointmentStatus)
                    }
                    className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:border-teal-500"
                  >
                    {(Object.keys(APPOINTMENT_STATUS_MAP) as AppointmentStatus[]).map(
                      (k) => (
                        <option key={k} value={k}>
                          {APPOINTMENT_STATUS_MAP[k].label}
                        </option>
                      )
                    )}
                  </select>

                  {waLink ? (
                    <a
                      href={waLink}
                      target={waLink.startsWith('intent://') ? undefined : '_blank'}
                      rel={
                        waLink.startsWith('intent://')
                          ? undefined
                          : 'noopener noreferrer'
                      }
                      onClick={() => {
                        void onToggleWhatsAppReminder?.(appt.id, true);
                      }}
                      aria-label={`تذكير واتساب للمريض ${patient?.full_name || ''}`}
                      className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                        waReminded
                          ? 'border-emerald-300 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      }`}
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>تذكير واتساب</span>
                    </a>
                  ) : (
                    <span className="text-xs text-slate-400 px-2">
                      لا يوجد هاتف
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => openEditModal(appt)}
                    aria-label={`تعديل موعد ${patient?.full_name || ''}`}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>

                  {confirmDeleteId === appt.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteAppointment(appt.id);
                          setConfirmDeleteId(null);
                        }}
                        className="min-h-[40px] px-2.5 rounded-xl bg-rose-600 text-white text-xs font-medium"
                      >
                        تأكيد
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[40px] px-2 rounded-xl text-xs text-slate-600 hover:bg-slate-100"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(appt.id)}
                      aria-label={`حذف موعد ${patient?.full_name || ''}`}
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

      {/* Appointment Modal */}
      <Modal
        open={isDialogOpen}
        onClose={closeModal}
        title={editing ? 'تعديل الموعد' : 'حجز موعد جديد'}
        subtitle="اختر المريض وحدد الوقت وسبب الزيارة"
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
                  {p.full_name} {p.phone ? `(${p.phone})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  التاريخ والوقت *
                </label>
                <span dir="ltr" className="text-[11px] font-mono text-slate-400">
                  YYYY-MM-DD HH:MM
                </span>
              </div>
              <div dir="ltr" lang="en-CA" style={{direction: 'ltr', unicodeBidi: 'isolate'}}>
                <input
                  type="datetime-local"
                  dir="ltr"
                  lang="en-CA"
                  style={{direction: 'ltr', unicodeBidi: 'isolate'}}
                  required
                  value={appointmentTime}
                  onChange={(e) => setAppointmentTime(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:border-teal-500"
                />
              </div>
              {appointmentTime && (
                <p className="text-[11px] text-teal-700 mt-1">
                  بتوقيت العيادة المحلي:{' '}
                  {(() => {
                    try {
                      return formatDateTimeAr(
                        localDateTimeInputToIsoWithOffset(appointmentTime)
                      );
                    } catch {
                      return '—';
                    }
                  })()}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                مدة الجلسة (بالدقائق)
              </label>
              <input
                type="number"
                min={10}
                max={240}
                step={5}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm tabular-nums focus:outline-none focus:border-teal-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                الحالة
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as AppointmentStatus)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:border-teal-500"
              >
                {(Object.keys(APPOINTMENT_STATUS_MAP) as AppointmentStatus[]).map(
                  (k) => (
                    <option key={k} value={k}>
                      {APPOINTMENT_STATUS_MAP[k].label}
                    </option>
                  )
                )}
              </select>
            </div>

            {profiles.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  الطبيب المعالج
                </label>
                <select
                  value={dentistId}
                  onChange={(e) => setDentistId(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:border-teal-500"
                >
                  <option value="">غير محدد</option>
                  {profiles.map((pr) => (
                    <option key={pr.id} value={pr.id}>
                      {pr.full_name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              سبب الزيارة / الإجراء المطلوب
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="مثال: فحص دوري، تنظيف جير، سحب عصب..."
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
            />
          </div>

          <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={whatsappReminded}
              onChange={(e) => setWhatsappReminded(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
            />
            <span className="text-xs font-semibold text-slate-800">
              تم التذكير عبر واتساب لهذا الموعد
            </span>
          </label>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={closeModal}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 disabled:opacity-60"
            >
              {saving ? 'جاري الحفظ...' : editing ? 'حفظ التعديلات' : 'تأكيد الحجز'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
