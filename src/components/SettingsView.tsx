import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Bell,
  BellOff,
  BellRing,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Copy,
  ImagePlus,
  KeyRound,
  Lock,
  LogOut,
  MessageCircle,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Smartphone,
  Tag,
  Trash2,
  User,
  Users,
} from 'lucide-react';
import {uploadClinicLogo} from '../lib/clinicStore';
import {
  getExistingPushSubscription,
  getNotificationPermission,
  getVapidPublicKey,
  isPushSupported,
  subscribeDeviceToPush,
  unsubscribeDeviceFromPush,
} from '../lib/pushNotifications';
import {
  buildRenewalWhatsAppMessage,
  buildSupportWhatsAppLink,
  formatRemainingDaysAr,
  getSubscriptionStatusText,
  ResolvedSubscriptionInfo,
  SUPPORT_WHATSAPP_DISPLAY,
} from '../lib/subscription';
import {
  buildWhatsAppReminderLink,
  Clinic,
  ClinicInvite,
  ClinicSettings,
  DEFAULT_WHATSAPP_REMINDER_TEMPLATE,
  formatCurrency,
  formatDateAr,
  formatEditableNumberInput,
  formatNumberEn,
  formatTimeAr,
  MEMBER_PERMISSION_LABELS,
  MemberPermissions,
  normalizeCurrency,
  parseSafeNumber,
  parseStrictNumber,
  PricingCategory,
  Profile,
  renderWhatsAppTemplate,
  resolveMemberPermissions,
  TreatmentPricing,
  WhatsAppAppType,
} from '../types/clinic';
import {Modal} from './Modal';
import {EmptyState, TableSkeleton} from './StateViews';

export type SettingsSectionId =
  | 'clinic_profile'
  | 'pricing_currency'
  | 'team_invites'
  | 'whatsapp'
  | 'notifications'
  | 'subscription';

const PRESET_JOB_TITLES = [
  {label: 'سكرتيرة', prefix: 'SEC'},
  {label: 'ممرضة 1', prefix: 'NRS'},
  {label: 'ممرضة 2', prefix: 'NRS'},
  {label: 'مساعدة طبيب', prefix: 'AST'},
  {label: 'طبيب أسنان', prefix: 'DOC'},
  {label: 'مسمى مخصص...', prefix: 'CLN'},
] as const;

const WHATSAPP_APP_OPTIONS: {
  value: WhatsAppAppType;
  label: string;
  hint: string;
}[] = [
  {
    value: 'business',
    label: 'واتساب الأعمال (WhatsApp Business)',
    hint: 'يفتح تطبيق واتساب للأعمال مباشرة على أجهزة أندرويد',
  },
  {
    value: 'standard',
    label: 'واتساب العادي (WhatsApp)',
    hint: 'يفتح تطبيق واتساب الشخصي مباشرة على أجهزة أندرويد',
  },
  {
    value: 'auto',
    label: 'تلقائي (اختيار التطبيق / الويب)',
    hint: 'يترك للنظام اختيار التطبيق أو واتساب ويب تلقائياً',
  },
];

const TEMPLATE_PLACEHOLDERS: {token: string; label: string}[] = [
  {token: '{patient_name}', label: 'اسم المريض'},
  {token: '{clinic_name}', label: 'اسم العيادة'},
  {token: '{date}', label: 'التاريخ'},
  {token: '{time}', label: 'الساعة'},
];

function generateInviteCode(prefix: string, existingCodes: Set<string>): string {
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const digits = String(Math.floor(1000 + Math.random() * 9000));
    const candidate = `${prefix}-${digits}`;
    if (!existingCodes.has(candidate)) {
      return candidate;
    }
  }
  return `${prefix}-${Date.now().toString().slice(-4)}`;
}

