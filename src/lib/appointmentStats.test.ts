import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_COMPLETE_GRACE_MS,
  computeAppointmentSummaryCounts,
  filterAndSortAppointments,
  isAppointmentEffectivelyCompleted,
  isAppointmentUpcomingPending,
  isAppointmentWhatsAppReminded,
} from './appointmentStats';
import type {Appointment, Patient} from '../types/clinic';

function makeAppt(overrides: Partial<Appointment>): Appointment {
  return {
    id: 'appt-1',
    clinic_id: 'clinic-1',
    patient_id: 'pat-1',
    dentist_id: null,
    appointment_time: '2026-12-13T12:00:00.000Z',
    duration_minutes: 30,
    status: 'scheduled',
    reason: 'فحص دوري',
    created_at: '2026-12-13T08:00:00.000Z',
    ...overrides,
  };
}

test('computeAppointmentSummaryCounts calculates total, upcomingRemaining, and completed including 5-minute auto-completion', () => {
  const nowMs = new Date('2026-12-13T12:10:00.000Z').getTime();

  const list = [
    // Overdue by 10 min -> auto-completed
    makeAppt({
      id: 'a1',
      status: 'scheduled',
      appointment_time: '2026-12-13T12:00:00.000Z',
    }),
    // Overdue by 4 min -> still upcoming/pending (grace is 5 min)
    makeAppt({
      id: 'a2',
      status: 'confirmed',
      appointment_time: '2026-12-13T12:06:00.000Z',
    }),
    // Future appointment -> upcoming/pending
    makeAppt({
      id: 'a3',
      status: 'scheduled',
      appointment_time: '2026-12-13T14:00:00.000Z',
    }),
    // Explicitly completed
    makeAppt({
      id: 'a4',
      status: 'completed',
      appointment_time: '2026-12-13T15:00:00.000Z',
    }),
    // Cancelled -> neither upcoming nor completed, included in total
    makeAppt({
      id: 'a5',
      status: 'cancelled',
      appointment_time: '2026-12-13T11:00:00.000Z',
    }),
    // No show -> neither upcoming nor completed, included in total
    makeAppt({
      id: 'a6',
      status: 'no_show',
      appointment_time: '2026-12-13T10:00:00.000Z',
    }),
  ];

  const counts = computeAppointmentSummaryCounts(list, nowMs);
  assert.equal(counts.total, 6);
  assert.equal(counts.upcomingRemaining, 2); // a2 and a3
  assert.equal(counts.completed, 2); // a1 (auto-completed) and a4
});

test('5-minute auto-completion respects exact 5-minute threshold and manual override', () => {
  const appt = makeAppt({
    id: 'a-edge',
    status: 'scheduled',
    appointment_time: '2026-12-13T12:00:00.000Z',
  });
  const baseMs = new Date('2026-12-13T12:00:00.000Z').getTime();

  assert.equal(
    isAppointmentEffectivelyCompleted(appt, baseMs + AUTO_COMPLETE_GRACE_MS - 1),
    false
  );
  assert.equal(
    isAppointmentUpcomingPending(appt, baseMs + AUTO_COMPLETE_GRACE_MS - 1),
    true
  );

  assert.equal(
    isAppointmentEffectivelyCompleted(appt, baseMs + AUTO_COMPLETE_GRACE_MS),
    true
  );
  assert.equal(
    isAppointmentUpcomingPending(appt, baseMs + AUTO_COMPLETE_GRACE_MS),
    false
  );

  // Manual override prevents auto-completion
  assert.equal(
    isAppointmentEffectivelyCompleted(appt, baseMs + AUTO_COMPLETE_GRACE_MS, {
      'a-edge': true,
    }),
    false
  );
  assert.equal(
    isAppointmentUpcomingPending(appt, baseMs + AUTO_COMPLETE_GRACE_MS, {
      'a-edge': true,
    }),
    true
  );
});

test('isAppointmentWhatsAppReminded resolves reminded/reminder_sent/whatsapp_reminded and local overrides', () => {
  assert.equal(isAppointmentWhatsAppReminded(makeAppt({id: 'x1'})), false);
  assert.equal(
    isAppointmentWhatsAppReminded(makeAppt({id: 'x2', reminded: true})),
    true
  );
  assert.equal(
    isAppointmentWhatsAppReminded(makeAppt({id: 'x3', reminder_sent: true})),
    true
  );
  assert.equal(
    isAppointmentWhatsAppReminded(
      makeAppt({id: 'x4', whatsapp_reminded: true})
    ),
    true
  );

  // Explicit local reset overrides stale DB flag
  assert.equal(
    isAppointmentWhatsAppReminded(makeAppt({id: 'x5', reminder_sent: true}), {
      x5: {reminded: false, reminded_at: null},
    }),
    false
  );
  // Explicit local mark sets reminded even when DB flags are absent
  assert.equal(
    isAppointmentWhatsAppReminded(makeAppt({id: 'x6'}), {
      x6: {reminded: true, reminded_at: '2026-12-13T10:00:00.000Z'},
    }),
    true
  );
});

test('filterAndSortAppointments filters by dateScope, statusFilter, and search query', () => {
  const patients: Patient[] = [
    {
      id: 'p1',
      clinic_id: 'c1',
      full_name: 'أحمد محمود',
      phone: '0911111111',
      gender: 'male',
      birth_date: null,
      medical_history: null,
      notes: null,
      created_at: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'p2',
      clinic_id: 'c1',
      full_name: 'سارة علي',
      phone: '0922222222',
      gender: 'female',
      birth_date: null,
      medical_history: null,
      notes: null,
      created_at: '2026-12-01T00:00:00.000Z',
    },
  ];
  const patientMap = new Map(patients.map((p) => [p.id, p]));

  const appts = [
    makeAppt({
      id: '1',
      patient_id: 'p1',
      appointment_time: '2026-12-13T10:00:00',
      status: 'completed',
      reason: 'تنظيف',
    }),
    makeAppt({
      id: '2',
      patient_id: 'p2',
      appointment_time: '2026-12-13T14:00:00',
      status: 'scheduled',
      reason: 'حشوة',
    }),
    makeAppt({
      id: '3',
      patient_id: 'p1',
      appointment_time: '2026-12-14T09:00:00',
      status: 'confirmed',
      reason: 'سحب عصب',
    }),
  ];

  const todayOnly = filterAndSortAppointments({
    appointments: appts,
    statusFilter: 'all',
    dateScope: 'today',
    selectedDate: '',
    search: '',
    patientMap,
    todayDate: '2026-12-13',
  });
  assert.deepEqual(
    todayOnly.map((a) => a.id),
    ['2', '1']
  );

  const specificDateAndSearch = filterAndSortAppointments({
    appointments: appts,
    statusFilter: 'all',
    dateScope: 'date',
    selectedDate: '2026-12-14',
    search: 'أحمد',
    patientMap,
    todayDate: '2026-12-13',
  });
  assert.deepEqual(
    specificDateAndSearch.map((a) => a.id),
    ['3']
  );
});
