export interface Clinic {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  created_at: string;
}

export type WhatsAppAppType = 'business' | 'standard' | 'auto';

export const DEFAULT_WHATSAPP_REMINDER_TEMPLATE =
  'مرحباً {patient_name}، نذكركم بموعدكم في {clinic_name} بتاريخ {date} الساعة {time}. يرجى تأكيد أو تثبيت الموعد وشكراً. نتمنى لكم دوام الصحة والعافية.';

export type SubscriptionStatus = 'lifetime' | 'trial' | 'active' | 'expired';

export interface ClinicSettings {
  clinic_id: string;
  usd_to_syp?: number;
  clinic_display_name?: string | null;
  clinic_address?: string | null;
  clinic_logo_url?: string | null;
  whatsapp_number?: string | null;
  whatsapp_app_type?: WhatsAppAppType | null;
  whatsapp_reminder_template?: string | null;
  is_lifetime?: boolean;
  subscription_status?: SubscriptionStatus | null;
  subscription_plan_label?: string | null;
  subscription_code_used?: string | null;
  subscription_started_at?: string | null;
  subscription_expires_at?: string | null;
  double_confirmation_enabled?: boolean | null;
  updated_at?: string;
}

export interface MemberPermissions {
  can_manage_appointments: boolean;
  can_manage_payments: boolean;
  can_view_inventory: boolean;
  can_view_patients: boolean;
  can_view_lab: boolean;
  can_view_lab_payments: boolean;
  can_use_ai: boolean;
}

export const DEFAULT_STAFF_PERMISSIONS: MemberPermissions = {
  can_manage_appointments: true,
  can_manage_payments: true,
  can_view_inventory: true,
  can_view_patients: true,
  can_view_lab: true,
  can_view_lab_payments: false,
  can_use_ai: true,
};

export const MEMBER_PERMISSION_LABELS: {
  key: keyof MemberPermissions;
  label: string;
  description: string;
}[] = [
  {
    key: 'can_manage_appointments',
    label: 'إدارة وحجز المواعيد',
    description: 'الاطلاع على جدول المواعيد، حجز مواعيد جديدة، وتعديل حالاتها',
  },
  {
    key: 'can_manage_payments',
    label: 'إدارة الدفعات والحسابات',
    description: 'تسجيل الدفعات، تطبيق الحسم، وعرض الفواتير دون كشف التكاليف أو الأرباح',
  },
  {
    key: 'can_view_inventory',
    label: 'الاطلاع على المخزون والمستلزمات',
    description: 'عرض وإدارة كميات مستلزمات ومخزون العيادة',
  },
  {
    key: 'can_view_patients',
    label: 'الاطلاع على ملفات المرضى والعلاجات',
    description: 'الوصول لقائمة المرضى، مخطط الأسنان FDI، والصور السريرية',
  },
  {
    key: 'can_view_lab',
    label: 'الاطلاع على أعمال المخبر',
    description: 'متابعة طلبات المعمل وحالاتها دون رؤية تكلفة المعمل الداخلية',
  },
  {
    key: 'can_view_lab_payments',
    label: 'الوصول إلى قسم دفعات المخابر',
    description: 'عرض وتسجيل دفعات المخابر مع إبقاء ملخص الإجماليات والتكاليف الداخلية مقيدة للمالك',
  },
  {
    key: 'can_use_ai',
    label: 'استخدام المساعد الذكي وإدخال المعالجة بالصوت',
    description: 'استخدام محادثة المساعد الذكي وإملاء علاجات الأسنان بالصوت وفق صلاحيات الموظف',
  },
];

export function resolveMemberPermissions(
  profile: Profile | null | undefined,
  override?: Partial<MemberPermissions> | null
): MemberPermissions {
  if (profile?.role === 'owner') {
    return {
      can_manage_appointments: true,
      can_manage_payments: true,
      can_view_inventory: true,
      can_view_patients: true,
      can_view_lab: true,
      can_view_lab_payments: true,
      can_use_ai: true,
    };
  }
  const source = {
    ...(profile?.permissions || {}),
    ...(override || {}),
  };
  return {
    can_manage_appointments: source.can_manage_appointments ?? true,
    can_manage_payments: source.can_manage_payments ?? true,
    can_view_inventory: source.can_view_inventory ?? true,
    can_view_patients: source.can_view_patients ?? true,
    can_view_lab: source.can_view_lab ?? true,
    can_view_lab_payments: source.can_view_lab_payments ?? false,
    can_use_ai: source.can_use_ai ?? true,
  };
}

