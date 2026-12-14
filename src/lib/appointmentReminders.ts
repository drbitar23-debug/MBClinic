import {useEffect, useRef} from 'react';
import {supabase} from './supabase';
import {
  Appointment,
  formatTimeAr,
  getUpcoming1HourAppointments,
  Patient,
} from '../types/clinic';

export async function markAppointment1hReminderSent(
  appointmentId: string
): Promise<Appointment> {
  const {data, error} = await supabase
    .from('appointments')
    .update({reminder_1h_sent: true})
    .eq('id', appointmentId)
    .select()
    .single();

  if (error || !data) {
    throw new Error(
      error?.message || 'تعذر تحديث حالة إرسال تذكير الساعة للموعد.'
    );
  }
  return data as Appointment;
}

export interface Dispatch1hReminderParams {
  appointment: Appointment;
  patient?: Patient | null;
  clinicName: string;
  remainingMinutes: number;
  force?: boolean;
}

export async function dispatchOneHourAppointmentReminder({
  appointment,
  patient,
  clinicName,
  remainingMinutes,
  force = false,
}: Dispatch1hReminderParams): Promise<{
  updated: Appointment;
  pushDisplayed: boolean;
}> {
  if (!force && appointment.reminder_1h_sent) {
    return {updated: appointment, pushDisplayed: false};
  }

  const updated = await markAppointment1hReminderSent(appointment.id);

  const patientName = patient?.full_name || 'مريض غير محدد';
  const timeLabel = formatTimeAr(appointment.appointment_time);
  const remainingLabel =
    remainingMinutes <= 1 ? 'خلال دقيقة واحدة' : `خلال ${remainingMinutes} دقيقة`;
  const title = `تذكير موعد قريب — ${clinicName}`;
  const notesPart = appointment.reason ? ` (${appointment.reason})` : '';
  const body = `موعد ${patientName} الساعة ${timeLabel} (${remainingLabel})${notesPart}`;
  const deepLinkUrl = appointment.patient_id
    ? `/?tab=patient_profile&patientId=${encodeURIComponent(appointment.patient_id)}`
    : '/?tab=appointments';

  let pushDisplayed = false;

  if (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    Notification.permission === 'granted'
  ) {
    const options: NotificationOptions & {renotify?: boolean; vibrate?: number[]} = {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      dir: 'rtl',
      lang: 'ar',
      tag: `appt-1h-${appointment.id}`,
      renotify: true,
      data: {
        url: deepLinkUrl,
        appointmentId: appointment.id,
        patientId: appointment.patient_id,
      },
    };

    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration('/');
        if (reg) {
          await reg.showNotification(title, options);
          pushDisplayed = true;
        }
      }
      if (!pushDisplayed) {
        new Notification(title, options);
        pushDisplayed = true;
      }
    } catch {
      // Non-fatal: browser notification display may be restricted in current context
    }
  }

  return {updated, pushDisplayed};
}

interface UseOneHourReminderHookParams {
  enabled: boolean;
  appointments: Appointment[];
  patients: Patient[];
  clinicName: string;
  nowMs: number;
  onBeforeMark?: (appointmentId: string) => void;
  onAppointmentMarked: (updated: Appointment) => void;
  onInAppReminder?: (info: {
    appointment: Appointment;
    patientName: string;
    remainingMinutes: number;
  }) => void;
}

/**
 * Readiness hook that monitors upcoming appointments within the next 60 minutes
 * and triggers the 1-hour reminder pipeline at most once per appointment
 * (`reminder_1h_sent = true`).
 */
export function useOneHourAppointmentReminders({
  enabled,
  appointments,
  patients,
  clinicName,
  nowMs,
  onBeforeMark,
  onAppointmentMarked,
  onInAppReminder,
}: UseOneHourReminderHookParams) {
  const inFlightIdsRef = useRef<Set<string>>(new Set());
  const callbacksRef = useRef({
    onBeforeMark,
    onAppointmentMarked,
    onInAppReminder,
  });

  useEffect(() => {
    callbacksRef.current = {
      onBeforeMark,
      onAppointmentMarked,
      onInAppReminder,
    };
  }, [onBeforeMark, onAppointmentMarked, onInAppReminder]);

  useEffect(() => {
    if (!enabled) return;

    const upcoming = getUpcoming1HourAppointments(appointments, nowMs);
    const pending = upcoming.filter(
      ({appointment}) =>
        !appointment.reminder_1h_sent && !inFlightIdsRef.current.has(appointment.id)
    );

    if (pending.length === 0) return;

    const patientMap = new Map(patients.map((p) => [p.id, p]));

    for (const {appointment, remainingMinutes} of pending) {
      inFlightIdsRef.current.add(appointment.id);
      const patient = appointment.patient || patientMap.get(appointment.patient_id);
      callbacksRef.current.onBeforeMark?.(appointment.id);

      dispatchOneHourAppointmentReminder({
        appointment,
        patient,
        clinicName,
        remainingMinutes,
      })
        .then(({updated}) => {
          callbacksRef.current.onAppointmentMarked(updated);
          callbacksRef.current.onInAppReminder?.({
            appointment: updated,
            patientName: patient?.full_name || 'مريض غير محدد',
            remainingMinutes,
          });
        })
        .catch(() => {
          // Allow retry on next tick if DB update failed transiently
          inFlightIdsRef.current.delete(appointment.id);
        });
    }
  }, [enabled, appointments, patients, clinicName, nowMs]);
}
