import React, {useState} from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  MessageCircle,
  Phone,
  ShieldCheck,
  User,
  UserPlus,
} from 'lucide-react';
import {supabase} from '../lib/supabase';
import {
  buildSupportWhatsAppLink,
  isPhoneLikeIdentifier,
  normalizePhoneForClinicAuth,
  phoneToClinicAuthEmail,
  saveCachedClinicSubscription,
  savePendingRegistrationSubscription,
  SUPPORT_WHATSAPP_DISPLAY,
} from '../lib/subscription';
import {OfflineIndicator} from './OfflineIndicator';
import {PWAInstallButton} from './PWAInstallButton';

type AuthMode = 'login' | 'create_clinic' | 'join_clinic';
type RegistrationMethod = 'email' | 'clinic_phone';

interface LoginViewProps {
  onSuccess?: () => void | Promise<void>;
  onOnboardingStart?: () => void;
  onOnboardingEnd?: () => void;
}

interface VerifyCodePlan {
  code: string;
  status: 'lifetime' | 'trial' | 'active';
  planLabel: string;
  durationDays: number | null;
  isLifetime: boolean;
}

function translateAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'بيانات الدخول أو كلمة المرور غير صحيحة.';
  }
  if (lower.includes('user already registered')) {
    return 'هذا الحساب مسجل مسبقاً. يرجى تسجيل الدخول أو استخدام بريد/رقم هاتف آخر.';
  }
  if (lower.includes('password should be at least')) {
    return 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.';
  }
  if (lower.includes('email not confirmed')) {
    return 'يرجى تأكيد بريدك الإلكتروني أولاً ثم تسجيل الدخول.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'تم تجاوز عدد المحاولات المسموح به مؤقتاً. يرجى الانتظار قليلاً ثم المحاولة.';
  }
  return message;
}

async function verifySubscriptionCodeOnServer(
  rawCode: string
): Promise<VerifyCodePlan> {
  const res = await fetch('/api/subscription/verify-code', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({code: rawCode.trim()}),
  });
  const payload = (await res.json().catch(() => null)) as {
    valid?: boolean;
    plan?: VerifyCodePlan;
    error?: string;
  } | null;
  if (!res.ok || !payload?.valid || !payload.plan) {
    throw new Error(
      payload?.error ||
        `كود الاشتراك غير صالح. تواصل معنا عبر واتساب (${SUPPORT_WHATSAPP_DISPLAY}) للحصول على كود التفعيل.`
    );
  }
  return payload.plan;
}

async function activateSubscriptionForNewClinic(params: {
  accessToken: string;
  code: string;
  clinicPhone?: string | null;
  clinicName?: string | null;
}): Promise<void> {
  const res = await fetch('/api/subscription/activate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.accessToken}`,
    },
    body: JSON.stringify({code: params.code.trim()}),
  });
  const payload = (await res.json().catch(() => null)) as {
    success?: boolean;
    subscription?: {
      is_lifetime: boolean;
      subscription_status: 'lifetime' | 'trial' | 'active' | 'expired';
      subscription_plan_label: string;
      subscription_code_used?: string | null;
      subscription_started_at: string;
      subscription_expires_at: string | null;
    };
  } | null;

  const {data: userData} = await supabase.auth.getUser(params.accessToken);
  const uid = userData?.user?.id;
  if (uid) {
    const {data: prof} = await supabase
      .from('profiles')
      .select('clinic_id')
      .eq('id', uid)
      .maybeSingle();
    const clinicId = prof?.clinic_id as string | undefined;
    if (clinicId) {
      if (payload?.subscription) {
        saveCachedClinicSubscription(clinicId, payload.subscription);
      }
      if (params.clinicPhone) {
        await supabase
          .from('clinics')
          .update({phone: params.clinicPhone})
          .eq('id', clinicId);
        await supabase.from('clinic_settings').upsert(
          {
            clinic_id: clinicId,
            clinic_display_name: params.clinicName || null,
            whatsapp_number: params.clinicPhone,
          },
          {onConflict: 'clinic_id'}
        );
      }
    }
  }
}