export interface Profile {
  id: string;
  clinic_id: string | null;
  full_name: string;
  role: string;
  job_title?: string | null;
  permissions?: Partial<MemberPermissions> | null;
  created_at: string;
}

export interface ClinicInvite {
  id: string;
  clinic_id: string;
  code: string;
  job_title: string;
  role: string;
  is_used: boolean;
  used_by: string | null;
  created_by: string | null;
  created_at: string;
}

export interface Patient {
  id: string;
  clinic_id: string | null;
  full_name: string;
  phone: string | null;
  gender: 'male' | 'female' | string | null;
  birth_date: string | null;
  medical_history: string | null;
  notes: string | null;
  created_at: string;
}

export type ToothCondition =
  | 'healthy'
  | 'caries'
  | 'filling'
  | 'crown'
  | 'missing'
  | 'rct'
  | 'implant';

export type ToothSurface = 'O' | 'M' | 'D' | 'B' | 'L';

export interface DentalChartEntry {
  id: string;
  clinic_id: string | null;
  patient_id: string;
  tooth_number: number;
  condition: ToothCondition | string;
  surface: string | null;
  notes: string | null;
  updated_at: string;
}

export type AckStatus = 'pending' | 'confirmed';

export interface ActionConfirmationMeta {
  created_by: string;
  created_by_name?: string | null;
  created_by_role?: string | null;
  ack_status: AckStatus;
  acknowledged_by?: string | null;
  acknowledged_by_name?: string | null;
  acknowledged_at?: string | null;
}

export interface PatientPhoto {
  id: string;
  clinic_id: string | null;
  patient_id: string;
  image_url: string;
  caption: string | null;
  created_by: string | null;
  created_at: string;
}

export interface PatientPayment {
  id: string;
  clinic_id: string | null;
  patient_id: string;
  amount: number;
  currency: 'ل.س' | 'USD';
  notes: string | null;
  is_full_settlement?: boolean;
  created_by: string | null;
  created_by_name?: string | null;
  created_by_role?: string | null;
  ack_status: AckStatus;
  acknowledged_by: string | null;
  acknowledged_by_name?: string | null;
  acknowledged_at: string | null;
  created_at: string;
}

export interface PatientDiscountMap {
  'ل.س'?: number;
  USD?: number;
}

export type AppointmentStatus =
  | 'scheduled'
  | 'confirmed'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export interface Appointment {
  id: string;
  clinic_id: string | null;
  patient_id: string;
  dentist_id: string | null;
  appointment_time: string;
  duration_minutes: number | null;
  status: AppointmentStatus;
  auto_completed?: boolean | null;
  reason: string | null;
  reminder_1h_sent?: boolean | null;
  whatsapp_reminded?: boolean | null;
  whatsapp_reminded_at?: string | null;
  reminded?: boolean | null;
  reminder_sent?: boolean | null;
  created_by?: string | null;
  ack_status?: AckStatus | string | null;
  acknowledged_by?: string | null;
  acknowledged_at?: string | null;
  created_at: string;
  patient?: Patient | null;
}

export type InvoiceStatus = 'unpaid' | 'partial' | 'paid';

export interface Invoice {
  id: string;
  clinic_id: string | null;
  patient_id: string;
  total_amount: number;
  paid_amount: number;
  status: InvoiceStatus;
  description: string | null;
  created_by?: string | null;
  ack_status?: AckStatus | string | null;
  acknowledged_by?: string | null;
  acknowledged_at?: string | null;
  created_at: string;
  patient?: Patient | null;
}

export type LabOrderStatus =
  | 'pending'
  | 'in_progress'
  | 'ready'
  | 'delivered'
  | 'cancelled';

export interface LabOrder {
  id: string;
  clinic_id: string | null;
  patient_id: string;
  pricing_id?: string | null;
  lab_name: string;
  work_type: string;
  tooth_numbers: string | null;
  shade: string | null;
  due_date: string | null;
  cost: number | null;
  currency?: string | null;
  status: LabOrderStatus | string;
  notes: string | null;
  created_at: string;
  patient?: Patient | null;
}

