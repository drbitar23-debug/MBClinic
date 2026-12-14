import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {Session} from '@supabase/supabase-js';
import {
  ArrowRight,
  LayoutDashboard,
  Users,
  Stethoscope,
  Calendar,
  Receipt,
  FlaskConical,
  Package,
  Settings,
  MoreHorizontal,
  RefreshCw,
  CheckCircle2,
  Bell,
  BellRing,
  Clock,
  UserCheck,
  LogOut,
  X,
  BarChart3,
  Bot,
  Coins,
} from 'lucide-react';
import {supabase} from './lib/supabase';
import {
  dispatchOneHourAppointmentReminder,
  useOneHourAppointmentReminders,
} from './lib/appointmentReminders';
import {
  AckStatus,
  ActionConfirmationMeta,
  Appointment,
  AppointmentStatus,
  calculateRawLabPaymentAmount,
  Clinic,
  ClinicInvite,
  ClinicSettings,
  DEFAULT_WHATSAPP_REMINDER_TEMPLATE,
  DentalChartEntry,
  findMatchingRawLabPricing,
  formatCurrency,
  formatTimeAr,
  getLocalTodayDateString,
  getStoredJson,
  getUpcoming1HourAppointments,
  InventoryItem,
  InventoryPurchase,
  Invoice,
  InvoiceStatus,
  INVOICE_CURRENCY_KEY,
  LabOrder,
  LabPayment,
  MemberPermissions,
  NavTab,
  normalizeCurrency,
  Patient,
  PatientPayment,
  Profile,
  resolveMemberPermissions,
  setStoredJson,
  SubscriptionStatus,
  ToothCondition,
  TreatmentPricing,
  WhatsAppAppType,
} from './types/clinic';
import {
  canUserConfirmAction,
  deleteInventoryPurchaseLocal,
  deleteLabPaymentLocal,
  getAckMetaMap,
  getAutoCompletedMap,
  getInventoryItemMetaMap,
  getManualAppointmentOverrideMap,
  getMemberPermissionsMap,
  getWhatsAppRemindedMap,
  loadAllClinicPayments,
  loadInventoryPurchases,
  loadLabPayments,
  resolveDoubleConfirmationEnabled,
  resolveRecordAckMeta,
  saveAckMetaEntry,
  saveAutoCompletedEntries,
  saveDoubleConfirmationEnabled,
  saveInventoryItemMeta,
  saveInventoryPurchaseLocal,
  saveLabPaymentLocal,
  saveManualAppointmentOverride,
  saveMemberPermissionsLocal,
  savePatientPaymentEntry,
  saveWhatsAppRemindedEntry,
  updateInventoryPurchaseAckLocal,
  updatePatientPaymentAck,
  WhatsAppReminderMeta,
} from './lib/clinicStore';
import {
  consumePendingRegistrationSubscription,
  hasSeenDailySubscriptionReminder,
  LIFETIME_OWNER_EMAIL,
  loadCachedClinicSubscription,
  markDailySubscriptionReminderSeen,
  resolveClinicSubscriptionInfo,
  saveCachedClinicSubscription,
} from './lib/subscription';
import {ClinicOnboardingView, LoginView} from './components/LoginView';
import {DashboardView} from './components/DashboardView';
import {PatientsView} from './components/PatientsView';
import {
  PatientProfileView,
  ProfileTabId,
} from './components/PatientProfileView';
import {DentalChartView} from './components/DentalChartView';
import {AppointmentsView} from './components/AppointmentsView';
import {InvoicesView} from './components/InvoicesView';
import {removeToothFromList} from './lib/labSync';
import {LabSyncPromptContext} from './components/LabSyncAlertModal';
import {LabOrdersView} from './components/LabOrdersView';
import {LabPaymentsView} from './components/LabPaymentsView';
import {InventorySubTab, InventoryView} from './components/InventoryView';
import {FinancialReportView} from './components/FinancialReportView';
import {AiAssistantView} from './components/AiAssistantView';
import {SettingsSectionId, SettingsView} from './components/SettingsView';
import {
  DailySubscriptionWarningModal,
  SubscriptionExpiredScreen,
} from './components/SubscriptionAlerts';
import {PWAInstallButton} from './components/PWAInstallButton';
import {OfflineIndicator} from './components/OfflineIndicator';
import {ErrorBanner} from './components/StateViews';

const NAV_ITEMS: {id: NavTab; label: string; icon: React.ReactNode}[] = [
  {
    id: 'dashboard',
    label: 'لوحة التحكم',
    icon: <LayoutDashboard className="w-5 h-5" />,
  },
  {id: 'patients', label: 'المرضى', icon: <Users className="w-5 h-5" />},
  {
    id: 'dental_chart',
    label: 'مخطط الأسنان',
    icon: <Stethoscope className="w-5 h-5" />,
  },
  {id: 'appointments', label: 'المواعيد', icon: <Calendar className="w-5 h-5" />},
  {id: 'invoices', label: 'الفواتير', icon: <Receipt className="w-5 h-5" />},
  {
    id: 'lab_orders',
    label: 'طلبات المعمل',
    icon: <FlaskConical className="w-5 h-5" />,
  },
  {
    id: 'lab_payments',
    label: 'دفعات المخابر',
    icon: <Coins className="w-5 h-5" />,
  },
  {id: 'inventory', label: 'المخزون', icon: <Package className="w-5 h-5" />},
  {
    id: 'financial_report',
    label: 'جرد الحسابات والمرابح',
    icon: <BarChart3 className="w-5 h-5" />,
  },
  {
    id: 'ai_assistant',
    label: 'المساعد الذكي',
    icon: <Bot className="w-5 h-5" />,
  },
  {
    id: 'settings',
    label: 'الإعدادات والأسعار',
    icon: <Settings className="w-5 h-5" />,
  },
];