interface SettingsViewProps {
  clinic: Clinic | null;
  clinicSettings: ClinicSettings | null;
  clinicDisplayName: string;
  profile: Profile | null;
  teamProfiles: Profile[];
  invites: ClinicInvite[];
  userId: string | null;
  userEmail: string | null;
  usdToSyp: number | null;
  pricingList: TreatmentPricing[];
  loadingPricing: boolean;
  reminder1hEnabled: boolean;
  onToggle1hReminder: (enabled: boolean) => void;
  doubleConfirmationEnabled?: boolean;
  onToggleDoubleConfirmation?: (enabled: boolean) => Promise<void> | void;
  onSaveClinic: (data: {
    clinic_display_name: string;
    phone: string | null;
    address: string | null;
    clinic_logo_url: string | null;
  }) => Promise<void>;
  onSaveWhatsAppSettings: (data: {
    whatsapp_number: string | null;
    whatsapp_app_type: WhatsAppAppType;
    whatsapp_reminder_template: string;
  }) => Promise<void>;
  onCreateInvite: (jobTitle: string, code: string) => Promise<void>;
  onDeleteInvite: (id: string) => Promise<void>;
  onUpdateMemberPermissions: (
    memberId: string,
    permissions: MemberPermissions
  ) => Promise<void>;
  onSaveExchangeRate: (rate: number) => Promise<void>;
  onSavePricing: (
    data: Omit<TreatmentPricing, 'id' | 'clinic_id' | 'created_at'>,
    editingId?: string
  ) => Promise<void>;
  onDeletePricing: (id: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onNotifySuccess?: (msg: string) => void;
  subscriptionInfo?: ResolvedSubscriptionInfo | null;
  onActivateSubscriptionCode?: (code: string) => Promise<void>;
  activeSection?: SettingsSectionId | null;
  onSectionChange?: (section: SettingsSectionId | null) => void;
  onStepBack?: () => void;
  stepBackLabel?: string;
  initialSection?: SettingsSectionId | null;
  onClearInitialSection?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  clinic,
  clinicSettings,
  clinicDisplayName,
  profile,
  teamProfiles,
  invites,
  userId,
  userEmail,
  usdToSyp,
  pricingList,
  loadingPricing,
  reminder1hEnabled,
  onToggle1hReminder,
  doubleConfirmationEnabled = false,
  onToggleDoubleConfirmation,
  onSaveClinic,
  onSaveWhatsAppSettings,
  onCreateInvite,
  onDeleteInvite,
  onUpdateMemberPermissions,
  onSaveExchangeRate,
  onSavePricing,
  onDeletePricing,
  onSignOut,
  onNotifySuccess,
  subscriptionInfo = null,
  onActivateSubscriptionCode,
  activeSection: controlledSection,
  onSectionChange,
  onStepBack,
  stepBackLabel,
  initialSection = null,
  onClearInitialSection,
}) => {
  const isOwner = profile?.role === 'owner';
  const [internalSection, setInternalSection] =
    useState<SettingsSectionId | null>(initialSection);

  const activeSection =
    controlledSection !== undefined ? controlledSection : internalSection;

  const setActiveSection = (next: SettingsSectionId | null) => {
    if (onSectionChange) {
      onSectionChange(next);
    } else {
      setInternalSection(next);
    }
  };

  // Sync deep-linked initial section (e.g. from Home 15-day renewal alert)
  useEffect(() => {
    if (initialSection) {
      if (onSectionChange) {
        onSectionChange(initialSection);
      } else {
        setInternalSection(initialSection);
      }
      onClearInitialSection?.();
    }
  }, [initialSection, onClearInitialSection, onSectionChange]);

  // Guard against non-owner accessing owner-only sub-sections
  useEffect(() => {
    if (
      !isOwner &&
      (activeSection === 'pricing_currency' || activeSection === 'team_invites')
    ) {
      if (onSectionChange) {
        onSectionChange(null);
      } else {
        setInternalSection(null);
      }
    }
  }, [isOwner, activeSection, onSectionChange]);

  // Double Confirmation ("التأكيد الثنائي") Toggle State
  const [togglingDoubleConfirm, setTogglingDoubleConfirm] = useState(false);
  const [doubleConfirmError, setDoubleConfirmError] = useState<string | null>(
    null
  );

  const handleDoubleConfirmToggle = async (nextEnabled: boolean) => {
    if (!isOwner || !onToggleDoubleConfirmation) return;
    setTogglingDoubleConfirm(true);
    setDoubleConfirmError(null);
    try {
      await onToggleDoubleConfirmation(nextEnabled);
    } catch (err) {
      setDoubleConfirmError(
        err instanceof Error
          ? err.message
          : 'تعذر تحديث إعداد التأكيد الثنائي.'
      );
    } finally {
      setTogglingDoubleConfirm(false);
    }
  };

  // Subscription Renewal Form State
  const [subCodeInput, setSubCodeInput] = useState('');
  const [activatingSub, setActivatingSub] = useState(false);
  const [subError, setSubError] = useState<string | null>(null);
  const [subSuccess, setSubSuccess] = useState<string | null>(null);

  // Clinic Profile Form State
  const [clinicNameInput, setClinicNameInput] = useState(clinicDisplayName || 'MB Clinic');
  const [clinicPhone, setClinicPhone] = useState(clinic?.phone || '');
  const [clinicAddress, setClinicAddress] = useState(
    clinicSettings?.clinic_address || clinic?.address || ''
  );
  const [clinicLogoInput, setClinicLogoInput] = useState<string>(
    clinicSettings?.clinic_logo_url || ''
  );
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [savingClinic, setSavingClinic] = useState(false);
  const [clinicError, setClinicError] = useState<string | null>(null);

  useEffect(() => {
    setClinicNameInput(
      clinicSettings?.clinic_display_name?.trim() || clinic?.name || 'MB Clinic'
    );
    setClinicPhone(clinic?.phone || '');
    setClinicAddress(clinicSettings?.clinic_address || clinic?.address || '');
    setClinicLogoInput(clinicSettings?.clinic_logo_url || '');
  }, [
    clinic,
    clinicSettings?.clinic_display_name,
    clinicSettings?.clinic_address,
    clinicSettings?.clinic_logo_url,
  ]);

  // WhatsApp Settings State
  const [waNumber, setWaNumber] = useState(clinicSettings?.whatsapp_number || '');
  const [waAppType, setWaAppType] = useState<WhatsAppAppType>(
    clinicSettings?.whatsapp_app_type || 'auto'
  );
  const [waTemplate, setWaTemplate] = useState(
    clinicSettings?.whatsapp_reminder_template || DEFAULT_WHATSAPP_REMINDER_TEMPLATE
  );
  const [savingWa, setSavingWa] = useState(false);
  const [waError, setWaError] = useState<string | null>(null);
  const waTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setWaNumber(clinicSettings?.whatsapp_number || '');
    setWaAppType(clinicSettings?.whatsapp_app_type || 'auto');
    setWaTemplate(
      clinicSettings?.whatsapp_reminder_template || DEFAULT_WHATSAPP_REMINDER_TEMPLATE
    );
  }, [clinicSettings]);

  // Exchange Rate State
  const [exchangeRateInput, setExchangeRateInput] = useState(
    usdToSyp && usdToSyp > 0 ? formatEditableNumberInput(usdToSyp) : ''
  );
  const [savingRate, setSavingRate] = useState(false);
  const [rateError, setRateError] = useState<string | null>(null);

  useEffect(() => {
    setExchangeRateInput(
      usdToSyp && usdToSyp > 0 ? formatEditableNumberInput(usdToSyp) : ''
    );
  }, [usdToSyp]);

  // Device Push Notifications State
  const pushSupported = isPushSupported();
  const vapidConfigured = Boolean(
    getVapidPublicKey() && getVapidPublicKey() !== 'MY_VAPID_PUBLIC_KEY'
  );
  const [pushPermission, setPushPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => getNotificationPermission());
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [checkingPush, setCheckingPush] = useState(true);
  const [subscribingPush, setSubscribingPush] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);
  const [pushStatusMsg, setPushStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setCheckingPush(true);
    setPushPermission(getNotificationPermission());
    getExistingPushSubscription()
      .then((sub) => {
        if (!active) return;
        setPushSubscribed(Boolean(sub));
      })
      .finally(() => {
        if (active) setCheckingPush(false);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const handleEnableDevicePush = async () => {
    if (!userId) {
      setPushError('يرجى تسجيل الدخول أولاً لتفعيل إشعارات الجهاز.');
      return;
    }
    setSubscribingPush(true);
    setPushError(null);
    setPushStatusMsg(null);
    try {
      await subscribeDeviceToPush({
        userId,
        clinicId: profile?.clinic_id ?? clinic?.id ?? null,
      });
      setPushPermission(getNotificationPermission());
      setPushSubscribed(true);
      setPushStatusMsg('تم تفعيل إشعارات هذا الجهاز وحفظ الاشتراك بنجاح.');
      onNotifySuccess?.('تم تفعيل إشعارات الجهاز بنجاح');
    } catch (err) {
      setPushPermission(getNotificationPermission());
      setPushError(
        err instanceof Error
          ? err.message
          : 'تعذر تفعيل إشعارات الجهاز. يرجى المحاولة مجدداً.'
      );
    } finally {
      setSubscribingPush(false);
    }
  };

  const handleDisableDevicePush = async () => {
    setSubscribingPush(true);
    setPushError(null);
    setPushStatusMsg(null);
    try {
      await unsubscribeDeviceFromPush();
      setPushSubscribed(false);
      setPushStatusMsg('تم إيقاف إشعارات هذا الجهاز.');
      onNotifySuccess?.('تم إيقاف إشعارات الجهاز');
    } catch (err) {
      setPushError(
        err instanceof Error ? err.message : 'تعذر إيقاف إشعارات الجهاز.'
      );
    } finally {
      setSubscribingPush(false);
    }
  };

  // Team Invites State (Owner Only)
  const [selectedJobPreset, setSelectedJobPreset] = useState<string>(
    PRESET_JOB_TITLES[0].label
  );
  const [customJobTitle, setCustomJobTitle] = useState('');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const [savingPermKey, setSavingPermKey] = useState<string | null>(null);

  const activeInvites = useMemo(
    () => invites.filter((inv) => !inv.is_used),
    [invites]
  );

  const handleGenerateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    const isCustom = selectedJobPreset === 'مسمى مخصص...';
    const jobTitle = isCustom ? customJobTitle.trim() : selectedJobPreset;
    if (!jobTitle) {
      setInviteError('يرجى إدخال المسمى الوظيفي للموظف.');
      return;
    }

    const presetMeta = PRESET_JOB_TITLES.find(
      (item) => item.label === selectedJobPreset
    );
    const prefix = presetMeta?.prefix || 'CLN';
    const existingCodes = new Set(invites.map((inv) => inv.code));
    const code = generateInviteCode(prefix, existingCodes);

    setCreatingInvite(true);
    setInviteError(null);
    try {
      await onCreateInvite(jobTitle, code);
      if (isCustom) setCustomJobTitle('');
      onNotifySuccess?.(`تم توليد كود الدعوة ${code} بنجاح`);
    } catch (err) {
      setInviteError(
        err instanceof Error ? err.message : 'تعذر توليد كود الدعوة.'
      );
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleCopyCode = async (inv: ClinicInvite) => {
    try {
      await navigator.clipboard.writeText(inv.code);
      setCopiedCodeId(inv.id);
      onNotifySuccess?.(`تم نسخ الكود ${inv.code}`);
      window.setTimeout(() => {
        setCopiedCodeId((prev) => (prev === inv.id ? null : prev));
      }, 2000);
    } catch {
      setInviteError('تعذر النسخ التلقائي، يرجى نسخ الكود يدوياً.');
    }
  };

  // Pricing List State (Owner Only)
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'all' | PricingCategory>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<TreatmentPricing | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [savingPricing, setSavingPricing] = useState(false);
  const [pricingError, setPricingError] = useState<string | null>(null);

  const [itemName, setItemName] = useState('');
  const [category, setCategory] = useState<PricingCategory>('treatment');
  const [labCost, setLabCost] = useState('0');
  const [patientPrice, setPatientPrice] = useState('');
  const [currency, setCurrency] = useState<'ل.س' | 'USD'>('ل.س');

  const handleLogoFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file || !isOwner) return;
    setUploadingLogo(true);
    setClinicError(null);
    try {
      const url = await uploadClinicLogo(
        profile?.clinic_id ?? clinic?.id ?? null,
        file
      );
      setClinicLogoInput(url);
      onNotifySuccess?.('تم تجهيز شعار العيادة — اضغط حفظ بيانات العيادة لاعتماده');
    } catch (err) {
      setClinicError(
        err instanceof Error ? err.message : 'تعذر رفع شعار العيادة.'
      );
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  };

  const handleSaveClinicSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    if (!clinicNameInput.trim()) {
      setClinicError('يرجى إدخال اسم العيادة.');
      return;
    }
    setSavingClinic(true);
    setClinicError(null);
    try {
      await onSaveClinic({
        clinic_display_name: clinicNameInput.trim(),
        phone: clinicPhone.trim() || null,
        address: clinicAddress.trim() || null,
        clinic_logo_url: clinicLogoInput.trim() || null,
      });
    } catch (err) {
      setClinicError(
        err instanceof Error ? err.message : 'تعذر حفظ بيانات العيادة.'
      );
    } finally {
      setSavingClinic(false);
    }
  };

  const handleSaveWhatsAppSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    if (!waTemplate.trim()) {
      setWaError('يرجى إدخال نص قالب رسالة التذكير.');
      return;
    }
    setSavingWa(true);
    setWaError(null);
    try {
      await onSaveWhatsAppSettings({
        whatsapp_number: waNumber.trim() || null,
        whatsapp_app_type: waAppType,
        whatsapp_reminder_template: waTemplate.trim(),
      });
    } catch (err) {
      setWaError(
        err instanceof Error ? err.message : 'تعذر حفظ إعدادات الواتساب.'
      );
    } finally {
      setSavingWa(false);
    }
  };

  const handleInsertPlaceholder = (token: string) => {
    if (!isOwner) return;
    const textarea = waTextareaRef.current;
    if (!textarea) {
      setWaTemplate((prev) => (prev ? `${prev} ${token}` : token));
      return;
    }
    const start = textarea.selectionStart ?? waTemplate.length;
    const end = textarea.selectionEnd ?? waTemplate.length;
    const nextValue =
      waTemplate.slice(0, start) + token + waTemplate.slice(end);
    setWaTemplate(nextValue);
    requestAnimationFrame(() => {
      textarea.focus();
      const cursorPos = start + token.length;
      textarea.setSelectionRange(cursorPos, cursorPos);
    });
  };

  const handleSaveRateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    const rate = parseStrictNumber(exchangeRateInput);
    if (Number.isNaN(rate) || rate <= 0) {
      setRateError('يرجى إدخال سعر صرف صحيح أكبر من صفر.');
      return;
    }
    setSavingRate(true);
    setRateError(null);
    try {
      await onSaveExchangeRate(rate);
    } catch (err) {
      setRateError(
        err instanceof Error ? err.message : 'تعذر حفظ سعر الصرف.'
      );
    } finally {
      setSavingRate(false);
    }
  };

  const openCreatePricing = () => {
    if (!isOwner) return;
    setEditingItem(null);
    setItemName('');
    setCategory('treatment');
    setLabCost('0');
    setPatientPrice('');
    setCurrency('ل.س');
    setPricingError(null);
    setModalOpen(true);
  };

  const openEditPricing = (item: TreatmentPricing) => {
    if (!isOwner) return;
    setEditingItem(item);
    setItemName(item.name);
    setCategory(item.category === 'lab_work' ? 'lab_work' : 'treatment');
    setLabCost(formatEditableNumberInput(item.lab_cost ?? 0));
    setPatientPrice(formatEditableNumberInput(item.patient_price ?? 0));
    setCurrency(normalizeCurrency(item.currency));
    setPricingError(null);
    setModalOpen(true);
  };

  const handleSavePricingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    if (!itemName.trim()) {
      setPricingError('يرجى إدخال اسم المعالجة أو العمل المخبري.');
      return;
    }
    const lab = parseSafeNumber(labCost, 0);
    const pat = parseStrictNumber(patientPrice);
    if (Number.isNaN(pat) || pat < 0 || lab < 0) {
      setPricingError('يرجى إدخال قيم مالية صحيحة.');
      return;
    }
    setSavingPricing(true);
    setPricingError(null);
    try {
      await onSavePricing(
        {
          name: itemName.trim(),
          category,
          lab_cost: lab,
          patient_price: pat,
          currency,
        },
        editingItem?.id
      );
      setModalOpen(false);
    } catch (err) {
      setPricingError(
        err instanceof Error ? err.message : 'تعذر حفظ بند التسعير.'
      );
    } finally {
      setSavingPricing(false);
    }
  };

  const filteredPricing = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pricingList.filter((item) => {
      const catMatch = catFilter === 'all' || item.category === catFilter;
      const queryMatch = !q || item.name.toLowerCase().includes(q);
      return catMatch && queryMatch;
    });
  }, [pricingList, catFilter, search]);

  const previewProfit =
    parseSafeNumber(patientPrice, 0) - parseSafeNumber(labCost, 0);

  // Sample Preview with full 4-digit year (e.g., 2026)
  const previewSampleIso = useMemo(() => {
    const now = new Date();
    const year = Math.max(2026, now.getFullYear());
    const d = new Date(year, now.getMonth(), now.getDate(), 17, 30, 0);
    return d.toISOString();
  }, []);

  const whatsappPreviewText = useMemo(
    () =>
      renderWhatsAppTemplate(waTemplate, {
        patientName: 'أحمد محمد',
        clinicName: clinicNameInput.trim() || clinicDisplayName,
        date: formatDateAr(previewSampleIso),
        time: formatTimeAr(previewSampleIso),
      }),
    [waTemplate, clinicNameInput, clinicDisplayName, previewSampleIso]
  );

  const whatsappPreviewTestLink = useMemo(
    () =>
      buildWhatsAppReminderLink({
        phone: waNumber || '963912345678',
        patientName: 'أحمد محمد',
        appointmentIso: previewSampleIso,
        clinicName: clinicNameInput.trim() || clinicDisplayName,
        template: waTemplate,
        appType: waAppType,
      }),
    [
      waNumber,
      previewSampleIso,
      clinicNameInput,
      clinicDisplayName,
      waTemplate,
      waAppType,
    ]
  );

  const activeAppLabel = useMemo(
    () =>
      WHATSAPP_APP_OPTIONS.find((opt) => opt.value === waAppType)?.label ||
      'تلقائي',
    [waAppType]
  );

  const pushStatusText = checkingPush
    ? 'جاري التحقق'
    : !pushSupported
    ? 'غير مدعومة'
    : pushPermission === 'denied'
    ? 'محظورة من المتصفح'
    : pushSubscribed && pushPermission === 'granted'
    ? 'مفعلة'
    : 'غير مفعلة';

  const categoryCards: {
    id: SettingsSectionId;
    title: string;
    description: string;
    meta: string;
    icon: React.ReactNode;
    ownerOnly?: boolean;
  }[] = [
    {
      id: 'clinic_profile',
      title: 'بيانات العيادة',
      description: 'اسم العيادة الظاهر للمرضى، الشعار، الهاتف، وعنوان العيادة لتقارير PDF.',
      meta: `${clinicDisplayName}${clinicAddress ? ` · ${clinicAddress}` : ''}`,
      icon: <Building2 className="w-5 h-5 text-teal-600" />,
    },
    ...(isOwner
      ? [
          {
            id: 'pricing_currency' as const,
            title: 'سعر الصرف وتعديل الأسعار',
            description:
              'ضبط سعر صرف الدولار وقائمة أسعار المعالجات وأعمال المخبر.',
            meta:
              usdToSyp && usdToSyp > 0
                ? `1 USD = ${formatNumberEn(usdToSyp)} ل.س · ${pricingList.length} بند`
                : `${pricingList.length} بند تسعير`,
            icon: <ArrowLeftRight className="w-5 h-5 text-teal-600" />,
            ownerOnly: true,
          },
          {
            id: 'team_invites' as const,
            title: 'أعضاء الفريق الطبي وأكواد الدعوة',
            description:
              'توليد أكواد دعوة للموظفين وإدارة حسابات الطاقم الطبي والتأكيد الثنائي.',
            meta: `${teamProfiles.length} عضو · ${activeInvites.length} كود نشط · التأكيد الثنائي: ${
              doubleConfirmationEnabled ? 'مفعّل' : 'متوقف'
            }`,
            icon: <Users className="w-5 h-5 text-teal-600" />,
            ownerOnly: true,
          },
        ]
      : []),
    {
      id: 'whatsapp',
      title: 'إعدادات الواتساب وتذكير المواعيد',
      description:
        'رقم واتساب العيادة، تطبيق الواتساب المفضل، وقالب رسالة التذكير.',
      meta: `${activeAppLabel}${waNumber ? ` · ${waNumber}` : ''}`,
      icon: <MessageCircle className="w-5 h-5 text-teal-600" />,
    },
    {
      id: 'notifications',
      title: 'الإشعارات والتنبيهات',
      description:
        'إشعارات الجهاز الفورية وتفعيل التنبيه التلقائي قبل الموعد بساعة.',
      meta: `إشعارات الجهاز: ${pushStatusText} · تذكير الساعة: ${
        reminder1hEnabled ? 'مفعل' : 'متوقف'
      }`,
      icon: <BellRing className="w-5 h-5 text-teal-600" />,
    },
    {
      id: 'subscription',
      title: 'الاشتراك والمدة',
      description:
        'عرض نوع الاشتراك، الكود، تاريخ البدء والانتهاء، المدة المتبقية، تجديد الكود، والدعم عبر واتساب.',
      meta: subscriptionInfo
        ? subscriptionInfo.isLifetime
          ? 'دائم مدى الحياة · غير منتهٍ'
          : `${subscriptionInfo.planLabel} · ${getSubscriptionStatusText(
              subscriptionInfo
            )} · ${formatRemainingDaysAr(subscriptionInfo.remainingDays)}`
        : 'دائم مدى الحياة',
      icon: <ShieldCheck className="w-5 h-5 text-teal-600" />,
    },
  ];

  const sectionTitleMap: Record<SettingsSectionId, string> = {
    clinic_profile: 'بيانات العيادة',
    pricing_currency: 'سعر الصرف وتعديل الأسعار',
    team_invites: 'أعضاء الفريق الطبي وأكواد الدعوة',
    whatsapp: 'إعدادات الواتساب وتذكير المواعيد',
    notifications: 'الإعدادات والتنبيهات',
    subscription: 'الاشتراك والمدة',
  };

  const subscriptionStatusBadge = getSubscriptionStatusText(subscriptionInfo);
  const subscriptionSupportHref = buildSupportWhatsAppLink(
    subscriptionInfo && !subscriptionInfo.isLifetime
      ? buildRenewalWhatsAppMessage({
          clinicName: clinicDisplayName,
          remainingDays: subscriptionInfo.remainingDays,
          expiresAt: subscriptionInfo.expiresAt,
          isExpired: subscriptionInfo.isExpired,
        })
      : `مرحباً فريق دعم MB Clinic، أتواصل بخصوص اشتراك عيادة "${clinicDisplayName}".`
  );

  const handleRenewalFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onActivateSubscriptionCode) return;
    if (!subCodeInput.trim()) {
      setSubError('يرجى إدخال كود التفعيل أو التجديد.');
      return;
    }
    setActivatingSub(true);
    setSubError(null);
    setSubSuccess(null);
    try {
      await onActivateSubscriptionCode(subCodeInput.trim());
      setSubCodeInput('');
      setSubSuccess('تم تفعيل الكود وتحديث مدة الاشتراك بنجاح.');
    } catch (err) {
      setSubError(
        err instanceof Error ? err.message : 'تعذر تفعيل الكود، تأكد من صحته.'
      );
    } finally {
      setActivatingSub(false);
    }
  };

  const renderDoubleConfirmationCard = () => (
    <section
      aria-label="التأكيد الثنائي"
      data-testid="double-confirmation-settings-card"
      className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
              doubleConfirmationEnabled
                ? 'bg-teal-50 text-teal-700'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            <CheckCircle2 className="w-5 h-5" />
          </span>
          <div>
            <div className="flex items-center flex-wrap gap-2">
              <h3 className="text-base font-bold text-slate-900">
                التأكيد الثنائي
              </h3>
              <span
                data-testid="double-confirmation-status-badge"
                className={`text-xs font-bold px-2.5 py-0.5 rounded-lg ${
                  doubleConfirmationEnabled
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-slate-100 text-slate-700 border border-slate-200'
                }`}
              >
                {doubleConfirmationEnabled ? 'مفعّل' : 'متوقف'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              تشغيل وإطفاء خطوة التأكيد الثنائي والإضافي للحجوزات والدفعات وتسديد كامل الحساب. عند العمل بشكل فردي يُفضّل إبقاء الميزة متوقفة لإنجاز الإجراءات بخطوة واحدة، ويمكن تفعيلها فوراً عند إضافة ممرضة أو موظف.
            </p>
          </div>
        </div>

        {isOwner && onToggleDoubleConfirmation && (
          <div className="flex items-center gap-3 self-start shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={doubleConfirmationEnabled}
              aria-label="تشغيل وإطفاء التأكيد الثنائي"
              disabled={togglingDoubleConfirm}
              onClick={() =>
                handleDoubleConfirmToggle(!doubleConfirmationEnabled)
              }
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 disabled:opacity-60 ${
                doubleConfirmationEnabled ? 'bg-teal-600' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  doubleConfirmationEnabled ? '-translate-x-6' : '-translate-x-1'
                }`}
              />
            </button>

            <button
              type="button"
              disabled={togglingDoubleConfirm}
              onClick={() =>
                handleDoubleConfirmToggle(!doubleConfirmationEnabled)
              }
              data-testid="double-confirmation-toggle-btn"
              className={`min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap disabled:opacity-60 ${
                doubleConfirmationEnabled
                  ? 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                  : 'bg-teal-600 text-white hover:bg-teal-700'
              }`}
            >
              {togglingDoubleConfirm
                ? 'جاري التحديث...'
                : doubleConfirmationEnabled
                ? 'إلغاء التفعيل'
                : 'تفعيل'}
            </button>
          </div>
        )}
      </div>

      {doubleConfirmError && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
          {doubleConfirmError}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 text-xs">
        <span className="text-slate-600 font-medium">حالة التأكيد الثنائي الحالية:</span>
        <span
          className={`font-semibold ${
            doubleConfirmationEnabled ? 'text-emerald-700' : 'text-slate-700'
          }`}
        >
          {doubleConfirmationEnabled
            ? 'مفعّل — يتم طلب التأكيد الثنائي للحجوزات والدفعات وتسديد الحساب'
            : 'متوقف — وضع العمل الفردي السريع (الحجز والدفع بخطوة واحدة مباشرة)'}
        </span>
      </div>

      {!isOwner && (
        <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>تشغيل أو إطفاء التأكيد الثنائي متاح لمالك العيادة فقط.</span>
        </p>
      )}
    </section>
  );

  // --- HUB VIEW (Default) ---
  if (!activeSection) {
    return (
      <div className="space-y-6">
        {/* Account Strip */}
        <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-11 h-11 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <User className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center flex-wrap gap-2">
                <h2 className="text-base font-bold text-slate-900 truncate">
                  {profile?.full_name || userEmail || 'مستخدم العيادة'}
                </h2>
                <span className="text-xs text-slate-400" aria-hidden="true">
                  ·
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700">
                  {isOwner && <ShieldCheck className="w-3.5 h-3.5" />}
                  <span>
                    {isOwner
                      ? 'مالك العيادة (Owner)'
                      : profile?.job_title || 'عضو فريق طبي'}
                  </span>
                </span>
              </div>
              {userEmail && (
                <p
                  dir="ltr"
                  className="text-xs font-mono text-slate-500 truncate text-right mt-0.5"
                >
                  {userEmail}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onSignOut}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            <LogOut className="w-4 h-4" />
            <span>تسجيل الخروج</span>
          </button>
        </section>

        {/* Explicit Direct "الاشتراك والمدة" Section inside Main Settings */}
        <section
          aria-label="الاشتراك والمدة"
          className={`bg-white rounded-2xl border p-5 sm:p-6 space-y-4 ${
            subscriptionInfo?.needs15DayWarning || subscriptionInfo?.isExpired
              ? 'border-rose-300'
              : 'border-slate-200'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <span
                className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                  subscriptionInfo?.isLifetime
                    ? 'bg-emerald-50 text-emerald-700'
                    : subscriptionInfo?.needs15DayWarning ||
                      subscriptionInfo?.isExpired
                    ? 'bg-rose-50 text-rose-700'
                    : 'bg-teal-50 text-teal-700'
                }`}
              >
                <ShieldCheck className="w-5 h-5" />
              </span>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  الاشتراك والمدة
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  حالة اشتراك العيادة، الكود المستخدم، التواريخ، وتجديد الاشتراك أو طلب الدعم.
                </p>
              </div>
            </div>

            <div className="flex items-center flex-wrap gap-2">
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl shrink-0 ${
                  subscriptionInfo?.isLifetime
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : subscriptionInfo?.isExpired ||
                      subscriptionInfo?.needs15DayWarning
                    ? 'bg-rose-50 text-rose-800 border border-rose-200'
                    : 'bg-teal-50 text-teal-800 border border-teal-200'
                }`}
              >
                {subscriptionStatusBadge}
              </span>
              <button
                type="button"
                onClick={() => setActiveSection('subscription')}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span>عرض التفاصيل</span>
                <ChevronLeft className="w-4 h-4 text-slate-500" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <p className="text-[11px] text-slate-500">نوع الاشتراك والحالة</p>
              <p className="text-sm font-bold text-slate-900 mt-0.5">
                {subscriptionInfo?.planLabel || 'دائم مدى الحياة'}
              </p>
              <p className="text-[11px] text-slate-600 mt-0.5">
                الحالة: {subscriptionStatusBadge}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <p className="text-[11px] text-slate-500">المدة المتبقية</p>
              <p
                className={`text-sm font-bold mt-0.5 tabular-nums ${
                  subscriptionInfo?.needs15DayWarning || subscriptionInfo?.isExpired
                    ? 'text-rose-700'
                    : 'text-teal-800'
                }`}
              >
                {formatRemainingDaysAr(subscriptionInfo?.remainingDays ?? null)}
              </p>
              {subscriptionInfo?.codeUsed && (
                <p dir="ltr" className="text-[11px] font-mono text-slate-600 text-right mt-0.5">
                  كود: {subscriptionInfo.codeUsed}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <p className="text-[11px] text-slate-500">تاريخ البدء</p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5 tabular-nums">
                {subscriptionInfo?.startedAt
                  ? formatDateAr(subscriptionInfo.startedAt)
                  : 'منذ إنشاء العيادة'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <p className="text-[11px] text-slate-500">تاريخ الانتهاء</p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5 tabular-nums">
                {subscriptionInfo?.isLifetime
                  ? 'غير منتهٍ / مدى الحياة'
                  : formatDateAr(subscriptionInfo?.expiresAt)}
              </p>
            </div>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
            {isOwner && onActivateSubscriptionCode ? (
              <form
                onSubmit={handleRenewalFormSubmit}
                className="flex-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
              >
                <div className="relative flex-1 max-w-sm">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    dir="ltr"
                    value={subCodeInput}
                    onChange={(e) => setSubCodeInput(e.target.value.toUpperCase())}
                    placeholder="إدخال / تجديد كود الاشتراك"
                    className="w-full min-h-[42px] pr-10 pl-3 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm font-mono font-bold uppercase text-right focus:outline-none focus:border-teal-500 focus:bg-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={activatingSub || !subCodeInput.trim()}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-600 text-white text-xs sm:text-sm font-semibold hover:bg-teal-700 disabled:opacity-50 whitespace-nowrap"
                >
                  {activatingSub ? 'جاري التفعيل...' : 'تفعيل / تجديد الكود'}
                </button>
              </form>
            ) : (
              <p className="text-xs text-slate-500">
                تفعيل أو تجديد كود الاشتراك متاح لمالك العيادة، والبيانات محفوظة دائماً.
              </p>
            )}

            <a
              href={subscriptionSupportHref}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs sm:text-sm font-semibold hover:bg-emerald-700 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span>
                دعم واتساب (
                <span dir="ltr" className="font-mono">
                  {SUPPORT_WHATSAPP_DISPLAY}
                </span>
                )
              </span>
            </a>
          </div>

          {subError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {subError}
            </div>
          )}

          {subSuccess && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{subSuccess}</span>
            </div>
          )}
        </section>

        {/* Two-Step / Double Confirmation Toggle ("التأكيد الثنائي") */}
        {renderDoubleConfirmationCard()}

        {/* Category Cards Grid */}
        <section aria-label="أقسام الإعدادات" className="space-y-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">أقسام الإعدادات</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              اختر القسم المطلوب لإدارة إعدادات العيادة بشكل منظم ومباشر.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {categoryCards.map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => setActiveSection(card.id)}
                className="group text-right bg-white rounded-2xl border border-slate-200 p-5 hover:border-teal-400 hover:bg-teal-50/20 transition-colors flex items-start justify-between gap-4 min-h-[112px]"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <span className="w-11 h-11 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0 mt-0.5">
                    {card.icon}
                  </span>
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center flex-wrap gap-2">
                      <h4 className="text-base font-bold text-slate-900 group-hover:text-teal-800 transition-colors">
                        {card.title}
                      </h4>
                      {card.ownerOnly && (
                        <span className="text-[11px] font-medium text-teal-700">
                          · للمالك فقط
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      {card.description}
                    </p>
                    <p className="text-xs font-medium text-slate-700 pt-1 truncate tabular-nums">
                      {card.meta}
                    </p>
                  </div>
                </div>

                <ChevronLeft className="w-5 h-5 text-slate-400 group-hover:text-teal-600 shrink-0 mt-1 transition-colors" />
              </button>
            ))}
          </div>
        </section>
      </div>
    );
  }

  // --- SUB-SECTION VIEW ---
  return (
    <div className="space-y-5">
      {/* Sub-section Back Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-slate-200 px-4 py-3 sm:px-5">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (onStepBack) {
                onStepBack();
              } else {
                setActiveSection(null);
              }
            }}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-100 hover:border-slate-300 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <ArrowRight className="w-4 h-4 text-teal-600" />
            <span>{stepBackLabel || 'رجوع إلى الإعدادات'}</span>
          </button>
          <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
            /
          </span>
          <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
            {sectionTitleMap[activeSection]}
          </h2>
        </div>
      </div>

      {/* a) Clinic Profile */}
      {activeSection === 'clinic_profile' && (
        <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 max-w-3xl">
          <div className="flex items-start gap-2.5 mb-5">
            <Building2 className="w-5 h-5 text-teal-600 mt-0.5 shrink-0" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                بيانات العيادة
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                يُستخدم اسم العيادة الظاهر في واجهة النظام وضمن رسائل التذكير المرسلة للمرضى.
              </p>
            </div>
          </div>

          {!isOwner && (
            <div className="mb-4 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center gap-2">
              <Lock className="w-4 h-4 text-slate-400 shrink-0" />
              <span>تعديل بيانات العيادة متاح لمالك العيادة فقط.</span>
            </div>
          )}

          <form onSubmit={handleSaveClinicSubmit} className="space-y-4">
            {clinicError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                {clinicError}
              </div>
            )}

            {/* Clinic Logo Upload & Preview */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-16 h-16 rounded-2xl border border-slate-200 bg-white flex items-center justify-center overflow-hidden shrink-0">
                  <img
                    src={clinicLogoInput || '/icon.svg'}
                    alt="شعار العيادة"
                    className="w-full h-full object-contain p-1.5"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">
                    شعار العيادة (يظهر أعلى تقارير PDF)
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                    {clinicLogoInput
                      ? 'تم تعيين شعار مخصص للعيادة.'
                      : 'يُستخدم الشعار الافتراضي حالياً، يمكنك رفع شعار العيادة الخاص.'}
                  </p>
                </div>
              </div>

              {isOwner && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleLogoFileSelected}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingLogo}
                    onClick={() => logoInputRef.current?.click()}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl border border-teal-200 bg-teal-50 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-60 inline-flex items-center gap-1.5"
                  >
                    <ImagePlus className="w-4 h-4" />
                    <span>{uploadingLogo ? 'جاري الرفع...' : 'رفع شعار العيادة'}</span>
                  </button>
                  {clinicLogoInput && (
                    <button
                      type="button"
                      onClick={() => setClinicLogoInput('')}
                      className="min-h-[40px] px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 hover:bg-rose-100 inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>إزالة</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                اسم العيادة الظاهر للمرضى وفي الرسائل (clinic_display_name) *
              </label>
              <input
                type="text"
                required
                readOnly={!isOwner}
                value={clinicNameInput}
                onChange={(e) => setClinicNameInput(e.target.value)}
                placeholder="مثال: عيادة د. محمد لطب الأسنان"
                className={`w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500 ${
                  !isOwner ? 'bg-slate-50 text-slate-600' : ''
                }`}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  هاتف العيادة
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  readOnly={!isOwner}
                  value={clinicPhone}
                  onChange={(e) => setClinicPhone(e.target.value)}
                  className={`w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono text-left focus:outline-none focus:border-teal-500 ${
                    !isOwner ? 'bg-slate-50 text-slate-600' : ''
                  }`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  عنوان العيادة (clinic_address)
                </label>
                <input
                  type="text"
                  readOnly={!isOwner}
                  value={clinicAddress}
                  onChange={(e) => setClinicAddress(e.target.value)}
                  placeholder="مثال: دمشق — المزة أوتوستراد..."
                  className={`w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500 ${
                    !isOwner ? 'bg-slate-50 text-slate-600' : ''
                  }`}
                />
              </div>
            </div>

            {isOwner && (
              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={savingClinic || uploadingLogo}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 disabled:opacity-60 transition-colors"
                >
                  {savingClinic ? 'جاري الحفظ...' : 'حفظ بيانات العيادة'}
                </button>
              </div>
            )}
          </form>
        </section>
      )}

      {/* b) Currency & Pricing (Owner Only) */}
      {activeSection === 'pricing_currency' && isOwner && (
        <div className="space-y-6">
          <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <ArrowLeftRight className="w-5 h-5 text-teal-600 mt-0.5 shrink-0" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    سعر الصرف اليدوي (USD إلى ل.س)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    يُستخدم فقط لحساب الإجمالي التقديري الموحد في جرد الحسابات دون تغيير عملة الفواتير أو السجلات الأصلية.
                  </p>
                </div>
              </div>
              {usdToSyp && usdToSyp > 0 && (
                <span
                  dir="ltr"
                  className="text-xs font-mono font-bold text-teal-800 bg-teal-50 px-3 py-1.5 rounded-lg tabular-nums self-start sm:self-auto"
                >
                  1 USD = {formatNumberEn(usdToSyp)} ل.س
                </span>
              )}
            </div>

            <form
              onSubmit={handleSaveRateSubmit}
              className="flex flex-col sm:flex-row sm:items-end gap-3"
            >
              <div className="flex-1 max-w-sm">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  سعر صرف 1 دولار أمريكي (1 USD) بالليرة السورية (ل.س)
                </label>
                <div className="flex items-stretch gap-2">
                  <span
                    dir="ltr"
                    className="min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono font-semibold text-slate-700 flex items-center shrink-0"
                  >
                    1 USD =
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    dir="ltr"
                    value={exchangeRateInput}
                    onChange={(e) =>
                      setExchangeRateInput(
                        formatEditableNumberInput(e.target.value)
                      )
                    }
                    placeholder="مثال: 15,000"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums text-left focus:outline-none focus:border-teal-500"
                  />
                  <span className="min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 flex items-center shrink-0">
                    ل.س
                  </span>
                </div>
                {rateError && (
                  <p className="text-xs text-rose-600 mt-1.5">{rateError}</p>
                )}
              </div>

              <button
                type="submit"
                disabled={savingRate}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                {savingRate ? 'جاري الحفظ...' : 'حفظ سعر الصرف'}
              </button>
            </form>
          </section>

          <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 sm:px-6 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  أسعار المعالجات والمخابر
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  تُستخدم هذه القائمة للتعبئة التلقائية للأسعار والتكاليف وحساب الأرباح داخل ملفات المرضى.
                </p>
              </div>

              <button
                type="button"
                onClick={openCreatePricing}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة سعر جديد</span>
              </button>
            </div>

            <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث باسم المعالجة أو التاج..."
                  className="w-full min-h-[44px] pr-10 pl-4 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:border-teal-500 focus:bg-white"
                />
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start sm:self-auto">
                {(
                  [
                    {key: 'all', label: 'الكل'},
                    {key: 'treatment', label: 'معالجات العيادة'},
                    {key: 'lab_work', label: 'أعمال المخبر'},
                  ] as const
                ).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setCatFilter(t.key)}
                    className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      catFilter === t.key
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {loadingPricing ? (
              <TableSkeleton rows={4} />
            ) : filteredPricing.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Tag className="w-6 h-6" />}
                  title="لا توجد بنود تسعير مسجلة"
                  description="أضف أسعار الحشوات، المعالجات اللبية، التيجان والجسور لتسهيل الحسابات وحساب صافي الربح تلقائياً."
                  actionLabel="إضافة أول بند سعر"
                  onAction={openCreatePricing}
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                      <th className="py-3.5 px-5">البند / المعالجة</th>
                      <th className="py-3.5 px-4">النوع</th>
                      <th className="py-3.5 px-4">سعر المخبر (بدون ربح)</th>
                      <th className="py-3.5 px-4">سعر المريض (مع الربح)</th>
                      <th className="py-3.5 px-4">صافي الربح</th>
                      <th className="py-3.5 px-5 text-left">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredPricing.map((item) => {
                      const cur = normalizeCurrency(item.currency);
                      const lab = Number(item.lab_cost) || 0;
                      const pat = Number(item.patient_price) || 0;
                      const profit = pat - lab;

                      return (
                        <tr
                          key={item.id}
                          className="hover:bg-slate-50/70 transition-colors"
                        >
                          <td className="py-3.5 px-5 font-semibold text-slate-900">
                            {item.name}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-600">
                            {item.category === 'lab_work'
                              ? 'عمل مخبري (تاج / جسر)'
                              : 'معالجة عيادة'}
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                            {formatCurrency(lab, cur)}
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            {formatCurrency(pat, cur)}
                          </td>
                          <td
                            className={`py-3.5 px-4 font-mono tabular-nums font-semibold whitespace-nowrap ${
                              profit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {formatCurrency(profit, cur)}
                          </td>
                          <td className="py-3.5 px-5">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditPricing(item)}
                                aria-label="تعديل السعر"
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              {confirmDeleteId === item.id ? (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await onDeletePricing(item.id);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="min-h-[36px] px-2.5 rounded-lg bg-rose-600 text-white text-xs font-medium"
                                >
                                  تأكيد
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(item.id)}
                                  aria-label="حذف السعر"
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
            )}
          </section>

          <Modal
            open={modalOpen}
            onClose={() => setModalOpen(false)}
            title={editingItem ? 'تعديل بند تسعير' : 'إضافة بند تسعير جديد'}
            subtitle="مخصص لمالك العيادة — يدعم العملتين ل.س و USD"
          >
            <form onSubmit={handleSavePricingSubmit} className="space-y-4">
              {pricingError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                  {pricingError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  اسم المعالجة أو العمل المخبري *
                </label>
                <input
                  type="text"
                  required
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  placeholder="مثال: حشوة ضوئية، معالجة لبية، تاج زيركون، جسر بورسلين"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    التصنيف
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as PricingCategory)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:border-teal-500"
                  >
                    <option value="treatment">معالجة عيادة (Treatment)</option>
                    <option value="lab_work">
                      عمل مخبري / تاج / جسر (Lab Work)
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    العملة
                  </label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as 'ل.س' | 'USD')}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold focus:outline-none focus:border-teal-500"
                  >
                    <option value="ل.س">ل.س (ليرة سورية)</option>
                    <option value="USD">USD (دولار أمريكي)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    سعر المخبر بدون ربح ({currency})
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    value={labCost}
                    onChange={(e) =>
                      setLabCost(formatEditableNumberInput(e.target.value))
                    }
                    placeholder="0"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums text-left focus:outline-none focus:border-teal-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    السعر للمريض مع الربح ({currency}) *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    required
                    value={patientPrice}
                    onChange={(e) =>
                      setPatientPrice(formatEditableNumberInput(e.target.value))
                    }
                    placeholder="0"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums text-left focus:outline-none focus:border-teal-500"
                  />
                </div>
              </div>

              <div className="rounded-xl bg-teal-50/70 border border-teal-200 p-3.5 flex items-center justify-between">
                <span className="text-xs font-semibold text-teal-900">
                  صافي الربح المقدر لكل وحدة:
                </span>
                <span className="text-base font-bold font-mono tabular-nums text-teal-800">
                  {formatCurrency(previewProfit, currency)}
                </span>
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
                  disabled={savingPricing}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 disabled:opacity-60"
                >
                  {savingPricing
                    ? 'جاري الحفظ...'
                    : editingItem
                    ? 'حفظ التعديلات'
                    : 'إضافة للقائمة'}
                </button>
              </div>
            </form>
          </Modal>
        </div>
      )}

      {/* c) Team & Invites (Owner Only) */}
      {activeSection === 'team_invites' && isOwner && (
        <div className="space-y-5">
          {renderDoubleConfirmationCard()}

          <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5">
            <div className="flex items-start gap-2.5">
              <Users className="w-5 h-5 text-teal-600 mt-0.5 shrink-0" />
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  أعضاء الفريق الطبي وأكواد الدعوة
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  أنشئ كود دعوة خاص بكل موظف في عيادتك (سكرتيرة، ممرضة، مساعد) لمشاركته والانضمام فوراً بصلاحيات مقيدة دون كشف التكاليف أو الأرباح.
                </p>
              </div>
            </div>

          <form
            onSubmit={handleGenerateInvite}
            className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3"
          >
            {inviteError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                {inviteError}
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  المسمى الوظيفي للعضو الجديد *
                </label>
                <select
                  value={selectedJobPreset}
                  onChange={(e) => setSelectedJobPreset(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:border-teal-500"
                >
                  {PRESET_JOB_TITLES.map((item) => (
                    <option key={item.label} value={item.label}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>

              {selectedJobPreset === 'مسمى مخصص...' && (
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    أدخل المسمى الوظيفي *
                  </label>
                  <input
                    type="text"
                    required
                    value={customJobTitle}
                    onChange={(e) => setCustomJobTitle(e.target.value)}
                    placeholder="مثال: ممرضة 3، استقبال مسائي"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:border-teal-500"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={creatingInvite}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              >
                <KeyRound className="w-4 h-4" />
                <span>
                  {creatingInvite ? 'جاري التوليد...' : 'توليد كود دعوة جديد'}
                </span>
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Active / Unused Invites */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold text-slate-700">
                أكواد الدعوة النشطة (غير المستخدمة) ({activeInvites.length})
              </h4>
              {activeInvites.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500">
                  لا توجد أكواد دعوة نشطة حالياً. قم بتوليد كود جديد لمشاركته مع موظف العيادة.
                </div>
              ) : (
                <div className="space-y-2">
                  {activeInvites.map((inv) => {
                    const waShareUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(
                      `دعوة للانضمام إلى عيادة ${clinicDisplayName} بصفة (${inv.job_title}).\nكود الدعوة: ${inv.code}`
                    )}`;

                    return (
                      <div
                        key={inv.id}
                        className="rounded-xl border border-slate-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              dir="ltr"
                              className="text-sm font-mono font-bold text-teal-800 bg-teal-50 px-2.5 py-1 rounded-lg tracking-wider"
                            >
                              {inv.code}
                            </span>
                            <span className="text-xs font-semibold text-slate-800">
                              {inv.job_title}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400 mt-1">
                            أُنشئ بتاريخ {formatDateAr(inv.created_at)}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleCopyCode(inv)}
                            className="min-h-[36px] px-3 py-1 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
                          >
                            {copiedCodeId === inv.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                <span className="text-emerald-700">تم النسخ</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>نسخ</span>
                              </>
                            )}
                          </button>

                          <a
                            href={waShareUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="مشاركة عبر واتساب"
                            className="min-h-[36px] px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-medium hover:bg-emerald-100 inline-flex items-center gap-1"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>واتساب</span>
                          </a>

                          <button
                            type="button"
                            onClick={() => onDeleteInvite(inv.id)}
                            aria-label="حذف كود الدعوة"
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Joined Team Members & Customizable Permissions */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-700">
                  أعضاء الفريق المنضمون وصلاحياتهم ({teamProfiles.length})
                </h4>
                <span className="text-[11px] text-slate-500">
                  التكاليف والأرباح محجوبة دائماً عن الطاقم
                </span>
              </div>
              {teamProfiles.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500">
                  لم ينضم أعضاء آخرون بعد.
                </div>
              ) : (
                <div className="space-y-3">
                  {teamProfiles.map((member) => {
                    const memberIsOwner = member.role === 'owner';
                    const resolvedPerms = resolveMemberPermissions(member);
                    return (
                      <div
                        key={member.id}
                        className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                      >
                        <div className="p-3.5 flex items-center justify-between gap-3 bg-slate-50/70 border-b border-slate-100">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 truncate">
                              {member.full_name || 'عضو عيادة'}
                            </p>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {memberIsOwner
                                ? 'مالك العيادة'
                                : member.job_title || 'طاقم العيادة'}
                            </p>
                          </div>
                          <span
                            className={`text-xs font-semibold px-2.5 py-1 rounded-lg shrink-0 ${
                              memberIsOwner
                                ? 'bg-teal-50 text-teal-800'
                                : 'bg-white border border-slate-200 text-slate-700'
                            }`}
                          >
                            {memberIsOwner
                              ? 'صلاحيات كاملة (Owner)'
                              : member.job_title || 'طاقم'}
                          </span>
                        </div>

                        {!memberIsOwner && (
                          <div className="p-3.5 space-y-2.5">
                            {MEMBER_PERMISSION_LABELS.map((perm) => {
                              const enabled = resolvedPerms[perm.key];
                              const busyKey = `${member.id}:${perm.key}`;
                              const isBusy = savingPermKey === busyKey;
                              return (
                                <div
                                  key={perm.key}
                                  className="flex items-center justify-between gap-3 py-1"
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-slate-800">
                                      {perm.label}
                                    </p>
                                    <p className="text-[11px] text-slate-500 leading-snug">
                                      {perm.description}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={enabled}
                                    aria-label={`${perm.label} - ${member.full_name}`}
                                    disabled={isBusy}
                                    onClick={async () => {
                                      setSavingPermKey(busyKey);
                                      try {
                                        await onUpdateMemberPermissions(
                                          member.id,
                                          {
                                            ...resolvedPerms,
                                            [perm.key]: !enabled,
                                          }
                                        );
                                      } catch (err) {
                                        setInviteError(
                                          err instanceof Error
                                            ? err.message
                                            : 'تعذر تحديث الصلاحية.'
                                        );
                                      } finally {
                                        setSavingPermKey(null);
                                      }
                                    }}
                                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${
                                      enabled ? 'bg-teal-600' : 'bg-slate-300'
                                    }`}
                                  >
                                    <span
                                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                                        enabled
                                          ? '-translate-x-6'
                                          : '-translate-x-1'
                                      }`}
                                    />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          </section>
        </div>
      )}

      {/* d) WhatsApp & Reminders */}
      {activeSection === 'whatsapp' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5">
            <div className="flex items-start gap-2.5">
              <MessageCircle className="w-5 h-5 text-teal-600 mt-0.5 shrink-0" />
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  إعدادات الواتساب وتذكير المواعيد
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  اضبط رقم واتساب العيادة، تطبيق الواتساب المفضل للفتح المباشر، ونص رسالة التذكير المرسلة للمرضى.
                </p>
              </div>
            </div>

            {!isOwner && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center gap-2">
                <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                <span>
                  إعدادات الواتساب والقالب متاحة للتعديل من قبل مالك العيادة فقط (Owner).
                </span>
              </div>
            )}

            <form onSubmit={handleSaveWhatsAppSubmit} className="space-y-5">
              {waError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                  {waError}
                </div>
              )}

              {/* whatsapp_number */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  رقم واتساب العيادة الخاص بالمرضى
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  readOnly={!isOwner}
                  value={waNumber}
                  onChange={(e) => setWaNumber(e.target.value)}
                  placeholder="963912345678"
                  className={`w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono text-left focus:outline-none focus:border-teal-500 ${
                    !isOwner ? 'bg-slate-50 text-slate-600' : ''
                  }`}
                />
                <p className="text-xs text-slate-500 mt-2 leading-relaxed">
                  بسبب قيود الخصوصية في الهواتف، اختر نوع تطبيق واتساب المرتبط بهذا الرقم مرة واحدة ليتم الفتح عليه تلقائياً.
                </p>
              </div>

              {/* whatsapp_app_type */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  تطبيق واتساب المفضل
                </label>
                <div className="space-y-2">
                  {WHATSAPP_APP_OPTIONS.map((opt) => {
                    const selected = waAppType === opt.value;
                    return (
                      <label
                        key={opt.value}
                        className={`flex items-start gap-3 rounded-xl border p-3.5 transition-colors ${
                          selected
                            ? 'border-teal-500 bg-teal-50/40'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        } ${!isOwner ? 'opacity-75 cursor-not-allowed' : 'cursor-pointer'}`}
                      >
                        <input
                          type="radio"
                          name="whatsapp_app_type"
                          value={opt.value}
                          checked={selected}
                          disabled={!isOwner}
                          onChange={() => setWaAppType(opt.value)}
                          className="mt-1 w-4 h-4 accent-teal-600 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900">
                            {opt.label}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {opt.hint}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* whatsapp_reminder_template */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    قالب رسالة تذكير الموعد
                  </label>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => setWaTemplate(DEFAULT_WHATSAPP_REMINDER_TEMPLATE)}
                      className="text-xs font-medium text-teal-700 hover:text-teal-800 inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>استعادة النص الافتراضي</span>
                    </button>
                  )}
                </div>

                {/* Clickable Placeholder Chips */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-slate-500">
                    إدراج متغير:
                  </span>
                  {TEMPLATE_PLACEHOLDERS.map((ph) => (
                    <button
                      key={ph.token}
                      type="button"
                      disabled={!isOwner}
                      onClick={() => handleInsertPlaceholder(ph.token)}
                      className="min-h-[36px] px-3 py-1 rounded-lg border border-teal-200 bg-teal-50/70 text-xs font-medium text-teal-800 hover:bg-teal-100 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5"
                    >
                      <span>{ph.label}</span>
                      <span dir="ltr" className="font-mono text-[11px] text-teal-700">
                        {ph.token}
                      </span>
                    </button>
                  ))}
                </div>

                <textarea
                  ref={waTextareaRef}
                  rows={4}
                  readOnly={!isOwner}
                  value={waTemplate}
                  onChange={(e) => setWaTemplate(e.target.value)}
                  placeholder={DEFAULT_WHATSAPP_REMINDER_TEMPLATE}
                  className={`w-full p-3.5 rounded-xl border border-slate-200 text-sm leading-relaxed focus:outline-none focus:border-teal-500 ${
                    !isOwner ? 'bg-slate-50 text-slate-600' : ''
                  }`}
                />
              </div>

              {isOwner && (
                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={savingWa}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 disabled:opacity-60 transition-colors"
                  >
                    {savingWa ? 'جاري الحفظ...' : 'حفظ إعدادات الواتساب'}
                  </button>
                </div>
              )}
            </form>
          </section>

          {/* Live Arabic Preview Panel */}
          <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-teal-600 shrink-0" />
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  معاينة رسالة التذكير
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  معاينة فورية للنص كما سيصل للمريض بالسنة الكاملة (4 أرقام).
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>المستلم: أحمد محمد</span>
                <span className="tabular-nums">
                  {formatDateAr(previewSampleIso)}
                </span>
              </div>
              <div className="rounded-xl bg-emerald-50 border border-emerald-200/80 p-3.5 text-sm text-slate-900 leading-relaxed whitespace-pre-wrap">
                {whatsappPreviewText}
              </div>
              <div className="text-xs text-slate-500 space-y-1">
                <p>
                  التطبيق المحدد:{' '}
                  <span className="font-semibold text-slate-800">
                    {activeAppLabel}
                  </span>
                </p>
                <p>
                  اسم العيادة في الرسالة:{' '}
                  <span className="font-semibold text-slate-800">
                    {clinicNameInput.trim() || clinicDisplayName}
                  </span>
                </p>
              </div>
            </div>

            {whatsappPreviewTestLink && (
              <a
                href={whatsappPreviewTestLink}
                target={
                  whatsappPreviewTestLink.startsWith('intent://')
                    ? undefined
                    : '_blank'
                }
                rel={
                  whatsappPreviewTestLink.startsWith('intent://')
                    ? undefined
                    : 'noopener noreferrer'
                }
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 transition-colors inline-flex items-center justify-center gap-2"
              >
                <MessageCircle className="w-4 h-4" />
                <span>تجربة فتح رابط التذكير الآن</span>
              </a>
            )}
          </section>
        </div>
      )}

      {/* e) Notifications & 1-Hour Reminder Toggle */}
      {activeSection === 'notifications' && (
        <div className="space-y-6 max-w-3xl">
          {/* 1-Hour Appointment Reminder Toggle */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-2.5">
                <Clock className="w-5 h-5 text-teal-600 mt-0.5 shrink-0" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    تنبيه المواعيد قبل ساعة من الموعد
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                    يرسل النظام تنبيهاً تلقائياً داخل التطبيق وعبر إشعارات الجهاز قبل بدء أي موعد مجدول بـ 60 دقيقة.
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={reminder1hEnabled}
                aria-label="تفعيل أو إيقاف تنبيه المواعيد قبل ساعة"
                onClick={() => onToggle1hReminder(!reminder1hEnabled)}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${
                  reminder1hEnabled ? 'bg-teal-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    reminder1hEnabled ? '-translate-x-6' : '-translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 text-xs">
              <span className="text-slate-600">حالة التنبيه التلقائي قبل ساعة:</span>
              <span
                className={`font-semibold ${
                  reminder1hEnabled ? 'text-emerald-700' : 'text-slate-600'
                }`}
              >
                {reminder1hEnabled ? 'مفعل (يعمل تلقائياً)' : 'متوقف مؤقتاً'}
              </span>
            </div>
          </section>

          {/* Device Web Push Notifications */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <BellRing className="w-5 h-5 text-teal-600 mt-0.5 shrink-0" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    إشعارات الجهاز الفورية (Web Push)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    استقبل تنبيهات المواعيد والفواتير وطلبات المخبر مباشرة على شاشة الهاتف أو الحاسوب حتى عندما يكون التطبيق مغلقاً.
                  </p>
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-lg self-start sm:self-auto shrink-0 ${
                  !pushSupported
                    ? 'bg-slate-100 text-slate-600'
                    : pushPermission === 'denied'
                    ? 'bg-rose-50 text-rose-700'
                    : pushSubscribed && pushPermission === 'granted'
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-amber-50 text-amber-800'
                }`}
              >
                {checkingPush
                  ? 'جاري التحقق...'
                  : !pushSupported
                  ? 'غير مدعومة في هذا المتصفح'
                  : pushPermission === 'denied'
                  ? 'محظورة من إعدادات المتصفح'
                  : pushSubscribed && pushPermission === 'granted'
                  ? 'مفعلة على هذا الجهاز'
                  : 'غير مفعلة على هذا الجهاز'}
              </span>
            </div>

            {!vapidConfigured && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                تنبيه: لم يتم ضبط مفتاح{' '}
                <span dir="ltr" className="font-mono font-semibold">
                  VITE_VAPID_PUBLIC_KEY
                </span>{' '}
                في متغيرات البيئة بعد. أضفه لتفعيل اشتراكات الإشعارات الخارجية عبر PushManager.
              </div>
            )}

            {pushError && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                {pushError}
              </div>
            )}

            {pushStatusMsg && !pushError && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{pushStatusMsg}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleEnableDevicePush}
                disabled={subscribingPush || checkingPush}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 disabled:opacity-60 transition-colors inline-flex items-center gap-2"
              >
                <Bell className="w-4 h-4" />
                <span>
                  {subscribingPush
                    ? 'جاري التفعيل...'
                    : pushSubscribed
                    ? 'تحديث اشتراك إشعارات الجهاز'
                    : 'تفعيل إشعارات الجهاز'}
                </span>
              </button>

              {pushSubscribed && (
                <button
                  type="button"
                  onClick={handleDisableDevicePush}
                  disabled={subscribingPush}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 disabled:opacity-60 transition-colors inline-flex items-center gap-2"
                >
                  <BellOff className="w-4 h-4" />
                  <span>إيقاف على هذا الجهاز</span>
                </button>
              )}
            </div>
          </section>
        </div>
      )}

      {/* f) Subscription Status, Duration & Renewal */}
      {activeSection === 'subscription' && (
        <div className="space-y-6 max-w-3xl">
          <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <span
                  className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                    subscriptionInfo?.isLifetime
                      ? 'bg-emerald-50 text-emerald-700'
                      : subscriptionInfo?.needs15DayWarning ||
                        subscriptionInfo?.isExpired
                      ? 'bg-rose-50 text-rose-700'
                      : 'bg-teal-50 text-teal-700'
                  }`}
                >
                  <ShieldCheck className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    الاشتراك والمدة
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    متابعة حالة اشتراك عيادة {clinicDisplayName} والمدة المتبقية وتفعيل أكواد التجديد.
                  </p>
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl self-start sm:self-auto shrink-0 ${
                  subscriptionInfo?.isLifetime
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : subscriptionInfo?.isExpired ||
                      subscriptionInfo?.needs15DayWarning
                    ? 'bg-rose-50 text-rose-800 border border-rose-200'
                    : 'bg-teal-50 text-teal-800 border border-teal-200'
                }`}
              >
                {subscriptionStatusBadge}
              </span>
            </div>

            {subscriptionInfo?.needs15DayWarning && !subscriptionInfo.isLifetime && (
              <div className="rounded-xl bg-rose-600 text-white p-4 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed">
                  <p className="font-bold">
                    تنبيه: {formatRemainingDaysAr(subscriptionInfo.remainingDays)} قبل انتهاء الاشتراك!
                  </p>
                  <p className="text-rose-100 mt-0.5">
                    يُنصح بتجديد الاشتراك قبل تاريخ {formatDateAr(subscriptionInfo.expiresAt)} لضمان استمرار العمل بدون انقطاع.
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-[11px] text-slate-500">نوع الاشتراك</p>
                <p className="text-sm font-bold text-slate-900 mt-1">
                  {subscriptionInfo?.planLabel || 'دائم مدى الحياة'}
                </p>
                {subscriptionInfo?.codeUsed && (
                  <p dir="ltr" className="text-[11px] font-mono text-slate-600 text-right mt-1">
                    كود الاشتراك: {subscriptionInfo.codeUsed}
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-[11px] text-slate-500">المدة المتبقية</p>
                <p
                  className={`text-sm font-bold mt-1 tabular-nums ${
                    subscriptionInfo?.needs15DayWarning || subscriptionInfo?.isExpired
                      ? 'text-rose-700'
                      : 'text-teal-800'
                  }`}
                >
                  {formatRemainingDaysAr(subscriptionInfo?.remainingDays ?? null)}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex items-start gap-2.5">
                <Calendar className="w-4 h-4 text-teal-600 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[11px] text-slate-500">تاريخ بدء الاشتراك</p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5 tabular-nums">
                    {subscriptionInfo?.startedAt
                      ? formatDateAr(subscriptionInfo.startedAt)
                      : 'منذ إنشاء العيادة'}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-teal-600 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[11px] text-slate-500">تاريخ الانتهاء</p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5 tabular-nums">
                    {subscriptionInfo?.isLifetime
                      ? 'غير منتهٍ / مدى الحياة'
                      : formatDateAr(subscriptionInfo?.expiresAt)}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-emerald-50/80 border border-emerald-200 p-3.5 text-xs text-emerald-950 leading-relaxed flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <p>
                حماية البيانات: لا يتم حذف أي بيانات (المرضى، المخططات، الصور، الدفعات، أو المواعيد) عند انتهاء الاشتراك؛ يتوقف الوصول مؤقتاً فقط ويعود كل شيء كما كان فور التجديد.
              </p>
            </div>

            {isOwner && onActivateSubscriptionCode && (
              <form
                onSubmit={handleRenewalFormSubmit}
                className="rounded-xl border border-slate-200 p-4 space-y-3 bg-slate-50/50"
              >
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    تفعيل كود تجديد أو ترقية الاشتراك
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    أدخل كود الاشتراك السنوي أو الشهري لتمديد صلاحية العيادة مباشرة (يُضاف إلى أيامك المتبقية إن وجدت).
                  </p>
                </div>

                {subError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                    {subError}
                  </div>
                )}

                {subSuccess && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{subSuccess}</span>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      dir="ltr"
                      value={subCodeInput}
                      onChange={(e) => setSubCodeInput(e.target.value.toUpperCase())}
                      placeholder="أدخل كود الاشتراك أو التجديد"
                      className="w-full min-h-[44px] pr-10 pl-3.5 rounded-xl border border-slate-200 bg-white text-sm font-mono font-bold uppercase text-right focus:outline-none focus:border-teal-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={activatingSub || !subCodeInput.trim()}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-50 whitespace-nowrap"
                  >
                    {activatingSub ? 'جاري التفعيل...' : 'تفعيل الكود'}
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* Customer Support WhatsApp Section */}
          <section className="bg-white rounded-2xl border border-emerald-200 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h4 className="text-sm sm:text-base font-bold text-slate-900">
                دعم العملاء وطلب أكواد الاشتراك عبر واتساب
              </h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                للحصول على كود تجديد سنوي أو شهري أو لأي مساعدة فنية، تواصل معنا مباشرة عبر واتساب على الرقم{' '}
                <span dir="ltr" className="font-mono font-bold text-emerald-800">
                  {SUPPORT_WHATSAPP_DISPLAY}
                </span>
                .
              </p>
            </div>
            <a
              href={buildSupportWhatsAppLink(
                subscriptionInfo && !subscriptionInfo.isLifetime
                  ? buildRenewalWhatsAppMessage({
                      clinicName: clinicDisplayName,
                      remainingDays: subscriptionInfo.remainingDays,
                      expiresAt: subscriptionInfo.expiresAt,
                      isExpired: subscriptionInfo.isExpired,
                    })
                  : `مرحباً فريق دعم MB Clinic، أتواصل بخصوص عيادة "${clinicDisplayName}".`
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-xs sm:text-sm font-semibold hover:bg-emerald-700 transition-colors inline-flex items-center justify-center gap-2 shrink-0"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span>تواصل عبر واتساب</span>
            </a>
          </section>
        </div>
      )}
    </div>
  );
};