export interface InventoryItem {
  id: string;
  clinic_id: string | null;
  item_name: string;
  category: string | null;
  quantity: number;
  unit: string | null;
  min_threshold: number;
  currency?: 'ل.س' | 'USD' | string | null;
  last_unit_price?: number | null;
  expiry_date: string | null;
  updated_at: string;
}

export interface InventoryPurchase {
  id: string;
  clinic_id: string | null;
  inventory_item_id: string;
  item_name?: string | null;
  quantity_added: number;
  total_price: number;
  unit_price: number;
  currency: 'ل.س' | 'USD';
  purchase_date: string;
  supplier?: string | null;
  notes?: string | null;
  created_by: string | null;
  created_by_name?: string | null;
  created_by_role?: string | null;
  ack_status: AckStatus;
  acknowledged_by: string | null;
  acknowledged_by_name?: string | null;
  acknowledged_at: string | null;
  created_at: string;
}

export type PricingCategory = 'treatment' | 'lab_work';

export interface TreatmentPricing {
  id: string;
  clinic_id: string | null;
  name: string;
  category: PricingCategory | string;
  lab_cost?: number | null;
  patient_price: number;
  currency: 'ل.س' | 'USD' | string;
  created_at?: string;
}

export interface SupplyExpense {
  id: string;
  title: string;
  amount: number;
  currency: 'ل.س' | 'USD';
  expense_date: string; // YYYY-MM-DD
  notes?: string | null;
}

export interface InventoryCostEntry {
  cost: number;
  currency: 'ل.س' | 'USD';
  date: string; // YYYY-MM-DD
}

export interface LabPayment {
  id: string;
  clinic_id: string | null;
  payment_date: string; // YYYY-MM-DD
  patient_id: string | null;
  patient_name: string;
  tooth_numbers: string | null;
  work_type: string;
  pricing_id?: string | null;
  unit_lab_cost?: number | null;
  quantity?: number | null;
  amount: number;
  currency: 'ل.س' | 'USD';
  lab_name?: string | null;
  notes?: string | null;
  created_by?: string | null;
  created_by_name?: string | null;
  created_at: string;
}

export type NavTab =
  | 'dashboard'
  | 'patients'
  | 'patient_profile'
  | 'dental_chart'
  | 'appointments'
  | 'invoices'
  | 'lab_orders'
  | 'lab_payments'
  | 'inventory'
  | 'financial_report'
  | 'ai_assistant'
  | 'settings';

export const TOOTH_CONDITIONS: Record<
  ToothCondition,
  {label: string; short: string; color: string; bg: string; border: string; text: string}
> = {
  healthy: {
    label: 'سليم',
    short: 'سليم',
    color: '#0f172a',
    bg: 'bg-white',
    border: 'border-slate-200',
    text: 'text-slate-700',
  },
  caries: {
    label: 'تسوس (Caries)',
    short: 'تسوس',
    color: '#dc2626',
    bg: 'bg-rose-50',
    border: 'border-rose-300',
    text: 'text-rose-700',
  },
  filling: {
    label: 'حشوة (Filling)',
    short: 'حشوة',
    color: '#0284c7',
    bg: 'bg-sky-50',
    border: 'border-sky-300',
    text: 'text-sky-700',
  },
  crown: {
    label: 'تاج / تلبيسة (Crown)',
    short: 'تاج',
    color: '#d97706',
    bg: 'bg-amber-50',
    border: 'border-amber-300',
    text: 'text-amber-700',
  },
  missing: {
    label: 'مفقود (Missing)',
    short: 'مفقود',
    color: '#64748b',
    bg: 'bg-slate-100',
    border: 'border-slate-300',
    text: 'text-slate-500',
  },
  rct: {
    label: 'علاج عصب (RCT)',
    short: 'عصب',
    color: '#7c3aed',
    bg: 'bg-violet-50',
    border: 'border-violet-300',
    text: 'text-violet-700',
  },
  implant: {
    label: 'زراعة (Implant)',
    short: 'زراعة',
    color: '#0d9488',
    bg: 'bg-teal-50',
    border: 'border-teal-300',
    text: 'text-teal-700',
  },
};

export const TOOTH_SURFACES: {code: ToothSurface; label: string}[] = [
  {code: 'O', label: 'إطباقي (O)'},
  {code: 'M', label: 'إنسي (M)'},
  {code: 'D', label: 'وحشي (D)'},
  {code: 'B', label: 'شدقي (B)'},
  {code: 'L', label: 'لساني (L)'},
];

