import React, {useState} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  LogOut,
  MessageCircle,
  ShieldCheck,
} from 'lucide-react';
import {formatDateAr} from '../types/clinic';
import {
  buildRenewalWhatsAppMessage,
  buildSupportWhatsAppLink,
  formatRemainingDaysAr,
  ResolvedSubscriptionInfo,
  SUPPORT_WHATSAPP_DISPLAY,
} from '../lib/subscription';
import {Modal} from './Modal';

interface DailySubscriptionWarningModalProps {
  open: boolean;
  clinicName: string;
  subscription: ResolvedSubscriptionInfo;
  isOwner: boolean;
  onClose: () => void;
  onActivateCode: (code: string) => Promise<void>;
  onGoToSubscriptionSettings: () => void;
}

export const DailySubscriptionWarningModal: React.FC<
  DailySubscriptionWarningModalProps
> = ({
  open,
  clinicName,
  subscription,
  isOwner,
  onClose,
  onActivateCode,
  onGoToSubscriptionSettings,
}) => {
  const [codeInput, setCodeInput] = useState('');
  const [activating, setActivating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const renewHref = buildSupportWhatsAppLink(
    buildRenewalWhatsAppMessage({
      clinicName,
      remainingDays: subscription.remainingDays,
      expiresAt: subscription.expiresAt,
      isExpired: false,
    })
  );

  const handleQuickActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeInput.trim()) return;
    setActivating(true);
    setErrorMsg(null);
    try {
      await onActivateCode(codeInput.trim());
      setCodeInput('');
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر تفعيل كود التجديد.'
      );
    } finally {
      setActivating(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="تذكير يومي: اشتراك العيادة يقترب من الانتهاء"
      subtitle={clinicName}
    >
      <div className="space-y-4">
        <div className="rounded-xl bg-rose-600 text-white p-4 flex items-start gap-3">
          <AlertTriangle className="w-6 h-6 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs sm:text-sm">
            <p className="font-bold">
              {formatRemainingDaysAr(subscription.remainingDays)} على انتهاء الاشتراك
            </p>
            <p className="text-rose-100 text-xs">
              تاريخ الانتهاء: {formatDateAr(subscription.expiresAt)} · الخطة:{' '}
              {subscription.planLabel}
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 text-xs text-rose-900 leading-relaxed space-y-1">
          <p className="font-semibold">
            يرجى تجديد الاشتراك قبل انتهاء المدة لتفادي توقف الوصول المؤقت.
          </p>
          <p className="text-rose-800">
            مطمئن: جميع بيانات العيادة والمرضى والصور والفواتير تبقى محفوظة دائماً ولن تُحذف عند انتهاء الاشتراك.
          </p>
        </div>

        {isOwner && (
          <form onSubmit={handleQuickActivate} className="space-y-2.5">
            <label className="block text-xs font-semibold text-slate-700">
              هل لديك كود تجديد؟ أدخله هنا للتفعيل الفوري:
            </label>
            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                {errorMsg}
              </div>
            )}
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                dir="ltr"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                placeholder="أدخل كود التجديد"
                className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono font-bold uppercase text-right focus:outline-none focus:border-rose-500"
              />
              <button
                type="submit"
                disabled={activating || !codeInput.trim()}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-50 whitespace-nowrap"
              >
                {activating ? 'جاري التفعيل...' : 'تفعيل التجديد'}
              </button>
            </div>
          </form>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <a
            href={renewHref}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs sm:text-sm font-semibold hover:bg-emerald-700 inline-flex items-center gap-2"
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

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onGoToSubscriptionSettings();
              }}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs font-semibold hover:bg-rose-100"
            >
              تفاصيل الاشتراك
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              تذكيري لاحقاً
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
};

interface SubscriptionExpiredScreenProps {
  clinicName: string;
  userEmail: string | null;
  isOwner: boolean;
  subscription: ResolvedSubscriptionInfo;
  onActivateCode: (code: string) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const SubscriptionExpiredScreen: React.FC<
  SubscriptionExpiredScreenProps
> = ({
  clinicName,
  userEmail,
  isOwner,
  subscription,
  onActivateCode,
  onSignOut,
}) => {
  const [code, setCode] = useState('');
  const [activating, setActivating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const whatsappHref = buildSupportWhatsAppLink(
    buildRenewalWhatsAppMessage({
      clinicName,
      remainingDays: 0,
      expiresAt: subscription.expiresAt,
      isExpired: true,
    })
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      setError('يرجى إدخال كود التجديد أولاً.');
      return;
    }
    setActivating(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await onActivateCode(code.trim());
      setSuccessMsg('تم تجديد الاشتراك بنجاح، جاري فتح العيادة...');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'كود التفعيل غير صالح أو منتهي.'
      );
    } finally {
      setActivating(false);
    }
  };

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4 sm:p-6"
    >
      <div className="w-full max-w-lg bg-white rounded-2xl border-2 border-rose-300 shadow-sm overflow-hidden">
        <div className="bg-rose-600 text-white p-5 sm:p-6 flex items-start gap-3">
          <span className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-6 h-6" />
          </span>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold">
              انتهى اشتراك العيادة — {clinicName}
            </h1>
            <p className="text-xs sm:text-sm text-rose-100 mt-1">
              انتهت مدة ({subscription.planLabel}) بتاريخ{' '}
              {formatDateAr(subscription.expiresAt)}.
            </p>
          </div>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div className="text-xs text-emerald-950 leading-relaxed space-y-1">
              <p className="font-bold">بيانات عيادتك محفوظة بالكامل ولن تُحذف</p>
              <p className="text-emerald-900">
                جميع سجلات المرضى، مخططات الأسنان، الصور السريرية، الفواتير، المواعيد، والمخزون محفوظة بأمان تام في قاعدة البيانات. فور تجديد الاشتراك يعود العمل مباشرة بكامل البيانات السابقة.
              </p>
            </div>
          </div>

          {isOwner ? (
            <form onSubmit={handleSubmit} className="space-y-3">
              <label className="block text-xs font-semibold text-slate-700">
                أدخل كود تجديد الاشتراك لاستئناف العمل فوراً:
              </label>

              {error && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                  {error}
                </div>
              )}

              {successMsg && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  dir="ltr"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="أدخل كود التجديد (سنوي أو شهري)"
                  className="w-full min-h-[46px] pr-10 pl-3.5 rounded-xl border border-slate-200 text-sm font-mono font-bold uppercase text-right focus:outline-none focus:border-teal-500"
                />
              </div>

              <button
                type="submit"
                disabled={activating}
                className="w-full min-h-[46px] rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-60 transition-colors"
              >
                {activating ? 'جاري التفعيل...' : 'تفعيل الكود واستئناف العمل فوراً'}
              </button>
            </form>
          ) : (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-700 leading-relaxed">
              يرجى التواصل مع مالك العيادة لتفعيل كود تجديد الاشتراك، وستعود جميع البيانات للعمل فوراً دون فقدان أي سجل.
            </div>
          )}

          <div className="space-y-2.5 pt-1">
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 transition-colors flex items-center justify-center gap-2"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span>
                تجديد الاشتراك عبر واتساب (
                <span dir="ltr" className="font-mono">
                  {SUPPORT_WHATSAPP_DISPLAY}
                </span>
                )
              </span>
            </a>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs text-slate-500">
              <span dir="ltr" className="font-mono truncate">
                {userEmail || ''}
              </span>
              <button
                type="button"
                onClick={onSignOut}
                className="min-h-[38px] px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 font-semibold hover:bg-rose-100 inline-flex items-center gap-1.5 shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>تسجيل الخروج</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
