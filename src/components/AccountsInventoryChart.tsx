import React, {useEffect, useMemo, useState} from 'react';
import {BarChart3, Layers, Package, Receipt, FlaskConical} from 'lucide-react';
import {
  formatCurrency,
  formatNumberEn,
  getCurrencyMap,
  getStoredJson,
  INVOICE_CURRENCY_KEY,
  InventoryCostEntry,
  InventoryItem,
  InventoryPurchase,
  Invoice,
  LabOrder,
  LabPayment,
  SupplyExpense,
  toEnglishDigits,
} from '../types/clinic';
import {
  buildMonthlyChartData,
  buildYearlyChartData,
  ChartCurrencyMode,
  ChartViewMode,
  collectAvailableChartYears,
  computeInventorySnapshotStats,
  normalizeChartSeriesForCurrency,
} from '../lib/financialChartStats';

const LAB_CURRENCY_KEY = 'mb_lab_currencies';
const INVENTORY_COSTS_KEY = 'mb_inventory_costs';
const SUPPLY_EXPENSES_KEY = 'mb_supply_expenses';

interface AccountsInventoryChartProps {
  isOwner: boolean;
  invoices: Invoice[];
  labOrders: LabOrder[];
  labPayments?: LabPayment[];
  inventory: InventoryItem[];
  inventoryPurchases?: InventoryPurchase[];
  supplyExpenses?: SupplyExpense[];
  usdToSyp?: number | null;
  compact?: boolean;
  onOpenInventory?: () => void;
  onOpenFinancialReport?: () => void;
}

