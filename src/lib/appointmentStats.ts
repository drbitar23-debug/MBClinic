import {
  Appointment,
  AppointmentStatus,
  getLocalTodayDateString,
  Patient,
} from '../types/clinic';

export const AUTO_COMPLETE_GRACE_MS = 5 * 60 * 1000;

export interface WhatsAppReminderEntry {
  reminded: boolean;
  reminded_at: string | null;
}

export type AppointmentDateScope = 'all' | 'today' | 'date';

export interface AppointmentSummaryCounts {
  total: number;
  upcomingRemaining: number;
  completed: number;
}

/**
 * Resolves whether a WhatsApp reminder has been sent for an appointment,
 * honoring explicit local overrides (`localMap`) first, then DB columns
 * (`whatsapp_reminded`, `reminded`, `reminder_sent`).
 */
export function isAppointmentWhatsAppReminded(
  appt: Pick<
    Appointment,
    'id' | 'whatsapp_reminded' | 'reminded' | 'reminder_sent'
  >,
  localMap: Record<string, WhatsAppReminderEntry | boolean> = {}
): boolean {
  const localEntry = localMap[appt.id];
  if (typeof localEntry === 'boolean') {
    return localEntry;
  }
  if (localEntry && typeof localEntry.reminded === 'boolean') {
    return localEntry.reminded;
  }
  return Boolean(
    appt.whatsapp_reminded || appt.reminded || appt.reminder_sent
  );
}

/**
 * Determines whether an appointment is completed, either explicitly via status
 * (`completed`) or automatically 5 minutes past its scheduled time (unless
 * cancelled, no_show, or manually overridden).
 */
export function isAppointmentEffectivelyCompleted(
  appt: Pick<Appointment, 'id' | 'status' | 'appointment_time'>,
  nowMs: number = Date.now(),
  manualOverrides: Record<string, boolean> = {}
): boolean {
  if (appt.status === 'completed') {
    return true;
  }
  if (appt.status === 'cancelled' || appt.status === 'no_show') {
    return false;
  }
  if (manualOverrides[appt.id]) {
    return false;
  }
  if (!appt.appointment_time) {
    return false;
  }
  const apptMs = new Date(appt.appointment_time).getTime();
  if (Number.isNaN(apptMs)) {
    return false;
  }
  return nowMs >= apptMs + AUTO_COMPLETE_GRACE_MS;
}

/**
 * Determines whether an appointment is non-cancelled, non-no_show, and still
 * upcoming/pending (not yet completed).
 */
export function isAppointmentUpcomingPending(
  appt: Pick<Appointment, 'id' | 'status' | 'appointment_time'>,
  nowMs: number = Date.now(),
  manualOverrides: Record<string, boolean> = {}
): boolean {
  if (appt.status === 'cancelled' || appt.status === 'no_show') {
    return false;
  }
  return !isAppointmentEffectivelyCompleted(appt, nowMs, manualOverrides);
}

/**
 * Computes the three summary counters for the Appointments view:
 * 1. total: Total count of appointments in the active view/filter.
 * 2. upcomingRemaining: Non-cancelled upcoming/pending appointments not yet completed.
 * 3. completed: Completed appointments (including 5-minute auto-completed).
 */
export function computeAppointmentSummaryCounts(
  appointments: Pick<Appointment, 'id' | 'status' | 'appointment_time'>[],
  nowMs: number = Date.now(),
  manualOverrides: Record<string, boolean> = {}
): AppointmentSummaryCounts {
  let upcomingRemaining = 0;
  let completed = 0;

  for (const appt of appointments) {
    if (isAppointmentEffectivelyCompleted(appt, nowMs, manualOverrides)) {
      completed += 1;
    } else if (isAppointmentUpcomingPending(appt, nowMs, manualOverrides)) {
      upcomingRemaining += 1;
    }
  }

  return {
    total: appointments.length,
    upcomingRemaining,
    completed,
  };
}

export interface FilterAppointmentsParams {
  appointments: Appointment[];
  statusFilter: 'all' | AppointmentStatus;
  dateScope: AppointmentDateScope;
  selectedDate: string;
  search: string;
  patientMap: Map<string, Patient>;
  todayDate?: string;
}

export function filterAndSortAppointments({
  appointments,
  statusFilter,
  dateScope,
  selectedDate,
  search,
  patientMap,
  todayDate = getLocalTodayDateString(),
}: FilterAppointmentsParams): Appointment[] {
  const q = search.trim().toLowerCase();
  const targetDate =
    dateScope === 'today'
      ? todayDate
      : dateScope === 'date'
      ? selectedDate.trim()
      : '';

  return appointments
    .filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) {
        return false;
      }

      if (targetDate) {
        if (!a.appointment_time) return false;
        const d = new Date(a.appointment_time);
        if (Number.isNaN(d.getTime())) return false;
        if (getLocalTodayDateString(d) !== targetDate) {
          return false;
        }
      }

      if (q) {
        const patient = a.patient || patientMap.get(a.patient_id);
        const matchesQuery =
          (patient?.full_name || '').toLowerCase().includes(q) ||
          (patient?.phone || '').toLowerCase().includes(q) ||
          (a.reason || '').toLowerCase().includes(q);
        if (!matchesQuery) return false;
      }

      return true;
    })
    .sort(
      (a, b) =>
        new Date(b.appointment_time).getTime() -
        new Date(a.appointment_time).getTime()
    );
}
