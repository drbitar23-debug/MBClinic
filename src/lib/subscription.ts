import {
  Clinic,
  ClinicSettings,
  formatDateAr,
  SubscriptionStatus,
  toEnglishDigits,
} from '../types/clinic';

export const SUPPORT_WHATSAPP_PHONE = '963949936706';
export const SUPPORT_WHATSAPP_DISPLAY = '+963949936706';
export const LIFETIME_OWNER_EMAIL = 'drbitar24@gmail.com';
export const RENEWAL_WARNING_DAYS = 15;

export interface ResolvedSubscriptionInfo {
  status: SubscriptionStatus;
  isLifetime: boolean;
  planLabel: string;
  codeUsed: string | null;
  startedAt: string | null;
  expiresAt: string | null;
  remainingDays: number | null;
  needs15DayWarning: boolean;
  isExpired: boolean;
}

export interface StoredSubscriptionPayload {
  is_lifetime: boolean;
  subscription_status: SubscriptionStatus;
  subscription_plan_label: string;
  subscription_code_used?: string | null;
  subscription_started_at: string;
  subscription_expires_at: string | null;
}

export function buildSupportWhatsAppLink(customMessage?: string): string {
  const defaultText =
    'مرحباً فريق دعم MB Clinic، أرغب بالاستفسار أو الحصول على كود تفعيل / تجديد الاشتراك للعيادة.';
  const text = (customMessage || defaultText).trim();
  return `https://api.whatsapp.com/send?phone=${SUPPORT_WHATSAPP_PHONE}&text=${encodeURIComponent(
    text
  )}`;
}

/**
 * Converts a clinic phone number into a deterministic valid email address
 * for password-based Supabase Auth registration & login without requiring a personal email.
 */
export function normalizePhoneForClinicAuth(rawPhone: string): string {
  let digits = toEnglishDigits(rawPhone).replace(/\D/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  // Normalize Syrian local mobile (09XXXXXXXX -> 9639XXXXXXXX)
  if (digits.length === 10 && digits.startsWith('09')) {
    digits = `963${digits.slice(1)}`;
  }
  return digits;
}

export function isPhoneLikeIdentifier(rawInput: string): boolean {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.includes('@')) return false;
  const digits = toEnglishDigits(trimmed).replace(/\D/g, '');
  return digits.length >= 7;
}

export function phoneToClinicAuthEmail(rawPhone: string): string {
  const digits = normalizePhoneForClinicAuth(rawPhone);
  return `clinic.${digits}@mbclinic.app`;
}