export const AccountsInventoryChart: React.FC<AccountsInventoryChartProps> = ({
  isOwner,
  invoices,
  labOrders,
  labPayments = [],
  inventory,
  inventoryPurchases = [],
  supplyExpenses: propSupplyExpenses,
  usdToSyp = null,
  compact = false,
  onOpenInventory,
  onOpenFinancialReport,
}) => {
  if (!isOwner) {
    return null;
  }

  const currentYear = new Date().getFullYear();
  const [viewMode, setViewMode] = useState<ChartViewMode>('monthly');
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [currencyMode, setCurrencyMode] = useState<ChartCurrencyMode>(() =>
    usdToSyp && usdToSyp > 0 ? 'UNIFIED_SYP' : 'SYP'
  );
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [visibleSeries, setVisibleSeries] = useState({
    revenue: true,
    labCost: true,
    inventorySpend: true,
  });

  const hasRate = typeof usdToSyp === 'number' && usdToSyp > 0;

  useEffect(() => {
    if (!hasRate && currencyMode === 'UNIFIED_SYP') {
      setCurrencyMode('SYP');
    }
  }, [hasRate, currencyMode]);

  const invoiceCurrencyMap = useMemo(
    () => getCurrencyMap(INVOICE_CURRENCY_KEY),
    [invoices]
  );
  const labCurrencyMap = useMemo(
    () => getCurrencyMap(LAB_CURRENCY_KEY),
    [labOrders]
  );
  const inventoryCostMap = useMemo(
    () => getStoredJson<Record<string, InventoryCostEntry>>(INVENTORY_COSTS_KEY, {}),
    [inventory]
  );
  const supplyExpenses = useMemo(
    () =>
      propSupplyExpenses ??
      getStoredJson<SupplyExpense[]>(SUPPLY_EXPENSES_KEY, []),
    [propSupplyExpenses]
  );

  const availableYears = useMemo(
    () =>
      collectAvailableChartYears(
        {
          invoices,
          labOrders,
          labPayments,
          inventoryPurchases,
          supplyExpenses,
          inventoryCostMap,
        },
        currentYear
      ),
    [
      invoices,
      labOrders,
      labPayments,
      inventoryPurchases,
      supplyExpenses,
      inventoryCostMap,
      currentYear,
    ]
  );

  useEffect(() => {
    if (!availableYears.includes(selectedYear)) {
      setSelectedYear(availableYears[0] ?? currentYear);
    }
  }, [availableYears, selectedYear, currentYear]);

  const rawBuckets = useMemo(() => {
    if (viewMode === 'yearly') {
      return buildYearlyChartData(
        {
          invoices,
          labOrders,
          labPayments,
          inventoryPurchases,
          supplyExpenses,
          inventoryCostMap,
          invoiceCurrencyMap,
          labCurrencyMap,
        },
        currentYear
      );
    }
    return buildMonthlyChartData({
      invoices,
      labOrders,
      labPayments,
      inventoryPurchases,
      supplyExpenses,
      inventoryCostMap,
      invoiceCurrencyMap,
      labCurrencyMap,
      year: selectedYear,
    });
  }, [
    viewMode,
    invoices,
    labOrders,
    labPayments,
    inventoryPurchases,
    supplyExpenses,
    inventoryCostMap,
    invoiceCurrencyMap,
    labCurrencyMap,
    selectedYear,
    currentYear,
  ]);

  const plotPoints = useMemo(
    () => normalizeChartSeriesForCurrency(rawBuckets, currencyMode, usdToSyp),
    [rawBuckets, currencyMode, usdToSyp]
  );

  const displayCurrency: 'ل.س' | 'USD' =
    currencyMode === 'USD' ? 'USD' : 'ل.س';

  const periodTotals = useMemo(() => {
    let revenue = 0;
    let labCost = 0;
    let inventorySpend = 0;
    for (const p of plotPoints) {
      revenue += p.revenue;
      labCost += p.labCost;
      inventorySpend += p.inventorySpend;
    }
    return {
      revenue,
      labCost,
      inventorySpend,
      net: revenue - labCost - inventorySpend,
    };
  }, [plotPoints]);

  const inventorySnapshot = useMemo(
    () =>
      computeInventorySnapshotStats({
        inventory,
        inventoryCostMap,
        usdToSyp,
      }),
    [inventory, inventoryCostMap, usdToSyp]
  );

  // Choose default active point (latest non-zero point, or current month/last bucket)
  const resolvedActivePoint = useMemo(() => {
    if (activeKey) {
      const found = plotPoints.find((p) => p.key === activeKey);
      if (found) return found;
    }
    const nonEmpty = [...plotPoints]
      .reverse()
      .find(
        (p) => p.revenue > 0 || p.labCost > 0 || p.inventorySpend > 0
      );
    if (nonEmpty) return nonEmpty;
    if (viewMode === 'monthly') {
      const curMonthIdx = Math.min(
        plotPoints.length - 1,
        new Date().getMonth()
      );
      return plotPoints[curMonthIdx] || plotPoints[0];
    }
    return plotPoints[plotPoints.length - 1] || plotPoints[0];
  }, [activeKey, plotPoints, viewMode]);

  const maxPlotValue = useMemo(() => {
    let maxVal = 0;
    for (const pt of plotPoints) {
      if (visibleSeries.revenue) maxVal = Math.max(maxVal, pt.revenue);
      if (visibleSeries.labCost) maxVal = Math.max(maxVal, pt.labCost);
      if (visibleSeries.inventorySpend) {
        maxVal = Math.max(maxVal, pt.inventorySpend);
      }
    }
    if (maxVal <= 0) return displayCurrency === 'USD' ? 100 : 100000;
    const mag = Math.pow(10, Math.floor(Math.log10(maxVal)));
    const norm = maxVal / mag;
    let nice = 10;
    if (norm <= 1.2) nice = 1.2;
    else if (norm <= 2) nice = 2;
    else if (norm <= 2.5) nice = 2.5;
    else if (norm <= 5) nice = 5;
    else if (norm <= 8) nice = 8;
    return nice * mag;
  }, [plotPoints, visibleSeries, displayCurrency]);

  const svgWidth = 760;
  const svgHeight = compact ? 225 : 260;
  const padTop = 18;
  const padBottom = 34;
  const padLeft = 82;
  const padRight = 16;
  const chartW = svgWidth - padLeft - padRight;
  const chartH = svgHeight - padTop - padBottom;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    ratio,
    value: Math.round(maxPlotValue * ratio),
    y: padTop + chartH - ratio * chartH,
  }));

  const activeSeriesCount =
    (visibleSeries.revenue ? 1 : 0) +
    (visibleSeries.labCost ? 1 : 0) +
    (visibleSeries.inventorySpend ? 1 : 0);

  const hasAnyPlotData = plotPoints.some(
    (p) => p.revenue > 0 || p.labCost > 0 || p.inventorySpend > 0
  );

  const stockValueDisplay = useMemo(() => {
    if (currencyMode === 'USD') {
      return toEnglishDigits(formatCurrency(inventorySnapshot.stockValueUsd, 'USD'));
    }
    if (
      currencyMode === 'UNIFIED_SYP' &&
      inventorySnapshot.stockValueUnifiedSyp !== null
    ) {
      return toEnglishDigits(
        formatCurrency(inventorySnapshot.stockValueUnifiedSyp, 'ل.س')
      );
    }
    if (inventorySnapshot.stockValueSyp > 0 && inventorySnapshot.stockValueUsd > 0) {
      return toEnglishDigits(
        `${formatCurrency(inventorySnapshot.stockValueSyp, 'ل.س')} + ${formatCurrency(
          inventorySnapshot.stockValueUsd,
          'USD'
        )}`
      );
    }
    if (inventorySnapshot.stockValueUsd > 0) {
      return toEnglishDigits(formatCurrency(inventorySnapshot.stockValueUsd, 'USD'));
    }
    return toEnglishDigits(formatCurrency(inventorySnapshot.stockValueSyp, 'ل.س'));
  }, [currencyMode, inventorySnapshot]);

  return (
    <section
      aria-label="مخطط الجرد والحسابات"
      className="bg-white rounded-2xl border border-slate-200 overflow-hidden"
    >
      {/* Header & Switchers */}
      <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0 mt-0.5">
            <BarChart3 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              مخطط الجرد والحسابات
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {viewMode === 'monthly'
                ? `التوزيع الشهري لسنة ${toEnglishDigits(String(selectedYear))} — الإيرادات والمخابر والمشتريات`
                : 'المقارنة السنوية الشاملة للإيرادات والمخابر وحركة المخزون'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Monthly / Yearly Switcher */}
          <div
            role="group"
            aria-label="نوع العرض الزمني"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl"
          >
            <button
              type="button"
              onClick={() => {
                setViewMode('monthly');
                setActiveKey(null);
              }}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                viewMode === 'monthly'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              شهري
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('yearly');
                setActiveKey(null);
              }}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                viewMode === 'yearly'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              سنوي
            </button>
          </div>

          {/* Year Selector when Monthly */}
          {viewMode === 'monthly' && (
            <select
              aria-label="اختيار السنة"
              value={selectedYear}
              onChange={(e) => {
                setSelectedYear(Number(e.target.value));
                setActiveKey(null);
              }}
              className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-mono font-bold tabular-nums text-slate-800 focus:outline-none focus:border-teal-500"
            >
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {toEnglishDigits(String(yr))}
                </option>
              ))}
            </select>
          )}

          {/* Currency Selector */}
          <div
            role="group"
            aria-label="عملة المخطط"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl"
          >
            <button
              type="button"
              onClick={() => setCurrencyMode('SYP')}
              className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                currencyMode === 'SYP'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ل.س
            </button>
            <button
              type="button"
              onClick={() => setCurrencyMode('USD')}
              className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                currencyMode === 'USD'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              USD
            </button>
            {hasRate && (
              <button
                type="button"
                onClick={() => setCurrencyMode('UNIFIED_SYP')}
                className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  currencyMode === 'UNIFIED_SYP'
                    ? 'bg-teal-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                موحد (ل.س)
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Period & Inventory KPI Strip */}
      <div className="p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
              <Receipt className="w-3.5 h-3.5 text-teal-600 shrink-0" />
              <span>إيرادات الفترة</span>
            </div>
            <p className="text-sm sm:text-base font-bold font-mono tabular-nums text-emerald-700 mt-1 break-words">
              {toEnglishDigits(formatCurrency(periodTotals.revenue, displayCurrency))}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
              <FlaskConical className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>دفعات وتكاليف المخابر</span>
            </div>
            <p className="text-sm sm:text-base font-bold font-mono tabular-nums text-amber-800 mt-1 break-words">
              {toEnglishDigits(formatCurrency(periodTotals.labCost, displayCurrency))}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
              <Layers className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              <span>مشتريات ومصروفات الجرد</span>
            </div>
            <p className="text-sm sm:text-base font-bold font-mono tabular-nums text-indigo-800 mt-1 break-words">
              {toEnglishDigits(
                formatCurrency(periodTotals.inventorySpend, displayCurrency)
              )}
            </p>
          </div>

          <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3.5">
            <div className="flex items-center justify-between gap-1 text-xs font-semibold text-teal-900">
              <span className="inline-flex items-center gap-1.5">
                <Package className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span>قيمة المخزون الحالي</span>
              </span>
            </div>
            <p className="text-sm sm:text-base font-bold font-mono tabular-nums text-teal-900 mt-1 break-words">
              {stockValueDisplay}
            </p>
            <p className="text-[11px] font-mono tabular-nums text-teal-700 mt-0.5">
              {formatNumberEn(inventorySnapshot.totalItems)} صنف ·{' '}
              {formatNumberEn(inventorySnapshot.totalQuantity)} وحدة
              {inventorySnapshot.lowStockCount > 0
                ? ` · ${formatNumberEn(inventorySnapshot.lowStockCount)} ناقص`
                : ''}
            </p>
          </div>
        </div>

        {/* Series Legend Toggles */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setVisibleSeries((prev) => ({
                  ...prev,
                  revenue: !prev.revenue || (!prev.labCost && !prev.inventorySpend),
                }))
              }
              className={`min-h-[34px] px-3 py-1 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-opacity ${
                visibleSeries.revenue
                  ? 'border-teal-200 bg-teal-50/70 text-teal-900'
                  : 'border-slate-200 bg-slate-50 text-slate-400 opacity-70'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-sm bg-teal-600 shrink-0" />
              <span>الإيرادات المحصلة</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setVisibleSeries((prev) => ({
                  ...prev,
                  labCost: !prev.labCost || (!prev.revenue && !prev.inventorySpend),
                }))
              }
              className={`min-h-[34px] px-3 py-1 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-opacity ${
                visibleSeries.labCost
                  ? 'border-amber-200 bg-amber-50/70 text-amber-900'
                  : 'border-slate-200 bg-slate-50 text-slate-400 opacity-70'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-500 shrink-0" />
              <span>المخابر</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setVisibleSeries((prev) => ({
                  ...prev,
                  inventorySpend:
                    !prev.inventorySpend || (!prev.revenue && !prev.labCost),
                }))
              }
              className={`min-h-[34px] px-3 py-1 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-opacity ${
                visibleSeries.inventorySpend
                  ? 'border-indigo-200 bg-indigo-50/70 text-indigo-900'
                  : 'border-slate-200 bg-slate-50 text-slate-400 opacity-70'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-sm bg-indigo-600 shrink-0" />
              <span>الجرد والمشتريات</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {onOpenInventory && (
              <button
                type="button"
                onClick={onOpenInventory}
                className="text-xs font-semibold text-slate-600 hover:text-teal-700 whitespace-nowrap"
              >
                فتح الجرد
              </button>
            )}
            {onOpenFinancialReport && (
              <button
                type="button"
                onClick={onOpenFinancialReport}
                className="text-xs font-semibold text-teal-700 hover:text-teal-800 whitespace-nowrap"
              >
                التقرير المالي الكامل
              </button>
            )}
          </div>
        </div>

        {/* SVG Chart */}
        <div
          dir="ltr"
          className="w-full rounded-xl border border-slate-200 bg-slate-50/40 p-2 sm:p-3"
        >
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full h-auto select-none block"
            role="img"
            aria-label="مخطط أعمدة الجرد والحسابات"
          >
            {/* Horizontal grid lines + Y-axis labels */}
            {yTicks.map((tick) => (
              <g key={tick.ratio}>
                <line
                  x1={padLeft}
                  y1={tick.y}
                  x2={svgWidth - padRight}
                  y2={tick.y}
                  stroke={tick.ratio === 0 ? '#cbd5e1' : '#e2e8f0'}
                  strokeDasharray={tick.ratio === 0 ? undefined : '4 4'}
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 8}
                  y={tick.y + 4}
                  textAnchor="end"
                  className="fill-slate-500 text-[11px] font-mono"
                >
                  {formatNumberEn(tick.value)}
                </text>
              </g>
            ))}

            {/* Grouped Bars */}
            {plotPoints.map((pt, idx) => {
              const groupW = chartW / Math.max(1, plotPoints.length);
              const groupX = padLeft + idx * groupW;
              const isActive = resolvedActivePoint?.key === pt.key;
              const innerPad = Math.min(10, groupW * 0.16);
              const usableW = Math.max(8, groupW - innerPad * 2);
              const barGap = activeSeriesCount > 1 ? 3 : 0;
              const barW = Math.max(
                4,
                Math.min(
                  26,
                  (usableW - barGap * (activeSeriesCount - 1)) /
                    Math.max(1, activeSeriesCount)
                )
              );

              const activeBars: Array<{
                id: string;
                val: number;
                fill: string;
              }> = [];
              if (visibleSeries.revenue) {
                activeBars.push({
                  id: 'rev',
                  val: pt.revenue,
                  fill: '#0d9488',
                });
              }
              if (visibleSeries.labCost) {
                activeBars.push({
                  id: 'lab',
                  val: pt.labCost,
                  fill: '#f59e0b',
                });
              }
              if (visibleSeries.inventorySpend) {
                activeBars.push({
                  id: 'inv',
                  val: pt.inventorySpend,
                  fill: '#4f46e5',
                });
              }

              const totalBarsWidth =
                activeBars.length * barW +
                Math.max(0, activeBars.length - 1) * barGap;
              const startX = groupX + (groupW - totalBarsWidth) / 2;

              return (
                <g
                  key={pt.key}
                  onMouseEnter={() => setActiveKey(pt.key)}
                  onClick={() => setActiveKey(pt.key)}
                  className="cursor-pointer"
                >
                  {/* Highlight band + generous touch hit area */}
                  <rect
                    x={groupX + 2}
                    y={padTop}
                    width={Math.max(4, groupW - 4)}
                    height={chartH + padBottom - 4}
                    rx="6"
                    fill={isActive ? 'rgba(13, 148, 136, 0.08)' : 'transparent'}
                  />

                  {activeBars.map((bar, bIdx) => {
                    const ratio = Math.min(1, Math.max(0, bar.val / maxPlotValue));
                    const h = bar.val > 0 ? Math.max(3, ratio * chartH) : 0;
                    const x = startX + bIdx * (barW + barGap);
                    const y = padTop + chartH - h;
                    return (
                      <rect
                        key={bar.id}
                        x={x}
                        y={y}
                        width={barW}
                        height={h}
                        rx="3"
                        fill={bar.fill}
                        opacity={isActive ? 1 : 0.85}
                      />
                    );
                  })}

                  <text
                    x={groupX + groupW / 2}
                    y={padTop + chartH + 18}
                    textAnchor="middle"
                    className={`text-[11px] font-mono ${
                      isActive
                        ? 'fill-teal-800 font-bold'
                        : 'fill-slate-600 font-medium'
                    }`}
                  >
                    {toEnglishDigits(pt.shortLabel)}
                  </text>
                </g>
              );
            })}
          </svg>

          {!hasAnyPlotData && (
            <p className="text-center text-xs text-slate-500 pb-2">
              لا توجد حركات مالية مسجلة بالعملة المختارة خلال هذه الفترة بعد.
            </p>
          )}
        </div>

        {/* Interactive Selected Period Inspection Strip (Touch & Desktop Friendly) */}
        {resolvedActivePoint && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-800">
                تفاصيل الفترة:
              </span>
              <span className="text-xs font-mono font-bold text-teal-800 bg-teal-50 border border-teal-200 px-2.5 py-0.5 rounded-lg">
                {toEnglishDigits(resolvedActivePoint.label)}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
              <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                الإيرادات:{' '}
                {toEnglishDigits(
                  formatCurrency(resolvedActivePoint.revenue, displayCurrency)
                )}
              </span>
              <span className="font-mono tabular-nums text-amber-800 font-semibold">
                المخابر:{' '}
                {toEnglishDigits(
                  formatCurrency(resolvedActivePoint.labCost, displayCurrency)
                )}
              </span>
              <span className="font-mono tabular-nums text-indigo-800 font-semibold">
                الجرد:{' '}
                {toEnglishDigits(
                  formatCurrency(
                    resolvedActivePoint.inventorySpend,
                    displayCurrency
                  )
                )}
              </span>
              <span
                className={`font-mono tabular-nums font-bold ${
                  resolvedActivePoint.netBalance >= 0
                    ? 'text-teal-800'
                    : 'text-rose-700'
                }`}
              >
                الصافي:{' '}
                {toEnglishDigits(
                  formatCurrency(resolvedActivePoint.netBalance, displayCurrency)
                )}
              </span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
