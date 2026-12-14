import React, {useEffect, useMemo, useState} from 'react';
import {ArrowLeftRight, CheckCircle2, Edit3, RefreshCw} from 'lucide-react';
import {
  formatCurrency,
  formatEditableNumberInput,
  formatNumberEn,
  parseStrictNumber,
} from '../types/clinic';
import {Modal} from './Modal';

export interface CurrencyConversionResult {
  fromCurrency: 'ل.س' | 'USD';
  toCurrency: 'ل.س' | 'USD';
  originalAmount: number;
  convertedAmount: number;
  rateUsed: number;
  rateMode: 'settings' | 'custom';
}

interface CurrencyConverterModalProps {
  open: boolean;
  onClose: () => void;
  initialAmount?: number;
  initialFromCurrency?: 'ل.س' | 'USD';
  settingsExchangeRate: number | null;
  contextLabel?: string;
  applyButtonLabel?: string;
  onApply?: (result: CurrencyConversionResult) => void;
}

export const CurrencyConverterModal: React.FC<CurrencyConverterModalProps> = ({
  open,
  onClose,
  initialAmount = 0,
  initialFromCurrency = 'USD',
  settingsExchangeRate,
  contextLabel,
  applyButtonLabel = 'تطبيق التحويل',
  onApply,
}) => {
  const hasSettingsRate =
    settingsExchangeRate !== null &&
    Number.isFinite(settingsExchangeRate) &&
    settingsExchangeRate > 0;

  const [fromCurrency, setFromCurrency] = useState<'ل.س' | 'USD'>(
    initialFromCurrency
  );
  const [amountInput, setAmountInput] = useState<string>('');
  const [rateMode, setRateMode] = useState<'settings' | 'custom'>(
    hasSettingsRate ? 'settings' : 'custom'
  );
  const [customRateInput, setCustomRateInput] = useState<string>(
    hasSettingsRate ? formatEditableNumberInput(settingsExchangeRate) : '15,000'
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFromCurrency(initialFromCurrency);
    setAmountInput(
      initialAmount > 0 ? formatEditableNumberInput(initialAmount) : ''
    );
    setRateMode(hasSettingsRate ? 'settings' : 'custom');
    setCustomRateInput(
      hasSettingsRate ? formatEditableNumberInput(settingsExchangeRate) : '15,000'
    );
    setError(null);
  }, [open, initialAmount, initialFromCurrency, hasSettingsRate, settingsExchangeRate]);

  const toCurrency: 'ل.س' | 'USD' = fromCurrency === 'USD' ? 'ل.س' : 'USD';

  const effectiveRate = useMemo(() => {
    if (rateMode === 'settings' && hasSettingsRate) {
      return Number(settingsExchangeRate);
    }
    const parsed = parseStrictNumber(customRateInput);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }, [rateMode, hasSettingsRate, settingsExchangeRate, customRateInput]);

  const numericAmount = useMemo(() => {
    const parsed = parseStrictNumber(amountInput);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }, [amountInput]);

  const convertedAmount = useMemo(() => {
    if (effectiveRate <= 0 || numericAmount <= 0) return 0;
    if (fromCurrency === 'USD') {
      return Math.round(numericAmount * effectiveRate * 100) / 100;
    }
    return Math.round((numericAmount / effectiveRate) * 100) / 100;
  }, [effectiveRate, numericAmount, fromCurrency]);

  const handleSwapDirection = () => {
    setFromCurrency((prev) => (prev === 'USD' ? 'ل.س' : 'USD'));
    setError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (effectiveRate <= 0) {
      setError('يرجى إدخال سعر صرف صحيح أكبر من صفر.');
      return;
    }
    if (numericAmount <= 0) {
      setError('يرجى إدخال مبلغ صحيح للتحويل.');
      return;
    }

    onApply?.({
      fromCurrency,
      toCurrency,
      originalAmount: numericAmount,
      convertedAmount,
      rateUsed: effectiveRate,
      rateMode,
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="محوّل العملات (⇄)"
      subtitle={
        contextLabel
          ? `تحويل ${contextLabel} بين الدولار (USD) والليرة السورية (ل.س)`
          : 'تحويل فوري بين الدولار الأمريكي (USD) والليرة السورية (ل.س)'
      }
      maxWidthClass="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
            {error}
          </div>
        )}

        {/* Direction Switcher & Swap Button */}
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex items-center justify-between gap-2">
          <div className="flex-1 text-center py-2 px-3 rounded-lg bg-white border border-slate-200">
            <span className="block text-[10px] text-slate-400">من العملة</span>
            <span className="text-sm font-bold text-slate-900">
              {fromCurrency === 'USD' ? 'الدولار (USD)' : 'الليرة السورية (ل.س)'}
            </span>
          </div>

          <button
            type="button"
            onClick={handleSwapDirection}
            title="تبديل اتجاه التحويل"
            aria-label="تبديل اتجاه التحويل بين الدولار والليرة"
            className="min-h-[44px] min-w-[44px] rounded-xl bg-teal-600 text-white hover:bg-teal-700 flex items-center justify-center shrink-0 transition-transform active:scale-95"
          >
            <ArrowLeftRight className="w-4 h-4" />
          </button>

          <div className="flex-1 text-center py-2 px-3 rounded-lg bg-white border border-slate-200">
            <span className="block text-[10px] text-slate-400">إلى العملة</span>
            <span className="text-sm font-bold text-teal-800">
              {toCurrency === 'USD' ? 'الدولار (USD)' : 'الليرة السورية (ل.س)'}
            </span>
          </div>
        </div>

        {/* Amount Input */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            المبلغ المراد تحويله ({fromCurrency}) *
          </label>
          <input
            type="text"
            inputMode="decimal"
            dir="ltr"
            value={amountInput}
            onChange={(e) => {
              setAmountInput(formatEditableNumberInput(e.target.value));
              setError(null);
            }}
            placeholder="0"
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-base font-mono font-bold tabular-nums text-left focus:outline-none focus:border-teal-500"
          />
        </div>

        {/* Exchange Rate Choice */}
        <div className="space-y-2.5">
          <p className="text-xs font-semibold text-slate-700">
            اختيار سعر الصرف للتحويل:
          </p>

          <label
            className={`flex items-start gap-3 p-3.5 rounded-xl border transition-colors ${
              !hasSettingsRate
                ? 'border-slate-200 bg-slate-50 opacity-60 cursor-not-allowed'
                : rateMode === 'settings'
                ? 'border-teal-500 bg-teal-50/70 cursor-pointer'
                : 'border-slate-200 bg-white hover:bg-slate-50 cursor-pointer'
            }`}
          >
            <input
              type="radio"
              name="exchange-rate-mode"
              disabled={!hasSettingsRate}
              checked={rateMode === 'settings'}
              onChange={() => {
                setRateMode('settings');
                setError(null);
              }}
              className="mt-1 accent-teal-600"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs sm:text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
                  <span>موافق على سعر الصرف الموجود</span>
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
                {hasSettingsRate
                  ? `السعر المعتمد في الإعدادات: 1 USD = ${formatNumberEn(
                      settingsExchangeRate
                    )} ل.س`
                  : 'لم يتم ضبط سعر صرف في الإعدادات بعد — استخدم «تعديل السعر» أدناه.'}
              </p>
            </div>
          </label>

          <div
            onClick={() => setRateMode('custom')}
            className={`p-3.5 rounded-xl border transition-colors cursor-pointer space-y-2.5 ${
              rateMode === 'custom'
                ? 'border-teal-500 bg-teal-50/70'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="radio"
                name="exchange-rate-mode"
                checked={rateMode === 'custom'}
                onChange={() => {
                  setRateMode('custom');
                  setError(null);
                }}
                className="accent-teal-600"
              />
              <span className="text-xs sm:text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                <Edit3 className="w-4 h-4 text-teal-600 shrink-0" />
                <span>تعديل السعر (لهذه العملية)</span>
              </span>
            </label>

            {rateMode === 'custom' && (
              <div className="flex items-stretch gap-2 pr-6">
                <span
                  dir="ltr"
                  className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-mono font-semibold text-slate-700 flex items-center shrink-0"
                >
                  1 USD =
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  value={customRateInput}
                  onChange={(e) => {
                    setCustomRateInput(formatEditableNumberInput(e.target.value));
                    setError(null);
                  }}
                  placeholder="15,000"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-sm font-mono font-bold tabular-nums text-left focus:outline-none focus:border-teal-500"
                />
                <span className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 flex items-center shrink-0">
                  ل.س
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Live Result Preview */}
        <div className="rounded-2xl bg-slate-900 text-white p-4 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-300">
            <span>نتيجة التحويل التلقائية:</span>
            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
              <RefreshCw className="w-3 h-3 text-teal-400" />
              {effectiveRate > 0
                ? `1 USD = ${formatNumberEn(effectiveRate)} ل.س`
                : 'سعر غير محدد'}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2 pt-1">
            <span className="text-xs text-slate-300 font-mono tabular-nums">
              {formatCurrency(numericAmount, fromCurrency)} =
            </span>
            <span className="text-xl font-bold font-mono tabular-nums text-teal-300">
              {formatCurrency(convertedAmount, toCurrency)}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            إلغاء
          </button>
          <button
            type="submit"
            className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700"
          >
            {applyButtonLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
};