export function loadCachedClinicSubscription(
  clinicId: string | null | undefined
): Partial<StoredSubscriptionPayload> | null {
  if (!clinicId) return null;
  try {
    const raw = localStorage.getItem(`mb_clinic_subscription_${clinicId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSubscriptionPayload>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function saveCachedClinicSubscription(
  clinicId: string | null | undefined,
  sub: Partial<StoredSubscriptionPayload>
): void {
  if (!clinicId) return;
  try {
    localStorage.setItem(
      `mb_clinic_subscription_${clinicId}`,
      JSON.stringify(sub)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function savePendingRegistrationSubscription(
  sub: StoredSubscriptionPayload
): void {
  try {
    localStorage.setItem('mb_pending_subscription_activation', JSON.stringify(sub));
  } catch {
    // Ignore storage quota errors
  }
}

export function consumePendingRegistrationSubscription(): StoredSubscriptionPayload | null {
  try {
    const raw = localStorage.getItem('mb_pending_subscription_activation');
    if (!raw) return null;
    localStorage.removeItem('mb_pending_subscription_activation');
    const parsed = JSON.parse(raw) as StoredSubscriptionPayload;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function resolveClinicSubscriptionInfo(params: {
  clinic: Clinic | null;
  clinicSettings: ClinicSettings | null;
  ownerEmail?: string | null;
  nowMs?: number;
}): ResolvedSubscriptionInfo {
  const {clinic, clinicSettings, ownerEmail, nowMs = Date.now()} = params;
  const cached = loadCachedClinicSubscription(clinic?.id);

  const mergedIsLifetime =
    clinicSettings?.is_lifetime ?? cached?.is_lifetime ?? undefined;
  const mergedStatus =
    clinicSettings?.subscription_status ?? cached?.subscription_status ?? undefined;
  const mergedPlanLabel =
    clinicSettings?.subscription_plan_label ??
    cached?.subscription_plan_label ??
    null;
  const mergedCodeUsed =
    clinicSettings?.subscription_code_used ??
    cached?.subscription_code_used ??
    null;
  const mergedStartedAt =
    clinicSettings?.subscription_started_at ??
    cached?.subscription_started_at ??
    clinic?.created_at ??
    null;
  const mergedExpiresAt =
    clinicSettings?.subscription_expires_at ??
    cached?.subscription_expires_at ??
    null;

  const isDesignatedLifetimeOwner =
    Boolean(ownerEmail) &&
    ownerEmail!.trim().toLowerCase() === LIFETIME_OWNER_EMAIL;

  // Owner account & existing legacy clinics without an expiry date are lifetime active
  if (
    isDesignatedLifetimeOwner ||
    mergedIsLifetime === true ||
    mergedStatus === 'lifetime' ||
    (!mergedExpiresAt && mergedStatus !== 'trial' && mergedStatus !== 'active' && mergedStatus !== 'expired')
  ) {
    return {
      status: 'lifetime',
      isLifetime: true,
      planLabel: mergedPlanLabel || 'دائم مدى الحياة',
      codeUsed: mergedCodeUsed,
      startedAt: mergedStartedAt,
      expiresAt: null,
      remainingDays: null,
      needs15DayWarning: false,
      isExpired: false,
    };
  }

  const expiryMs = mergedExpiresAt ? new Date(mergedExpiresAt).getTime() : NaN;
  if (Number.isNaN(expiryMs)) {
    return {
      status: 'lifetime',
      isLifetime: true,
      planLabel: mergedPlanLabel || 'دائم مدى الحياة',
      codeUsed: mergedCodeUsed,
      startedAt: mergedStartedAt,
      expiresAt: null,
      remainingDays: null,
      needs15DayWarning: false,
      isExpired: false,
    };
  }

  const diffMs = expiryMs - nowMs;
  const remainingDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  if (remainingDays <= 0) {
    return {
      status: 'expired',
      isLifetime: false,
      planLabel: mergedPlanLabel || 'اشتراك منتهي',
      codeUsed: mergedCodeUsed,
      startedAt: mergedStartedAt,
      expiresAt: mergedExpiresAt,
      remainingDays: 0,
      needs15DayWarning: false,
      isExpired: true,
    };
  }

  const activeStatus: SubscriptionStatus =
    mergedStatus === 'trial' ? 'trial' : 'active';

  return {
    status: activeStatus,
    isLifetime: false,
    planLabel:
      mergedPlanLabel ||
      (activeStatus === 'trial' ? 'تجربة 30 يوم' : 'اشتراك سنوي'),
    codeUsed: mergedCodeUsed,
    startedAt: mergedStartedAt,
    expiresAt: mergedExpiresAt,
    remainingDays,
    needs15DayWarning: remainingDays <= RENEWAL_WARNING_DAYS,
    isExpired: false,
  };
}

export function getSubscriptionStatusText(
  sub: ResolvedSubscriptionInfo | null | undefined
): string {
  if (!sub || sub.isLifetime) return 'دائم مدى الحياة';
  if (sub.isExpired) return 'منتهي الصلاحية';
  if (sub.needs15DayWarning) return 'قريب الانتهاء';
  return 'نشط';
}

export function formatRemainingDaysAr(days: number | null): string {
  if (days === null) return 'غير منتهٍ / مدى الحياة';
  if (days <= 0) return 'منتهي (0 يوم)';
  if (days === 1) return 'يوم واحد متبقي';
  if (days === 2) return 'يومان متبقيان';
  if (days >= 3 && days <= 10) return `${days} أيام متبقية`;
  return `${days} يوماً متبقياً`;
}

export function buildRenewalWhatsAppMessage(params: {
  clinicName: string;
  remainingDays: number | null;
  expiresAt: string | null;
  isExpired: boolean;
}): string {
  if (params.isExpired) {
    return `مرحباً، انتهت مدة اشتراك عيادة "${params.clinicName}" بتاريخ (${formatDateAr(
      params.expiresAt
    )}) وأرغب بتجديد الاشتراك فوراً مع الحفاظ على بيانات العيادة.`;
  }
  return `مرحباً، أرغب بتجديد اشتراك عيادة "${params.clinicName}" (متبقي ${
    params.remainingDays ?? 0
  } يوم، تاريخ الانتهاء: ${formatDateAr(params.expiresAt)}).`;
}

export function hasSeenDailySubscriptionReminder(
  clinicId: string | null | undefined,
  todayYmd: string
): boolean {
  if (!clinicId) return true;
  try {
    return (
      localStorage.getItem(`mb_sub_daily_alert_${clinicId}_${todayYmd}`) === '1'
    );
  } catch {
    return false;
  }
}

export function markDailySubscriptionReminderSeen(
  clinicId: string | null | undefined,
  todayYmd: string
): void {
  if (!clinicId) return;
  try {
    localStorage.setItem(`mb_sub_daily_alert_${clinicId}_${todayYmd}`, '1');
  } catch {
    // Ignore storage errors
  }
}