const PAGE_TITLES: Record<NavTab, string> = {
  dashboard: 'لوحة التحكم',
  patients: 'إدارة المرضى',
  patient_profile: 'ملف المريض المالي والسريري',
  dental_chart: 'مخطط الأسنان التفاعلي (FDI)',
  appointments: 'جدول المواعيد',
  invoices: 'الفواتير والمدفوعات',
  lab_orders: 'طلبات معمل الأسنان',
  lab_payments: 'دفعات المخابر',
  inventory: 'مخزون ومستلزمات العيادة',
  financial_report: 'جرد الحسابات وصافي المرابح',
  ai_assistant: 'المساعد الذكي للعيادة',
  settings: 'إعدادات العيادة وقائمة الأسعار',
};

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [loading, setLoading] = useState(true);
  const [loadingChart, setLoadingChart] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [realtimeNotice, setRealtimeNotice] = useState<{
    id: string;
    title: string;
    body: string;
    tab: NavTab;
    patientId?: string;
  } | null>(null);

  const [clinic, setClinic] = useState<Clinic | null>(null);
  const [clinicSettings, setClinicSettings] = useState<ClinicSettings | null>(null);
  const [reminder1hEnabled, setReminder1hEnabled] = useState<boolean>(() =>
    getStoredJson<boolean>('mb_reminder_1h_enabled', true)
  );
  const [doubleConfirmationEnabled, setDoubleConfirmationEnabled] =
    useState<boolean>(false);
  const [currentProfile, setCurrentProfile] = useState<Profile | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [clinicInvites, setClinicInvites] = useState<ClinicInvite[]>([]);
  const [ackMetaMap, setAckMetaMap] = useState<
    Record<string, ActionConfirmationMeta>
  >({});
  const [memberPermissionsMap, setMemberPermissionsMap] = useState<
    Record<string, Partial<MemberPermissions>>
  >({});
  const [whatsappRemindedMap, setWhatsappRemindedMap] = useState<
    Record<string, WhatsAppReminderMeta>
  >({});
  const [manualOverrideMap, setManualOverrideMap] = useState<
    Record<string, boolean>
  >({});
  const [clinicPayments, setClinicPayments] = useState<PatientPayment[]>([]);
  const [onboardingBusy, setOnboardingBusy] = useState(false);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [labOrders, setLabOrders] = useState<LabOrder[]>([]);
  const [labPayments, setLabPayments] = useState<LabPayment[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [inventoryPurchases, setInventoryPurchases] = useState<
    InventoryPurchase[]
  >([]);
  const [pricingList, setPricingList] = useState<TreatmentPricing[]>([]);
  const [usdToSyp, setUsdToSyp] = useState<number | null>(null);
  const [loadingPricing, setLoadingPricing] = useState(false);
  const [chartEntries, setChartEntries] = useState<DentalChartEntry[]>([]);
  const [clinicChartEntries, setClinicChartEntries] = useState<
    DentalChartEntry[]
  >([]);

  const [selectedPatientId, setSelectedPatientId] = useState<string>('');
  const [profilePatientId, setProfilePatientId] = useState<string>('');
  const [profileActiveTab, setProfileActiveTab] =
    useState<ProfileTabId>('treatment_chart');
  const [settingsSection, setSettingsSection] =
    useState<SettingsSectionId | null>(null);
  const [inventorySubTab, setInventorySubTab] =
    useState<InventorySubTab>('stock');
  const [historyStack, setHistoryStack] = useState<
    {
      tab: NavTab;
      patientId?: string;
      profileTab?: ProfileTabId;
      settingsSection?: SettingsSectionId | null;
      inventorySubTab?: InventorySubTab;
      label: string;
    }[]
  >([]);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [notificationHistory, setNotificationHistory] = useState<
    {
      id: string;
      title: string;
      body: string;
      tab: NavTab;
      patientId?: string;
      createdAt: string;
    }[]
  >([]);

  const [openPatientModal, setOpenPatientModal] = useState(false);
  const [openAppointmentModal, setOpenAppointmentModal] = useState(false);
  const [dailySubWarningOpen, setDailySubWarningOpen] = useState(false);
  const realtimeSyncChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(
    null
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15000);
    return () => window.clearInterval(id);
  }, []);

  const patientsRef = useRef<Patient[]>([]);
  useEffect(() => {
    patientsRef.current = patients;
  }, [patients]);

  const recentLocalMutationsRef = useRef<Map<string, number>>(new Map());
  const markLocalMutation = useCallback((table: string, id?: string) => {
    if (!id) return;
    const now = Date.now();
    recentLocalMutationsRef.current.set(`${table}:${id}`, now);
    // Prune stale entries older than 10 seconds
    for (const [k, ts] of recentLocalMutationsRef.current.entries()) {
      if (now - ts > 10000) {
        recentLocalMutationsRef.current.delete(k);
      }
    }
  }, []);

  const isRecentLocalMutation = useCallback((table: string, id?: string) => {
    if (!id) return false;
    const key = `${table}:${id}`;
    const ts = recentLocalMutationsRef.current.get(key);
    if (!ts) return false;
    if (Date.now() - ts < 5000) {
      return true;
    }
    recentLocalMutationsRef.current.delete(key);
    return false;
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3000);
  }, []);

  const showRealtimeNotice = useCallback(
    (notice: {title: string; body: string; tab: NavTab; patientId?: string}) => {
      const noticeId = `${Date.now()}-${Math.random()}`;
      setRealtimeNotice({id: noticeId, ...notice});
      setNotificationHistory((prev) =>
        [
          {
            id: noticeId,
            ...notice,
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ].slice(0, 15)
      );
      setTimeout(() => {
        setRealtimeNotice((prev) => (prev?.id === noticeId ? null : prev));
      }, 6000);
    },
    []
  );

  // Handle Deep Links (?tab=...&patientId=...) on launch and from Service Worker notificationclick
  const applyDeepLinkUrl = useCallback((rawUrl: string) => {
    try {
      const parsed = new URL(rawUrl, window.location.origin);
      const tabParam = parsed.searchParams.get('tab');
      const patientParam = parsed.searchParams.get('patientId');
      const validTabs: NavTab[] = [
        'dashboard',
        'patients',
        'patient_profile',
        'dental_chart',
        'appointments',
        'invoices',
        'lab_orders',
        'lab_payments',
        'inventory',
        'financial_report',
        'ai_assistant',
        'settings',
      ];
      if (patientParam) {
        setProfilePatientId(patientParam);
        setSelectedPatientId(patientParam);
      }
      if (tabParam && validTabs.includes(tabParam as NavTab)) {
        setActiveTab(tabParam as NavTab);
      } else if (patientParam) {
        setActiveTab('patient_profile');
      }
    } catch {
      // Ignore malformed deep link
    }
  }, []);

  useEffect(() => {
    applyDeepLinkUrl(window.location.href);

    if (!('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === 'NAVIGATE_TO' && event.data.url) {
        applyDeepLinkUrl(event.data.url);
      }
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, [applyDeepLinkUrl]);

  // Auth Session Listener (Invite-only Supabase Auth)
  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({data}) => {
      if (!mounted) return;
      setSession(data.session ?? null);
      setAuthChecked(true);
    });

    const {
      data: {subscription},
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthChecked(true);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const loadAllData = useCallback(async () => {
    if (!session?.user) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      // Load logged-in user's profile first to resolve clinic_id
      const {data: myProfileData, error: profileErr} = await supabase
        .from('profiles')
        .select('*')
        .eq('id', session.user.id)
        .maybeSingle();

      if (profileErr) {
        throw new Error(profileErr.message);
      }

      const myProfile: Profile | null = myProfileData ?? null;
      setCurrentProfile(myProfile);

      const userClinicId = myProfile?.clinic_id ?? null;
      const ownerFlag = myProfile?.role === 'owner';

      if (!userClinicId) {
        setClinic(null);
        setClinicSettings(null);
        setProfiles([]);
        setClinicInvites([]);
        setAckMetaMap({});
        setMemberPermissionsMap({});
        setWhatsappRemindedMap({});
        setManualOverrideMap({});
        setClinicPayments([]);
        setPatients([]);
        setAppointments([]);
        setInvoices([]);
        setLabOrders([]);
        setLabPayments([]);
        setInventory([]);
        setInventoryPurchases([]);
        setPricingList([]);
        setUsdToSyp(null);
        setChartEntries([]);
        setClinicChartEntries([]);
        return;
      }

      const clinicQuery = supabase
        .from('clinics')
        .select('*')
        .eq('id', userClinicId)
        .maybeSingle();

      // Strict financial privacy: only owner reads treatment_pricing (contains lab_cost);
      // non-owner staff read public_treatment_pricing (only patient_price, never lab_cost).
      const pricingQuery = ownerFlag
        ? supabase
            .from('treatment_pricing')
            .select('*')
            .eq('clinic_id', userClinicId)
            .order('created_at', {ascending: false})
        : supabase
            .from('public_treatment_pricing')
            .select('id, clinic_id, name, category, patient_price, currency')
            .eq('clinic_id', userClinicId)
            .order('name', {ascending: true});

      const clinicSettingsQuery = supabase
        .from('clinic_settings')
        .select('*')
        .eq('clinic_id', userClinicId)
        .maybeSingle();

      const invitesQuery = ownerFlag
        ? supabase
            .from('clinic_invites')
            .select('*')
            .eq('clinic_id', userClinicId)
            .order('created_at', {ascending: false})
        : Promise.resolve({data: [] as ClinicInvite[], error: null});

      const [
        clinicRes,
        profilesRes,
        patientsRes,
        apptsRes,
        invoicesRes,
        labRes,
        inventoryRes,
        pricingRes,
        clinicSettingsRes,
        invitesRes,
        clinicChartsRes,
      ] = await Promise.all([
        clinicQuery,
        supabase
          .from('profiles')
          .select('*')
          .eq('clinic_id', userClinicId)
          .order('created_at', {ascending: true}),
        supabase
          .from('patients')
          .select('*')
          .eq('clinic_id', userClinicId)
          .order('created_at', {ascending: false}),
        supabase
          .from('appointments')
          .select('*')
          .eq('clinic_id', userClinicId)
          .order('appointment_time', {ascending: false}),
        supabase
          .from('invoices')
          .select('*')
          .eq('clinic_id', userClinicId)
          .order('created_at', {ascending: false}),
        supabase
          .from('lab_orders')
          .select('*')
          .eq('clinic_id', userClinicId)
          .order('created_at', {ascending: false}),
        supabase
          .from('inventory_items')
          .select('*')
          .eq('clinic_id', userClinicId)
          .order('item_name', {ascending: true}),
        pricingQuery,
        clinicSettingsQuery,
        invitesQuery,
        supabase
          .from('dental_charts')
          .select('*')
          .eq('clinic_id', userClinicId),
      ]);

      const firstErr =
        clinicRes.error ||
        patientsRes.error ||
        apptsRes.error ||
        invoicesRes.error ||
        labRes.error ||
        inventoryRes.error;

      if (firstErr) {
        throw new Error(firstErr.message);
      }

      setClinic(clinicRes.data ?? null);
      setProfiles(profilesRes.data || []);
      setClinicInvites(
        !invitesRes.error && invitesRes.data ? invitesRes.data : []
      );

      const loadedPatients = patientsRes.data || [];
      setPatients(loadedPatients);
      const autoCompletedMap = getAutoCompletedMap(userClinicId);
      const loadedWhatsAppMap = getWhatsAppRemindedMap(userClinicId);
      const loadedManualOverrides = getManualAppointmentOverrideMap(userClinicId);
      const loadedAppts = (apptsRes.data || []).map((appt) => {
        const localWa = loadedWhatsAppMap[appt.id];
        const isWaReminded =
          localWa !== undefined
            ? localWa.reminded
            : Boolean(
                appt.whatsapp_reminded || appt.reminded || appt.reminder_sent
              );
        return {
          ...appt,
          auto_completed:
            autoCompletedMap[appt.id] && appt.status === 'completed'
              ? true
              : appt.auto_completed,
          whatsapp_reminded: isWaReminded,
          reminded: isWaReminded,
          reminder_sent: isWaReminded,
          whatsapp_reminded_at:
            localWa?.reminded_at ?? appt.whatsapp_reminded_at ?? null,
        };
      });
      setAppointments(loadedAppts);
      setWhatsappRemindedMap(loadedWhatsAppMap);
      setManualOverrideMap(loadedManualOverrides);
      setInvoices(invoicesRes.data || []);
      setLabOrders(labRes.data || []);
      if (!clinicChartsRes.error && clinicChartsRes.data) {
        setClinicChartEntries(clinicChartsRes.data as DentalChartEntry[]);
      }
      const loadedLabPayments = await loadLabPayments(userClinicId);
      setLabPayments(loadedLabPayments);
      const itemMetaMap = getInventoryItemMetaMap(userClinicId);
      const loadedInventory = (inventoryRes.data || []).map((item) => {
        const meta = itemMetaMap[item.id];
        return {
          ...item,
          currency: item.currency ?? meta?.currency ?? 'ل.س',
          last_unit_price: item.last_unit_price ?? meta?.last_unit_price ?? null,
        };
      });
      setInventory(loadedInventory);
      const loadedPurchases = await loadInventoryPurchases(userClinicId);
      setInventoryPurchases(loadedPurchases);
      setAckMetaMap(getAckMetaMap(userClinicId));
      setMemberPermissionsMap(getMemberPermissionsMap(userClinicId));
      setClinicPayments(
        loadAllClinicPayments(
          userClinicId,
          loadedPatients.map((p) => p.id)
        )
      );
      if (!pricingRes.error) {
        setPricingList(pricingRes.data || []);
      }

      const cachedSettings = getStoredJson<Partial<ClinicSettings>>(
        `mb_clinic_settings_${userClinicId}`,
        {}
      );
      const cachedSubscription = loadCachedClinicSubscription(userClinicId);
      const pendingSubscription = consumePendingRegistrationSubscription();
      const dbSettings =
        !clinicSettingsRes.error && clinicSettingsRes.data
          ? (clinicSettingsRes.data as Partial<ClinicSettings>)
          : null;

      const resolvedAppType: WhatsAppAppType =
        dbSettings?.whatsapp_app_type === 'business' ||
        dbSettings?.whatsapp_app_type === 'standard' ||
        dbSettings?.whatsapp_app_type === 'auto'
          ? dbSettings.whatsapp_app_type
          : cachedSettings.whatsapp_app_type === 'business' ||
            cachedSettings.whatsapp_app_type === 'standard' ||
            cachedSettings.whatsapp_app_type === 'auto'
          ? cachedSettings.whatsapp_app_type
          : 'auto';

      const sessionEmailLower = (session.user.email || '').trim().toLowerCase();
      const isLifetimeOwnerAccount =
        ownerFlag && sessionEmailLower === LIFETIME_OWNER_EMAIL;

      const resolvedIsLifetime = isLifetimeOwnerAccount
        ? true
        : dbSettings?.is_lifetime ??
          pendingSubscription?.is_lifetime ??
          cachedSettings.is_lifetime ??
          cachedSubscription?.is_lifetime ??
          undefined;

      const resolvedSubStatus: SubscriptionStatus | undefined =
        isLifetimeOwnerAccount
          ? 'lifetime'
          : dbSettings?.subscription_status ??
            pendingSubscription?.subscription_status ??
            cachedSettings.subscription_status ??
            cachedSubscription?.subscription_status ??
            undefined;

      const resolvedSubPlanLabel = isLifetimeOwnerAccount
        ? 'اشتراك مدى الحياة (المالك)'
        : dbSettings?.subscription_plan_label ??
          pendingSubscription?.subscription_plan_label ??
          cachedSettings.subscription_plan_label ??
          cachedSubscription?.subscription_plan_label ??
          null;

      const resolvedSubCodeUsed =
        dbSettings?.subscription_code_used ??
        pendingSubscription?.subscription_code_used ??
        cachedSettings.subscription_code_used ??
        cachedSubscription?.subscription_code_used ??
        null;

      const resolvedSubStartedAt =
        dbSettings?.subscription_started_at ??
        pendingSubscription?.subscription_started_at ??
        cachedSettings.subscription_started_at ??
        cachedSubscription?.subscription_started_at ??
        clinicRes.data?.created_at ??
        null;

      const resolvedSubExpiresAt = isLifetimeOwnerAccount
        ? null
        : dbSettings?.subscription_expires_at ??
          pendingSubscription?.subscription_expires_at ??
          cachedSettings.subscription_expires_at ??
          cachedSubscription?.subscription_expires_at ??
          null;

      const resolvedDoubleConfirmation = resolveDoubleConfirmationEnabled({
        clinicId: userClinicId,
        dbValue: dbSettings?.double_confirmation_enabled,
        cachedValue: cachedSettings.double_confirmation_enabled,
      });
      saveDoubleConfirmationEnabled(userClinicId, resolvedDoubleConfirmation);
      setDoubleConfirmationEnabled(resolvedDoubleConfirmation);

      const mergedSettings: ClinicSettings = {
        clinic_id: userClinicId,
        clinic_display_name:
          dbSettings?.clinic_display_name ??
          cachedSettings.clinic_display_name ??
          clinicRes.data?.name ??
          null,
        clinic_address:
          dbSettings?.clinic_address ??
          cachedSettings.clinic_address ??
          clinicRes.data?.address ??
          null,
        clinic_logo_url:
          dbSettings?.clinic_logo_url ??
          cachedSettings.clinic_logo_url ??
          null,
        whatsapp_number:
          dbSettings?.whatsapp_number ?? cachedSettings.whatsapp_number ?? null,
        whatsapp_app_type: resolvedAppType,
        whatsapp_reminder_template:
          dbSettings?.whatsapp_reminder_template ??
          cachedSettings.whatsapp_reminder_template ??
          DEFAULT_WHATSAPP_REMINDER_TEMPLATE,
        is_lifetime: resolvedIsLifetime,
        subscription_status: resolvedSubStatus,
        subscription_plan_label: resolvedSubPlanLabel,
        subscription_code_used: resolvedSubCodeUsed,
        subscription_started_at: resolvedSubStartedAt,
        subscription_expires_at: resolvedSubExpiresAt,
        double_confirmation_enabled: resolvedDoubleConfirmation,
        updated_at: dbSettings?.updated_at ?? cachedSettings.updated_at,
      };
      setClinicSettings(mergedSettings);
      setStoredJson(`mb_clinic_settings_${userClinicId}`, mergedSettings);

      if (
        resolvedIsLifetime !== undefined ||
        resolvedSubStatus !== undefined ||
        resolvedSubExpiresAt !== null
      ) {
        saveCachedClinicSubscription(userClinicId, {
          is_lifetime: Boolean(resolvedIsLifetime),
          subscription_status:
            resolvedSubStatus || (resolvedIsLifetime ? 'lifetime' : 'active'),
          subscription_plan_label:
            resolvedSubPlanLabel ||
            (resolvedIsLifetime ? 'اشتراك مدى الحياة' : 'اشتراك مفعل'),
          subscription_code_used: resolvedSubCodeUsed,
          subscription_started_at:
            resolvedSubStartedAt || new Date().toISOString(),
          subscription_expires_at: resolvedSubExpiresAt,
        });
      }

      // Persist pending registration subscription or lifetime owner status to DB safely
      if (
        ownerFlag &&
        (pendingSubscription ||
          (isLifetimeOwnerAccount && dbSettings?.is_lifetime !== true))
      ) {
        const subPatch: Record<string, unknown> = {
          clinic_id: userClinicId,
          is_lifetime: Boolean(resolvedIsLifetime),
          subscription_status:
            resolvedSubStatus || (resolvedIsLifetime ? 'lifetime' : 'active'),
          subscription_plan_label:
            resolvedSubPlanLabel || 'اشتراك مدى الحياة (المالك)',
          subscription_code_used: resolvedSubCodeUsed,
          subscription_started_at:
            resolvedSubStartedAt || new Date().toISOString(),
          subscription_expires_at: resolvedSubExpiresAt,
          updated_at: new Date().toISOString(),
        };
        void supabase
          .from('clinic_settings')
          .upsert(subPatch, {onConflict: 'clinic_id'});
      }

      if (dbSettings?.usd_to_syp) {
        setUsdToSyp(Number(dbSettings.usd_to_syp));
      } else {
        setUsdToSyp(null);
      }

      setSelectedPatientId((prev) => {
        if (prev && loadedPatients.some((p) => p.id === prev)) return prev;
        return loadedPatients[0]?.id || '';
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `تعذر الاتصال بقاعدة البيانات: ${err.message}`
          : 'حدث خطأ أثناء تحميل بيانات العيادة.'
      );
    } finally {
      setLoading(false);
      setLoadingPricing(false);
    }
  }, [session]);

  useEffect(() => {
    if (authChecked && session && !onboardingBusy) {
      loadAllData();
    } else if (authChecked && !session) {
      setCurrentProfile(null);
      setClinic(null);
      setClinicSettings(null);
      setDoubleConfirmationEnabled(false);
      setProfiles([]);
      setClinicInvites([]);
      setAckMetaMap({});
      setMemberPermissionsMap({});
      setWhatsappRemindedMap({});
      setManualOverrideMap({});
      setClinicPayments([]);
      setOnboardingBusy(false);
      setPatients([]);
      setAppointments([]);
      setInvoices([]);
      setLabOrders([]);
      setLabPayments([]);
      setInventory([]);
      setInventoryPurchases([]);
      setPricingList([]);
      setUsdToSyp(null);
      setChartEntries([]);
      setClinicChartEntries([]);
      setSelectedPatientId('');
      setProfilePatientId('');
      setSettingsSection(null);
      setInventorySubTab('stock');
      setHistoryStack([]);
      setLoading(false);
    }
  }, [authChecked, session, onboardingBusy, loadAllData]);

  const effectiveProfiles = useMemo(
    () =>
      profiles.map((p) => ({
        ...p,
        permissions: memberPermissionsMap[p.id]
          ? {...(p.permissions || {}), ...memberPermissionsMap[p.id]}
          : p.permissions,
      })),
    [profiles, memberPermissionsMap]
  );

  const profileMap = useMemo(
    () => new Map(effectiveProfiles.map((p) => [p.id, p])),
    [effectiveProfiles]
  );

  const currentMemberPermissions = useMemo(
    () =>
      resolveMemberPermissions(
        currentProfile,
        currentProfile ? memberPermissionsMap[currentProfile.id] : undefined
      ),
    [currentProfile, memberPermissionsMap]
  );

  const isTabAllowed = useCallback(
    (tab: NavTab): boolean => {
      const ownerFlag = currentProfile?.role === 'owner';
      switch (tab) {
        case 'dashboard':
        case 'settings':
          return true;
        case 'patients':
        case 'patient_profile':
        case 'dental_chart':
          return ownerFlag || currentMemberPermissions.can_view_patients;
        case 'appointments':
          return ownerFlag || currentMemberPermissions.can_manage_appointments;
        case 'invoices':
          return ownerFlag || currentMemberPermissions.can_manage_payments;
        case 'lab_orders':
          return ownerFlag || currentMemberPermissions.can_view_lab;
        case 'lab_payments':
          return ownerFlag || currentMemberPermissions.can_view_lab_payments;
        case 'inventory':
          return ownerFlag || currentMemberPermissions.can_view_inventory;
        case 'financial_report':
          return ownerFlag;
        case 'ai_assistant':
          return ownerFlag || currentMemberPermissions.can_use_ai;
        default:
          return true;
      }
    },
    [currentProfile?.role, currentMemberPermissions]
  );

  useEffect(() => {
    if (currentProfile && !isTabAllowed(activeTab)) {
      setActiveTab('dashboard');
    }
  }, [currentProfile, activeTab, isTabAllowed]);

  const broadcastClinicSync = useCallback((event: string, payload: unknown) => {
    try {
      realtimeSyncChannelRef.current?.send({
        type: 'broadcast',
        event,
        payload,
      });
    } catch {
      // Ignore broadcast errors when offline
    }
  }, []);

  // Supabase Realtime (postgres_changes) for appointments, invoices, lab_orders, and patients
  useEffect(() => {
    if (!authChecked || !session?.user) return;
    const clinicId = currentProfile?.clinic_id ?? clinic?.id ?? null;
    const filter = clinicId ? `clinic_id=eq.${clinicId}` : undefined;

    const getPatientName = (patientId?: string | null) => {
      if (!patientId) return '';
      return patientsRef.current.find((p) => p.id === patientId)?.full_name || '';
    };

    const channel = supabase
      .channel(`mb-clinic-realtime-${clinicId || session.user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'patients',
          ...(filter ? {filter} : {}),
        },
        (payload) => {
          if (payload.eventType === 'INSERT' && payload.new) {
            const next = payload.new as Patient;
            setPatients((prev) =>
              prev.some((p) => p.id === next.id)
                ? prev.map((p) => (p.id === next.id ? next : p))
                : [next, ...prev]
            );
            if (!isRecentLocalMutation('patients', next.id)) {
              showRealtimeNotice({
                title: 'تمت إضافة مريض جديد',
                body: next.full_name || 'ملف مريض جديد في العيادة',
                tab: 'patient_profile',
                patientId: next.id,
              });
            }
          } else if (payload.eventType === 'UPDATE' && payload.new) {
            const next = payload.new as Patient;
            setPatients((prev) => prev.map((p) => (p.id === next.id ? next : p)));
            if (!isRecentLocalMutation('patients', next.id)) {
              showRealtimeNotice({
                title: 'تحديث بيانات مريض',
                body: next.full_name || 'تم تعديل ملف مريض',
                tab: 'patient_profile',
                patientId: next.id,
              });
            }
          } else if (payload.eventType === 'DELETE' && payload.old) {
            const oldId = (payload.old as {id?: string}).id;
            if (oldId) {
              setPatients((prev) => prev.filter((p) => p.id !== oldId));
            }
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'appointments',
          ...(filter ? {filter} : {}),
        },
        (payload) => {
          if (payload.eventType === 'INSERT' && payload.new) {
            const raw = payload.new as Appointment;
            const localWa = getWhatsAppRemindedMap(clinicId)[raw.id];
            const isWaReminded =
              localWa !== undefined
                ? localWa.reminded
                : Boolean(
                    raw.whatsapp_reminded || raw.reminded || raw.reminder_sent
                  );
            const next: Appointment = {
              ...raw,
              whatsapp_reminded: isWaReminded,
              reminded: isWaReminded,
              reminder_sent: isWaReminded,
              whatsapp_reminded_at:
                localWa?.reminded_at ?? raw.whatsapp_reminded_at ?? null,
            };
            setAppointments((prev) =>
              prev.some((a) => a.id === next.id)
                ? prev.map((a) => (a.id === next.id ? next : a))
                : [next, ...prev]
            );
            if (!isRecentLocalMutation('appointments', next.id)) {
              const pName = getPatientName(next.patient_id);
              showRealtimeNotice({
                title: 'موعد جديد',
                body: pName
                  ? `تم حجز موعد للمريض ${pName}`
                  : 'تم تسجيل موعد جديد في الجدول',
                tab: 'appointments',
              });
            }
          } else if (payload.eventType === 'UPDATE' && payload.new) {
            const raw = payload.new as Appointment;
            const localWa = getWhatsAppRemindedMap(clinicId)[raw.id];
            const isAuto =
              getAutoCompletedMap(clinicId)[raw.id] &&
              raw.status === 'completed';
            const isWaReminded =
              localWa !== undefined
                ? localWa.reminded
                : Boolean(
                    raw.whatsapp_reminded || raw.reminded || raw.reminder_sent
                  );
            const next: Appointment = {
              ...raw,
              auto_completed: isAuto ? true : raw.auto_completed,
              whatsapp_reminded: isWaReminded,
              reminded: isWaReminded,
              reminder_sent: isWaReminded,
              whatsapp_reminded_at:
                localWa?.reminded_at ?? raw.whatsapp_reminded_at ?? null,
            };
            setAppointments((prev) =>
              prev.map((a) => (a.id === next.id ? next : a))
            );
            if (!isRecentLocalMutation('appointments', next.id)) {
              const pName = getPatientName(next.patient_id);
              showRealtimeNotice({
                title: 'تحديث موعد',
                body: pName
                  ? `تم تحديث موعد المريض ${pName}`
                  : 'تم تعديل حالة أو وقت أحد المواعيد',
                tab: 'appointments',
              });
            }
          } else if (payload.eventType === 'DELETE' && payload.old) {
            const oldId = (payload.old as {id?: string}).id;
            if (oldId) {
              setAppointments((prev) => prev.filter((a) => a.id !== oldId));
            }
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'invoices',
          ...(filter ? {filter} : {}),
        },
        (payload) => {
          if (payload.eventType === 'INSERT' && payload.new) {
            const next = payload.new as Invoice;
            setInvoices((prev) =>
              prev.some((i) => i.id === next.id)
                ? prev.map((i) => (i.id === next.id ? next : i))
                : [next, ...prev]
            );
            if (!isRecentLocalMutation('invoices', next.id)) {
              const pName = getPatientName(next.patient_id);
              showRealtimeNotice({
                title: 'فاتورة جديدة',
                body: pName
                  ? `تمت إضافة فاتورة للمريض ${pName}`
                  : 'تم تسجيل فاتورة أو دفعة جديدة',
                tab: 'invoices',
              });
            }
          } else if (payload.eventType === 'UPDATE' && payload.new) {
            const next = payload.new as Invoice;
            setInvoices((prev) => prev.map((i) => (i.id === next.id ? next : i)));
            if (!isRecentLocalMutation('invoices', next.id)) {
              const pName = getPatientName(next.patient_id);
              showRealtimeNotice({
                title: 'تحديث فاتورة',
                body: pName
                  ? `تم تحديث دفعة/فاتورة المريض ${pName}`
                  : 'تم تحديث بيانات إحدى الفواتير',
                tab: 'invoices',
              });
            }
          } else if (payload.eventType === 'DELETE' && payload.old) {
            const oldId = (payload.old as {id?: string}).id;
            if (oldId) {
              setInvoices((prev) => prev.filter((i) => i.id !== oldId));
            }
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'lab_orders',
          ...(filter ? {filter} : {}),
        },
        (payload) => {
          if (payload.eventType === 'INSERT' && payload.new) {
            const next = payload.new as LabOrder;
            setLabOrders((prev) =>
              prev.some((o) => o.id === next.id)
                ? prev.map((o) => (o.id === next.id ? next : o))
                : [next, ...prev]
            );
            if (!isRecentLocalMutation('lab_orders', next.id)) {
              const pName = getPatientName(next.patient_id);
              showRealtimeNotice({
                title: 'طلب معمل جديد',
                body: pName
                  ? `${next.work_type || 'عمل مخبري'} — ${pName}`
                  : next.work_type || 'تم تسجيل طلب مخبر جديد',
                tab: 'lab_orders',
              });
            }
          } else if (payload.eventType === 'UPDATE' && payload.new) {
            const next = payload.new as LabOrder;
            setLabOrders((prev) =>
              prev.map((o) => (o.id === next.id ? next : o))
            );
            if (!isRecentLocalMutation('lab_orders', next.id)) {
              const pName = getPatientName(next.patient_id);
              showRealtimeNotice({
                title: 'تحديث طلب معمل',
                body: pName
                  ? `${next.work_type || 'عمل مخبري'} (${pName})`
                  : next.work_type || 'تم تحديث حالة طلب مخبر',
                tab: 'lab_orders',
              });
            }
          } else if (payload.eventType === 'DELETE' && payload.old) {
            const oldId = (payload.old as {id?: string}).id;
            if (oldId) {
              setLabOrders((prev) => prev.filter((o) => o.id !== oldId));
            }
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'profiles',
          ...(filter ? {filter} : {}),
        },
        (payload) => {
          if (payload.eventType === 'UPDATE' && payload.new) {
            const next = payload.new as Profile;
            setProfiles((prev) => prev.map((p) => (p.id === next.id ? next : p)));
            if (next.id === session.user.id) {
              setCurrentProfile(next);
            }
          } else if (payload.eventType === 'INSERT' && payload.new) {
            const next = payload.new as Profile;
            setProfiles((prev) =>
              prev.some((p) => p.id === next.id) ? prev : [...prev, next]
            );
          }
        }
      )
      .on('broadcast', {event: 'ack_update'}, (msg) => {
        const data = msg.payload as {
          key: string;
          meta: ActionConfirmationMeta;
          senderId?: string;
        };
        if (!data?.key || !data?.meta) return;
        const targetClinicId = currentProfile?.clinic_id ?? clinic?.id;
        setAckMetaMap(saveAckMetaEntry(targetClinicId, data.key, data.meta));
        if (data.senderId && data.senderId !== session.user.id) {
          if (data.meta.ack_status === 'confirmed') {
            showRealtimeNotice({
              title: 'تم تأكيد الإجراء',
              body: `أكد ${data.meta.acknowledged_by_name || 'الطرف الآخر'} استلام التنبيه.`,
              tab: 'dashboard',
            });
          } else {
            showRealtimeNotice({
              title: 'إجراء جديد بانتظار التأكيد',
              body: `سجّل ${data.meta.created_by_name || 'أحد أعضاء الفريق'} إجراءً جديداً.`,
              tab: 'dashboard',
            });
          }
        }
      })
      .on('broadcast', {event: 'payment_upsert'}, (msg) => {
        const data = msg.payload as {
          payment: PatientPayment;
          senderId?: string;
        };
        if (!data?.payment) return;
        const targetClinicId = currentProfile?.clinic_id ?? clinic?.id;
        savePatientPaymentEntry(targetClinicId, data.payment);
        setClinicPayments((prev) => [
          data.payment,
          ...prev.filter((p) => p.id !== data.payment.id),
        ]);
        if (data.senderId && data.senderId !== session.user.id) {
          const pName = getPatientName(data.payment.patient_id);
          showRealtimeNotice({
            title:
              data.payment.ack_status === 'confirmed'
                ? 'تم تأكيد دفعة مالية'
                : 'دفعة مالية جديدة بانتظار التأكيد',
            body: `${pName ? `${pName} · ` : ''}${formatCurrency(
              data.payment.amount,
              data.payment.currency
            )}`,
            tab: 'patient_profile',
            patientId: data.payment.patient_id,
          });
        }
      })
      .on('broadcast', {event: 'inventory_purchase_upsert'}, (msg) => {
        const data = msg.payload as {
          purchase: InventoryPurchase;
          senderId?: string;
        };
        if (!data?.purchase) return;
        const targetClinicId = currentProfile?.clinic_id ?? clinic?.id;
        saveInventoryPurchaseLocal(targetClinicId, data.purchase);
        setInventoryPurchases((prev) => [
          data.purchase,
          ...prev.filter((p) => p.id !== data.purchase.id),
        ]);
        if (data.senderId && data.senderId !== session.user.id) {
          showRealtimeNotice({
            title:
              data.purchase.ack_status === 'confirmed'
                ? 'تم تأكيد فاتورة مشتريات'
                : 'تسجيل شراء مادة بانتظار التأكيد',
            body: `${data.purchase.item_name || 'مادة مستودع'} (+${
              data.purchase.quantity_added
            })`,
            tab: 'inventory',
          });
        }
      })
      .on('broadcast', {event: 'lab_payment_upsert'}, (msg) => {
        const data = msg.payload as {
          payment: LabPayment;
          senderId?: string;
        };
        if (!data?.payment) return;
        const targetClinicId = currentProfile?.clinic_id ?? clinic?.id;
        setLabPayments(saveLabPaymentLocal(targetClinicId, data.payment));
        if (data.senderId && data.senderId !== session.user.id) {
          showRealtimeNotice({
            title: 'تحديث دفعة مخبر',
            body: `${data.payment.patient_name} · ${data.payment.work_type}`,
            tab: 'lab_payments',
          });
        }
      })
      .on('broadcast', {event: 'lab_payment_delete'}, (msg) => {
        const data = msg.payload as {paymentId: string};
        if (!data?.paymentId) return;
        const targetClinicId = currentProfile?.clinic_id ?? clinic?.id;
        setLabPayments(deleteLabPaymentLocal(targetClinicId, data.paymentId));
      })
      .on('broadcast', {event: 'permissions_update'}, (msg) => {
        const data = msg.payload as {
          memberId: string;
          permissions: MemberPermissions;
        };
        if (!data?.memberId || !data?.permissions) return;
        const targetClinicId = currentProfile?.clinic_id ?? clinic?.id;
        setMemberPermissionsMap(
          saveMemberPermissionsLocal(targetClinicId, data.memberId, data.permissions)
        );
        setProfiles((prev) =>
          prev.map((p) =>
            p.id === data.memberId ? {...p, permissions: data.permissions} : p
          )
        );
      })
      .on('broadcast', {event: 'whatsapp_reminder_update'}, (msg) => {
        const data = msg.payload as {
          appointmentId: string;
          reminded: boolean;
          remindedAt?: string | null;
        };
        if (!data?.appointmentId || typeof data.reminded !== 'boolean') return;
        const targetClinicId = currentProfile?.clinic_id ?? clinic?.id;
        setWhatsappRemindedMap(
          saveWhatsAppRemindedEntry(
            targetClinicId,
            data.appointmentId,
            data.reminded,
            data.remindedAt
          )
        );
        setAppointments((prev) =>
          prev.map((a) =>
            a.id === data.appointmentId
              ? {
                  ...a,
                  whatsapp_reminded: data.reminded,
                  reminded: data.reminded,
                  reminder_sent: data.reminded,
                  whatsapp_reminded_at: data.reminded
                    ? data.remindedAt ?? new Date().toISOString()
                    : null,
                }
              : a
          )
        );
      })
      .on('broadcast', {event: 'double_confirmation_update'}, (msg) => {
        const data = msg.payload as {
          enabled: boolean;
          senderId?: string;
        };
        if (typeof data?.enabled !== 'boolean') return;
        const targetClinicId = currentProfile?.clinic_id ?? clinic?.id;
        saveDoubleConfirmationEnabled(targetClinicId, data.enabled);
        setDoubleConfirmationEnabled(data.enabled);
        setClinicSettings((prev) =>
          prev
            ? {...prev, double_confirmation_enabled: data.enabled}
            : prev
        );
      })
      .subscribe();

    realtimeSyncChannelRef.current = channel;

    return () => {
      realtimeSyncChannelRef.current = null;
      supabase.removeChannel(channel);
    };
  }, [
    authChecked,
    session?.user,
    currentProfile?.clinic_id,
    clinic?.id,
    isRecentLocalMutation,
    showRealtimeNotice,
  ]);

  const loadPatientChart = useCallback(
    async (patientId: string) => {
      if (!session || !patientId) {
        setChartEntries([]);
        return;
      }
      setLoadingChart(true);
      const {data, error} = await supabase
        .from('dental_charts')
        .select('*')
        .eq('patient_id', patientId);
      if (error) {
        setErrorMsg(error.message);
      } else {
        setChartEntries(data || []);
      }
      setLoadingChart(false);
    },
    [session]
  );

  const activeChartPatientId =
    activeTab === 'patient_profile' && profilePatientId
      ? profilePatientId
      : selectedPatientId;

  useEffect(() => {
    loadPatientChart(activeChartPatientId);
  }, [activeChartPatientId, loadPatientChart]);

  // Resolve clinic_id strictly from logged-in user's profile (profiles.id = user.id)
  const ensureClinicId = useCallback(async (): Promise<string> => {
    const userId = session?.user?.id;
    if (!userId) {
      throw new Error('يرجى تسجيل الدخول أولاً.');
    }

    const {data: prof, error: profErr} = await supabase
      .from('profiles')
      .select('clinic_id')
      .eq('id', userId)
      .maybeSingle();

    if (profErr) {
      throw new Error(`تعذر التحقق من ملف المستخدم: ${profErr.message}`);
    }

    if (!prof || !prof.clinic_id) {
      throw new Error(
        'حسابك الشخصي غير مرتبط بأي عيادة بعد (clinic_id غير محدد). يرجى ربط حسابك بعيادة في جدول profiles قبل إضافة السجلات.'
      );
    }

    return prof.clinic_id;
  }, [session]);

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setMoreSheetOpen(false);
    setSettingsSection(null);
    setInventorySubTab('stock');
    setHistoryStack([]);
    setActiveTab('dashboard');
  };

  const upsertClinicSettingsSafe = useCallback(
    async (clinicId: string, patch: Partial<ClinicSettings>) => {
      const nextLocal: ClinicSettings = {
        clinic_id: clinicId,
        clinic_display_name:
          patch.clinic_display_name !== undefined
            ? patch.clinic_display_name
            : clinicSettings?.clinic_display_name ?? clinic?.name ?? null,
        clinic_address:
          patch.clinic_address !== undefined
            ? patch.clinic_address
            : clinicSettings?.clinic_address ?? clinic?.address ?? null,
        clinic_logo_url:
          patch.clinic_logo_url !== undefined
            ? patch.clinic_logo_url
            : clinicSettings?.clinic_logo_url ?? null,
        whatsapp_number:
          patch.whatsapp_number !== undefined
            ? patch.whatsapp_number
            : clinicSettings?.whatsapp_number ?? null,
        whatsapp_app_type:
          patch.whatsapp_app_type !== undefined
            ? patch.whatsapp_app_type
            : clinicSettings?.whatsapp_app_type ?? 'auto',
        whatsapp_reminder_template:
          patch.whatsapp_reminder_template !== undefined
            ? patch.whatsapp_reminder_template
            : clinicSettings?.whatsapp_reminder_template ??
              DEFAULT_WHATSAPP_REMINDER_TEMPLATE,
        is_lifetime:
          patch.is_lifetime !== undefined
            ? patch.is_lifetime
            : clinicSettings?.is_lifetime,
        subscription_status:
          patch.subscription_status !== undefined
            ? patch.subscription_status
            : clinicSettings?.subscription_status,
        subscription_plan_label:
          patch.subscription_plan_label !== undefined
            ? patch.subscription_plan_label
            : clinicSettings?.subscription_plan_label,
        subscription_code_used:
          patch.subscription_code_used !== undefined
            ? patch.subscription_code_used
            : clinicSettings?.subscription_code_used,
        subscription_started_at:
          patch.subscription_started_at !== undefined
            ? patch.subscription_started_at
            : clinicSettings?.subscription_started_at,
        subscription_expires_at:
          patch.subscription_expires_at !== undefined
            ? patch.subscription_expires_at
            : clinicSettings?.subscription_expires_at,
        double_confirmation_enabled:
          patch.double_confirmation_enabled !== undefined
            ? patch.double_confirmation_enabled
            : clinicSettings?.double_confirmation_enabled ?? false,
        updated_at: new Date().toISOString(),
      };

      const candidatePayload: Record<string, unknown> = {
        clinic_id: clinicId,
        ...patch,
        updated_at: nextLocal.updated_at,
      };

      const optionalCols = [
        'clinic_display_name',
        'clinic_address',
        'clinic_logo_url',
        'whatsapp_number',
        'whatsapp_app_type',
        'whatsapp_reminder_template',
        'is_lifetime',
        'subscription_status',
        'subscription_plan_label',
        'subscription_code_used',
        'subscription_started_at',
        'subscription_expires_at',
        'double_confirmation_enabled',
      ];

      let lastErr: {code?: string; message?: string} | null = null;
      for (let attempt = 0; attempt <= optionalCols.length; attempt += 1) {
        const remainingKeys = Object.keys(candidatePayload).filter(
          (k) => k !== 'clinic_id' && k !== 'updated_at'
        );
        if (remainingKeys.length === 0) break;

        const {data, error} = await supabase
          .from('clinic_settings')
          .upsert(candidatePayload, {onConflict: 'clinic_id'})
          .select('*')
          .maybeSingle();

        if (!error) {
          lastErr = null;
          if (data) {
            const dbData = data as Partial<ClinicSettings>;
            if (dbData.clinic_display_name !== undefined) {
              nextLocal.clinic_display_name = dbData.clinic_display_name;
            }
            if (dbData.clinic_address !== undefined) {
              nextLocal.clinic_address = dbData.clinic_address;
            }
            if (dbData.clinic_logo_url !== undefined) {
              nextLocal.clinic_logo_url = dbData.clinic_logo_url;
            }
            if (dbData.whatsapp_number !== undefined) {
              nextLocal.whatsapp_number = dbData.whatsapp_number;
            }
            if (dbData.whatsapp_app_type !== undefined) {
              nextLocal.whatsapp_app_type = dbData.whatsapp_app_type;
            }
            if (dbData.whatsapp_reminder_template !== undefined) {
              nextLocal.whatsapp_reminder_template = dbData.whatsapp_reminder_template;
            }
            if (typeof dbData.double_confirmation_enabled === 'boolean') {
              nextLocal.double_confirmation_enabled =
                dbData.double_confirmation_enabled;
            }
          }
          break;
        }

        lastErr = error;
        const msg = (error.message || '').toLowerCase();
        const isMissingCol =
          error.code === '42703' ||
          error.code === 'PGRST204' ||
          msg.includes('column') ||
          msg.includes('schema cache');

        if (!isMissingCol) {
          throw new Error(error.message);
        }

        const missingCol = optionalCols.find(
          (col) => col in candidatePayload && msg.includes(col)
        );
        if (missingCol) {
          delete candidatePayload[missingCol];
        } else {
          const fallbackDrop = optionalCols.find((col) => col in candidatePayload);
          if (!fallbackDrop) break;
          delete candidatePayload[fallbackDrop];
        }
      }

      if (lastErr && !optionalCols.some((c) => c in patch)) {
        throw new Error(lastErr.message || 'تعذر حفظ إعدادات العيادة.');
      }

      setClinicSettings(nextLocal);
      setStoredJson(`mb_clinic_settings_${clinicId}`, nextLocal);
      return nextLocal;
    },
    [clinicSettings, clinic?.name, clinic?.address]
  );

  // --- CRUD Handlers ---
  const handleSaveClinic = async (payload: {
    clinic_display_name: string;
    phone: string | null;
    address: string | null;
    clinic_logo_url: string | null;
  }) => {
    if (currentProfile?.role !== 'owner') {
      throw new Error('تعديل بيانات العيادة مقتصر على مالك العيادة فقط (Owner).');
    }
    const trimmedName = payload.clinic_display_name.trim();
    const clinicRecordPayload = {
      name: trimmedName,
      phone: payload.phone,
      address: payload.address,
    };

    let savedClinicId = clinic?.id;
    if (clinic) {
      const {data, error} = await supabase
        .from('clinics')
        .update(clinicRecordPayload)
        .eq('id', clinic.id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      setClinic(data);
      savedClinicId = data.id;
    } else {
      const {data, error} = await supabase
        .from('clinics')
        .insert([clinicRecordPayload])
        .select()
        .single();
      if (error) throw new Error(error.message);
      setClinic(data);
      savedClinicId = data.id;
    }

    if (savedClinicId) {
      await upsertClinicSettingsSafe(savedClinicId, {
        clinic_display_name: trimmedName,
        clinic_address: payload.address,
        clinic_logo_url: payload.clinic_logo_url,
      });
    }
    showToast('تم حفظ بيانات العيادة');
  };

  const handleSaveWhatsAppSettings = async (payload: {
    whatsapp_number: string | null;
    whatsapp_app_type: WhatsAppAppType;
    whatsapp_reminder_template: string;
  }) => {
    if (currentProfile?.role !== 'owner') {
      throw new Error('تعديل إعدادات الواتساب مقتصر على مالك العيادة فقط (Owner).');
    }
    const clinicId = await ensureClinicId();
    await upsertClinicSettingsSafe(clinicId, {
      whatsapp_number: payload.whatsapp_number,
      whatsapp_app_type: payload.whatsapp_app_type,
      whatsapp_reminder_template: payload.whatsapp_reminder_template,
    });
    showToast('تم حفظ إعدادات الواتساب وتذكير المواعيد');
  };

  const handleToggle1hReminder = (enabled: boolean) => {
    setReminder1hEnabled(enabled);
    setStoredJson('mb_reminder_1h_enabled', enabled);
    showToast(
      enabled
        ? 'تم تفعيل التنبيه التلقائي قبل الموعد بساعة'
        : 'تم إيقاف التنبيه التلقائي قبل الموعد بساعة'
    );
  };

  const handleToggleDoubleConfirmation = async (enabled: boolean) => {
    if (currentProfile?.role !== 'owner') {
      throw new Error('تعديل إعداد التأكيد الثنائي مقتصر على مالك العيادة فقط (Owner).');
    }
    const clinicId = currentProfile?.clinic_id ?? clinic?.id ?? null;
    saveDoubleConfirmationEnabled(clinicId, enabled);
    setDoubleConfirmationEnabled(enabled);
    if (clinicId) {
      try {
        await upsertClinicSettingsSafe(clinicId, {
          double_confirmation_enabled: enabled,
        });
      } catch {
        // Persist locally and sync via broadcast even if DB optional column is absent
      }
      broadcastClinicSync('double_confirmation_update', {
        enabled,
        senderId: session?.user?.id,
      });
    }
    showToast(
      enabled
        ? 'تم تفعيل التأكيد الثنائي'
        : 'تم إيقاف التأكيد الثنائي (وضع العمل السريع بخطوة واحدة)'
    );
  };

  const handleSavePatient = async (
    payload: Omit<Patient, 'id' | 'clinic_id' | 'created_at'>,
    editingId?: string
  ) => {
    if (editingId) {
      markLocalMutation('patients', editingId);
      const {data, error} = await supabase
        .from('patients')
        .update(payload)
        .eq('id', editingId)
        .select()
        .single();
      if (error) throw new Error(error.message);
      markLocalMutation('patients', data.id);
      setPatients((prev) => prev.map((p) => (p.id === editingId ? data : p)));
      showToast('تم تحديث بيانات المريض');
    } else {
      const clinicId = await ensureClinicId();
      const {data, error} = await supabase
        .from('patients')
        .insert([{...payload, clinic_id: clinicId}])
        .select()
        .single();
      if (error) throw new Error(error.message);
      markLocalMutation('patients', data.id);
      setPatients((prev) =>
        prev.some((p) => p.id === data.id) ? prev : [data, ...prev]
      );
      if (!selectedPatientId) setSelectedPatientId(data.id);
      showToast('تم تسجيل المريض بنجاح');
    }
  };

  const handleDeletePatient = async (id: string) => {
    markLocalMutation('patients', id);
    const {error} = await supabase.from('patients').delete().eq('id', id);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setPatients((prev) => prev.filter((p) => p.id !== id));
    if (selectedPatientId === id) setSelectedPatientId('');
    showToast('تم حذف ملف المريض');
  };

  const handleSaveTooth = async (payload: {
    patient_id: string;
    tooth_number: number;
    condition: ToothCondition;
    surface: string | null;
    notes: string | null;
  }) => {
    const localMatch = chartEntries.find(
      (c) =>
        c.patient_id === payload.patient_id &&
        Number(c.tooth_number) === payload.tooth_number
    );
    const existing =
      localMatch ||
      (
        await supabase
          .from('dental_charts')
          .select('*')
          .eq('patient_id', payload.patient_id)
          .eq('tooth_number', payload.tooth_number)
          .maybeSingle()
      ).data;

    if (existing) {
      const {data, error} = await supabase
        .from('dental_charts')
        .update({
          condition: payload.condition,
          surface: payload.surface,
          notes: payload.notes,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existing.id)
        .select()
        .single();
      if (error) {
        setErrorMsg(error.message);
        throw new Error(error.message);
      }
      if (payload.patient_id === activeChartPatientId) {
        setChartEntries((prev) =>
          prev.some((c) => c.id === existing.id)
            ? prev.map((c) => (c.id === existing.id ? data : c))
            : [...prev, data]
        );
      }
      setClinicChartEntries((prev) =>
        prev.some((c) => c.id === existing.id)
          ? prev.map((c) => (c.id === existing.id ? data : c))
          : [...prev, data]
      );
    } else {
      const clinicId = await ensureClinicId();
      const {data, error} = await supabase
        .from('dental_charts')
        .insert([
          {
            ...payload,
            clinic_id: clinicId,
            updated_at: new Date().toISOString(),
          },
        ])
        .select()
        .single();
      if (error) {
        setErrorMsg(error.message);
        throw new Error(error.message);
      }
      if (payload.patient_id === activeChartPatientId) {
        setChartEntries((prev) => [...prev, data]);
      }
      setClinicChartEntries((prev) => [...prev, data]);
    }
    showToast(`تم تحديث حالة السن ${payload.tooth_number}`);
  };

  const handleResetTooth = async (patientId: string, toothNumber: number) => {
    const {error} = await supabase
      .from('dental_charts')
      .delete()
      .eq('patient_id', patientId)
      .eq('tooth_number', toothNumber);
    if (error) {
      setErrorMsg(error.message);
      throw new Error(error.message);
    }
    setChartEntries((prev) =>
      prev.filter((c) => Number(c.tooth_number) !== toothNumber)
    );
    setClinicChartEntries((prev) =>
      prev.filter(
        (c) =>
          !(
            c.patient_id === patientId &&
            Number(c.tooth_number) === toothNumber
          )
      )
    );
    showToast(`تمت إعادة السن ${toothNumber} إلى الحالة السليمة`);
  };

  const stripMissingAckColumnsAndExecute = useCallback(
    async <T,>(
      table: 'appointments' | 'invoices',
      mode: 'insert' | 'update',
      payload: Record<string, unknown>,
      editingId?: string
    ): Promise<T> => {
      const candidate = {...payload};
      const ackCols = [
        'created_by',
        'ack_status',
        'acknowledged_by',
        'acknowledged_at',
      ];

      for (let attempt = 0; attempt <= ackCols.length; attempt += 1) {
        const query =
          mode === 'insert'
            ? supabase.from(table).insert([candidate]).select().single()
            : supabase
                .from(table)
                .update(candidate)
                .eq('id', editingId!)
                .select()
                .single();

        const {data, error} = await query;
        if (!error && data) {
          return data as T;
        }
        const msg = (error?.message || '').toLowerCase();
        const isMissingCol =
          error?.code === '42703' ||
          error?.code === 'PGRST204' ||
          msg.includes('column') ||
          msg.includes('schema cache');

        if (!isMissingCol) {
          throw new Error(error?.message || 'تعذر حفظ السجل.');
        }

        const matched = ackCols.find(
          (col) => col in candidate && msg.includes(col)
        );
        if (matched) {
          delete candidate[matched];
        } else {
          const nextDrop = ackCols.find((col) => col in candidate);
          if (!nextDrop) {
            throw new Error(error?.message || 'تعذر حفظ السجل.');
          }
          delete candidate[nextDrop];
        }
      }
      throw new Error('تعذر حفظ السجل في قاعدة البيانات.');
    },
    []
  );

  // Automatic Appointment Completion after 5 minutes
  useEffect(() => {
    if (!authChecked || !session || loading) return;
    const clinicId = currentProfile?.clinic_id ?? clinic?.id;
    if (!clinicId || appointments.length === 0) return;

    const FIVE_MINUTES_MS = 5 * 60 * 1000;
    const manualOverrides = getManualAppointmentOverrideMap(clinicId);
    const overdueAppts = appointments.filter((appt) => {
      if (!appt.appointment_time) return false;
      if (
        appt.status === 'cancelled' ||
        appt.status === 'completed' ||
        appt.status === 'no_show'
      ) {
        return false;
      }
      if (manualOverrides[appt.id]) return false;
      const apptMs = new Date(appt.appointment_time).getTime();
      if (Number.isNaN(apptMs)) return false;
      return nowMs >= apptMs + FIVE_MINUTES_MS;
    });

    if (overdueAppts.length === 0) return;

    const overdueIds = new Set(overdueAppts.map((a) => a.id));
    const autoEntries: Record<string, boolean> = {};
    for (const appt of overdueAppts) {
      autoEntries[appt.id] = true;
      markLocalMutation('appointments', appt.id);
    }
    saveAutoCompletedEntries(clinicId, autoEntries);

    setAppointments((prev) =>
      prev.map((a) =>
        overdueIds.has(a.id)
          ? {...a, status: 'completed', auto_completed: true}
          : a
      )
    );

    void (async () => {
      for (const appt of overdueAppts) {
        const {error} = await supabase
          .from('appointments')
          .update({status: 'completed', auto_completed: true})
          .eq('id', appt.id);

        if (error) {
          const msg = (error.message || '').toLowerCase();
          if (
            error.code === '42703' ||
            error.code === 'PGRST204' ||
            msg.includes('auto_completed') ||
            msg.includes('column')
          ) {
            await supabase
              .from('appointments')
              .update({status: 'completed'})
              .eq('id', appt.id);
          }
        }
      }
    })();
  }, [
    appointments,
    authChecked,
    clinic?.id,
    currentProfile?.clinic_id,
    loading,
    markLocalMutation,
    nowMs,
    session,
  ]);

  const persistWhatsAppReminderDbBestEffort = useCallback(
    async (
      appointmentId: string,
      reminded: boolean,
      remindedAt: string | null
    ) => {
      const candidate: Record<string, unknown> = {
        whatsapp_reminded: reminded,
        reminder_sent: reminded,
        reminded,
        whatsapp_reminded_at: remindedAt,
      };
      const optionalCols = [
        'whatsapp_reminded',
        'reminder_sent',
        'reminded',
        'whatsapp_reminded_at',
      ];
      for (let attempt = 0; attempt <= optionalCols.length; attempt += 1) {
        const keys = Object.keys(candidate);
        if (keys.length === 0) return;
        const {error} = await supabase
          .from('appointments')
          .update(candidate)
          .eq('id', appointmentId);
        if (!error) return;
        const msg = (error.message || '').toLowerCase();
        const isMissingCol =
          error.code === '42703' ||
          error.code === 'PGRST204' ||
          msg.includes('column') ||
          msg.includes('schema cache');
        if (!isMissingCol) return;
        const matched = optionalCols.find(
          (col) => col in candidate && msg.includes(col)
        );
        if (matched) {
          delete candidate[matched];
        } else {
          const nextDrop = optionalCols.find((col) => col in candidate);
          if (!nextDrop) return;
          delete candidate[nextDrop];
        }
      }
    },
    []
  );

  const handleToggleWhatsAppReminder = useCallback(
    async (
      appointmentId: string,
      nextReminded: boolean,
      options?: {silent?: boolean}
    ) => {
      const clinicId = currentProfile?.clinic_id ?? clinic?.id;
      const remindedAt = nextReminded ? new Date().toISOString() : null;
      if (clinicId) {
        setWhatsappRemindedMap(
          saveWhatsAppRemindedEntry(clinicId, appointmentId, nextReminded, remindedAt)
        );
      }
      setAppointments((prev) =>
        prev.map((a) =>
          a.id === appointmentId
            ? {
                ...a,
                whatsapp_reminded: nextReminded,
                reminded: nextReminded,
                reminder_sent: nextReminded,
                whatsapp_reminded_at: remindedAt,
              }
            : a
        )
      );
      markLocalMutation('appointments', appointmentId);
      broadcastClinicSync('whatsapp_reminder_update', {
        appointmentId,
        reminded: nextReminded,
        remindedAt,
        senderId: session?.user?.id || null,
      });
      if (!options?.silent) {
        showToast(
          nextReminded
            ? 'تم تسجيل الموعد كـ «تم التذكير» عبر واتساب'
            : 'تمت إعادة تعيين حالة التذكير إلى «لم يتم التذكير»'
        );
      }
      await persistWhatsAppReminderDbBestEffort(
        appointmentId,
        nextReminded,
        remindedAt
      );
    },
    [
      broadcastClinicSync,
      clinic?.id,
      currentProfile?.clinic_id,
      markLocalMutation,
      persistWhatsAppReminderDbBestEffort,
      session?.user?.id,
      showToast,
    ]
  );

  const handleSaveAppointment = async (
    payload: Omit<Appointment, 'id' | 'clinic_id' | 'created_at' | 'patient'>,
    editingId?: string
  ) => {
    const clinicId = await ensureClinicId();
    const {
      whatsapp_reminded: requestedWaReminded,
      whatsapp_reminded_at: _omitWaAt,
      reminded: requestedReminded,
      reminder_sent: requestedReminderSent,
      ...dbPayload
    } = payload;
    const hasExplicitWaFlag =
      requestedWaReminded !== undefined ||
      requestedReminded !== undefined ||
      requestedReminderSent !== undefined;
    const resolvedWaReminded = Boolean(
      requestedWaReminded ?? requestedReminded ?? requestedReminderSent
    );

    if (editingId) {
      markLocalMutation('appointments', editingId);
      const apptMs = new Date(dbPayload.appointment_time).getTime();
      const isOverdueNow =
        !Number.isNaN(apptMs) && Date.now() >= apptMs + 5 * 60 * 1000;
      const shouldOverride =
        dbPayload.status !== 'completed' &&
        dbPayload.status !== 'cancelled' &&
        isOverdueNow;
      setManualOverrideMap(
        saveManualAppointmentOverride(clinicId, editingId, shouldOverride)
      );

      const {data, error} = await supabase
        .from('appointments')
        .update(dbPayload)
        .eq('id', editingId)
        .select()
        .single();
      if (error) throw new Error(error.message);
      markLocalMutation('appointments', data.id);

      const existingWa = whatsappRemindedMap[editingId];
      const nextWa = hasExplicitWaFlag
        ? resolvedWaReminded
        : existingWa?.reminded ??
          Boolean(
            data.whatsapp_reminded || data.reminded || data.reminder_sent
          );
      const nextWaAt = nextWa
        ? existingWa?.reminded_at || new Date().toISOString()
        : null;

      if (hasExplicitWaFlag) {
        setWhatsappRemindedMap(
          saveWhatsAppRemindedEntry(clinicId, editingId, nextWa, nextWaAt)
        );
        void persistWhatsAppReminderDbBestEffort(editingId, nextWa, nextWaAt);
      }

      const mergedAppt: Appointment = {
        ...data,
        whatsapp_reminded: nextWa,
        reminded: nextWa,
        reminder_sent: nextWa,
        whatsapp_reminded_at: nextWaAt,
      };
      setAppointments((prev) =>
        prev.map((a) => (a.id === editingId ? mergedAppt : a))
      );
      showToast('تم تحديث الموعد');
    } else {
      const userId = session?.user?.id || '';
      const nowIso = new Date().toISOString();
      const actorName = currentProfile?.full_name || userEmail || null;
      const initialAckStatus: AckStatus = doubleConfirmationEnabled
        ? 'pending'
        : 'confirmed';
      const ackMeta: ActionConfirmationMeta = {
        created_by: userId,
        created_by_name: actorName,
        created_by_role: currentProfile?.role || 'staff',
        ack_status: initialAckStatus,
        acknowledged_by: doubleConfirmationEnabled ? null : userId || null,
        acknowledged_by_name: doubleConfirmationEnabled ? null : actorName,
        acknowledged_at: doubleConfirmationEnabled ? null : nowIso,
      };
      const data = await stripMissingAckColumnsAndExecute<Appointment>(
        'appointments',
        'insert',
        {
          ...dbPayload,
          clinic_id: clinicId,
          created_by: userId || null,
          ack_status: initialAckStatus,
          acknowledged_by: doubleConfirmationEnabled ? null : userId || null,
          acknowledged_at: doubleConfirmationEnabled ? null : nowIso,
        }
      );
      markLocalMutation('appointments', data.id);

      const nextWaAt = resolvedWaReminded ? new Date().toISOString() : null;
      if (hasExplicitWaFlag && resolvedWaReminded) {
        setWhatsappRemindedMap(
          saveWhatsAppRemindedEntry(clinicId, data.id, true, nextWaAt)
        );
        void persistWhatsAppReminderDbBestEffort(data.id, true, nextWaAt);
      }

      const mergedAppt: Appointment = {
        ...data,
        whatsapp_reminded: resolvedWaReminded,
        reminded: resolvedWaReminded,
        reminder_sent: resolvedWaReminded,
        whatsapp_reminded_at: nextWaAt,
      };
      setAppointments((prev) =>
        prev.some((a) => a.id === data.id) ? prev : [mergedAppt, ...prev]
      );
      setAckMetaMap(saveAckMetaEntry(clinicId, `appointment:${data.id}`, ackMeta));
      if (doubleConfirmationEnabled) {
        broadcastClinicSync('ack_update', {
          key: `appointment:${data.id}`,
          meta: ackMeta,
          senderId: userId,
        });
        showToast('تم حجز الموعد بنجاح وإرسال تنبيه التأكيد');
      } else {
        showToast('تم حجز الموعد بنجاح');
      }
    }
  };

  const handleQuickAppointmentStatus = async (
    id: string,
    status: AppointmentStatus
  ) => {
    const clinicId = currentProfile?.clinic_id ?? clinic?.id;
    const existing = appointments.find((a) => a.id === id);
    const apptMs = existing?.appointment_time
      ? new Date(existing.appointment_time).getTime()
      : NaN;
    const isOverdue = !Number.isNaN(apptMs) && Date.now() >= apptMs + 5 * 60 * 1000;
    if (clinicId) {
      setManualOverrideMap(
        saveManualAppointmentOverride(
          clinicId,
          id,
          status !== 'completed' && status !== 'cancelled' && isOverdue
        )
      );
    }

    markLocalMutation('appointments', id);
    let {data, error} = await supabase
      .from('appointments')
      .update({status, auto_completed: false})
      .eq('id', id)
      .select()
      .single();

    if (
      error &&
      (error.code === '42703' ||
        error.code === 'PGRST204' ||
        (error.message || '').toLowerCase().includes('auto_completed') ||
        (error.message || '').toLowerCase().includes('column'))
    ) {
      const retry = await supabase
        .from('appointments')
        .update({status})
        .eq('id', id)
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error || !data) {
      setErrorMsg(error?.message || 'تعذر تحديث حالة الموعد');
      return;
    }
    const existingWa = clinicId ? whatsappRemindedMap[id] : undefined;
    const preservedWa =
      existingWa !== undefined
        ? existingWa.reminded
        : Boolean(
            existing?.whatsapp_reminded ||
              existing?.reminded ||
              existing?.reminder_sent
          );
    setAppointments((prev) =>
      prev.map((a) =>
        a.id === id
          ? {
              ...data,
              auto_completed: false,
              whatsapp_reminded: preservedWa,
              reminded: preservedWa,
              reminder_sent: preservedWa,
              whatsapp_reminded_at:
                existingWa?.reminded_at ??
                existing?.whatsapp_reminded_at ??
                null,
            }
          : a
      )
    );
    showToast('تم تحديث حالة الموعد');
  };

  const handleDeleteAppointment = async (id: string) => {
    markLocalMutation('appointments', id);
    const {error} = await supabase.from('appointments').delete().eq('id', id);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setAppointments((prev) => prev.filter((a) => a.id !== id));
    showToast('تم حذف الموعد');
  };

  const handleSaveInvoice = async (
    payload: Omit<Invoice, 'id' | 'clinic_id' | 'created_at' | 'patient'>,
    editingId?: string
  ): Promise<Invoice> => {
    const clinicId = await ensureClinicId();
    if (editingId) {
      markLocalMutation('invoices', editingId);
      const {data, error} = await supabase
        .from('invoices')
        .update(payload)
        .eq('id', editingId)
        .select()
        .single();
      if (error) throw new Error(error.message);
      markLocalMutation('invoices', data.id);
      setInvoices((prev) => prev.map((inv) => (inv.id === editingId ? data : inv)));
      showToast('تم تحديث الفاتورة');
      return data;
    } else {
      const userId = session?.user?.id || '';
      const nowIso = new Date().toISOString();
      const actorName = currentProfile?.full_name || userEmail || null;
      const initialAckStatus: AckStatus = doubleConfirmationEnabled
        ? 'pending'
        : 'confirmed';
      const ackMeta: ActionConfirmationMeta = {
        created_by: userId,
        created_by_name: actorName,
        created_by_role: currentProfile?.role || 'staff',
        ack_status: initialAckStatus,
        acknowledged_by: doubleConfirmationEnabled ? null : userId || null,
        acknowledged_by_name: doubleConfirmationEnabled ? null : actorName,
        acknowledged_at: doubleConfirmationEnabled ? null : nowIso,
      };
      const data = await stripMissingAckColumnsAndExecute<Invoice>(
        'invoices',
        'insert',
        {
          ...payload,
          clinic_id: clinicId,
          created_by: userId || null,
          ack_status: initialAckStatus,
          acknowledged_by: doubleConfirmationEnabled ? null : userId || null,
          acknowledged_at: doubleConfirmationEnabled ? null : nowIso,
        }
      );
      markLocalMutation('invoices', data.id);
      setInvoices((prev) =>
        prev.some((inv) => inv.id === data.id) ? prev : [data, ...prev]
      );
      setAckMetaMap(saveAckMetaEntry(clinicId, `invoice:${data.id}`, ackMeta));
      if (doubleConfirmationEnabled) {
        broadcastClinicSync('ack_update', {
          key: `invoice:${data.id}`,
          meta: ackMeta,
          senderId: userId,
        });
        showToast('تم إنشاء الفاتورة وإرسال تنبيه التأكيد');
      } else {
        showToast('تم إنشاء الفاتورة بنجاح');
      }
      return data;
    }
  };

  const handleDeleteInvoice = async (id: string) => {
    markLocalMutation('invoices', id);
    const {error} = await supabase.from('invoices').delete().eq('id', id);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setInvoices((prev) => prev.filter((i) => i.id !== id));
    showToast('تم حذف الفاتورة');
  };

  const handleSaveLabOrder = async (
    payload: Omit<LabOrder, 'id' | 'clinic_id' | 'created_at' | 'patient'>,
    editingId?: string
  ): Promise<LabOrder> => {
    const clinicId = await ensureClinicId();
    const recordPayload = {
      patient_id: payload.patient_id,
      clinic_id: clinicId,
      lab_name: payload.lab_name,
      work_type: payload.work_type,
      tooth_numbers: payload.tooth_numbers,
      shade: payload.shade,
      due_date: payload.due_date,
      cost: payload.cost,
      currency: payload.currency || 'ل.س',
      status: payload.status || 'pending',
      notes: payload.notes,
    };

    const isMissingCurrencyCol = (err: {code?: string; message?: string} | null) =>
      !!err &&
      (err.code === '42703' || err.code === 'PGRST204') &&
      (err.message || '').toLowerCase().includes('currency');

    if (editingId) {
      markLocalMutation('lab_orders', editingId);
      let {data, error} = await supabase
        .from('lab_orders')
        .update(recordPayload)
        .eq('id', editingId)
        .select()
        .single();

      if (isMissingCurrencyCol(error)) {
        const {currency: _omit, ...withoutCurrency} = recordPayload;
        const retry = await supabase
          .from('lab_orders')
          .update(withoutCurrency)
          .eq('id', editingId)
          .select()
          .single();
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        const msg = `تعذر تحديث طلب المعمل: ${error.message}`;
        setErrorMsg(msg);
        throw new Error(msg);
      }
      if (!data) {
        throw new Error('لم يتم إرجاع بيانات طلب المعمل بعد التحديث.');
      }

      markLocalMutation('lab_orders', data.id);
      setLabOrders((prev) => prev.map((o) => (o.id === editingId ? data : o)));
      showToast('تم تحديث طلب المعمل');
      return data;
    } else {
      let {data, error} = await supabase
        .from('lab_orders')
        .insert([recordPayload])
        .select()
        .single();

      if (isMissingCurrencyCol(error)) {
        const {currency: _omit, ...withoutCurrency} = recordPayload;
        const retry = await supabase
          .from('lab_orders')
          .insert([withoutCurrency])
          .select()
          .single();
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        const msg = `تعذر حفظ طلب المعمل: ${error.message}`;
        setErrorMsg(msg);
        throw new Error(msg);
      }
      if (!data) {
        throw new Error('لم يتم إرجاع بيانات طلب المعمل بعد الحفظ.');
      }

      markLocalMutation('lab_orders', data.id);
      setLabOrders((prev) =>
        prev.some((o) => o.id === data.id) ? prev : [data, ...prev]
      );
      showToast('تم تسجيل طلب المعمل');
      return data;
    }
  };

  const handleQuickLabStatus = async (id: string, status: string) => {
    setErrorMsg(null);
    markLocalMutation('lab_orders', id);
    const {data, error} = await supabase
      .from('lab_orders')
      .update({status})
      .eq('id', id)
      .select()
      .single();
    if (error || !data) {
      setErrorMsg(
        error
          ? `تعذر تحديث حالة طلب المعمل: ${error.message}`
          : 'تعذر تحديث حالة طلب المعمل.'
      );
      return;
    }
    setLabOrders((prev) => prev.map((o) => (o.id === id ? data : o)));
    showToast('تم تحديث حالة طلب المعمل');
  };

  const handleDeleteLabOrder = async (id: string) => {
    markLocalMutation('lab_orders', id);
    const {error} = await supabase.from('lab_orders').delete().eq('id', id);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setLabOrders((prev) => prev.filter((o) => o.id !== id));
    showToast('تم حذف طلب المعمل');
  };

  const handleSaveInventoryItem = async (
    payload: Omit<InventoryItem, 'id' | 'clinic_id' | 'updated_at'>,
    editingId?: string
  ): Promise<InventoryItem> => {
    const clinicId = await ensureClinicId();
    const nowIso = new Date().toISOString();
    const candidatePayload: Record<string, unknown> = {
      ...payload,
      updated_at: nowIso,
      ...(editingId ? {} : {clinic_id: clinicId}),
    };
    const optionalCols = ['currency', 'last_unit_price'];

    let savedData: InventoryItem | null = null;
    for (let attempt = 0; attempt <= optionalCols.length; attempt += 1) {
      const query = editingId
        ? supabase
            .from('inventory_items')
            .update(candidatePayload)
            .eq('id', editingId)
            .select()
            .single()
        : supabase
            .from('inventory_items')
            .insert([candidatePayload])
            .select()
            .single();

      const {data, error} = await query;
      if (!error && data) {
        savedData = data as InventoryItem;
        break;
      }

      const msg = (error?.message || '').toLowerCase();
      const isMissingCol =
        error?.code === '42703' ||
        error?.code === 'PGRST204' ||
        msg.includes('column') ||
        msg.includes('schema cache');

      if (!isMissingCol) {
        throw new Error(error?.message || 'تعذر حفظ المادة.');
      }

      const matched = optionalCols.find(
        (col) => col in candidatePayload && msg.includes(col)
      );
      if (matched) {
        delete candidatePayload[matched];
      } else {
        const nextDrop = optionalCols.find((col) => col in candidatePayload);
        if (!nextDrop) {
          throw new Error(error?.message || 'تعذر حفظ المادة.');
        }
        delete candidatePayload[nextDrop];
      }
    }

    if (!savedData) {
      throw new Error('تعذر حفظ المادة في المخزون.');
    }

    const enriched: InventoryItem = {
      ...savedData,
      currency: normalizeCurrency(
        savedData.currency || payload.currency || 'ل.س'
      ),
      last_unit_price:
        savedData.last_unit_price ?? payload.last_unit_price ?? null,
    };
    saveInventoryItemMeta(clinicId, enriched.id, {
      currency: normalizeCurrency(enriched.currency),
      last_unit_price: enriched.last_unit_price ?? null,
    });

    if (editingId) {
      setInventory((prev) =>
        prev.map((i) => (i.id === editingId ? enriched : i))
      );
      showToast('تم تحديث المادة');
    } else {
      setInventory((prev) =>
        [...prev, enriched].sort((a, b) =>
          a.item_name.localeCompare(b.item_name, 'ar')
        )
      );
      showToast('تمت إضافة المادة للعيادة');
    }
    return enriched;
  };

  const handleAdjustInventoryQuantity = async (
    id: string,
    nextQuantity: number
  ) => {
    const existing = inventory.find((i) => i.id === id);
    const {data, error} = await supabase
      .from('inventory_items')
      .update({
        quantity: nextQuantity,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select()
      .single();
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setInventory((prev) =>
      prev.map((i) =>
        i.id === id
          ? {
              ...data,
              currency: data.currency ?? existing?.currency ?? 'ل.س',
              last_unit_price:
                data.last_unit_price ?? existing?.last_unit_price ?? null,
            }
          : i
      )
    );
  };

  const handleDeleteInventoryItem = async (id: string) => {
    const {error} = await supabase.from('inventory_items').delete().eq('id', id);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setInventory((prev) => prev.filter((i) => i.id !== id));
    showToast('تم حذف المادة');
  };

  const handleRecordInventoryPurchase = async (payload: {
    inventory_item_id: string;
    quantity_added: number;
    total_price: number;
    currency: 'ل.س' | 'USD';
    purchase_date: string;
    supplier?: string;
    notes?: string;
  }): Promise<InventoryPurchase> => {
    const clinicId = await ensureClinicId();
    const userId = session?.user?.id || '';
    const item = inventory.find((i) => i.id === payload.inventory_item_id);
    if (!item) {
      throw new Error('لم يتم العثور على المادة المختارة.');
    }

    const qtyAdded = Math.max(0, Number(payload.quantity_added) || 0);
    const totalPrice = Math.max(0, Number(payload.total_price) || 0);
    const unitPrice =
      qtyAdded > 0 ? Math.round((totalPrice / qtyAdded) * 100) / 100 : 0;
    const purchaseId =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `pur-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const nowIso = new Date().toISOString();
    const actorName = currentProfile?.full_name || userEmail || null;
    const initialAckStatus: AckStatus = doubleConfirmationEnabled
      ? 'pending'
      : 'confirmed';

    const newPurchase: InventoryPurchase = {
      id: purchaseId,
      clinic_id: clinicId,
      inventory_item_id: item.id,
      item_name: item.item_name,
      quantity_added: qtyAdded,
      total_price: totalPrice,
      unit_price: unitPrice,
      currency: payload.currency,
      purchase_date: payload.purchase_date,
      supplier: payload.supplier || null,
      notes: payload.notes || null,
      created_by: userId || null,
      created_by_name: actorName,
      created_by_role: currentProfile?.role || 'staff',
      ack_status: initialAckStatus,
      acknowledged_by: doubleConfirmationEnabled ? null : userId || null,
      acknowledged_by_name: doubleConfirmationEnabled ? null : actorName,
      acknowledged_at: doubleConfirmationEnabled ? null : nowIso,
      created_at: nowIso,
    };

    try {
      await supabase
        .from('clinic_inventory_purchases')
        .insert([
          {
            id: newPurchase.id,
            clinic_id: clinicId,
            inventory_item_id: item.id,
            item_name: item.item_name,
            quantity_added: qtyAdded,
            total_price: totalPrice,
            unit_price: unitPrice,
            currency: payload.currency,
            purchase_date: payload.purchase_date,
            supplier: newPurchase.supplier,
            notes: newPurchase.notes,
            created_by: newPurchase.created_by,
            ack_status: initialAckStatus,
          },
        ]);
    } catch {
      // Fallback to localStorage ledger if table isn't created yet
    }

    saveInventoryPurchaseLocal(clinicId, newPurchase);
    setInventoryPurchases((prev) => [newPurchase, ...prev]);

    const ackMeta: ActionConfirmationMeta = {
      created_by: userId,
      created_by_name: newPurchase.created_by_name,
      created_by_role: newPurchase.created_by_role,
      ack_status: initialAckStatus,
      acknowledged_by: newPurchase.acknowledged_by,
      acknowledged_by_name: newPurchase.acknowledged_by_name,
      acknowledged_at: newPurchase.acknowledged_at,
    };
    setAckMetaMap(
      saveAckMetaEntry(clinicId, `inventory_purchase:${newPurchase.id}`, ackMeta)
    );

    const nextQuantity = Number(item.quantity) + qtyAdded;
    await handleSaveInventoryItem(
      {
        item_name: item.item_name,
        category: item.category,
        quantity: nextQuantity,
        unit: item.unit,
        min_threshold: item.min_threshold,
        currency: payload.currency,
        last_unit_price: unitPrice > 0 ? unitPrice : item.last_unit_price ?? null,
        expiry_date: item.expiry_date,
      },
      item.id
    );

    if (doubleConfirmationEnabled) {
      broadcastClinicSync('ack_update', {
        key: `inventory_purchase:${newPurchase.id}`,
        meta: ackMeta,
        senderId: userId,
      });
    }
    broadcastClinicSync('inventory_purchase_upsert', {
      purchase: newPurchase,
      senderId: userId,
    });
    showToast('تم تسجيل شراء المادة وتحديث الكمية بالمخزون');
    return newPurchase;
  };

  const handleDeleteInventoryPurchase = async (purchaseId: string) => {
    if (currentProfile?.role !== 'owner') {
      setErrorMsg('حذف سجلات المشتريات مقتصر على مالك العيادة فقط.');
      return;
    }
    const clinicId = currentProfile?.clinic_id ?? clinic?.id;
    try {
      await supabase
        .from('clinic_inventory_purchases')
        .delete()
        .eq('id', purchaseId);
    } catch {
      // Ignore missing table error
    }
    setInventoryPurchases(deleteInventoryPurchaseLocal(clinicId, purchaseId));
    showToast('تم حذف سجل الشراء');
  };

  const handleSaveLabPayment = async (
    payload: Omit<LabPayment, 'id' | 'clinic_id' | 'created_at'>,
    editingId?: string
  ): Promise<LabPayment> => {
    const clinicId = await ensureClinicId();
    const userId = session?.user?.id || null;
    const existing = editingId
      ? labPayments.find((p) => p.id === editingId)
      : undefined;

    const paymentId =
      editingId ||
      (typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `labpay-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

    const record: LabPayment = {
      id: paymentId,
      clinic_id: clinicId,
      payment_date: payload.payment_date,
      patient_id: payload.patient_id,
      patient_name: payload.patient_name,
      tooth_numbers: payload.tooth_numbers,
      work_type: payload.work_type,
      pricing_id: payload.pricing_id ?? null,
      unit_lab_cost: payload.unit_lab_cost ?? null,
      quantity: payload.quantity ?? 1,
      amount: payload.amount,
      currency: payload.currency,
      lab_name: payload.lab_name ?? null,
      notes: payload.notes ?? null,
      created_by: existing?.created_by ?? payload.created_by ?? userId,
      created_by_name:
        existing?.created_by_name ??
        payload.created_by_name ??
        currentProfile?.full_name ??
        userEmail ??
        null,
      created_at: existing?.created_at || new Date().toISOString(),
    };

    try {
      if (editingId) {
        await supabase
          .from('clinic_lab_payments')
          .update({
            payment_date: record.payment_date,
            patient_id: record.patient_id,
            patient_name: record.patient_name,
            tooth_numbers: record.tooth_numbers,
            work_type: record.work_type,
            pricing_id: record.pricing_id,
            unit_lab_cost: record.unit_lab_cost,
            quantity: record.quantity,
            amount: record.amount,
            currency: record.currency,
            lab_name: record.lab_name,
            notes: record.notes,
          })
          .eq('id', editingId);
      } else {
        await supabase.from('clinic_lab_payments').insert([record]);
      }
    } catch {
      // Fallback to localStorage ledger if table isn't created yet
    }

    setLabPayments(saveLabPaymentLocal(clinicId, record));
    broadcastClinicSync('lab_payment_upsert', {
      payment: record,
      senderId: userId,
    });
    showToast(
      editingId ? 'تم تحديث دفعة المخبر' : 'تم تسجيل دفعة المخبر بنجاح'
    );
    return record;
  };

  const handleDeleteLabPayment = async (paymentId: string) => {
    if (currentProfile?.role !== 'owner') {
      setErrorMsg('حذف دفعات المخابر مقتصر على مالك العيادة فقط.');
      return;
    }
    const clinicId = currentProfile?.clinic_id ?? clinic?.id;
    try {
      await supabase.from('clinic_lab_payments').delete().eq('id', paymentId);
    } catch {
      // Ignore missing table error
    }
    setLabPayments(deleteLabPaymentLocal(clinicId, paymentId));
    broadcastClinicSync('lab_payment_delete', {paymentId});
    showToast('تم حذف دفعة المخبر');
  };

  const handleSyncLabRecords = async (context: LabSyncPromptContext) => {
    const ownerOnly = currentProfile?.role === 'owner';

    if (context.actionType === 'delete') {
      if (!ownerOnly) {
        throw new Error('تعديل أو حذف سجلات المخابر مقتصر على مالك العيادة فقط.');
      }
      for (const pay of context.linkedPayments) {
        if (context.toothNumber) {
          const {remainingTeethText, remainingCount} = removeToothFromList(
            pay.tooth_numbers,
            context.toothNumber
          );
          if (remainingCount > 0 && remainingTeethText) {
            const matchedPricing = findMatchingRawLabPricing(
              pay.work_type,
              pricingList,
              pay.pricing_id,
              normalizeCurrency(pay.currency)
            );
            const calc = calculateRawLabPaymentAmount({
              pricing: matchedPricing,
              toothNumbers: remainingTeethText,
            });
            const nextAmount = calc
              ? calc.totalAmount
              : pay.unit_lab_cost && pay.unit_lab_cost > 0
              ? Math.round(pay.unit_lab_cost * remainingCount * 100) / 100
              : pay.amount;
            await handleSaveLabPayment(
              {
                payment_date: pay.payment_date,
                patient_id: pay.patient_id,
                patient_name: pay.patient_name,
                tooth_numbers: remainingTeethText,
                work_type: pay.work_type,
                pricing_id: pay.pricing_id ?? null,
                unit_lab_cost: calc?.unitLabCost ?? pay.unit_lab_cost ?? null,
                quantity: remainingCount,
                amount: nextAmount,
                currency: calc?.currency ?? pay.currency,
                lab_name: pay.lab_name ?? null,
                notes: pay.notes ?? null,
              },
              pay.id
            );
          } else {
            await handleDeleteLabPayment(pay.id);
          }
        } else {
          await handleDeleteLabPayment(pay.id);
        }
      }

      for (const order of context.linkedOrders) {
        if (context.toothNumber) {
          const {remainingTeethText, remainingCount} = removeToothFromList(
            order.tooth_numbers,
            context.toothNumber
          );
          if (remainingCount > 0 && remainingTeethText) {
            const matchedPricing = findMatchingRawLabPricing(
              order.work_type,
              pricingList,
              order.pricing_id,
              normalizeCurrency(order.currency)
            );
            const calc = calculateRawLabPaymentAmount({
              pricing: matchedPricing,
              toothNumbers: remainingTeethText,
            });
            await handleSaveLabOrder(
              {
                patient_id: order.patient_id,
                lab_name: order.lab_name,
                work_type: order.work_type,
                tooth_numbers: remainingTeethText,
                shade: order.shade,
                due_date: order.due_date,
                cost: calc ? calc.totalAmount : order.cost,
                currency: calc ? calc.currency : order.currency,
                status: order.status,
                notes: order.notes,
              },
              order.id
            );
          } else {
            await handleQuickLabStatus(order.id, 'cancelled');
          }
        } else {
          await handleQuickLabStatus(order.id, 'cancelled');
        }
      }
      showToast('تمت مزامنة وتنظيف السجلات المخبرية المرتبطة');
      return;
    }

    // actionType === 'edit'
    const nextWork = context.newTreatmentName?.trim() || null;
    for (const pay of context.linkedPayments) {
      const updatedWork = nextWork || pay.work_type;
      const matchedPricing = ownerOnly
        ? findMatchingRawLabPricing(
            updatedWork,
            pricingList,
            nextWork ? null : pay.pricing_id,
            normalizeCurrency(pay.currency)
          )
        : null;
      const calc =
        ownerOnly && matchedPricing
          ? calculateRawLabPaymentAmount({
              pricing: matchedPricing,
              toothNumbers: pay.tooth_numbers,
            })
          : null;
      await handleSaveLabPayment(
        {
          payment_date: pay.payment_date,
          patient_id: pay.patient_id,
          patient_name: pay.patient_name,
          tooth_numbers: pay.tooth_numbers,
          work_type: updatedWork,
          pricing_id: matchedPricing?.id ?? pay.pricing_id ?? null,
          unit_lab_cost: ownerOnly
            ? calc?.unitLabCost ?? pay.unit_lab_cost ?? null
            : pay.unit_lab_cost ?? null,
          quantity: calc?.quantity ?? pay.quantity ?? 1,
          amount: ownerOnly ? calc?.totalAmount ?? pay.amount : pay.amount,
          currency: ownerOnly
            ? calc?.currency ?? pay.currency
            : pay.currency,
          lab_name: pay.lab_name ?? null,
          notes: pay.notes ?? null,
        },
        pay.id
      );
    }

    for (const order of context.linkedOrders) {
      const updatedWork = nextWork || order.work_type;
      const matchedPricing = ownerOnly
        ? findMatchingRawLabPricing(
            updatedWork,
            pricingList,
            order.pricing_id,
            normalizeCurrency(order.currency)
          )
        : null;
      const calc =
        ownerOnly && matchedPricing
          ? calculateRawLabPaymentAmount({
              pricing: matchedPricing,
              toothNumbers: order.tooth_numbers,
            })
          : null;
      await handleSaveLabOrder(
        {
          patient_id: order.patient_id,
          lab_name: order.lab_name,
          work_type: updatedWork,
          tooth_numbers: order.tooth_numbers,
          shade: order.shade,
          due_date: order.due_date,
          cost: ownerOnly ? calc?.totalAmount ?? order.cost : order.cost,
          currency: ownerOnly
            ? calc?.currency ?? order.currency
            : order.currency,
          status: order.status,
          notes: order.notes,
        },
        order.id
      );
    }
    showToast('تمت مزامنة سجلات المخابر بنجاح');
  };

  const handleSavePricing = async (
    payload: Omit<TreatmentPricing, 'id' | 'clinic_id' | 'created_at'>,
    editingId?: string
  ) => {
    if (currentProfile?.role !== 'owner') {
      throw new Error('تعديل قائمة الأسعار مقتصر على مالك العيادة فقط (Owner).');
    }
    if (editingId) {
      const {data, error} = await supabase
        .from('treatment_pricing')
        .update(payload)
        .eq('id', editingId)
        .select()
        .single();
      if (error) throw new Error(error.message);
      setPricingList((prev) => prev.map((p) => (p.id === editingId ? data : p)));
      showToast('تم تحديث بند التسعير');
    } else {
      const clinicId = await ensureClinicId();
      const {data, error} = await supabase
        .from('treatment_pricing')
        .insert([{...payload, clinic_id: clinicId}])
        .select()
        .single();
      if (error) throw new Error(error.message);
      setPricingList((prev) => [data, ...prev]);
      showToast('تمت إضافة السعر للقائمة');
    }
  };

  const handleDeletePricing = async (id: string) => {
    if (currentProfile?.role !== 'owner') {
      setErrorMsg('حذف بنود التسعير مقتصر على مالك العيادة فقط (Owner).');
      return;
    }
    const {error} = await supabase.from('treatment_pricing').delete().eq('id', id);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setPricingList((prev) => prev.filter((p) => p.id !== id));
    showToast('تم حذف بند التسعير');
  };

  const handleSaveExchangeRate = async (nextRate: number) => {
    if (currentProfile?.role !== 'owner') {
      throw new Error('تعديل وحفظ سعر الصرف مقتصر على مالك العيادة فقط (Owner).');
    }
    if (!Number.isFinite(nextRate) || nextRate <= 0) {
      throw new Error('يرجى إدخال سعر صرف صحيح أكبر من صفر.');
    }
    const clinicId = await ensureClinicId();
    const {data, error} = await supabase
      .from('clinic_settings')
      .upsert(
        {
          clinic_id: clinicId,
          usd_to_syp: nextRate,
          updated_at: new Date().toISOString(),
        },
        {onConflict: 'clinic_id'}
      )
      .select('clinic_id, usd_to_syp, updated_at')
      .single();
    if (error) {
      throw new Error(error.message);
    }
    setUsdToSyp(Number(data?.usd_to_syp ?? nextRate));
    showToast('تم حفظ سعر الصرف');
  };

  const handleCreateInvite = async (jobTitle: string, code: string) => {
    if (currentProfile?.role !== 'owner') {
      throw new Error('توليد أكواد الدعوة مقتصر على مالك العيادة فقط (Owner).');
    }
    const clinicId = await ensureClinicId();
    const {data, error} = await supabase
      .from('clinic_invites')
      .insert([
        {
          clinic_id: clinicId,
          code,
          job_title: jobTitle,
          role: 'staff',
          is_used: false,
          created_by: session?.user?.id ?? null,
        },
      ])
      .select()
      .single();
    if (error) {
      throw new Error(error.message);
    }
    setClinicInvites((prev) => [data, ...prev]);
  };

  const handleDeleteInvite = async (id: string) => {
    if (currentProfile?.role !== 'owner') {
      setErrorMsg('حذف أكواد الدعوة مقتصر على مالك العيادة فقط (Owner).');
      return;
    }
    const {error} = await supabase.from('clinic_invites').delete().eq('id', id);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setClinicInvites((prev) => prev.filter((inv) => inv.id !== id));
    showToast('تم حذف كود الدعوة');
  };

  const handleUpdateMemberPermissions = async (
    memberId: string,
    nextPermissions: MemberPermissions
  ) => {
    if (currentProfile?.role !== 'owner') {
      throw new Error('تعديل صلاحيات الطاقم مقتصر على مالك العيادة فقط (Owner).');
    }
    const clinicId = await ensureClinicId();
    setMemberPermissionsMap(
      saveMemberPermissionsLocal(clinicId, memberId, nextPermissions)
    );
    setProfiles((prev) =>
      prev.map((p) =>
        p.id === memberId ? {...p, permissions: nextPermissions} : p
      )
    );
    try {
      const {error} = await supabase
        .from('profiles')
        .update({permissions: nextPermissions})
        .eq('id', memberId);
      if (error) {
        const msg = (error.message || '').toLowerCase();
        const isMissingCol =
          error.code === '42703' ||
          error.code === 'PGRST204' ||
          msg.includes('column') ||
          msg.includes('schema cache');
        if (!isMissingCol) {
          throw new Error(error.message);
        }
      }
    } catch (err) {
      throw err instanceof Error ? err : new Error('تعذر حفظ الصلاحيات.');
    }
    broadcastClinicSync('permissions_update', {
      memberId,
      permissions: nextPermissions,
    });
    showToast('تم تحديث صلاحيات العضو بنجاح');
  };

  const isOwner = currentProfile?.role === 'owner';
  const clinicDisplayName =
    clinicSettings?.clinic_display_name?.trim() || clinic?.name || 'MB Clinic';
  const userEmail = session?.user?.email ?? null;

  const subscriptionInfo = useMemo(
    () =>
      resolveClinicSubscriptionInfo({
        clinic,
        clinicSettings,
        ownerEmail: userEmail,
        nowMs,
      }),
    [clinic, clinicSettings, userEmail, nowMs]
  );

  // Daily Red Home Alert once per day when <= 15 days remain
  useEffect(() => {
    if (loading || !session || !clinic?.id) return;
    if (
      activeTab !== 'dashboard' ||
      subscriptionInfo.isLifetime ||
      subscriptionInfo.isExpired ||
      !subscriptionInfo.needs15DayWarning
    ) {
      return;
    }
    const todayStr = getLocalTodayDateString();
    if (!hasSeenDailySubscriptionReminder(clinic.id, todayStr)) {
      markDailySubscriptionReminderSeen(clinic.id, todayStr);
      setDailySubWarningOpen(true);
    }
  }, [
    activeTab,
    clinic?.id,
    loading,
    session,
    subscriptionInfo.isExpired,
    subscriptionInfo.isLifetime,
    subscriptionInfo.needs15DayWarning,
  ]);

  const handleActivateSubscriptionCode = useCallback(
    async (rawCode: string) => {
      if (!session?.access_token) {
        throw new Error('يرجى تسجيل الدخول أولاً.');
      }
      const res = await fetch('/api/subscription/activate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          code: rawCode.trim(),
          currentExpiresAt: clinicSettings?.subscription_expires_at ?? null,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        subscription?: {
          is_lifetime: boolean;
          subscription_status: SubscriptionStatus;
          subscription_plan_label: string;
          subscription_code_used: string | null;
          subscription_started_at: string;
          subscription_expires_at: string | null;
        };
      };
      if (!res.ok || !json.subscription) {
        throw new Error(json.error || 'كود التفعيل غير صالح أو منتهي.');
      }

      const targetClinicId = currentProfile?.clinic_id ?? clinic?.id;
      if (targetClinicId) {
        saveCachedClinicSubscription(targetClinicId, json.subscription);
        const nextSettings: ClinicSettings = {
          clinic_id: targetClinicId,
          clinic_display_name:
            clinicSettings?.clinic_display_name ?? clinic?.name ?? null,
          clinic_address:
            clinicSettings?.clinic_address ?? clinic?.address ?? null,
          clinic_logo_url: clinicSettings?.clinic_logo_url ?? null,
          whatsapp_number: clinicSettings?.whatsapp_number ?? null,
          whatsapp_app_type: clinicSettings?.whatsapp_app_type ?? 'auto',
          whatsapp_reminder_template:
            clinicSettings?.whatsapp_reminder_template ??
            DEFAULT_WHATSAPP_REMINDER_TEMPLATE,
          is_lifetime: json.subscription.is_lifetime,
          subscription_status: json.subscription.subscription_status,
          subscription_plan_label: json.subscription.subscription_plan_label,
          subscription_code_used: json.subscription.subscription_code_used,
          subscription_started_at: json.subscription.subscription_started_at,
          subscription_expires_at: json.subscription.subscription_expires_at,
          updated_at: new Date().toISOString(),
        };
        setClinicSettings(nextSettings);
        setStoredJson(`mb_clinic_settings_${targetClinicId}`, nextSettings);
      }

      setDailySubWarningOpen(false);
      showToast('تم تفعيل وتجديد اشتراك العيادة بنجاح');
    },
    [
      clinic?.address,
      clinic?.id,
      clinic?.name,
      clinicSettings,
      currentProfile?.clinic_id,
      session?.access_token,
      showToast,
    ]
  );

  const handleConfirmAction = useCallback(
    async (
      type: 'appointment' | 'invoice' | 'payment' | 'inventory_purchase',
      id: string,
      patientId?: string
    ) => {
      const clinicId = currentProfile?.clinic_id ?? clinic?.id;
      const userId = session?.user?.id;
      if (!clinicId || !userId) return;

      const nowIso = new Date().toISOString();
      const userName = currentProfile?.full_name || userEmail || 'عضو العيادة';

      if (type === 'payment') {
        if (!patientId) return;
        const updatedList = updatePatientPaymentAck(
          clinicId,
          patientId,
          id,
          userId,
          userName
        );
        const targetPayment = updatedList.find((p) => p.id === id);
        if (targetPayment) {
          setClinicPayments((prev) =>
            prev.map((p) => (p.id === id ? targetPayment : p))
          );
          broadcastClinicSync('payment_upsert', {
            payment: targetPayment,
            senderId: userId,
          });
        }
        showToast('تم تأكيد استلام إشعار الدفعة');
        return;
      }

      if (type === 'inventory_purchase') {
        const updatedPurchases = updateInventoryPurchaseAckLocal(
          clinicId,
          id,
          userId,
          userName
        );
        const targetPurchase = updatedPurchases.find((p) => p.id === id);
        try {
          await supabase
            .from('clinic_inventory_purchases')
            .update({
              ack_status: 'confirmed',
              acknowledged_by: userId,
              acknowledged_at: nowIso,
            })
            .eq('id', id);
        } catch {
          // Ignore if table doesn't exist
        }
        setInventoryPurchases((prev) =>
          prev.map((p) =>
            p.id === id
              ? {
                  ...p,
                  ack_status: 'confirmed',
                  acknowledged_by: userId,
                  acknowledged_by_name: userName,
                  acknowledged_at: nowIso,
                }
              : p
          )
        );
        const updatedMeta: ActionConfirmationMeta = {
          created_by: targetPurchase?.created_by || '',
          created_by_name: targetPurchase?.created_by_name || null,
          created_by_role: targetPurchase?.created_by_role || null,
          ack_status: 'confirmed',
          acknowledged_by: userId,
          acknowledged_by_name: userName,
          acknowledged_at: nowIso,
        };
        setAckMetaMap(
          saveAckMetaEntry(clinicId, `inventory_purchase:${id}`, updatedMeta)
        );
        if (targetPurchase) {
          broadcastClinicSync('inventory_purchase_upsert', {
            purchase: targetPurchase,
            senderId: userId,
          });
        }
        broadcastClinicSync('ack_update', {
          key: `inventory_purchase:${id}`,
          meta: updatedMeta,
          senderId: userId,
        });
        showToast('تم تأكيد استلام فاتورة المشتريات');
        return;
      }

      const table = type === 'appointment' ? 'appointments' : 'invoices';
      const existingRecord =
        type === 'appointment'
          ? appointments.find((a) => a.id === id)
          : invoices.find((i) => i.id === id);

      const resolvedExisting = existingRecord
        ? resolveRecordAckMeta(existingRecord, type, ackMetaMap, profileMap)
        : null;

      const updatedMeta: ActionConfirmationMeta = {
        created_by: resolvedExisting?.created_by || '',
        created_by_name: resolvedExisting?.created_by_name || null,
        created_by_role: resolvedExisting?.created_by_role || null,
        ack_status: 'confirmed',
        acknowledged_by: userId,
        acknowledged_by_name: userName,
        acknowledged_at: nowIso,
      };

      markLocalMutation(table, id);
      try {
        await stripMissingAckColumnsAndExecute(
          table,
          'update',
          {
            ack_status: 'confirmed',
            acknowledged_by: userId,
            acknowledged_at: nowIso,
          },
          id
        );
      } catch {
        // Proceed with local + broadcast sync when DB columns are absent
      }

      if (type === 'appointment') {
        setAppointments((prev) =>
          prev.map((a) =>
            a.id === id
              ? {
                  ...a,
                  ack_status: 'confirmed',
                  acknowledged_by: userId,
                  acknowledged_at: nowIso,
                }
              : a
          )
        );
      } else {
        setInvoices((prev) =>
          prev.map((i) =>
            i.id === id
              ? {
                  ...i,
                  ack_status: 'confirmed',
                  acknowledged_by: userId,
                  acknowledged_at: nowIso,
                }
              : i
          )
        );
      }

      setAckMetaMap(saveAckMetaEntry(clinicId, `${type}:${id}`, updatedMeta));
      broadcastClinicSync('ack_update', {
        key: `${type}:${id}`,
        meta: updatedMeta,
        senderId: userId,
      });
      showToast('تم تأكيد الإجراء بنجاح');
    },
    [
      ackMetaMap,
      appointments,
      broadcastClinicSync,
      clinic?.id,
      currentProfile?.clinic_id,
      currentProfile?.full_name,
      invoices,
      markLocalMutation,
      profileMap,
      session?.user?.id,
      showToast,
      stripMissingAckColumnsAndExecute,
      userEmail,
    ]
  );

  const handleRecordPatientPayment = useCallback(
    async (params: {
      patientId: string;
      amount: number;
      currency: 'ل.س' | 'USD';
      notes?: string;
      isFullSettlement?: boolean;
    }): Promise<PatientPayment> => {
      const clinicId = await ensureClinicId();
      const userId = session?.user?.id || '';
      const paymentId =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `pay-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      const nowIso = new Date().toISOString();
      const actorName = currentProfile?.full_name || userEmail || null;
      const initialAckStatus: AckStatus = doubleConfirmationEnabled
        ? 'pending'
        : 'confirmed';

      const payment: PatientPayment = {
        id: paymentId,
        clinic_id: clinicId,
        patient_id: params.patientId,
        amount: Math.max(0, Number(params.amount) || 0),
        currency: params.currency,
        notes: params.notes?.trim() || null,
        is_full_settlement: Boolean(params.isFullSettlement),
        created_by: userId || null,
        created_by_name: actorName,
        created_by_role: currentProfile?.role || 'staff',
        ack_status: initialAckStatus,
        acknowledged_by: doubleConfirmationEnabled ? null : userId || null,
        acknowledged_by_name: doubleConfirmationEnabled ? null : actorName,
        acknowledged_at: doubleConfirmationEnabled ? null : nowIso,
        created_at: nowIso,
      };

      savePatientPaymentEntry(clinicId, payment);
      setClinicPayments((prev) => [payment, ...prev]);

      // Allocate payment across patient's unpaid/partial invoices of the matching currency
      const invCurrencyMap = getStoredJson<Record<string, string>>(
        INVOICE_CURRENCY_KEY,
        {}
      );
      const patientCurrencyInvoices = invoices
        .filter(
          (inv) =>
            inv.patient_id === params.patientId &&
            normalizeCurrency(invCurrencyMap[inv.id]) === params.currency &&
            inv.status !== 'paid'
        )
        .sort(
          (a, b) =>
            new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        );

      let remainingToAllocate = payment.amount;
      for (const inv of patientCurrencyInvoices) {
        const total = Number(inv.total_amount) || 0;
        const paid = Number(inv.paid_amount) || 0;
        const needed = Math.max(0, total - paid);

        let nextPaid = paid;
        let nextStatus: InvoiceStatus = inv.status;

        if (params.isFullSettlement) {
          const applied = Math.min(needed, remainingToAllocate);
          nextPaid = Math.min(total, paid + applied);
          remainingToAllocate = Math.max(0, remainingToAllocate - applied);
          nextStatus = 'paid';
        } else {
          if (remainingToAllocate <= 0) break;
          const applied = Math.min(needed, remainingToAllocate);
          if (applied <= 0) continue;
          nextPaid = paid + applied;
          remainingToAllocate -= applied;
          nextStatus = nextPaid >= total ? 'paid' : 'partial';
        }

        markLocalMutation('invoices', inv.id);
        const {data, error} = await supabase
          .from('invoices')
          .update({paid_amount: nextPaid, status: nextStatus})
          .eq('id', inv.id)
          .select()
          .single();
        if (!error && data) {
          setInvoices((prev) => prev.map((x) => (x.id === inv.id ? data : x)));
        }
      }

      broadcastClinicSync('payment_upsert', {
        payment,
        senderId: userId,
      });

      showToast(
        doubleConfirmationEnabled
          ? params.isFullSettlement
            ? 'تم تسديد كامل حساب المريض وإرسال تنبيه التأكيد'
            : 'تم تسجيل الدفعة وإرسال تنبيه التأكيد'
          : params.isFullSettlement
          ? 'تم تسديد كامل حساب المريض بنجاح'
          : 'تم تسجيل الدفعة بنجاح'
      );
      return payment;
    },
    [
      broadcastClinicSync,
      currentProfile?.full_name,
      currentProfile?.role,
      doubleConfirmationEnabled,
      ensureClinicId,
      invoices,
      markLocalMutation,
      session?.user?.id,
      showToast,
      userEmail,
    ]
  );

  const upcoming1hAppointments = useMemo(
    () => getUpcoming1HourAppointments(appointments, nowMs),
    [appointments, nowMs]
  );

  const patientMap = useMemo(
    () => new Map(patients.map((p) => [p.id, p])),
    [patients]
  );

  const pendingConfirmations = useMemo(() => {
    const items: {
      key: string;
      type: 'appointment' | 'invoice' | 'payment' | 'inventory_purchase';
      id: string;
      patientId: string;
      title: string;
      subtitle: string;
      creatorName: string;
      createdAt: string;
    }[] = [];
    const uid = session?.user?.id;
    const role = currentProfile?.role;
    if (!doubleConfirmationEnabled || !uid) return items;

    if (isOwner || currentMemberPermissions.can_manage_appointments) {
      for (const appt of appointments) {
        const meta = resolveRecordAckMeta(
          appt,
          'appointment',
          ackMetaMap,
          profileMap
        );
        if (canUserConfirmAction(meta, uid, role)) {
          const pName = patientMap.get(appt.patient_id)?.full_name || 'مريض';
          items.push({
            key: `appointment:${appt.id}`,
            type: 'appointment',
            id: appt.id,
            patientId: appt.patient_id,
            title: `موعد جديد — ${pName}`,
            subtitle: `${formatTimeAr(appt.appointment_time)}${
              appt.reason ? ` · ${appt.reason}` : ''
            }`,
            creatorName: meta?.created_by_name || 'عضو العيادة',
            createdAt: appt.created_at,
          });
        }
      }
    }

    if (isOwner || currentMemberPermissions.can_manage_payments) {
      for (const inv of invoices) {
        const meta = resolveRecordAckMeta(inv, 'invoice', ackMetaMap, profileMap);
        if (canUserConfirmAction(meta, uid, role)) {
          const pName = patientMap.get(inv.patient_id)?.full_name || 'مريض';
          const invCur = normalizeCurrency(
            getStoredJson<Record<string, string>>(INVOICE_CURRENCY_KEY, {})[inv.id]
          );
          items.push({
            key: `invoice:${inv.id}`,
            type: 'invoice',
            id: inv.id,
            patientId: inv.patient_id,
            title: `بند / فاتورة — ${pName}`,
            subtitle: `${inv.description || 'معالجة سنية'} · ${formatCurrency(
              inv.total_amount,
              invCur
            )}`,
            creatorName: meta?.created_by_name || 'عضو العيادة',
            createdAt: inv.created_at,
          });
        }
      }

      for (const pay of clinicPayments) {
        const creatorProf = pay.created_by ? profileMap.get(pay.created_by) : undefined;
        const meta: ActionConfirmationMeta = {
          created_by: pay.created_by || '',
          created_by_name: pay.created_by_name || creatorProf?.full_name || null,
          created_by_role: pay.created_by_role || creatorProf?.role || null,
          ack_status: pay.ack_status,
          acknowledged_by: pay.acknowledged_by,
          acknowledged_by_name: pay.acknowledged_by_name || null,
          acknowledged_at: pay.acknowledged_at,
        };
        if (canUserConfirmAction(meta, uid, role)) {
          const pName = patientMap.get(pay.patient_id)?.full_name || 'مريض';
          items.push({
            key: `payment:${pay.id}`,
            type: 'payment',
            id: pay.id,
            patientId: pay.patient_id,
            title: `${pay.is_full_settlement ? 'تسديد كامل الحساب' : 'دفعة مالية'} — ${pName}`,
            subtitle: `${formatCurrency(pay.amount, pay.currency)}${
              pay.notes ? ` · ${pay.notes}` : ''
            }`,
            creatorName: meta.created_by_name || 'عضو العيادة',
            createdAt: pay.created_at,
          });
        }
      }
    }

    if (isOwner || currentMemberPermissions.can_view_inventory) {
      for (const purchase of inventoryPurchases) {
        const meta = resolveRecordAckMeta(
          purchase,
          'inventory_purchase',
          ackMetaMap,
          profileMap
        );
        if (canUserConfirmAction(meta, uid, role)) {
          const linkedItem = inventory.find(
            (i) => i.id === purchase.inventory_item_id
          );
          const itemLabel =
            purchase.item_name || linkedItem?.item_name || 'مادة مستودع';
          const unitLabel = linkedItem?.unit || 'وحدة';
          items.push({
            key: `inventory_purchase:${purchase.id}`,
            type: 'inventory_purchase',
            id: purchase.id,
            patientId: '',
            title: `شراء مادة — ${itemLabel}`,
            subtitle: `+${purchase.quantity_added} ${unitLabel}${
              isOwner
                ? ` · ${formatCurrency(
                    purchase.total_price,
                    normalizeCurrency(purchase.currency)
                  )}`
                : ''
            }`,
            creatorName: meta?.created_by_name || 'عضو العيادة',
            createdAt: purchase.created_at,
          });
        }
      }
    }

    return items.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [
    ackMetaMap,
    appointments,
    clinicPayments,
    currentMemberPermissions.can_manage_appointments,
    currentMemberPermissions.can_manage_payments,
    currentMemberPermissions.can_view_inventory,
    currentProfile?.role,
    doubleConfirmationEnabled,
    inventory,
    inventoryPurchases,
    invoices,
    isOwner,
    patientMap,
    profileMap,
    session?.user?.id,
  ]);

  const getStepBackLabel = useCallback(
    (
      tab: NavTab,
      opts?: {
        profileTab?: ProfileTabId;
        settingsSec?: SettingsSectionId | null;
        invTab?: InventorySubTab;
      }
    ): string => {
      switch (tab) {
        case 'dashboard':
          return 'رجوع إلى لوحة التحكم';
        case 'patients':
          return 'رجوع إلى المرضى';
        case 'patient_profile':
          return opts?.profileTab === 'billing_payments'
            ? 'رجوع إلى الحساب والدفعات'
            : 'رجوع إلى ملف المريض';
        case 'dental_chart':
          return 'رجوع إلى مخطط الأسنان';
        case 'appointments':
          return 'رجوع إلى المواعيد';
        case 'invoices':
          return 'رجوع إلى الفواتير';
        case 'lab_orders':
          return 'رجوع إلى طلبات المعمل';
        case 'lab_payments':
          return 'رجوع إلى دفعات المخابر';
        case 'inventory':
          return opts?.invTab === 'stocktaking'
            ? 'رجوع إلى جرد المستودع'
            : 'رجوع إلى المخزون';
        case 'financial_report':
          return 'رجوع إلى الجرد والمرابح';
        case 'ai_assistant':
          return 'رجوع إلى المساعد الذكي';
        case 'settings':
          return opts?.settingsSec ? 'رجوع إلى قسم الإعدادات' : 'رجوع إلى الإعدادات';
        default:
          return 'رجوع';
      }
    },
    []
  );

  const pushCurrentSnapshotToHistory = useCallback(() => {
    const entry = {
      tab: activeTab,
      patientId:
        activeTab === 'patient_profile' ? profilePatientId : selectedPatientId,
      profileTab:
        activeTab === 'patient_profile' ? profileActiveTab : undefined,
      settingsSection:
        activeTab === 'settings' ? settingsSection : undefined,
      inventorySubTab:
        activeTab === 'inventory' ? inventorySubTab : undefined,
      label: getStepBackLabel(activeTab, {
        profileTab: profileActiveTab,
        settingsSec: settingsSection,
        invTab: inventorySubTab,
      }),
    };

    setHistoryStack((prev) => {
      const top = prev[prev.length - 1];
      if (
        top &&
        top.tab === entry.tab &&
        top.patientId === entry.patientId &&
        top.profileTab === entry.profileTab &&
        top.settingsSection === entry.settingsSection &&
        top.inventorySubTab === entry.inventorySubTab
      ) {
        return prev;
      }
      return [...prev.slice(-39), entry];
    });
  }, [
    activeTab,
    getStepBackLabel,
    inventorySubTab,
    profileActiveTab,
    profilePatientId,
    selectedPatientId,
    settingsSection,
  ]);

  const navigateTopLevel = useCallback(
    (
      nextTab: NavTab,
      options?: {
        settingsSection?: SettingsSectionId | null;
        inventorySubTab?: InventorySubTab;
      }
    ) => {
      const targetSettingsSection =
        options?.settingsSection !== undefined ? options.settingsSection : null;
      const targetInventorySubTab =
        options?.inventorySubTab !== undefined
          ? options.inventorySubTab
          : 'stock';

      const sameLocation =
        activeTab === nextTab &&
        (nextTab !== 'settings' || settingsSection === targetSettingsSection) &&
        (nextTab !== 'inventory' || inventorySubTab === targetInventorySubTab);

      if (!sameLocation) {
        pushCurrentSnapshotToHistory();
      }

      if (nextTab === 'settings') {
        setSettingsSection(targetSettingsSection);
      } else {
        setSettingsSection(null);
      }

      if (nextTab === 'inventory') {
        setInventorySubTab(targetInventorySubTab);
      }

      setActiveTab(nextTab);
      setMoreSheetOpen(false);
      setNotificationsOpen(false);
    },
    [activeTab, inventorySubTab, pushCurrentSnapshotToHistory, settingsSection]
  );

  const handleOpenPatientProfile = useCallback(
    (patientId: string, resetTab = true) => {
      if (
        activeTab !== 'patient_profile' ||
        profilePatientId !== patientId
      ) {
        pushCurrentSnapshotToHistory();
      }
      if (resetTab) {
        setProfileActiveTab('treatment_chart');
      }
      setProfilePatientId(patientId);
      setSelectedPatientId(patientId);
      setActiveTab('patient_profile');
      setNotificationsOpen(false);
    },
    [activeTab, profilePatientId, pushCurrentSnapshotToHistory]
  );

  const handleOpenDentalChart = useCallback(
    (patientId: string) => {
      if (activeTab !== 'dental_chart' || selectedPatientId !== patientId) {
        pushCurrentSnapshotToHistory();
      }
      setSelectedPatientId(patientId);
      setActiveTab('dental_chart');
      setNotificationsOpen(false);
    },
    [activeTab, pushCurrentSnapshotToHistory, selectedPatientId]
  );

  const handleProfileTabChange = useCallback(
    (nextProfileTab: ProfileTabId) => {
      if (nextProfileTab === profileActiveTab) return;
      pushCurrentSnapshotToHistory();
      setProfileActiveTab(nextProfileTab);
    },
    [profileActiveTab, pushCurrentSnapshotToHistory]
  );

  const handleSettingsSectionChange = useCallback(
    (nextSection: SettingsSectionId | null) => {
      if (nextSection === settingsSection) return;
      pushCurrentSnapshotToHistory();
      setSettingsSection(nextSection);
    },
    [pushCurrentSnapshotToHistory, settingsSection]
  );

  const handleInventorySubTabChange = useCallback(
    (nextSubTab: InventorySubTab) => {
      if (nextSubTab === inventorySubTab) return;
      pushCurrentSnapshotToHistory();
      setInventorySubTab(nextSubTab);
    },
    [inventorySubTab, pushCurrentSnapshotToHistory]
  );

  const handleStepBack = useCallback(() => {
    if (historyStack.length > 0) {
      const prevEntry = historyStack[historyStack.length - 1];
      setHistoryStack((stack) => stack.slice(0, -1));
      if (prevEntry.patientId) {
        setSelectedPatientId(prevEntry.patientId);
        if (prevEntry.tab === 'patient_profile') {
          setProfilePatientId(prevEntry.patientId);
        }
      }
      if (prevEntry.profileTab) {
        setProfileActiveTab(prevEntry.profileTab);
      }
      setSettingsSection(prevEntry.settingsSection ?? null);
      if (prevEntry.inventorySubTab) {
        setInventorySubTab(prevEntry.inventorySubTab);
      }
      setActiveTab(prevEntry.tab);
      setMoreSheetOpen(false);
      setNotificationsOpen(false);
      return;
    }
    if (activeTab === 'settings' && settingsSection !== null) {
      setSettingsSection(null);
      return;
    }
    if (activeTab === 'dental_chart' && profilePatientId) {
      setActiveTab('patient_profile');
      return;
    }
    if (activeTab === 'patient_profile') {
      setActiveTab('patients');
      return;
    }
    setActiveTab('dashboard');
  }, [activeTab, historyStack, profilePatientId, settingsSection]);

  const handleMark1hAppointment = useCallback(
    (updated: Appointment) => {
      markLocalMutation('appointments', updated.id);
      setAppointments((prev) =>
        prev.map((a) => (a.id === updated.id ? updated : a))
      );
    },
    [markLocalMutation]
  );

  const handleTrigger1hReminder = useCallback(
    async (appt: Appointment) => {
      const patient = appt.patient || patientMap.get(appt.patient_id);
      const diffMs = new Date(appt.appointment_time).getTime() - Date.now();
      const remainingMinutes = Math.max(0, Math.ceil(diffMs / 60000));
      markLocalMutation('appointments', appt.id);
      const {updated, pushDisplayed} = await dispatchOneHourAppointmentReminder({
        appointment: appt,
        patient,
        clinicName: clinicDisplayName,
        remainingMinutes,
        force: true,
      });
      setAppointments((prev) =>
        prev.map((a) => (a.id === updated.id ? updated : a))
      );
      showToast(
        pushDisplayed
          ? 'تم إرسال إشعار التذكير قبل ساعة وتحديث حالة الموعد'
          : 'تم تسجيل إرسال تذكير الساعة للموعد'
      );
    },
    [clinicDisplayName, markLocalMutation, patientMap, showToast]
  );

  useOneHourAppointmentReminders({
    enabled: Boolean(authChecked && session && !loading && reminder1hEnabled),
    appointments,
    patients,
    clinicName: clinicDisplayName,
    nowMs,
    onBeforeMark: (apptId) => markLocalMutation('appointments', apptId),
    onAppointmentMarked: handleMark1hAppointment,
    onInAppReminder: ({appointment, patientName, remainingMinutes}) => {
      const remainingLabel =
        remainingMinutes <= 1 ? 'يبدأ الآن' : `متبقي ${remainingMinutes} دقيقة`;
      showRealtimeNotice({
        title: `تذكير موعد خلال ساعة (${remainingLabel})`,
        body: `${patientName} · الساعة ${formatTimeAr(
          appointment.appointment_time
        )}${appointment.reason ? ` — ${appointment.reason}` : ''}`,
        tab: 'appointments',
        patientId: appointment.patient_id,
      });
    },
  });

  const lowStockCount = useMemo(
    () =>
      inventory.filter((i) => Number(i.quantity) < Number(i.min_threshold))
        .length,
    [inventory]
  );

  const totalAlertCount =
    pendingConfirmations.length +
    upcoming1hAppointments.length +
    notificationHistory.length;

  // Initial auth loading splash
  if (!authChecked) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4"
      >
        <img
          src="/icon.svg"
          alt="MB Clinic"
          className="w-12 h-12 rounded-2xl mb-3 animate-pulse"
        />
        <p className="text-sm font-medium text-slate-500">جاري التحقق من الجلسة...</p>
      </div>
    );
  }

  // Multi-Clinic Auth & Onboarding Gate
  if (!session || onboardingBusy) {
    return (
      <LoginView
        onSuccess={loadAllData}
        onOnboardingStart={() => setOnboardingBusy(true)}
        onOnboardingEnd={() => setOnboardingBusy(false)}
      />
    );
  }

  // Fallback Clinic Setup Gate for authenticated users without a clinic_id
  if (!loading && (!currentProfile || !currentProfile.clinic_id)) {
    return (
      <ClinicOnboardingView
        userEmail={userEmail}
        defaultFullName={
          currentProfile?.full_name ||
          (session.user.user_metadata?.full_name as string | undefined) ||
          ''
        }
        onSuccess={loadAllData}
        onSignOut={handleSignOut}
      />
    );
  }

  // Expired Subscription Renewal Gate — NEVER deletes clinic data
  if (!loading && currentProfile?.clinic_id && subscriptionInfo.isExpired) {
    return (
      <SubscriptionExpiredScreen
        clinicName={clinicDisplayName}
        userEmail={userEmail}
        isOwner={isOwner}
        subscription={subscriptionInfo}
        onActivateCode={handleActivateSubscriptionCode}
        onSignOut={handleSignOut}
      />
    );
  }

  const visibleNavItems = NAV_ITEMS.filter((item) => isTabAllowed(item.id)).map(
    (item) =>
      item.id === 'settings' && !isOwner
        ? {...item, label: 'الإعدادات والحساب'}
        : item
  );

  const mobilePrimaryTabs = (
    [
      {id: 'dashboard' as const, label: 'الرئيسية', icon: LayoutDashboard},
      {id: 'patients' as const, label: 'المرضى', icon: Users},
      {id: 'appointments' as const, label: 'المواعيد', icon: Calendar},
      {id: 'dental_chart' as const, label: 'الأسنان', icon: Stethoscope},
      {id: 'ai_assistant' as const, label: 'المساعد', icon: Bot},
    ] as const
  ).filter((tab) => isTabAllowed(tab.id));

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Sidebar (RTL Right Side) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:right-0 bg-white border-l border-slate-200 z-30">
        <div className="h-16 px-5 border-b border-slate-100 flex items-center gap-3 shrink-0">
          <img
            src="/icon.svg"
            alt="شعار MB Clinic"
            className="w-9 h-9 rounded-xl shrink-0"
          />
          <div className="min-w-0">
            <span className="block text-base font-bold text-slate-900 truncate">
              {clinicDisplayName}
            </span>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {visibleNavItems.map((item) => {
            const active =
              activeTab === item.id ||
              (item.id === 'patients' && activeTab === 'patient_profile');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTopLevel(item.id)}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-teal-50 text-teal-800 font-semibold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span className={active ? 'text-teal-600' : 'text-slate-400'}>
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'inventory' && lowStockCount > 0 && (
                  <span className="text-[11px] font-mono font-bold text-rose-700 tabular-nums">
                    {lowStockCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-100 space-y-2 shrink-0">
          <div className="px-2 py-1">
            <p className="text-xs font-semibold text-slate-900 truncate">
              {currentProfile?.full_name || userEmail || 'عضو العيادة'}
            </p>
            <p className="text-[11px] font-medium text-teal-700 truncate">
              {isOwner ? 'مالك العيادة' : currentProfile?.job_title || 'طاقم العيادة'}
            </p>
            {userEmail && (
              <p className="text-[11px] font-mono text-slate-400 truncate">
                {userEmail}
              </p>
            )}
          </div>
          <PWAInstallButton />
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50/70 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition-colors flex items-center justify-center gap-2"
          >
            <LogOut className="w-4 h-4" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pr-64 flex flex-col min-w-0 pb-20 lg:pb-8">
        {/* Top Header */}
        <header className="sticky top-0 z-20 h-14 lg:h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/icon.svg"
              alt="MB Clinic"
              className="w-8 h-8 rounded-lg lg:hidden shrink-0"
            />
            <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">
              {activeTab === 'settings' && !isOwner
                ? 'إعدادات العيادة والحساب'
                : PAGE_TITLES[activeTab]}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0 relative">
            <div className="lg:hidden">
              <PWAInstallButton compact />
            </div>

            {/* Notifications & 1-Hour Appointment Reminders Button */}
            <button
              type="button"
              onClick={() => setNotificationsOpen((prev) => !prev)}
              aria-label="الإشعارات وتنبيهات المواعيد"
              className={`relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border transition-colors ${
                upcoming1hAppointments.length > 0
                  ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {upcoming1hAppointments.length > 0 ? (
                <BellRing className="w-4 h-4" />
              ) : (
                <Bell className="w-4 h-4" />
              )}
              {totalAlertCount > 0 && (
                <span
                  className={`absolute -top-1.5 -left-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-mono font-bold text-white flex items-center justify-center tabular-nums ${
                    upcoming1hAppointments.length > 0 ? 'bg-amber-600' : 'bg-teal-600'
                  }`}
                >
                  {totalAlertCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={loadAllData}
              aria-label="تحديث البيانات"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {/* Notifications Dropdown Panel */}
            {notificationsOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setNotificationsOpen(false)}
                />
                <div className="fixed sm:absolute top-16 sm:top-12 left-3 right-3 sm:right-auto sm:left-0 sm:w-96 z-40 rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden max-h-[75vh] flex flex-col">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
                    <div className="flex items-center gap-2">
                      <BellRing className="w-4 h-4 text-teal-600" />
                      <h2 className="text-sm font-bold text-slate-900">
                        مركز الإشعارات والتنبيهات
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNotificationsOpen(false)}
                      aria-label="إغلاق مركز الإشعارات"
                      className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="overflow-y-auto divide-y divide-slate-100">
                    {/* Two-Party Pending Confirmations */}
                    {pendingConfirmations.length > 0 && (
                      <div className="p-3.5 space-y-2.5 bg-teal-50/40">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-teal-900">
                            إجراءات بانتظار تأكيدك ({pendingConfirmations.length})
                          </span>
                        </div>
                        <div className="space-y-2">
                          {pendingConfirmations.slice(0, 8).map((item) => (
                            <div
                              key={item.key}
                              className="rounded-xl border border-teal-200 bg-white p-3 space-y-2"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-slate-900 truncate">
                                    {item.title}
                                  </p>
                                  <p className="text-[11px] text-slate-600 mt-0.5 truncate">
                                    {item.subtitle}
                                  </p>
                                  <p className="text-[10px] text-slate-400 mt-0.5">
                                    بواسطة: {item.creatorName} · {formatTimeAr(item.createdAt)}
                                  </p>
                                </div>
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-amber-50 text-amber-800 shrink-0">
                                  بانتظار التأكيد
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleConfirmAction(
                                      item.type,
                                      item.id,
                                      item.patientId
                                    )
                                  }
                                  className="min-h-[32px] px-3 py-1 rounded-lg bg-teal-600 text-white text-[11px] font-semibold hover:bg-teal-700 inline-flex items-center gap-1"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>تأكيد</span>
                                </button>
                                {item.type === 'inventory_purchase' ? (
                                  <button
                                    type="button"
                                    onClick={() => navigateTopLevel('inventory')}
                                    className="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 text-[11px] font-medium hover:bg-slate-50"
                                  >
                                    المخزون
                                  </button>
                                ) : (
                                  item.patientId && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleOpenPatientProfile(item.patientId)
                                      }
                                      className="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 text-[11px] font-medium hover:bg-slate-50"
                                    >
                                      ملف المريض
                                    </button>
                                  )
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Upcoming 1-Hour Appointments */}
                    <div className="p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-amber-900">
                          مواعيد خلال 60 دقيقة ({upcoming1hAppointments.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => navigateTopLevel('appointments')}
                          className="text-[11px] font-semibold text-teal-700 hover:underline"
                        >
                          جدول المواعيد
                        </button>
                      </div>

                      {upcoming1hAppointments.length === 0 ? (
                        <p className="text-xs text-slate-500 py-2">
                          لا توجد مواعيد مجدولة خلال الساعة القادمة.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {upcoming1hAppointments.map(
                            ({appointment, remainingMinutes}) => {
                              const patient =
                                appointment.patient ||
                                patientMap.get(appointment.patient_id);
                              return (
                                <div
                                  key={appointment.id}
                                  className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <p className="text-xs font-bold text-slate-900 truncate">
                                        {patient?.full_name || 'مريض غير معروف'}
                                      </p>
                                      <p className="text-[11px] text-slate-600 mt-0.5 flex items-center gap-1.5 tabular-nums">
                                        <Clock className="w-3 h-3 text-teal-600 shrink-0" />
                                        <span>
                                          {formatTimeAr(appointment.appointment_time)}
                                        </span>
                                      </p>
                                    </div>
                                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-amber-200/80 text-amber-950 tabular-nums shrink-0">
                                      {remainingMinutes <= 1
                                        ? 'الآن'
                                        : `متبقي ${remainingMinutes} د`}
                                    </span>
                                  </div>

                                  {appointment.reason && (
                                    <p className="text-[11px] text-slate-700 bg-white/80 rounded-lg px-2.5 py-1.5 border border-amber-100">
                                      {appointment.reason}
                                    </p>
                                  )}

                                  <div className="flex items-center flex-wrap gap-1.5 pt-0.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleOpenPatientProfile(
                                          appointment.patient_id
                                        )
                                      }
                                      className="px-2.5 py-1 rounded-lg bg-teal-600 text-white text-[11px] font-medium hover:bg-teal-700 inline-flex items-center gap-1"
                                    >
                                      <UserCheck className="w-3 h-3" />
                                      <span>ملف المريض</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => navigateTopLevel('appointments')}
                                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 text-[11px] font-medium hover:bg-slate-50"
                                    >
                                      المواعيد
                                    </button>
                                    {!appointment.reminder_1h_sent ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleTrigger1hReminder(appointment)
                                        }
                                        className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-[11px] font-medium hover:bg-amber-700"
                                      >
                                        إرسال تذكير
                                      </button>
                                    ) : (
                                      <span className="text-[10px] font-semibold text-emerald-700 px-1.5">
                                        ✓ تم التذكير
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            }
                          )}
                        </div>
                      )}
                    </div>

                    {/* Recent Realtime Alerts */}
                    <div className="p-3.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-700">
                          آخر التنبيهات اللحظية
                        </span>
                        {notificationHistory.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setNotificationHistory([])}
                            className="text-[11px] text-slate-400 hover:text-slate-600"
                          >
                            مسح الكل
                          </button>
                        )}
                      </div>

                      {notificationHistory.length === 0 ? (
                        <p className="text-xs text-slate-400 py-1">
                          لا توجد تنبيهات لحظية حديثة.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {notificationHistory.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => {
                                if (item.patientId && item.tab === 'patient_profile') {
                                  handleOpenPatientProfile(item.patientId, true);
                                } else {
                                  if (item.patientId) {
                                    setProfilePatientId(item.patientId);
                                    setSelectedPatientId(item.patientId);
                                  }
                                  navigateTopLevel(item.tab);
                                }
                              }}
                              className="w-full text-right rounded-xl p-2.5 hover:bg-slate-50 border border-slate-100 transition-colors"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-slate-900">
                                  {item.title}
                                </span>
                                <span className="text-[10px] text-slate-400 tabular-nums">
                                  {formatTimeAr(item.createdAt)}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">
                                {item.body}
                              </p>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </header>

        {/* Page Body */}
        <main className="flex-1 w-full max-w-7xl mx-auto p-4 sm:p-6 space-y-5">
          {historyStack.length > 0 &&
            activeTab !== 'patient_profile' &&
            activeTab !== 'dental_chart' &&
            !(activeTab === 'settings' && settingsSection !== null) && (
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleStepBack}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 hover:border-slate-300 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  <ArrowRight className="w-4 h-4 text-teal-600" />
                  <span>{historyStack[historyStack.length - 1].label}</span>
                </button>
              </div>
            )}

          {errorMsg && (
            <ErrorBanner message={errorMsg} onRetry={loadAllData} />
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              clinicName={clinicDisplayName}
              whatsappSettings={clinicSettings}
              patients={patients}
              appointments={appointments}
              invoices={invoices}
              labOrders={labOrders}
              inventory={inventory}
              labPayments={labPayments}
              inventoryPurchases={inventoryPurchases}
              usdToSyp={usdToSyp}
              isOwner={isOwner}
              loading={loading}
              nowMs={nowMs}
              permissions={currentMemberPermissions}
              pendingConfirmations={pendingConfirmations}
              onConfirmAction={handleConfirmAction}
              subscriptionInfo={subscriptionInfo}
              onOpenSubscriptionSettings={() =>
                navigateTopLevel('settings', {settingsSection: 'subscription'})
              }
              onNavigate={navigateTopLevel}
              onOpenPatientProfile={handleOpenPatientProfile}
              onTrigger1hReminder={handleTrigger1hReminder}
              onMarkWhatsAppReminded={(apptId) =>
                handleToggleWhatsAppReminder(apptId, true, {silent: true})
              }
              onNewAppointment={() => {
                navigateTopLevel('appointments');
                setOpenAppointmentModal(true);
              }}
              onNewPatient={() => {
                navigateTopLevel('patients');
                setOpenPatientModal(true);
              }}
            />
          )}

          {activeTab === 'patients' && isTabAllowed('patients') && (
            <PatientsView
              patients={patients}
              loading={loading}
              onSavePatient={handleSavePatient}
              onDeletePatient={handleDeletePatient}
              onOpenChart={handleOpenDentalChart}
              onOpenProfile={(id) => handleOpenPatientProfile(id, true)}
              externalModalOpen={openPatientModal}
              onCloseExternalModal={() => setOpenPatientModal(false)}
            />
          )}

          {activeTab === 'patient_profile' &&
            isTabAllowed('patient_profile') &&
            (() => {
              const targetPatient = patients.find((p) => p.id === profilePatientId);
              if (!targetPatient) {
                return (
                  <PatientsView
                    patients={patients}
                    loading={loading}
                    onSavePatient={handleSavePatient}
                    onDeletePatient={handleDeletePatient}
                    onOpenChart={handleOpenDentalChart}
                    onOpenProfile={(id) => handleOpenPatientProfile(id, true)}
                    externalModalOpen={openPatientModal}
                    onCloseExternalModal={() => setOpenPatientModal(false)}
                  />
                );
              }
              return (
                <PatientProfileView
                  clinicId={currentProfile?.clinic_id ?? clinic?.id ?? null}
                  clinic={clinic}
                  clinicSettings={clinicSettings}
                  clinicDisplayName={clinicDisplayName}
                  currentUserId={session?.user?.id ?? null}
                  currentUserRole={currentProfile?.role ?? null}
                  canManagePayments={
                    isOwner || currentMemberPermissions.can_manage_payments
                  }
                  canManageAppointments={
                    isOwner || currentMemberPermissions.can_manage_appointments
                  }
                  canViewLab={isOwner || currentMemberPermissions.can_view_lab}
                  canUseAi={isOwner || currentMemberPermissions.can_use_ai}
                  usdToSyp={usdToSyp}
                  patient={targetPatient}
                  invoices={invoices}
                  labOrders={labOrders}
                  appointments={appointments}
                  pricingList={pricingList}
                  chartEntries={chartEntries}
                  patientPayments={clinicPayments.filter(
                    (p) => p.patient_id === targetPatient.id
                  )}
                  ackMetaMap={ackMetaMap}
                  profileMap={profileMap}
                  loadingChart={loadingChart}
                  isOwner={isOwner}
                  doubleConfirmationEnabled={doubleConfirmationEnabled}
                  activeTab={profileActiveTab}
                  onTabChange={handleProfileTabChange}
                  backLabel={
                    historyStack.length > 0
                      ? historyStack[historyStack.length - 1].label
                      : 'رجوع إلى المرضى'
                  }
                  onBack={handleStepBack}
                  onOpenChart={handleOpenDentalChart}
                  onSaveTooth={handleSaveTooth}
                  onResetTooth={handleResetTooth}
                  onSaveInvoice={handleSaveInvoice}
                  onRecordPayment={handleRecordPatientPayment}
                  onConfirmAction={handleConfirmAction}
                  onSaveLabOrder={handleSaveLabOrder}
                  onQuickLabStatus={handleQuickLabStatus}
                  onNotify={showToast}
                  labPayments={labPayments}
                  onSyncLabRecords={handleSyncLabRecords}
                  onOpenLabPayments={
                    isTabAllowed('lab_payments')
                      ? () => navigateTopLevel('lab_payments')
                      : undefined
                  }
                />
              );
            })()}

          {activeTab === 'dental_chart' && isTabAllowed('dental_chart') && (
            <DentalChartView
              patients={patients}
              selectedPatientId={selectedPatientId}
              onSelectPatient={setSelectedPatientId}
              chartEntries={chartEntries}
              pricingList={pricingList}
              isOwner={isOwner}
              canManagePayments={
                isOwner || currentMemberPermissions.can_manage_payments
              }
              loadingChart={loadingChart}
              onBack={
                historyStack.length > 0 || Boolean(profilePatientId)
                  ? handleStepBack
                  : undefined
              }
              backLabel={
                historyStack.length > 0
                  ? historyStack[historyStack.length - 1].label
                  : profilePatientId
                  ? 'رجوع إلى ملف المريض'
                  : 'رجوع'
              }
              onSaveTooth={handleSaveTooth}
              onResetTooth={handleResetTooth}
              onSaveInvoice={handleSaveInvoice}
              onNotify={showToast}
              labOrders={labOrders}
              labPayments={labPayments}
              onSyncLabRecords={handleSyncLabRecords}
              onOpenLabPayments={
                isTabAllowed('lab_payments')
                  ? () => navigateTopLevel('lab_payments')
                  : undefined
              }
            />
          )}

          {activeTab === 'appointments' && isTabAllowed('appointments') && (
            <AppointmentsView
              clinicName={clinicDisplayName}
              whatsappSettings={clinicSettings}
              appointments={appointments}
              patients={patients}
              profiles={effectiveProfiles}
              loading={loading}
              nowMs={nowMs}
              currentUserId={session?.user?.id ?? null}
              currentUserRole={currentProfile?.role ?? null}
              ackMetaMap={ackMetaMap}
              profileMap={profileMap}
              doubleConfirmationEnabled={doubleConfirmationEnabled}
              onConfirmAction={(id, patId) =>
                handleConfirmAction('appointment', id, patId)
              }
              onSaveAppointment={handleSaveAppointment}
              onQuickStatus={handleQuickAppointmentStatus}
              onDeleteAppointment={handleDeleteAppointment}
              onOpenPatientProfile={
                isOwner || currentMemberPermissions.can_view_patients
                  ? handleOpenPatientProfile
                  : undefined
              }
              onTrigger1hReminder={handleTrigger1hReminder}
              whatsappRemindedMap={whatsappRemindedMap}
              manualOverrides={manualOverrideMap}
              onToggleWhatsAppReminder={handleToggleWhatsAppReminder}
              externalModalOpen={openAppointmentModal}
              onCloseExternalModal={() => setOpenAppointmentModal(false)}
            />
          )}

          {activeTab === 'invoices' && isTabAllowed('invoices') && (
            <InvoicesView
              invoices={invoices}
              patients={patients}
              pricingList={pricingList}
              isOwner={isOwner}
              loading={loading}
              currentUserId={session?.user?.id ?? null}
              currentUserRole={currentProfile?.role ?? null}
              ackMetaMap={ackMetaMap}
              profileMap={profileMap}
              doubleConfirmationEnabled={doubleConfirmationEnabled}
              onConfirmAction={(id, patId) =>
                handleConfirmAction('invoice', id, patId)
              }
              onSaveInvoice={handleSaveInvoice}
              onDeleteInvoice={handleDeleteInvoice}
              labOrders={labOrders}
              labPayments={labPayments}
              onSyncLabRecords={handleSyncLabRecords}
              onOpenLabPayments={
                isTabAllowed('lab_payments')
                  ? () => navigateTopLevel('lab_payments')
                  : undefined
              }
            />
          )}

          {activeTab === 'lab_orders' && isTabAllowed('lab_orders') && (
            <LabOrdersView
              labOrders={labOrders}
              patients={patients}
              pricingList={pricingList}
              isOwner={isOwner}
              loading={loading}
              onSaveLabOrder={handleSaveLabOrder}
              onQuickStatus={handleQuickLabStatus}
              onDeleteLabOrder={handleDeleteLabOrder}
            />
          )}

          {activeTab === 'lab_payments' && isTabAllowed('lab_payments') && (
            <LabPaymentsView
              labPayments={labPayments}
              patients={patients}
              dentalChartEntries={clinicChartEntries}
              labOrders={labOrders}
              pricingList={pricingList}
              isOwner={isOwner}
              canViewPatients={
                isOwner || currentMemberPermissions.can_view_patients
              }
              canManagePayments={
                isOwner || currentMemberPermissions.can_manage_payments
              }
              usdToSyp={usdToSyp}
              loading={loading}
              onSaveLabPayment={handleSaveLabPayment}
              onDeleteLabPayment={handleDeleteLabPayment}
              onOpenPatientProfile={
                isOwner || currentMemberPermissions.can_view_patients
                  ? (pid) => handleOpenPatientProfile(pid, true)
                  : undefined
              }
            />
          )}

          {activeTab === 'inventory' && isTabAllowed('inventory') && (
            <InventoryView
              clinicId={currentProfile?.clinic_id ?? clinic?.id ?? null}
              inventory={inventory}
              purchases={inventoryPurchases}
              loading={loading}
              isOwner={isOwner}
              usdToSyp={usdToSyp}
              activeSubTab={inventorySubTab}
              onSubTabChange={handleInventorySubTabChange}
              currentUserId={session?.user?.id ?? null}
              currentUserRole={currentProfile?.role ?? null}
              ackMetaMap={ackMetaMap}
              profileMap={profileMap}
              doubleConfirmationEnabled={doubleConfirmationEnabled}
              onSaveItem={handleSaveInventoryItem}
              onAdjustQuantity={handleAdjustInventoryQuantity}
              onDeleteItem={handleDeleteInventoryItem}
              onRecordPurchase={handleRecordInventoryPurchase}
              onConfirmPurchase={(purchaseId) =>
                handleConfirmAction('inventory_purchase', purchaseId)
              }
              onDeletePurchase={handleDeleteInventoryPurchase}
            />
          )}

          {activeTab === 'financial_report' && isOwner && (
            <FinancialReportView
              invoices={invoices}
              labOrders={labOrders}
              labPayments={labPayments}
              inventory={inventory}
              inventoryPurchases={inventoryPurchases}
              patients={patients}
              usdToSyp={usdToSyp}
              isOwner={isOwner}
              onSaveExchangeRate={handleSaveExchangeRate}
            />
          )}

          {activeTab === 'ai_assistant' && isTabAllowed('ai_assistant') && (
            <AiAssistantView
              clinicId={currentProfile?.clinic_id ?? clinic?.id ?? null}
              clinicDisplayName={clinicDisplayName}
              isOwner={isOwner}
              permissions={currentMemberPermissions}
              patients={patients}
              appointments={appointments}
              invoices={invoices}
              labOrders={labOrders}
              inventory={inventory}
              inventoryPurchases={inventoryPurchases}
              pricingList={pricingList}
              clinicPayments={clinicPayments}
              usdToSyp={usdToSyp}
              onSaveTooth={handleSaveTooth}
              onSaveInvoice={handleSaveInvoice}
              onNotify={showToast}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              clinic={clinic}
              clinicSettings={clinicSettings}
              clinicDisplayName={clinicDisplayName}
              profile={currentProfile}
              teamProfiles={effectiveProfiles}
              invites={clinicInvites}
              userId={session?.user?.id ?? null}
              userEmail={userEmail}
              usdToSyp={usdToSyp}
              pricingList={pricingList}
              loadingPricing={loadingPricing}
              reminder1hEnabled={reminder1hEnabled}
              onToggle1hReminder={handleToggle1hReminder}
              doubleConfirmationEnabled={doubleConfirmationEnabled}
              onToggleDoubleConfirmation={handleToggleDoubleConfirmation}
              onSaveClinic={handleSaveClinic}
              onSaveWhatsAppSettings={handleSaveWhatsAppSettings}
              onCreateInvite={handleCreateInvite}
              onDeleteInvite={handleDeleteInvite}
              onUpdateMemberPermissions={handleUpdateMemberPermissions}
              onSaveExchangeRate={handleSaveExchangeRate}
              onSavePricing={handleSavePricing}
              onDeletePricing={handleDeletePricing}
              onSignOut={handleSignOut}
              onNotifySuccess={showToast}
              subscriptionInfo={subscriptionInfo}
              onActivateSubscriptionCode={handleActivateSubscriptionCode}
              activeSection={settingsSection}
              onSectionChange={handleSettingsSectionChange}
              onStepBack={handleStepBack}
              stepBackLabel={
                historyStack.length > 0
                  ? historyStack[historyStack.length - 1].label
                  : 'رجوع إلى الإعدادات'
              }
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="التنقل الرئيسي"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
      >
        <div className="flex items-center justify-around h-16 px-1">
          {mobilePrimaryTabs.map((tab) => {
            const Icon = tab.icon;
            const active =
              activeTab === tab.id ||
              (tab.id === 'patients' && activeTab === 'patient_profile');
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => navigateTopLevel(tab.id)}
                className={`flex-1 min-w-0 h-full px-0.5 flex flex-col items-center justify-center gap-1 transition-colors ${
                  active ? 'text-teal-600' : 'text-slate-500'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="text-[10px] sm:text-[11px] font-medium whitespace-nowrap truncate max-w-full">
                  {tab.label}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreSheetOpen(true)}
            className={`flex-1 min-w-0 h-full px-0.5 flex flex-col items-center justify-center gap-1 transition-colors ${
              [
                'invoices',
                'lab_orders',
                'lab_payments',
                'inventory',
                'financial_report',
                'settings',
              ].includes(activeTab)
                ? 'text-teal-600'
                : 'text-slate-500'
            }`}
          >
            <MoreHorizontal className="w-5 h-5 shrink-0" />
            <span className="text-[10px] sm:text-[11px] font-medium whitespace-nowrap truncate max-w-full">
              المزيد
            </span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" Bottom Sheet */}
      {moreSheetOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMoreSheetOpen(false);
          }}
        >
          <div className="w-full bg-white rounded-t-3xl p-5 pb-8 space-y-3 border-t border-slate-200 max-h-[85vh] overflow-y-auto">
            <div className="w-10 h-1.5 bg-slate-200 rounded-full mx-auto mb-2" />
            <div className="flex items-center justify-between pb-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  أقسام العيادة الإضافية
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {currentProfile?.full_name || userEmail} ·{' '}
                  {isOwner
                    ? 'مالك العيادة'
                    : currentProfile?.job_title || 'طاقم العيادة'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMoreSheetOpen(false)}
                aria-label="إغلاق"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2">
              {(
                [
                  {id: 'invoices' as const, label: 'الفواتير والمدفوعات', icon: Receipt},
                  {id: 'lab_orders' as const, label: 'طلبات معمل الأسنان', icon: FlaskConical},
                  {id: 'lab_payments' as const, label: 'دفعات المخابر', icon: Coins},
                  {id: 'inventory' as const, label: 'مخزون العيادة', icon: Package},
                  {
                    id: 'financial_report' as const,
                    label: 'جرد الحسابات والمرابح',
                    icon: BarChart3,
                  },
                  {
                    id: 'ai_assistant' as const,
                    label: 'المساعد الذكي للعيادة',
                    icon: Bot,
                  },
                  {
                    id: 'settings' as const,
                    label: isOwner ? 'الإعدادات والأسعار' : 'الإعدادات والفريق',
                    icon: Settings,
                  },
                ] as const
              )
                .filter((item) => isTabAllowed(item.id))
                .map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTopLevel(item.id)}
                    className={`w-full min-h-[48px] px-4 rounded-xl flex items-center justify-between text-sm font-medium ${
                      active
                        ? 'bg-teal-50 text-teal-800'
                        : 'bg-slate-50 text-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-5 h-5 text-teal-600" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'inventory' && lowStockCount > 0 && (
                      <span className="text-xs font-mono font-bold text-rose-600 tabular-nums">
                        {lowStockCount} تنبيه
                      </span>
                    )}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={handleSignOut}
                className="w-full min-h-[48px] px-4 rounded-xl bg-rose-50 text-rose-700 flex items-center gap-3 text-sm font-semibold"
              >
                <LogOut className="w-5 h-5" />
                <span>تسجيل الخروج</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Realtime In-App Staff Notification Toast */}
      {realtimeNotice && (
        <div
          role="status"
          className="fixed top-16 lg:top-20 left-4 right-4 sm:right-auto sm:left-6 sm:w-80 z-50 rounded-2xl bg-white border border-teal-200 shadow-lg p-3.5 flex items-start gap-3"
        >
          <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center shrink-0">
            <BellRing className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-slate-900">
              {realtimeNotice.title}
            </p>
            <p className="text-xs text-slate-600 mt-0.5 line-clamp-2">
              {realtimeNotice.body}
            </p>
            <button
              type="button"
              onClick={() => {
                if (
                  realtimeNotice.patientId &&
                  realtimeNotice.tab === 'patient_profile'
                ) {
                  handleOpenPatientProfile(realtimeNotice.patientId, true);
                } else {
                  if (realtimeNotice.patientId) {
                    setProfilePatientId(realtimeNotice.patientId);
                    setSelectedPatientId(realtimeNotice.patientId);
                  }
                  navigateTopLevel(realtimeNotice.tab);
                }
                setRealtimeNotice(null);
              }}
              className="mt-1.5 text-[11px] font-semibold text-teal-700 hover:underline"
            >
              عرض التفاصيل
            </button>
          </div>
          <button
            type="button"
            onClick={() => setRealtimeNotice(null)}
            aria-label="إغلاق الإشعار"
            className="text-slate-400 hover:text-slate-600 p-1 rounded-lg shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 lg:bottom-6 right-4 lg:right-72 z-50 flex items-center gap-2 rounded-xl bg-slate-900 text-white px-4 py-2.5 text-xs font-medium shadow-lg"
        >
          <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      <DailySubscriptionWarningModal
        open={dailySubWarningOpen}
        clinicName={clinicDisplayName}
        subscription={subscriptionInfo}
        isOwner={isOwner}
        onClose={() => setDailySubWarningOpen(false)}
        onActivateCode={handleActivateSubscriptionCode}
        onGoToSubscriptionSettings={() =>
          navigateTopLevel('settings', {settingsSection: 'subscription'})
        }
      />

      <OfflineIndicator />
    </div>
  );
}
