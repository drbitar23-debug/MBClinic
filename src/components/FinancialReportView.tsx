import React, {useEffect, useMemo, useState} from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  FlaskConical,
  Lock,
  Package,
  Plus,
  Receipt,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  formatCurrency,
  formatDateAr,
  formatEditableNumberInput,
  formatNumberEn,
  getCurrencyMap,
  getStoredJson,
  InventoryCostEntry,
  InventoryItem,
  InventoryPurchase,
  Invoice,
  LabOrder,
  LabPayment,
  normalizeCurrency,
  parseStrictNumber,
  Patient,
  setStoredJson,
  SupplyExpense,
} from '../types/clinic';
import {AccountsInventoryChart} from './AccountsInventoryChart';
import {INVENTORY_COSTS_KEY} from './InventoryView';
import {Modal} from './Modal';
import {EmptyState} from './StateViews';

const INVOICE_CURRENCY_KEY = 'mb_invoice_currencies';
const LAB_CURRENCY_KEY = 'mb_lab_currencies';
const SUPPLY_EXPENSES_KEY = 'mb_supply_expenses';

type DatePreset = 'this_month' | 'last_month' | 'today' | 'all' | 'custom';

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(d.getDate()).padStart(2, '0')}`;
}

function getPresetRange(preset: DatePreset): {from: string; to: string} {
  const now = new Date();
  if (preset === 'today') {
    const t = toIsoDate(now);
    return {from: t, to: t};
  }
  if (preset === 'this_month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return {from: toIsoDate(start), to: toIsoDate(end)};
  }
  if (preset === 'last_month') {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0);
    return {from: toIsoDate(start), to: toIsoDate(end)};
  }
  if (preset === 'all') {
    return {from: '', to: ''};
  }
  return {from: toIsoDate(now), to: toIsoDate(now)};
}

function extractDatePart(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '';
  const trimmed = isoOrDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return trimmed.slice(0, 10);
  return toIsoDate(d);
}

function isInRange(
  isoOrDate: string | null | undefined,
  from: string,
  to: string
): boolean {
  if (!from && !to) return true;
  const datePart = extractDatePart(isoOrDate);
  if (!datePart) return false;
  if (from && datePart < from) return false;
  if (to && datePart > to) return false;
  return true;
}

interface FinancialReportViewProps {
  invoices: Invoice[];
  labOrders: LabOrder[];
  labPayments?: LabPayment[];
  inventory: InventoryItem[];
  inventoryPurchases?: InventoryPurchase[];
  patients: Patient[];
  usdToSyp: number | null;
  isOwner: boolean;
  onSaveExchangeRate: (rate: number) => Promise<void>;
}

interface CurrencySummary {
  billed: number;
  collected: number;
  labCost: number;
  inventoryCost: number;
  netProfit: number;
}

export const FinancialReportView: React.FC<FinancialReportViewProps> = ({
  invoices,
  labOrders,
  labPayments = [],
  inventory,
  inventoryPurchases = [],
  patients,
  usdToSyp,
  isOwner,
  onSaveExchangeRate,
}) => {
  const initialRange = getPresetRange('this_month');
  const [preset, setPreset] = useState<DatePreset>('this_month');
  const [fromDate, setFromDate] = useState<string>(initialRange.from);
  const [toDate, setToDate] = useState<string>(initialRange.to);

  const [rateInput, setRateInput] = useState<string>(
    usdToSyp && usdToSyp > 0 ? formatEditableNumberInput(usdToSyp) : ''
  );
  const [savingRate, setSavingRate] = useState(false);
  const [rateError, setRateError] = useState<string | null>(null);

  useEffect(() => {
    setRateInput(usdToSyp && usdToSyp > 0 ? formatEditableNumberInput(usdToSyp) : '');
  }, [usdToSyp]);

  const [supplyExpenses, setSupplyExpenses] = useState<SupplyExpense[]>(() =>
    getStoredJson<SupplyExpense[]>(SUPPLY_EXPENSES_KEY, [])
  );
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expCurrency, setExpCurrency] = useState<'ل.س' | 'USD'>('ل.س');
  const [expDate, setExpDate] = useState(toIsoDate(new Date()));
  const [expNotes, setExpNotes] = useState('');
  const [expError, setExpError] = useState<string | null>(null);

  const invoiceCurrencyMap = getCurrencyMap(INVOICE_CURRENCY_KEY);
  const labCurrencyMap = getCurrencyMap(LAB_CURRENCY_KEY);
  const inventoryCostMap = getStoredJson<Record<string, InventoryCostEntry>>(
    INVENTORY_COSTS_KEY,
    {}
  );

  const patientMap = useMemo(
    () => new Map(patients.map((p) => [p.id, p])),
    [patients]
  );

  const inventoryMap = useMemo(
    () => new Map(inventory.map((i) => [i.id, i])),
    [inventory]
  );

  const handleSelectPreset = (next: DatePreset) => {
    setPreset(next);
    if (next !== 'custom') {
      const r = getPresetRange(next);
      setFromDate(r.from);
      setToDate(r.to);
    }
  };

  const filteredInvoices = useMemo(
    () =>
      invoices.filter((inv) =>
        isInRange(inv.created_at, fromDate, toDate)
      ),
    [invoices, fromDate, toDate]
  );

  const filteredLabOrders = useMemo(
    () =>
      labOrders.filter(
        (order) =>
          order.status !== 'cancelled' &&
          isInRange(order.created_at, fromDate, toDate)
      ),
    [labOrders, fromDate, toDate]
  );

  const filteredSupplyExpenses = useMemo(
    () =>
      supplyExpenses.filter((exp) =>
        isInRange(exp.expense_date, fromDate, toDate)
      ),
    [supplyExpenses, fromDate, toDate]
  );

  const filteredInventoryPurchases = useMemo(
    () =>
      inventoryPurchases.filter((p) =>
        isInRange(p.purchase_date || p.created_at, fromDate, toDate)
      ),
    [inventoryPurchases, fromDate, toDate]
  );

  const filteredInventoryCosts = useMemo(() => {
    const purchasedItemIds = new Set(
      inventoryPurchases.map((p) => p.inventory_item_id)
    );
    const list: {id: string; name: string; entry: InventoryCostEntry}[] = [];
    for (const [itemId, entry] of Object.entries(inventoryCostMap)) {
      if (purchasedItemIds.has(itemId)) continue;
      if (!entry || Number(entry.cost) <= 0) continue;
      if (!isInRange(entry.date, fromDate, toDate)) continue;
      const item = inventoryMap.get(itemId);
      list.push({
        id: itemId,
        name: item?.item_name || 'صنف مستودع',
        entry,
      });
    }
    return list;
  }, [inventoryCostMap, inventoryMap, inventoryPurchases, fromDate, toDate]);

  const summaries = useMemo(() => {
    const makeEmpty = (): CurrencySummary => ({
      billed: 0,
      collected: 0,
      labCost: 0,
      inventoryCost: 0,
      netProfit: 0,
    });
    const syp = makeEmpty();
    const usd = makeEmpty();

    for (const inv of filteredInvoices) {
      const cur = normalizeCurrency(invoiceCurrencyMap[inv.id]);
      const bucket = cur === 'USD' ? usd : syp;
      bucket.billed += Number(inv.total_amount) || 0;
      bucket.collected += Number(inv.paid_amount) || 0;
    }

    for (const order of filteredLabOrders) {
      const cur = normalizeCurrency(order.currency || labCurrencyMap[order.id]);
      const bucket = cur === 'USD' ? usd : syp;
      bucket.labCost += Number(order.cost) || 0;
    }

    for (const exp of filteredSupplyExpenses) {
      const cur = normalizeCurrency(exp.currency);
      const bucket = cur === 'USD' ? usd : syp;
      bucket.inventoryCost += Number(exp.amount) || 0;
    }

    for (const p of filteredInventoryPurchases) {
      const cur = normalizeCurrency(p.currency);
      const bucket = cur === 'USD' ? usd : syp;
      bucket.inventoryCost += Number(p.total_price) || 0;
    }

    for (const ic of filteredInventoryCosts) {
      const cur = normalizeCurrency(ic.entry.currency);
      const bucket = cur === 'USD' ? usd : syp;
      bucket.inventoryCost += Number(ic.entry.cost) || 0;
    }

    syp.netProfit = syp.collected - syp.labCost - syp.inventoryCost;
    usd.netProfit = usd.collected - usd.labCost - usd.inventoryCost;

    return {syp, usd};
  }, [
    filteredInvoices,
    filteredLabOrders,
    filteredSupplyExpenses,
    filteredInventoryPurchases,
    filteredInventoryCosts,
    invoiceCurrencyMap,
    labCurrencyMap,
  ]);

  const handleAddSupplyExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = parseStrictNumber(expAmount);
    if (!expTitle.trim()) {
      setExpError('يرجى إدخال بيان المصروف.');
      return;
    }
    if (Number.isNaN(amountNum) || amountNum <= 0) {
      setExpError('يرجى إدخال مبلغ صحيح.');
      return;
    }
    const nextItem: SupplyExpense = {
      id: `exp_${Date.now()}`,
      title: expTitle.trim(),
      amount: amountNum,
      currency: expCurrency,
      expense_date: expDate || toIsoDate(new Date()),
      notes: expNotes.trim() || null,
    };
    const nextList = [nextItem, ...supplyExpenses];
    setSupplyExpenses(nextList);
    setStoredJson(SUPPLY_EXPENSES_KEY, nextList);
    setExpenseModalOpen(false);
    setExpTitle('');
    setExpAmount('');
    setExpNotes('');
    setExpError(null);
  };

  const handleDeleteSupplyExpense = (id: string) => {
    const nextList = supplyExpenses.filter((e) => e.id !== id);
    setSupplyExpenses(nextList);
    setStoredJson(SUPPLY_EXPENSES_KEY, nextList);
  };

  const handleSaveRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    const numericRate = parseStrictNumber(rateInput);
    if (Number.isNaN(numericRate) || numericRate <= 0) {
      setRateError('يرجى إدخال سعر صرف صحيح أكبر من صفر.');
      return;
    }
    setSavingRate(true);
    setRateError(null);
    try {
      await onSaveExchangeRate(numericRate);
    } catch (err) {
      setRateError(
        err instanceof Error ? err.message : 'تعذر حفظ سعر الصرف.'
      );
    } finally {
      setSavingRate(false);
    }
  };

  const effectiveRate = useMemo(() => {
    const parsed = parseStrictNumber(rateInput);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
    if (usdToSyp && usdToSyp > 0) return usdToSyp;
    return 0;
  }, [rateInput, usdToSyp]);

  const combinedSyp = useMemo(() => {
    if (effectiveRate <= 0) return null;
    const collected =
      summaries.syp.collected + summaries.usd.collected * effectiveRate;
    const labCost =
      summaries.syp.labCost + summaries.usd.labCost * effectiveRate;
    const inventoryCost =
      summaries.syp.inventoryCost + summaries.usd.inventoryCost * effectiveRate;
    const netProfit =
      summaries.syp.netProfit + summaries.usd.netProfit * effectiveRate;
    return {collected, labCost, inventoryCost, netProfit};
  }, [summaries, effectiveRate]);

  return (
    <div className="space-y-6">
      {/* Period & Date Filter Bar */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              جرد الحسابات وصافي المرابح
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              يتم احتساب الإيرادات وتكاليف المخابر والمستودعات وصافي الربح بشكل منفصل لكل عملة (ل.س و USD).
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setExpError(null);
              setExpDate(toIsoDate(new Date()));
              setExpenseModalOpen(true);
            }}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-600 text-white text-xs sm:text-sm font-medium hover:bg-teal-700 transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>تسجيل مصروف مستودع</span>
          </button>
        </div>

        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto max-w-full">
            {(
              [
                {key: 'this_month', label: 'الشهر الحالي'},
                {key: 'last_month', label: 'الشهر الماضي'},
                {key: 'today', label: 'اليوم'},
                {key: 'all', label: 'كامل السجل'},
                {key: 'custom', label: 'فترة مخصصة'},
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => handleSelectPreset(item.key)}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  preset === item.key
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:w-auto">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-[11px] font-semibold text-slate-600">
                  من تاريخ
                </label>
                <span dir="ltr" className="text-[10px] font-mono text-slate-400">
                  YYYY-MM-DD
                </span>
              </div>
              <div
                dir="ltr"
                lang="en-CA"
                style={{direction: 'ltr', unicodeBidi: 'isolate'}}
              >
                <input
                  type="date"
                  dir="ltr"
                  lang="en-CA"
                  style={{direction: 'ltr', unicodeBidi: 'isolate'}}
                  value={fromDate}
                  onChange={(e) => {
                    setPreset('custom');
                    setFromDate(e.target.value);
                  }}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-mono focus:outline-none focus:border-teal-500"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-[11px] font-semibold text-slate-600">
                  إلى تاريخ
                </label>
                <span dir="ltr" className="text-[10px] font-mono text-slate-400">
                  YYYY-MM-DD
                </span>
              </div>
              <div
                dir="ltr"
                lang="en-CA"
                style={{direction: 'ltr', unicodeBidi: 'isolate'}}
              >
                <input
                  type="date"
                  dir="ltr"
                  lang="en-CA"
                  style={{direction: 'ltr', unicodeBidi: 'isolate'}}
                  value={toDate}
                  onChange={(e) => {
                    setPreset('custom');
                    setToDate(e.target.value);
                  }}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-mono focus:outline-none focus:border-teal-500"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Currency-Separated Profit & Loss Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {(
          [
            {
              code: 'ل.س' as const,
              title: 'الجرد بالليرة السورية (ل.س)',
              data: summaries.syp,
            },
            {
              code: 'USD' as const,
              title: 'الجرد بالدولار الأمريكي (USD)',
              data: summaries.usd,
            },
          ] as const
        ).map((panel) => {
          const positive = panel.data.netProfit >= 0;
          return (
            <section
              key={panel.code}
              className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-5 h-5 text-teal-600" />
                  <h3 className="text-base font-bold text-slate-900">
                    {panel.title}
                  </h3>
                </div>
                <span className="text-xs font-mono font-bold text-teal-700 bg-teal-50 px-2.5 py-1 rounded-lg">
                  {panel.code}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl bg-emerald-50/60 border border-emerald-100 p-3.5">
                  <p className="text-xs font-medium text-emerald-800">
                    الإيرادات المحصلة
                  </p>
                  <p className="text-lg font-bold font-mono tabular-nums text-emerald-700 mt-1">
                    {formatCurrency(panel.data.collected, panel.code)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    إجمالي الفواتير: {formatCurrency(panel.data.billed, panel.code)}
                  </p>
                </div>

                <div className="rounded-xl bg-amber-50/60 border border-amber-100 p-3.5">
                  <p className="text-xs font-medium text-amber-800">
                    تكاليف المخابر
                  </p>
                  <p className="text-lg font-bold font-mono tabular-nums text-amber-800 mt-1">
                    {formatCurrency(panel.data.labCost, panel.code)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    طلبات غير ملغاة
                  </p>
                </div>

                <div className="rounded-xl bg-rose-50/60 border border-rose-100 p-3.5">
                  <p className="text-xs font-medium text-rose-800">
                    تكاليف المستودعات
                  </p>
                  <p className="text-lg font-bold font-mono tabular-nums text-rose-700 mt-1">
                    {formatCurrency(panel.data.inventoryCost, panel.code)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    مشتريات ومستلزمات
                  </p>
                </div>
              </div>

              <div
                className={`rounded-xl border p-4 flex items-center justify-between gap-3 ${
                  positive
                    ? 'bg-teal-50 border-teal-200'
                    : 'bg-rose-50 border-rose-200'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {positive ? (
                    <TrendingUp className="w-5 h-5 text-teal-700" />
                  ) : (
                    <TrendingDown className="w-5 h-5 text-rose-700" />
                  )}
                  <div>
                    <p
                      className={`text-xs font-semibold ${
                        positive ? 'text-teal-900' : 'text-rose-900'
                      }`}
                    >
                      صافي الربح ({panel.code})
                    </p>
                    <p className="text-[11px] text-slate-600">
                      الإيرادات المحصلة - تكاليف المخابر - تكاليف المستودعات
                    </p>
                  </div>
                </div>
                <p
                  className={`text-xl font-bold font-mono tabular-nums ${
                    positive ? 'text-teal-800' : 'text-rose-700'
                  }`}
                >
                  {formatCurrency(panel.data.netProfit, panel.code)}
                </p>
              </div>
            </section>
          );
        })}
      </div>

      {/* Combined Estimated Summary ("إجمالي تقديري موحد") + Exchange Rate Control */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-2.5">
            <ArrowLeftRight className="w-5 h-5 text-teal-600 mt-0.5 shrink-0" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                إجمالي تقديري موحد (بالليرة السورية)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                يحوّل أرقام الدولار (USD) إلى الليرة السورية (ل.س) باستخدام سعر الصرف اليدوي للعرض التقديري فقط دون تعديل العملات الأصلية.
              </p>
            </div>
          </div>

          {isOwner ? (
            <form
              onSubmit={handleSaveRate}
              className="flex flex-col sm:flex-row sm:items-center gap-2 shrink-0"
            >
              <div className="flex items-stretch gap-1.5">
                <span
                  dir="ltr"
                  className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono font-semibold text-slate-700 flex items-center shrink-0"
                >
                  1 USD =
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  aria-label="سعر الصرف من دولار إلى ليرة سورية"
                  value={rateInput}
                  onChange={(e) => {
                    setRateInput(formatEditableNumberInput(e.target.value));
                    setRateError(null);
                  }}
                  placeholder="15,000"
                  className="w-36 min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm font-mono tabular-nums text-left focus:outline-none focus:border-teal-500"
                />
                <span className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 flex items-center shrink-0">
                  ل.س
                </span>
              </div>
              <button
                type="submit"
                disabled={savingRate}
                className="min-h-[40px] px-4 rounded-xl bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 disabled:opacity-60 whitespace-nowrap"
              >
                {savingRate ? 'جاري الحفظ...' : 'حفظ سعر الصرف'}
              </button>
            </form>
          ) : (
            <div className="inline-flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2 text-xs text-slate-700 shrink-0">
              <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>
                {effectiveRate > 0
                  ? `سعر الصرف المعتمد: 1 USD = ${formatNumberEn(
                      effectiveRate
                    )} ل.س`
                  : 'سعر الصرف غير محدد (يحدده مالك العيادة)'}
              </span>
            </div>
          )}
        </div>

        {rateError && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
            {rateError}
          </div>
        )}

        {!combinedSyp ? (
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-center text-xs text-slate-600">
            {isOwner
              ? 'أدخل سعر الصرف اليدوي أعلاه (1 USD إلى ل.س) لعرض الإجمالي التقديري الموحد لهذه الفترة.'
              : 'لم يقم مالك العيادة بتحديد سعر الصرف بعد لعرض الإجمالي التقديري الموحد.'}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl bg-emerald-50/60 border border-emerald-100 p-3.5">
                <p className="text-xs font-medium text-emerald-800">
                  الإيرادات التقديرية الموحدة
                </p>
                <p className="text-lg font-bold font-mono tabular-nums text-emerald-700 mt-1">
                  {formatCurrency(combinedSyp.collected, 'ل.س')}
                </p>
                <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                  {formatCurrency(summaries.syp.collected, 'ل.س')} +{' '}
                  {formatCurrency(summaries.usd.collected, 'USD')}
                </p>
              </div>

              <div className="rounded-xl bg-amber-50/60 border border-amber-100 p-3.5">
                <p className="text-xs font-medium text-amber-800">
                  تكاليف المخابر التقديرية
                </p>
                <p className="text-lg font-bold font-mono tabular-nums text-amber-800 mt-1">
                  {formatCurrency(combinedSyp.labCost, 'ل.س')}
                </p>
                <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                  {formatCurrency(summaries.syp.labCost, 'ل.س')} +{' '}
                  {formatCurrency(summaries.usd.labCost, 'USD')}
                </p>
              </div>

              <div className="rounded-xl bg-rose-50/60 border border-rose-100 p-3.5">
                <p className="text-xs font-medium text-rose-800">
                  تكاليف المستودعات التقديرية
                </p>
                <p className="text-lg font-bold font-mono tabular-nums text-rose-700 mt-1">
                  {formatCurrency(combinedSyp.inventoryCost, 'ل.س')}
                </p>
                <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                  {formatCurrency(summaries.syp.inventoryCost, 'ل.س')} +{' '}
                  {formatCurrency(summaries.usd.inventoryCost, 'USD')}
                </p>
              </div>

              <div
                className={`rounded-xl border p-3.5 ${
                  combinedSyp.netProfit >= 0
                    ? 'bg-teal-50 border-teal-200'
                    : 'bg-rose-50 border-rose-200'
                }`}
              >
                <p
                  className={`text-xs font-semibold ${
                    combinedSyp.netProfit >= 0
                      ? 'text-teal-900'
                      : 'text-rose-900'
                  }`}
                >
                  صافي الربح التقديري الموحد
                </p>
                <p
                  className={`text-lg font-bold font-mono tabular-nums mt-1 ${
                    combinedSyp.netProfit >= 0
                      ? 'text-teal-800'
                      : 'text-rose-700'
                  }`}
                >
                  {formatCurrency(combinedSyp.netProfit, 'ل.س')}
                </p>
                <p className="text-[11px] text-slate-600 mt-1 tabular-nums">
                  بسعر صرف 1 USD = {formatNumberEn(effectiveRate)} ل.س
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Monthly & Yearly Accounts and Inventory Chart */}
      <AccountsInventoryChart
        isOwner={isOwner}
        invoices={invoices}
        labOrders={labOrders}
        labPayments={labPayments}
        inventory={inventory}
        inventoryPurchases={inventoryPurchases}
        supplyExpenses={supplyExpenses}
        usdToSyp={effectiveRate > 0 ? effectiveRate : usdToSyp}
      />

      {/* Breakdown Details: Supply/Inventory Expenses + Period Invoices + Period Lab Orders */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Warehouse & Supply Expenses Log */}
        <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4 text-teal-600" />
              <h3 className="text-base font-bold text-slate-900">
                مصاريف المستودعات والمشتريات
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setExpenseModalOpen(true)}
              className="text-xs font-semibold text-teal-600 hover:text-teal-700"
            >
              + إضافة مصروف
            </button>
          </div>

          {filteredSupplyExpenses.length === 0 &&
          filteredInventoryPurchases.length === 0 &&
          filteredInventoryCosts.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<Package className="w-6 h-6" />}
                title="لا توجد مصاريف مستودعات في هذه الفترة"
                description="أضف فواتير شراء المستلزمات أو سجّل شراء مادة من صفحة المخزون لتدخل في حساب صافي الربح."
              />
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
              {filteredInventoryPurchases.map((p) => {
                const linkedItem = inventoryMap.get(p.inventory_item_id);
                const title = p.item_name || linkedItem?.item_name || 'شراء مادة';
                return (
                  <div
                    key={`pur_${p.id}`}
                    className="px-5 py-3.5 flex items-center justify-between gap-3 bg-teal-50/30"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        شراء مادة: {title} (+{p.quantity_added}{' '}
                        {linkedItem?.unit || 'وحدة'})
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        {formatDateAr(p.purchase_date || p.created_at)}
                        {p.supplier ? ` · ${p.supplier}` : ''}
                      </p>
                    </div>
                    <span className="text-sm font-mono font-bold tabular-nums text-rose-700 shrink-0">
                      {formatCurrency(
                        p.total_price,
                        normalizeCurrency(p.currency)
                      )}
                    </span>
                  </div>
                );
              })}
              {filteredSupplyExpenses.map((exp) => (
                <div
                  key={exp.id}
                  className="px-5 py-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {exp.title}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      {formatDateAr(exp.expense_date)}
                      {exp.notes ? ` · ${exp.notes}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-mono font-bold tabular-nums text-rose-700">
                      {formatCurrency(exp.amount, exp.currency)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteSupplyExpense(exp.id)}
                      aria-label="حذف المصروف"
                      className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
              {filteredInventoryCosts.map((ic) => (
                <div
                  key={`inv_${ic.id}`}
                  className="px-5 py-3.5 flex items-center justify-between gap-3 bg-slate-50/40"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      مخزون: {ic.name}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      {formatDateAr(ic.entry.date)} · مسجل من صفحة المخزون
                    </p>
                  </div>
                  <span className="text-sm font-mono font-bold tabular-nums text-rose-700 shrink-0">
                    {formatCurrency(
                      ic.entry.cost,
                      normalizeCurrency(ic.entry.currency)
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Period Revenues & Lab Costs Tables */}
        <div className="lg:col-span-7 space-y-6">
          <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2">
              <Receipt className="w-4 h-4 text-teal-600" />
              <h3 className="text-base font-bold text-slate-900">
                حركة الإيرادات في الفترة ({filteredInvoices.length})
              </h3>
            </div>
            {filteredInvoices.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-slate-500">
                لا توجد فواتير مسجلة خلال الفترة المختارة.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                {filteredInvoices.map((inv) => {
                  const p = inv.patient || patientMap.get(inv.patient_id);
                  const cur = normalizeCurrency(invoiceCurrencyMap[inv.id]);
                  return (
                    <div
                      key={inv.id}
                      className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">
                          {p?.full_name || 'مريض'} —{' '}
                          {inv.description || 'معالجة سنية'}
                        </p>
                        <p className="text-slate-500 mt-0.5 tabular-nums">
                          {formatDateAr(inv.created_at)} · الإجمالي:{' '}
                          {formatCurrency(inv.total_amount, cur)}
                        </p>
                      </div>
                      <span className="font-mono font-bold tabular-nums text-emerald-700 shrink-0">
                        +{formatCurrency(inv.paid_amount, cur)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-teal-600" />
              <h3 className="text-base font-bold text-slate-900">
                تكاليف المخابر في الفترة ({filteredLabOrders.length})
              </h3>
            </div>
            {filteredLabOrders.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-slate-500">
                لا توجد أعمال مخبرية مسجلة خلال الفترة المختارة.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                {filteredLabOrders.map((order) => {
                  const p = order.patient || patientMap.get(order.patient_id);
                  const cur = normalizeCurrency(
                    order.currency || labCurrencyMap[order.id]
                  );
                  return (
                    <div
                      key={order.id}
                      className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">
                          {order.work_type} — {p?.full_name || 'مريض'}
                        </p>
                        <p className="text-slate-500 mt-0.5 tabular-nums">
                          {order.lab_name} · {formatDateAr(order.created_at)}
                        </p>
                      </div>
                      <span className="font-mono font-bold tabular-nums text-amber-800 shrink-0">
                        {formatCurrency(order.cost || 0, cur)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Add Supply Expense Modal */}
      <Modal
        open={expenseModalOpen}
        onClose={() => setExpenseModalOpen(false)}
        title="تسجيل مصروف مستودع / مستلزمات"
      >
        <form onSubmit={handleAddSupplyExpense} className="space-y-4">
          {expError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {expError}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              بيان المصروف *
            </label>
            <input
              type="text"
              required
              value={expTitle}
              onChange={(e) => setExpTitle(e.target.value)}
              placeholder="مثال: فاتورة شراء مستلزمات تعقيم وقفازات"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                المبلغ ({expCurrency}) *
              </label>
              <div className="flex items-stretch gap-1.5">
                <input
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  required
                  value={expAmount}
                  onChange={(e) =>
                    setExpAmount(formatEditableNumberInput(e.target.value))
                  }
                  placeholder="0"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums text-left focus:outline-none focus:border-teal-500"
                />
                <select
                  aria-label="العملة"
                  value={expCurrency}
                  onChange={(e) =>
                    setExpCurrency(e.target.value as 'ل.س' | 'USD')
                  }
                  className="min-h-[44px] px-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 shrink-0"
                >
                  <option value="ل.س">ل.س</option>
                  <option value="USD">USD</option>
                </select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  تاريخ الصرف
                </label>
                <span dir="ltr" className="text-[11px] font-mono text-slate-400">
                  YYYY-MM-DD
                </span>
              </div>
              <div
                dir="ltr"
                lang="en-CA"
                style={{direction: 'ltr', unicodeBidi: 'isolate'}}
              >
                <input
                  type="date"
                  dir="ltr"
                  lang="en-CA"
                  style={{direction: 'ltr', unicodeBidi: 'isolate'}}
                  value={expDate}
                  onChange={(e) => setExpDate(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:border-teal-500"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              ملاحظات
            </label>
            <input
              type="text"
              value={expNotes}
              onChange={(e) => setExpNotes(e.target.value)}
              placeholder="اسم المورد أو رقم الفاتورة..."
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setExpenseModalOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700"
            >
              حفظ المصروف
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