export const APPOINTMENT_STATUS_MAP: Record<
  AppointmentStatus,
  {label: string; textClass: string; bgClass: string}
> = {
  scheduled: {
    label: 'مجدول',
    textClass: 'text-sky-700',
    bgClass: 'bg-sky-50',
  },
  confirmed: {
    label: 'مؤكد',
    textClass: 'text-teal-700',
    bgClass: 'bg-teal-50',
  },
  completed: {
    label: 'تم الإنجاز',
    textClass: 'text-emerald-700',
    bgClass: 'bg-emerald-50',
  },
  cancelled: {
    label: 'ملغى',
    textClass: 'text-rose-700',
    bgClass: 'bg-rose-50',
  },
  no_show: {
    label: 'لم يحضر',
    textClass: 'text-amber-700',
    bgClass: 'bg-amber-50',
  },
};

export const INVOICE_STATUS_MAP: Record<
  InvoiceStatus,
  {label: string; textClass: string; bgClass: string}
> = {
  unpaid: {
    label: 'غير مدفوعة',
    textClass: 'text-rose-700',
    bgClass: 'bg-rose-50',
  },
  partial: {
    label: 'مدفوعة جزئياً',
    textClass: 'text-amber-700',
    bgClass: 'bg-amber-50',
  },
  paid: {
    label: 'مدفوعة بالكامل',
    textClass: 'text-emerald-700',
    bgClass: 'bg-emerald-50',
  },
};

export const LAB_STATUS_MAP: Record<
  string,
  {label: string; textClass: string; bgClass: string}
> = {
  pending: {
    label: 'قيد الانتظار',
    textClass: 'text-slate-700',
    bgClass: 'bg-slate-100',
  },
  in_progress: {
    label: 'تحت التجهيز',
    textClass: 'text-amber-700',
    bgClass: 'bg-amber-50',
  },
  ready: {
    label: 'جاهز بالعيادة',
    textClass: 'text-teal-700',
    bgClass: 'bg-teal-50',
  },
  delivered: {
    label: 'تم التسليم للمريض',
    textClass: 'text-emerald-700',
    bgClass: 'bg-emerald-50',
  },
  cancelled: {
    label: 'ملغى',
    textClass: 'text-rose-700',
    bgClass: 'bg-rose-50',
  },
};

// Standard FDI dental chart layout (patient-facing perspective: right side of jaw on left of diagram)
export const PERMANENT_UPPER_RIGHT = [18, 17, 16, 15, 14, 13, 12, 11];
export const PERMANENT_UPPER_LEFT = [21, 22, 23, 24, 25, 26, 27, 28];
export const PERMANENT_LOWER_RIGHT = [48, 47, 46, 45, 44, 43, 42, 41];
export const PERMANENT_LOWER_LEFT = [31, 32, 33, 34, 35, 36, 37, 38];

export const PRIMARY_UPPER_RIGHT = [55, 54, 53, 52, 51];
export const PRIMARY_UPPER_LEFT = [61, 62, 63, 64, 65];
export const PRIMARY_LOWER_RIGHT = [85, 84, 83, 82, 81];
export const PRIMARY_LOWER_LEFT = [71, 72, 73, 74, 75];

export type CurrencyCode = 'ل.س' | '$' | 'USD';

export function normalizeCurrency(raw: string | null | undefined): 'ل.س' | 'USD' {
  return raw === 'USD' || raw === '$' ? 'USD' : 'ل.س';
}

export function toEnglishDigits(
  value: string | number | null | undefined
): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
}

export function stripNumericCommas(
  value: string | number | null | undefined
): string {
  if (value === null || value === undefined) return '';
  return toEnglishDigits(String(value))
    .replace(/[,\u066C\s]+/g, '')
    .trim();
}