export const LoginView: React.FC<LoginViewProps> = ({
  onSuccess,
  onOnboardingStart,
  onOnboardingEnd,
}) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [regMethod, setRegMethod] = useState<RegistrationMethod>('email');

  const [clinicName, setClinicName] = useState('');
  const [clinicPhone, setClinicPhone] = useState('');
  const [fullName, setFullName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [activationCode, setActivationCode] = useState('');
  const [emailOrPhone, setEmailOrPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setInfoMessage(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    if (!password) {
      setError('يرجى إدخال كلمة المرور.');
      return;
    }
    if (mode !== 'login' && password.length < 6) {
      setError('يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.');
      return;
    }

    if (mode === 'login') {
      const cleanIdent = emailOrPhone.trim();
      if (!cleanIdent) {
        setError('يرجى إدخال البريد الإلكتروني أو رقم هاتف العيادة.');
        return;
      }
      const resolvedLoginEmail = isPhoneLikeIdentifier(cleanIdent)
        ? phoneToClinicAuthEmail(cleanIdent)
        : cleanIdent;

      setLoading(true);
      try {
        const {error: signInError} = await supabase.auth.signInWithPassword({
          email: resolvedLoginEmail,
          password,
        });
        if (signInError) {
          setError(translateAuthError(signInError.message));
          return;
        }
        await onSuccess?.();
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'تعذر الاتصال بخدمة المصادقة.'
        );
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'create_clinic') {
      if (!clinicName.trim() || !fullName.trim()) {
        setError('يرجى إدخال اسم العيادة والاسم الكامل للطبيب المالك.');
        return;
      }

      let resolvedSignupEmail = '';
      let cleanPhoneToSave: string | null = null;
      if (regMethod === 'email') {
        resolvedSignupEmail = emailOrPhone.trim();
        if (!resolvedSignupEmail || !resolvedSignupEmail.includes('@')) {
          setError('يرجى إدخال بريد إلكتروني صالح.');
          return;
        }
      } else {
        const normalizedDigits = normalizePhoneForClinicAuth(clinicPhone);
        if (normalizedDigits.length < 7) {
          setError('يرجى إدخال رقم هاتف / واتساب صالح للعيادة.');
          return;
        }
        cleanPhoneToSave = clinicPhone.trim();
        resolvedSignupEmail = phoneToClinicAuthEmail(clinicPhone);
      }

      if (!activationCode.trim()) {
        setError(
          `يرجى إدخال كود الدخول / الاشتراك (تجريبي 30 يوم أو سنوي). تواصل عبر واتساب (${SUPPORT_WHATSAPP_DISPLAY}) لطلب كود.`
        );
        return;
      }

      setLoading(true);
      onOnboardingStart?.();
      try {
        const verifiedPlan = await verifySubscriptionCodeOnServer(
          activationCode
        );

        const {data: signUpData, error: signUpError} =
          await supabase.auth.signUp({
            email: resolvedSignupEmail,
            password,
            options: {
              data: {
                full_name: fullName.trim(),
                clinic_phone: cleanPhoneToSave,
                registration_method: regMethod,
              },
            },
          });

        if (signUpError) {
          setError(translateAuthError(signUpError.message));
          return;
        }

        const now = new Date();
        const expiresAt =
          verifiedPlan.isLifetime || verifiedPlan.durationDays === null
            ? null
            : new Date(
                now.getTime() +
                  verifiedPlan.durationDays * 24 * 60 * 60 * 1000
              ).toISOString();

        if (!signUpData.session) {
          savePendingRegistrationSubscription({
            is_lifetime: verifiedPlan.isLifetime,
            subscription_status: verifiedPlan.status,
            subscription_plan_label: verifiedPlan.planLabel,
            subscription_code_used: verifiedPlan.code,
            subscription_started_at: now.toISOString(),
            subscription_expires_at: expiresAt,
          });
          setInfoMessage(
            regMethod === 'email'
              ? 'تم إنشاء الحساب والتحقق من كود الاشتراك بنجاح. يرجى تأكيد بريدك الإلكتروني ثم تسجيل الدخول لإكمال إعداد عيادتك.'
              : 'تم إنشاء الحساب، يرجى تسجيل الدخول برقم هاتف العيادة وكلمة المرور لإكمال تفعيل العيادة.'
          );
          return;
        }

        const {data: rpcData, error: rpcError} = await supabase.rpc(
          'create_new_clinic_for_owner',
          {
            clinic_name: clinicName.trim(),
            owner_full_name: fullName.trim(),
          }
        );

        if (rpcError) {
          setError(`تعذر إنشاء العيادة: ${rpcError.message}`);
          return;
        }
        if (
          rpcData &&
          typeof rpcData === 'object' &&
          'success' in rpcData &&
          !(rpcData as {success: boolean}).success
        ) {
          setError(
            (rpcData as {error?: string}).error || 'تعذر إنشاء العيادة الجديدة.'
          );
          return;
        }

        await activateSubscriptionForNewClinic({
          accessToken: signUpData.session.access_token,
          code: verifiedPlan.code,
          clinicPhone: cleanPhoneToSave,
          clinicName: clinicName.trim(),
        });

        onOnboardingEnd?.();
        await onSuccess?.();
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'تعذر إتمام تسجيل العيادة.'
        );
      } finally {
        onOnboardingEnd?.();
        setLoading(false);
      }
      return;
    }

    // join_clinic
    const cleanEmail = emailOrPhone.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('يرجى إدخال البريد الإلكتروني الخاص بك للانضمام.');
      return;
    }
    if (!fullName.trim() || !inviteCode.trim()) {
      setError('يرجى إدخال الاسم الكامل وكود الدعوة الخاص بالعيادة.');
      return;
    }

    setLoading(true);
    onOnboardingStart?.();
    try {
      const cleanCode = inviteCode.trim().toUpperCase();
      const {data: signUpData, error: signUpError} = await supabase.auth.signUp(
        {
          email: cleanEmail,
          password,
          options: {
            data: {
              full_name: fullName.trim(),
            },
          },
        }
      );

      if (signUpError) {
        setError(translateAuthError(signUpError.message));
        return;
      }

      if (!signUpData.session) {
        setInfoMessage(
          'تم إنشاء الحساب بنجاح. يرجى تأكيد بريدك الإلكتروني ثم تسجيل الدخول واستخدام كود الدعوة.'
        );
        return;
      }

      const {data: rpcData, error: rpcError} = await supabase.rpc(
        'redeem_clinic_invite',
        {
          invite_code: cleanCode,
          member_full_name: fullName.trim(),
        }
      );

      if (rpcError) {
        setError(`تعذر تفعيل كود الدعوة: ${rpcError.message}`);
        return;
      }
      if (
        rpcData &&
        typeof rpcData === 'object' &&
        'success' in rpcData &&
        !(rpcData as {success: boolean}).success
      ) {
        setError(
          (rpcData as {error?: string}).error ||
            'كود الدعوة غير صالح أو تم استخدامه مسبقاً.'
        );
        return;
      }

      onOnboardingEnd?.();
      await onSuccess?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذر الاتصال بخدمة المصادقة.'
      );
    } finally {
      onOnboardingEnd?.();
      setLoading(false);
    }
  };

  const supportHref = buildSupportWhatsAppLink(
    mode === 'create_clinic' && clinicName.trim()
      ? `مرحباً فريق MB Clinic، أرغب بطلب كود تفعيل (تجريبي 30 يوم أو اشتراك سنوي) لعيادة "${clinicName.trim()}".`
      : 'مرحباً فريق دعم MB Clinic، أرغب بطلب كود دخول / اشتراك أو المساعدة في التسجيل.'
  );

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4 sm:p-6"
    >
      <div className="w-full max-w-lg space-y-5">
        {/* Brand Header */}
        <div className="text-center space-y-3">
          <div className="w-16 h-16 rounded-2xl mx-auto overflow-hidden shadow-sm border border-teal-700/10 bg-teal-600 flex items-center justify-center">
            <img
              src="/icon.svg"
              alt="شعار MB Clinic"
              className="w-full h-full object-cover"
            />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">MB Clinic</h1>
            <p className="text-sm text-slate-500 mt-1">
              نظام إدارة عيادات طب الأسنان السحابي
            </p>
          </div>
        </div>

        {/* Auth Card */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-7 shadow-sm space-y-5">
          {/* 3-Mode Segmented Switcher */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1.5 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`min-h-[42px] px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                mode === 'login'
                  ? 'bg-white text-teal-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LogIn className="w-3.5 h-3.5 shrink-0" />
              <span>تسجيل الدخول</span>
            </button>

            <button
              type="button"
              onClick={() => switchMode('create_clinic')}
              className={`min-h-[42px] px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                mode === 'create_clinic'
                  ? 'bg-white text-teal-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="w-3.5 h-3.5 shrink-0" />
              <span>تسجيل عيادة جديدة</span>
            </button>

            <button
              type="button"
              onClick={() => switchMode('join_clinic')}
              className={`min-h-[42px] px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                mode === 'join_clinic'
                  ? 'bg-white text-teal-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span>الانضمام بكود دعوة</span>
            </button>
          </div>

          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {mode === 'login'
                ? 'تسجيل الدخول إلى حسابك'
                : mode === 'create_clinic'
                ? 'تسجيل عيادة جديدة (تجريبي أو سنوي)'
                : 'الانضمام إلى عيادة (لدي كود دعوة)'}
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              {mode === 'login'
                ? 'أدخل البريد الإلكتروني أو رقم هاتف العيادة وكلمة المرور للوصول إلى بيانات عيادتك.'
                : mode === 'create_clinic'
                ? 'اختر التسجيل عبر البريد الإلكتروني أو عبر اسم ورقم هاتف العيادة مع كود الدخول / الاشتراك.'
                : 'أدخل كود الدعوة الصادر من مالك العيادة للانضمام إلى الفريق الطبي.'}
            </p>
          </div>

          {/* Flexible Registration Method Switcher */}
          {mode === 'create_clinic' && (
            <div className="space-y-2">
              <span className="block text-xs font-semibold text-slate-700">
                طريقة التسجيل:
              </span>
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setRegMethod('email');
                    setError(null);
                  }}
                  className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                    regMethod === 'email'
                      ? 'bg-white text-teal-800 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span>البريد الإلكتروني</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRegMethod('clinic_phone');
                    setError(null);
                  }}
                  className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                    regMethod === 'clinic_phone'
                      ? 'bg-white text-teal-800 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Phone className="w-3.5 h-3.5 shrink-0" />
                  <span>اسم ورقم العيادة</span>
                </button>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {infoMessage && (
              <div
                role="status"
                className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2.5"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{infoMessage}</span>
              </div>
            )}

            {mode === 'create_clinic' && (
              <div>
                <label
                  htmlFor="clinic-name"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  اسم العيادة *
                </label>
                <div className="relative">
                  <Building2 className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="clinic-name"
                    type="text"
                    required
                    value={clinicName}
                    onChange={(e) => setClinicName(e.target.value)}
                    placeholder="مثال: عيادة الدكتور أحمد لطب الأسنان"
                    className="w-full min-h-[46px] pr-10 pl-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15"
                  />
                </div>
              </div>
            )}

            {mode === 'create_clinic' && regMethod === 'clinic_phone' && (
              <div>
                <label
                  htmlFor="clinic-phone"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  رقم هاتف / واتساب العيادة *
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="clinic-phone"
                    type="tel"
                    dir="ltr"
                    required
                    value={clinicPhone}
                    onChange={(e) => setClinicPhone(e.target.value)}
                    placeholder="+9639XXXXXXXX"
                    className="w-full min-h-[46px] pr-10 pl-3.5 rounded-xl border border-slate-200 bg-white text-sm font-mono text-slate-900 text-right placeholder:text-slate-400 focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15"
                  />
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  يمكنك لاحقاً تسجيل الدخول مباشرة باستخدام هذا الرقم وكلمة المرور.
                </p>
              </div>
            )}

            {mode === 'join_clinic' && (
              <div>
                <label
                  htmlFor="invite-code"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  كود الدعوة *
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="invite-code"
                    type="text"
                    dir="ltr"
                    required
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                    placeholder="SEC-4829"
                    className="w-full min-h-[46px] pr-10 pl-3.5 rounded-xl border border-slate-200 bg-white text-sm font-mono font-bold tracking-wider text-slate-900 text-right uppercase placeholder:text-slate-400 focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15"
                  />
                </div>
              </div>
            )}

            {mode !== 'login' && (
              <div>
                <label
                  htmlFor="full-name"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {mode === 'create_clinic'
                    ? 'الاسم الكامل للطبيب / المالك *'
                    : 'الاسم الكامل *'}
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="full-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="مثال: د. محمد العلي"
                    className="w-full min-h-[46px] pr-10 pl-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15"
                  />
                </div>
              </div>
            )}

            {(mode !== 'create_clinic' || regMethod === 'email') && (
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {mode === 'login'
                    ? 'البريد الإلكتروني أو رقم هاتف العيادة *'
                    : 'البريد الإلكتروني *'}
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-email"
                    type={mode === 'login' ? 'text' : 'email'}
                    dir="ltr"
                    required
                    autoComplete={mode === 'login' ? 'username' : 'email'}
                    value={emailOrPhone}
                    onChange={(e) => setEmailOrPhone(e.target.value)}
                    placeholder={
                      mode === 'login'
                        ? 'doctor@mbclinic.com أو 09XXXXXXXX'
                        : 'doctor@mbclinic.com'
                    }
                    className="w-full min-h-[46px] pr-10 pl-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 text-right font-mono placeholder:text-slate-400 focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15"
                  />
                </div>
              </div>
            )}

            {mode === 'create_clinic' && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="activation-code"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    كود الدخول / الاشتراك *
                  </label>
                  <span className="text-[11px] font-medium text-teal-700">
                    تجريبي (30 يوم) أو سنوي (365 يوم)
                  </span>
                </div>
                <div className="relative">
                  <ShieldCheck className="w-4 h-4 text-teal-600 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="activation-code"
                    type="text"
                    dir="ltr"
                    required
                    value={activationCode}
                    onChange={(e) =>
                      setActivationCode(e.target.value.toUpperCase())
                    }
                    placeholder="أدخل كود التفعيل أو التجربة"
                    className="w-full min-h-[46px] pr-10 pl-3.5 rounded-xl border border-teal-200 bg-teal-50/30 text-sm font-mono font-bold tracking-wider text-slate-900 text-right uppercase placeholder:text-slate-400 focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15"
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                كلمة المرور *
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  required
                  minLength={mode === 'login' ? undefined : 6}
                  autoComplete={
                    mode === 'login' ? 'current-password' : 'new-password'
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full min-h-[46px] pr-10 pl-11 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 text-right placeholder:text-slate-400 focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'
                  }
                  className="absolute left-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] mt-2 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-60 transition-colors flex items-center justify-center gap-2"
            >
              {mode === 'create_clinic' ? (
                <Building2 className="w-4 h-4" />
              ) : mode === 'join_clinic' ? (
                <UserPlus className="w-4 h-4" />
              ) : (
                <LogIn className="w-4 h-4" />
              )}
              <span>
                {loading
                  ? 'جاري التنفيذ...'
                  : mode === 'login'
                  ? 'تسجيل الدخول'
                  : mode === 'create_clinic'
                  ? 'تفعيل الكود وإنشاء العيادة'
                  : 'إنشاء الحساب والانضمام للعيادة'}
              </span>
            </button>
          </form>

          {/* First-Time Users Guide (MediaFire / Telegram / Web Link) & WhatsApp Customer Support */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2.5">
            <div className="flex items-start gap-2">
              <HelpCircle className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <div className="text-xs text-emerald-950 leading-relaxed space-y-1">
                <p className="font-bold">
                  للمستخدمين الجدد (عبر MediaFire أو قناة التلغرام أو رابط الويب):
                </p>
                <p className="text-emerald-900">
                  لتسجيل عيادتك لأول مرة تحتاج إلى <strong>كود دخول / اشتراك</strong> (يتوفر كود <strong>فترة تجريبية مجانية لمدة 30 يوماً</strong> أو كود <strong>اشتراك سنوي لمدة 365 يوماً</strong>). اطلب الكود مباشرة من خدمة العملاء عبر واتساب وسيتم تزويدك به فوراً.
                </p>
              </div>
            </div>

            <a
              href={supportHref}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition-colors flex items-center justify-center gap-2"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span>
                طلب كود التفعيل / خدمة العملاء واتساب (
                <span dir="ltr" className="font-mono">
                  {SUPPORT_WHATSAPP_DISPLAY}
                </span>
                )
              </span>
            </a>
          </div>
        </div>

        <div className="max-w-xs mx-auto">
          <PWAInstallButton />
        </div>
      </div>

      <OfflineIndicator />
    </div>
  );
};

interface ClinicOnboardingViewProps {
  userEmail: string | null;
  defaultFullName?: string;
  onSuccess: () => void | Promise<void>;
  onSignOut: () => void | Promise<void>;
}

export const ClinicOnboardingView: React.FC<ClinicOnboardingViewProps> = ({
  userEmail,
  defaultFullName = '',
  onSuccess,
  onSignOut,
}) => {
  const [tab, setTab] = useState<'create' | 'join'>('create');
  const [clinicName, setClinicName] = useState('');
  const [clinicPhone, setClinicPhone] = useState('');
  const [fullName, setFullName] = useState(defaultFullName);
  const [activationCode, setActivationCode] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fullName.trim()) {
      setError('يرجى إدخال الاسم الكامل.');
      return;
    }
    if (tab === 'create' && !clinicName.trim()) {
      setError('يرجى إدخال اسم العيادة.');
      return;
    }
    if (tab === 'create' && !activationCode.trim()) {
      setError(
        `يرجى إدخال كود الدخول / الاشتراك. تواصل عبر واتساب (${SUPPORT_WHATSAPP_DISPLAY}) للحصول على الكود.`
      );
      return;
    }
    if (tab === 'join' && !inviteCode.trim()) {
      setError('يرجى إدخال كود الدعوة.');
      return;
    }

    setSaving(true);
    try {
      if (tab === 'create') {
        const verifiedPlan = await verifySubscriptionCodeOnServer(
          activationCode
        );
        const {data: rpcData, error: rpcError} = await supabase.rpc(
          'create_new_clinic_for_owner',
          {
            clinic_name: clinicName.trim(),
            owner_full_name: fullName.trim(),
          }
        );
        if (rpcError) {
          setError(`تعذر إنشاء العيادة: ${rpcError.message}`);
          return;
        }
        if (
          rpcData &&
          typeof rpcData === 'object' &&
          'success' in rpcData &&
          !(rpcData as {success: boolean}).success
        ) {
          setError(
            (rpcData as {error?: string}).error || 'تعذر إنشاء العيادة الجديدة.'
          );
          return;
        }
        const {data: sessionData} = await supabase.auth.getSession();
        if (sessionData.session?.access_token) {
          await activateSubscriptionForNewClinic({
            accessToken: sessionData.session.access_token,
            code: verifiedPlan.code,
            clinicPhone: clinicPhone.trim() || null,
            clinicName: clinicName.trim(),
          });
        }
      } else {
        const {data: rpcData, error: rpcError} = await supabase.rpc(
          'redeem_clinic_invite',
          {
            invite_code: inviteCode.trim().toUpperCase(),
            member_full_name: fullName.trim(),
          }
        );
        if (rpcError) {
          setError(`تعذر تفعيل كود الدعوة: ${rpcError.message}`);
          return;
        }
        if (
          rpcData &&
          typeof rpcData === 'object' &&
          'success' in rpcData &&
          !(rpcData as {success: boolean}).success
        ) {
          setError(
            (rpcData as {error?: string}).error ||
              'كود الدعوة غير صالح أو تم استخدامه مسبقاً.'
          );
          return;
        }
      }
      await onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إكمال إعداد العيادة.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4 sm:p-6"
    >
      <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 shadow-sm space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              إكمال إعداد العيادة
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              {userEmail
                ? `الحساب (${userEmail}) غير مرتبط بعيادة بعد. أنشئ عيادتك أو أدخل كود الدعوة للمتابعة.`
                : 'أنشئ عيادتك الجديدة أو أدخل كود الدعوة للانضمام إلى عيادة قائمة.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="text-xs font-semibold text-rose-700 hover:underline shrink-0"
          >
            تسجيل الخروج
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => {
              setTab('create');
              setError(null);
            }}
            className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
              tab === 'create'
                ? 'bg-white text-teal-800 shadow-sm'
                : 'text-slate-600'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>إنشاء عيادة جديدة</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('join');
              setError(null);
            }}
            className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
              tab === 'join'
                ? 'bg-white text-teal-800 shadow-sm'
                : 'text-slate-600'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>لدي كود دعوة</span>
          </button>
        </div>

        <form onSubmit={handleComplete} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {tab === 'create' ? (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  اسم العيادة *
                </label>
                <input
                  type="text"
                  required
                  value={clinicName}
                  onChange={(e) => setClinicName(e.target.value)}
                  placeholder="مثال: عيادة الدكتور أحمد لطب الأسنان"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  رقم هاتف / واتساب العيادة (اختياري)
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  value={clinicPhone}
                  onChange={(e) => setClinicPhone(e.target.value)}
                  placeholder="+9639XXXXXXXX"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono text-right focus:outline-none focus:border-teal-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  كود الدخول / الاشتراك *
                </label>
                <input
                  type="text"
                  dir="ltr"
                  required
                  value={activationCode}
                  onChange={(e) =>
                    setActivationCode(e.target.value.toUpperCase())
                  }
                  placeholder="أدخل كود التفعيل أو التجربة"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-teal-200 bg-teal-50/30 text-sm font-mono font-bold tracking-wider text-right uppercase focus:outline-none focus:border-teal-500"
                />
              </div>
            </>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                كود الدعوة *
              </label>
              <input
                type="text"
                dir="ltr"
                required
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                placeholder="SEC-4829"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono font-bold tracking-wider text-right uppercase focus:outline-none focus:border-teal-500"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              الاسم الكامل *
            </label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="الاسم الكامل"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[46px] rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-60 transition-colors"
          >
            {saving
              ? 'جاري التنفيذ...'
              : tab === 'create'
              ? 'إنشاء العيادة والبدء'
              : 'تفعيل كود الدعوة والانضمام'}
          </button>
        </form>

        <a
          href={buildSupportWhatsAppLink()}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full min-h-[42px] px-4 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 transition-colors flex items-center justify-center gap-2"
        >
          <MessageCircle className="w-4 h-4 shrink-0" />
          <span>
            تواصل مع خدمة العملاء عبر واتساب (
            <span dir="ltr" className="font-mono">
              {SUPPORT_WHATSAPP_DISPLAY}
            </span>
            )
          </span>
        </a>
      </div>
    </div>
  );
};