export function parseStrictNumber(
  value: string | number | null | undefined
): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : Number.NaN;
  }
  const cleaned = stripNumericCommas(value);
  if (!cleaned) return Number.NaN;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function parseSafeNumber(
  value: string | number | null | undefined,
  fallback: number = 0
): number {
  const parsed = parseStrictNumber(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function formatEditableNumberInput(
  value: string | number | null | undefined,
  allowDecimal: boolean = true
): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    const cleanedNum = allowDecimal ? String(value) : String(Math.trunc(value));
    return formatEditableNumberInput(cleanedNum, allowDecimal);
  }
  const english = toEnglishDigits(value).replace(/[,\u066C\s]/g, '');
  if (!english) return '';

  const filtered = allowDecimal
    ? english.replace(/[^\d.]/g, '')
    : english.replace(/\D/g, '');
  if (!filtered) return '';

  if (!allowDecimal) {
    const normalizedInt = filtered.replace(/^0+(?=\d)/, '') || '0';
    return normalizedInt.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  const firstDotIndex = filtered.indexOf('.');
  if (firstDotIndex !== -1) {
    const beforeDot = filtered.slice(0, firstDotIndex);
    const afterDot = filtered.slice(firstDotIndex + 1).replace(/\./g, '');
    const normalizedInt =
      beforeDot === '' ? '0' : beforeDot.replace(/^0+(?=\d)/, '') || '0';
    const groupedInt = normalizedInt.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return `${groupedInt}.${afterDot}`;
  }

  const normalizedInt = filtered.replace(/^0+(?=\d)/, '') || '0';
  return normalizedInt.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatNumberEn(
  value: number | null | undefined,
  options?: Intl.NumberFormatOptions
): string {
  const num = parseSafeNumber(value, 0);
  const safeNum = Number.isFinite(num) && Math.abs(num) > 1e-9 ? num : 0;
  return toEnglishDigits(
    new Intl.NumberFormat('en-US', {
      numberingSystem: 'latn',
      useGrouping: true,
      ...options,
    }).format(safeNum)
  );
}

export function formatCurrency(
  amount: number | null | undefined,
  currency: CurrencyCode = 'ل.س'
): string {
  const num = parseSafeNumber(amount, 0);
  const rounded = Math.round(num * 100) / 100;
  const safeNum = Math.abs(rounded) < 1e-9 ? 0 : rounded;
  const hasDecimals = Math.abs(safeNum % 1) > 1e-6;
  const formatted = formatNumberEn(safeNum, {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  });
  if (currency === 'USD' || currency === '$') return `${formatted} USD`;
  return `${formatted} ل.س`;
}

function groupPlainDecimalToken(token: string): string {
  const raw = toEnglishDigits(token).replace(/,/g, '');
  const dotIdx = raw.indexOf('.');
  if (dotIdx === -1) {
    return raw.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  const intPart = raw.slice(0, dotIdx);
  const decPart = raw.slice(dotIdx + 1);
  return `${intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${decPart}`;
}

export function formatCurrencyAmountsInText(text: string): string {
  const normalized = toEnglishDigits(text);
  let formatted = normalized.replace(
    /(^|[^\d.\-])(\d+(?:,\d{3})*(?:\.\d+)?)(\s*(?:ل\.س|ليرة(?:\s+سورية)?|USD|دولار(?:\s+أمريكي)?|\$))/g,
    (_m, prefix: string, num: string, unit: string) =>
      `${prefix}${groupPlainDecimalToken(num)}${unit}`
  );
  formatted = formatted.replace(
    /(\$\s*)(\d+(?:,\d{3})*(?:\.\d+)?)(?![\d.])/g,
    (_m, prefix: string, num: string) =>
      `${prefix}${groupPlainDecimalToken(num)}`
  );
  return formatted;
}

export function getCurrencyMap(storageKey: string): Record<string, CurrencyCode> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CurrencyCode>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveRecordCurrency(
  storageKey: string,
  recordId: string,
  currency: CurrencyCode
): Record<string, CurrencyCode> {
  const map = getCurrencyMap(storageKey);
  const next = {...map, [recordId]: currency};
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function getStoredJson<T>(storageKey: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function setStoredJson<T>(storageKey: string, value: T): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export const INVOICE_CURRENCY_KEY = 'mb_invoice_currencies';
export const LAB_PRICING_META_KEY = 'mb_lab_pricing_meta';
export const TOOTH_PRICING_META_KEY = 'mb_tooth_pricing_meta';

export interface LabPricingMeta {
  pricingId?: string;
  patientPrice: number;
  currency: 'ل.س' | 'USD';
}

export interface ToothPricingMeta {
  pricingId?: string;
  treatmentName: string;
  price: number;
  currency: 'ل.س' | 'USD';
  billedInvoiceId?: string;
  updatedAt: string;
}

function normalizePricingText(raw: string | null | undefined): string {
  return (raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
}

export function findMatchingPricingForLabOrder(
  order: LabOrder,
  pricingList: TreatmentPricing[],
  metaMap: Record<string, LabPricingMeta>,
  labCurrencyMap: Record<string, CurrencyCode>
): TreatmentPricing | null {
  const pricingId = order.pricing_id || metaMap[order.id]?.pricingId;
  if (pricingId) {
    const byId = pricingList.find((p) => p.id === pricingId);
    if (byId) return byId;
  }

  const orderCur = normalizeCurrency(order.currency || labCurrencyMap[order.id]);
  const workNorm = normalizePricingText(order.work_type);
  if (!workNorm) return null;

  const exactMatches = pricingList.filter(
    (p) => normalizePricingText(p.name) === workNorm
  );
  if (exactMatches.length > 0) {
    return (
      exactMatches.find(
        (p) =>
          normalizeCurrency(p.currency) === orderCur &&
          (order.cost === null ||
            order.cost === undefined ||
            Number(p.lab_cost) === Number(order.cost))
      ) ||
      exactMatches.find(
        (p) =>
          normalizeCurrency(p.currency) === orderCur &&
          Number(p.patient_price) > 0
      ) ||
      exactMatches.find((p) => Number(p.patient_price) > 0) ||
      exactMatches[0]
    );
  }

  // Fallback substring match for work descriptions containing the pricing item name
  const partialMatches = pricingList
    .filter((p) => {
      const nameNorm = normalizePricingText(p.name);
      return (
        nameNorm.length >= 3 &&
        (workNorm.includes(nameNorm) || nameNorm.includes(workNorm))
      );
    })
    .sort((a, b) => (b.name?.length || 0) - (a.name?.length || 0));

  if (partialMatches.length > 0) {
    return (
      partialMatches.find(
        (p) =>
          normalizeCurrency(p.currency) === orderCur &&
          Number(p.patient_price) > 0
      ) ||
      partialMatches.find((p) => Number(p.patient_price) > 0) ||
      partialMatches[0]
    );
  }

  return null;
}

export function extractToothNumbersList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const normalized = toEnglishDigits(raw);
  const matches = normalized.match(/\b\d{1,2}\b/g);
  if (!matches) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const token of matches) {
    if (!seen.has(token)) {
      seen.add(token);
      result.push(token);
    }
  }
  return result;
}

export function countTeethForLabPricing(raw: string | null | undefined): number {
  const tokens = extractToothNumbersList(raw);
  return Math.max(1, tokens.length);
}

export function findMatchingRawLabPricing(
  workType: string | null | undefined,
  pricingList: TreatmentPricing[],
  preferredPricingId?: string | null,
  preferredCurrency?: 'ل.س' | 'USD'
): TreatmentPricing | null {
  if (preferredPricingId) {
    const byId = pricingList.find((p) => p.id === preferredPricingId);
    if (byId) return byId;
  }

  const workNorm = normalizePricingText(workType);
  if (!workNorm) return null;

  // Prioritize lab_work items or items that define a raw lab_cost > 0
  const hasRawCost = (p: TreatmentPricing) =>
    p.lab_cost !== null && p.lab_cost !== undefined && Number(p.lab_cost) >= 0;

  const exactMatches = pricingList.filter(
    (p) => normalizePricingText(p.name) === workNorm && hasRawCost(p)
  );
  if (exactMatches.length > 0) {
    return (
      exactMatches.find(
        (p) =>
          p.category === 'lab_work' &&
          (!preferredCurrency ||
            normalizeCurrency(p.currency) === preferredCurrency)
      ) ||
      exactMatches.find((p) => p.category === 'lab_work') ||
      exactMatches.find(
        (p) =>
          !preferredCurrency ||
          normalizeCurrency(p.currency) === preferredCurrency
      ) ||
      exactMatches[0]
    );
  }

  const partialMatches = pricingList
    .filter((p) => {
      if (!hasRawCost(p)) return false;
      const nameNorm = normalizePricingText(p.name);
      return (
        nameNorm.length >= 3 &&
        (workNorm.includes(nameNorm) || nameNorm.includes(workNorm))
      );
    })
    .sort((a, b) => {
      const aLab = a.category === 'lab_work' ? 1 : 0;
      const bLab = b.category === 'lab_work' ? 1 : 0;
      if (bLab !== aLab) return bLab - aLab;
      return (b.name?.length || 0) - (a.name?.length || 0);
    });

  return partialMatches[0] || null;
}

export function calculateRawLabPaymentAmount(params: {
  pricing: TreatmentPricing | null;
  toothNumbers: string | null | undefined;
}): {
  unitLabCost: number;
  quantity: number;
  totalAmount: number;
  currency: 'ل.س' | 'USD';
} | null {
  const {pricing, toothNumbers} = params;
  if (
    !pricing ||
    pricing.lab_cost === null ||
    pricing.lab_cost === undefined
  ) {
    return null;
  }
  const unitLabCost = Math.max(0, Number(pricing.lab_cost) || 0);
  const quantity = countTeethForLabPricing(toothNumbers);
  const totalAmount = Math.round(unitLabCost * quantity * 100) / 100;
  return {
    unitLabCost,
    quantity,
    totalAmount,
    currency: normalizeCurrency(pricing.currency),
  };
}

export function resolveLabOrderPatientPrice(
  order: LabOrder,
  pricingList: TreatmentPricing[],
  metaMap: Record<string, LabPricingMeta>,
  labCurrencyMap: Record<string, CurrencyCode>
): {
  price: number | null;
  currency: 'ل.س' | 'USD';
  isPatientPrice: boolean;
  matchedPricing: TreatmentPricing | null;
} {
  const orderCur = normalizeCurrency(order.currency || labCurrencyMap[order.id]);
  const matchedPricing = findMatchingPricingForLabOrder(
    order,
    pricingList,
    metaMap,
    labCurrencyMap
  );

  // 1. Prefer matched treatment_pricing.patient_price when available (> 0)
  if (
    matchedPricing &&
    matchedPricing.patient_price !== null &&
    matchedPricing.patient_price !== undefined &&
    Number(matchedPricing.patient_price) > 0
  ) {
    return {
      price: Number(matchedPricing.patient_price),
      currency: normalizeCurrency(
        matchedPricing.currency || order.currency || labCurrencyMap[order.id]
      ),
      isPatientPrice: true,
      matchedPricing,
    };
  }

  // 2. Check explicitly stored patientPrice metadata if > 0
  const meta = metaMap[order.id];
  if (
    meta &&
    meta.patientPrice !== null &&
    meta.patientPrice !== undefined &&
    Number(meta.patientPrice) > 0
  ) {
    return {
      price: Number(meta.patientPrice),
      currency: normalizeCurrency(
        meta.currency || order.currency || labCurrencyMap[order.id]
      ),
      isPatientPrice: true,
      matchedPricing,
    };
  }

  // 3. Fall back to order.cost only when no matching patient_price > 0 exists
  if (order.cost !== null && order.cost !== undefined) {
    return {
      price: Number(order.cost),
      currency: orderCur,
      isPatientPrice: false,
      matchedPricing,
    };
  }

  return {
    price: null,
    currency: orderCur,
    isPatientPrice: false,
    matchedPricing,
  };
}

export function formatDateAr(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return toEnglishDigits(
    new Intl.DateTimeFormat('ar-EG', {
      numberingSystem: 'latn',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(d)
  );
}

export function formatTimeAr(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return toEnglishDigits(
    new Intl.DateTimeFormat('ar-EG', {
      numberingSystem: 'latn',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d)
  );
}

export function formatDateTimeAr(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return toEnglishDigits(`${formatDateAr(iso)} · ${formatTimeAr(iso)}`);
}

export function cleanWhatsAppPhone(phone: string | null | undefined): string {
  if (!phone) return '';
  let digits = toEnglishDigits(phone).replace(/\D/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  return digits;
}

export function renderWhatsAppTemplate(
  template: string | null | undefined,
  vars: {
    patientName: string;
    clinicName: string;
    date: string;
    time: string;
  }
): string {
  const source =
    template && template.trim().length > 0
      ? template
      : DEFAULT_WHATSAPP_REMINDER_TEMPLATE;

  return source
    .replace(/\{patient_name\}/g, vars.patientName)
    .replace(/\{clinic_name\}/g, vars.clinicName)
    .replace(/\{date\}/g, vars.date)
    .replace(/\{time\}/g, vars.time);
}

export interface BuildWhatsAppReminderLinkParams {
  phone: string | null | undefined;
  patientName: string;
  appointmentIso: string;
  clinicName: string;
  template?: string | null;
  appType?: WhatsAppAppType | null;
}

export function buildWhatsAppTextLink(params: {
  phone: string | null | undefined;
  text: string;
  appType?: WhatsAppAppType | null;
}): string | null {
  const cleanPhone = cleanWhatsAppPhone(params.phone);
  if (!cleanPhone) return null;

  const encodedText = encodeURIComponent(params.text);
  const fallbackUrl = `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodedText}`;

  const isAndroid =
    typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

  if (isAndroid) {
    if (params.appType === 'business') {
      return `intent://send?phone=${cleanPhone}&text=${encodedText}#Intent;scheme=whatsapp;package=com.whatsapp.w4b;S.browser_fallback_url=${encodeURIComponent(
        fallbackUrl
      )};end`;
    }
    if (params.appType === 'standard') {
      return `intent://send?phone=${cleanPhone}&text=${encodedText}#Intent;scheme=whatsapp;package=com.whatsapp;S.browser_fallback_url=${encodeURIComponent(
        fallbackUrl
      )};end`;
    }
  }

  return fallbackUrl;
}

export function buildWhatsAppReminderLink({
  phone,
  patientName,
  appointmentIso,
  clinicName,
  template,
  appType = 'auto',
}: BuildWhatsAppReminderLinkParams): string | null {
  const dateText = formatDateAr(appointmentIso);
  const timeText = formatTimeAr(appointmentIso);
  const message = renderWhatsAppTemplate(template, {
    patientName,
    clinicName,
    date: dateText,
    time: timeText,
  });

  return buildWhatsAppTextLink({
    phone,
    text: message,
    appType,
  });
}

export function buildWhatsAppLink(
  phone: string | null | undefined,
  patientName: string,
  appointmentIso: string,
  clinicName: string
): string | null {
  return buildWhatsAppReminderLink({
    phone,
    patientName,
    appointmentIso,
    clinicName,
  });
}

export function getLocalTodayDateString(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function toLocalDateTimeInput(iso?: string | null): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

/**
 * Converts a `<input type="datetime-local">` value ("YYYY-MM-DDTHH:mm")
 * into an explicit-offset ISO-8601 TIMESTAMPTZ string in the clinic's local timezone
 * (e.g. "2026-12-13T14:30:00+03:00") so PostgreSQL stores the exact chosen local time
 * without timezone shift.
 */
export function localDateTimeInputToIsoWithOffset(localValue: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(
    localValue.trim()
  );
  if (!match) {
    const parsed = new Date(localValue);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error('صيغة التاريخ والوقت غير صالحة.');
    }
    return parsed.toISOString();
  }

  const [, y, m, d, hh, mm, ss] = match;
  const localDate = new Date(
    Number(y),
    Number(m) - 1,
    Number(d),
    Number(hh),
    Number(mm),
    Number(ss || '0'),
    0
  );
  if (Number.isNaN(localDate.getTime())) {
    throw new Error('تعذر قراءة التاريخ والوقت المحددين.');
  }

  // getTimezoneOffset() is minutes behind UTC (e.g., -180 for UTC+3)
  const offsetMinutes = -localDate.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absOffset = Math.abs(offsetMinutes);
  const offsetHours = String(Math.floor(absOffset / 60)).padStart(2, '0');
  const offsetMins = String(absOffset % 60).padStart(2, '0');

  return `${y}-${m}-${d}T${hh}:${mm}:${ss || '00'}${sign}${offsetHours}:${offsetMins}`;
}

export interface UpcomingAppointmentAlert {
  appointment: Appointment;
  remainingMinutes: number;
  diffMs: number;
}

export function getUpcoming1HourAppointments(
  appointments: Appointment[],
  nowMs: number = Date.now()
): UpcomingAppointmentAlert[] {
  const oneHourMs = 60 * 60 * 1000;
  const results: UpcomingAppointmentAlert[] = [];

  for (const appt of appointments) {
    if (!appt.appointment_time) continue;
    if (appt.status !== 'scheduled' && appt.status !== 'confirmed') continue;
    const apptMs = new Date(appt.appointment_time).getTime();
    if (Number.isNaN(apptMs)) continue;

    const diffMs = apptMs - nowMs;
    if (diffMs >= 0 && diffMs <= oneHourMs) {
      results.push({
        appointment: appt,
        remainingMinutes: Math.max(0, Math.ceil(diffMs / 60000)),
        diffMs,
      });
    }
  }

  return results.sort((a, b) => a.diffMs - b.diffMs);
}

