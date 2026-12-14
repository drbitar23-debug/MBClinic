import React, {useMemo, useState} from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  Minus,
  Package,
  Pencil,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import {
  ActionConfirmationMeta,
  formatCurrency,
  formatDateAr,
  formatEditableNumberInput,
  formatNumberEn,
  getStoredJson,
  InventoryCostEntry,
  InventoryItem,
  InventoryPurchase,
  normalizeCurrency,
  parseSafeNumber,
  parseStrictNumber,
  Profile,
  setStoredJson,
} from '../types/clinic';
import {canUserConfirmAction, resolveRecordAckMeta} from '../lib/clinicStore';
import {
  CurrencyConversionResult,
  CurrencyConverterModal,
} from './CurrencyConverterModal';
import {Modal} from './Modal';
import {EmptyState, TableSkeleton} from './StateViews';

export const INVENTORY_COSTS_KEY = 'mb_inventory_costs';

function todayIsoDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(now.getDate()).padStart(2, '0')}`;
}

export type InventorySubTab = 'stock' | 'stocktaking';

interface InventoryViewProps {
  clinicId?: string | null;
  inventory: InventoryItem[];
  purchases?: InventoryPurchase[];
  loading: boolean;
  isOwner: boolean;
  usdToSyp?: number | null;
  activeSubTab?: InventorySubTab;
  onSubTabChange?: (tab: InventorySubTab) => void;
  currentUserId?: string | null;
  currentUserRole?: string | null;
  ackMetaMap?: Record<string, ActionConfirmationMeta>;
  profileMap?: Map<string, Profile>;
  doubleConfirmationEnabled?: boolean;
  onSaveItem: (
    data: Omit<InventoryItem, 'id' | 'clinic_id' | 'updated_at'>,
    editingId?: string
  ) => Promise<InventoryItem>;
  onAdjustQuantity: (id: string, nextQuantity: number) => Promise<void>;
  onDeleteItem: (id: string) => Promise<void>;
  onRecordPurchase: (payload: {
    inventory_item_id: string;
    quantity_added: number;
    total_price: number;
    currency: 'ل.س' | 'USD';
    purchase_date: string;
    supplier?: string;
    notes?: string;
  }) => Promise<InventoryPurchase>;
  onConfirmPurchase?: (purchaseId: string) => Promise<void>;
  onDeletePurchase?: (purchaseId: string) => Promise<void>;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  inventory,
  purchases = [],
  loading,
  isOwner,
  usdToSyp = null,
  activeSubTab: controlledSubTab,
  onSubTabChange,
  currentUserId = null,
  currentUserRole = null,
  ackMetaMap = {},
  profileMap = new Map(),
  doubleConfirmationEnabled = false,
  onSaveItem,
  onAdjustQuantity,
  onDeleteItem,
  onRecordPurchase,
  onConfirmPurchase,
  onDeletePurchase,
}) => {
  const [internalSubTab, setInternalSubTab] = useState<InventorySubTab>('stock');
  const subTab = controlledSubTab ?? internalSubTab;
  const setSubTab = (next: InventorySubTab) => {
    if (onSubTabChange) {
      onSubTabChange(next);
    } else {
      setInternalSubTab(next);
    }
  };
  const [search, setSearch] = useState('');
  const [lowOnly, setLowOnly] = useState(false);

  // Add/Edit Item Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<InventoryItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Record Purchase Modal State
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [purchaseItemId, setPurchaseItemId] = useState('');
  const [purchaseQty, setPurchaseQty] = useState('1');
  const [purchaseTotal, setPurchaseTotal] = useState('');
  const [purchaseCurrency, setPurchaseCurrency] = useState<'ل.س' | 'USD'>('ل.س');
  const [purchaseEntryDate, setPurchaseEntryDate] = useState(todayIsoDate());
  const [purchaseSupplier, setPurchaseSupplier] = useState('');
  const [purchaseNotes, setPurchaseNotes] = useState('');
  const [savingPurchase, setSavingPurchase] = useState(false);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [confirmDeletePurchaseId, setConfirmDeletePurchaseId] = useState<string | null>(
    null
  );

  // Currency Converter Modal State
  const [converterOpen, setConverterOpen] = useState(false);
  const [converterAmount, setConverterAmount] = useState(0);
  const [converterFrom, setConverterFrom] = useState<'ل.س' | 'USD'>('USD');
  const [converterContext, setConverterContext] = useState<string>('قيمة المشتريات');
  const [converterTarget, setConverterTarget] = useState<'purchase_form' | 'preview'>(
    'preview'
  );

  const [costMap, setCostMap] = useState<Record<string, InventoryCostEntry>>(
    () => getStoredJson<Record<string, InventoryCostEntry>>(INVENTORY_COSTS_KEY, {})
  );

  const [itemName, setItemName] = useState('');
  const [category, setCategory] = useState('');
  const [quantity, setQuantity] = useState('0');
  const [unit, setUnit] = useState('علبة');
  const [minThreshold, setMinThreshold] = useState('5');
  const [itemCurrency, setItemCurrency] = useState<'ل.س' | 'USD'>('ل.س');
  const [expiryDate, setExpiryDate] = useState('');
  const [purchaseCost, setPurchaseCost] = useState('');
  const [costCurrency, setCostCurrency] = useState<'ل.س' | 'USD'>('ل.س');
  const [purchaseDate, setPurchaseDate] = useState(todayIsoDate());

  const itemMap = useMemo(
    () => new Map(inventory.map((i) => [i.id, i])),
    [inventory]
  );

  const openCreateModal = () => {
    setEditing(null);
    setItemName('');
    setCategory('');
    setQuantity('10');
    setUnit('علبة');
    setMinThreshold('5');
    setItemCurrency('ل.س');
    setExpiryDate('');
    setPurchaseCost('');
    setCostCurrency('ل.س');
    setPurchaseDate(todayIsoDate());
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (item: InventoryItem) => {
    setEditing(item);
    setItemName(item.item_name);
    setCategory(item.category || '');
    setQuantity(String(item.quantity));
    setUnit(item.unit || 'علبة');
    setMinThreshold(String(item.min_threshold));
    setItemCurrency(normalizeCurrency(item.currency));
    setExpiryDate(item.expiry_date || '');
    const existingCost = costMap[item.id];
    setPurchaseCost(
      existingCost && existingCost.cost > 0
        ? formatEditableNumberInput(existingCost.cost)
        : ''
    );
    setCostCurrency(normalizeCurrency(existingCost?.currency || item.currency));
    setPurchaseDate(
      existingCost?.date || item.updated_at?.slice(0, 10) || todayIsoDate()
    );
    setFormError(null);
    setModalOpen(true);
  };

  const openPurchaseModal = (preselectedItemId?: string) => {
    const targetId = preselectedItemId || inventory[0]?.id || '';
    const targetItem = itemMap.get(targetId);
    setPurchaseItemId(targetId);
    setPurchaseQty('1');
    setPurchaseTotal('');
    setPurchaseCurrency(normalizeCurrency(targetItem?.currency));
    setPurchaseEntryDate(todayIsoDate());
    setPurchaseSupplier('');
    setPurchaseNotes('');
    setPurchaseError(null);
    setPurchaseModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemName.trim()) {
      setFormError('يرجى إدخال اسم المادة.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const saved = await onSaveItem(
        {
          item_name: itemName.trim(),
          category: category.trim() || null,
          quantity: Math.max(0, Number(quantity) || 0),
          unit: unit.trim() || null,
          min_threshold: Math.max(0, Number(minThreshold) || 0),
          currency: itemCurrency,
          last_unit_price: editing?.last_unit_price ?? null,
          expiry_date: expiryDate || null,
        },
        editing?.id
      );

      if (isOwner) {
        const numericCost = parseStrictNumber(purchaseCost);
        const nextMap = {...costMap};
        if (
          purchaseCost.trim() !== '' &&
          !Number.isNaN(numericCost) &&
          numericCost > 0
        ) {
          nextMap[saved.id] = {
            cost: numericCost,
            currency: costCurrency,
            date: purchaseDate || todayIsoDate(),
          };
        } else {
          delete nextMap[saved.id];
        }
        setCostMap(nextMap);
        setStoredJson(INVENTORY_COSTS_KEY, nextMap);
      }

      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر حفظ المادة.');
    } finally {
      setSaving(false);
    }
  };

  const handlePurchaseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchaseItemId) {
      setPurchaseError('يرجى اختيار المادة المشتراة.');
      return;
    }
    const qtyNum = parseStrictNumber(purchaseQty);
    const totalNum = parseStrictNumber(purchaseTotal);
    if (Number.isNaN(qtyNum) || qtyNum <= 0) {
      setPurchaseError('يرجى إدخال كمية صحيحة أكبر من صفر.');
      return;
    }
    if (Number.isNaN(totalNum) || totalNum < 0) {
      setPurchaseError('يرجى إدخال السعر الإجمالي للشراء.');
      return;
    }

    setSavingPurchase(true);
    setPurchaseError(null);
    try {
      await onRecordPurchase({
        inventory_item_id: purchaseItemId,
        quantity_added: qtyNum,
        total_price: totalNum,
        currency: purchaseCurrency,
        purchase_date: purchaseEntryDate || todayIsoDate(),
        supplier: purchaseSupplier.trim() || undefined,
        notes: purchaseNotes.trim() || undefined,
      });
      setPurchaseModalOpen(false);
    } catch (err) {
      setPurchaseError(
        err instanceof Error ? err.message : 'تعذر تسجيل فاتورة الشراء.'
      );
    } finally {
      setSavingPurchase(false);
    }
  };

  const handleDelete = async (id: string) => {
    await onDeleteItem(id);
    if (costMap[id]) {
      const nextMap = {...costMap};
      delete nextMap[id];
      setCostMap(nextMap);
      setStoredJson(INVENTORY_COSTS_KEY, nextMap);
    }
    setConfirmDeleteId(null);
  };

  // Strict "<" comparison: deficient only when current_qty < min_required_qty
  const lowItems = useMemo(
    () =>
      inventory.filter((i) => Number(i.quantity) < Number(i.min_threshold)),
    [inventory]
  );
  const lowCount = lowItems.length;
  const availableCount = inventory.length - lowCount;

  const totalDeficitUnits = useMemo(
    () =>
      lowItems.reduce(
        (sum, item) =>
          sum + Math.max(0, Number(item.min_threshold) - Number(item.quantity)),
        0
      ),
    [lowItems]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return inventory.filter((item) => {
      const isLow = Number(item.quantity) < Number(item.min_threshold);
      if (lowOnly && !isLow) return false;
      return (
        !q ||
        item.item_name.toLowerCase().includes(q) ||
        (item.category || '').toLowerCase().includes(q)
      );
    });
  }, [inventory, search, lowOnly]);

  const purchaseTotals = useMemo(() => {
    let syp = 0;
    let usd = 0;
    for (const p of purchases) {
      if (normalizeCurrency(p.currency) === 'USD') {
        usd += Number(p.total_price) || 0;
      } else {
        syp += Number(p.total_price) || 0;
      }
    }
    // Include legacy cost entries only if no purchase ledger rows exist for them
    const purchasedItemIds = new Set(purchases.map((p) => p.inventory_item_id));
    for (const [itemId, entry] of Object.entries(costMap)) {
      if (purchasedItemIds.has(itemId) || !entry || Number(entry.cost) <= 0) continue;
      if (normalizeCurrency(entry.currency) === 'USD') {
        usd += Number(entry.cost) || 0;
      } else {
        syp += Number(entry.cost) || 0;
      }
    }

    const totalEquivalentSyp =
      usdToSyp && usdToSyp > 0 ? syp + usd * usdToSyp : null;

    return {syp, usd, totalEquivalentSyp};
  }, [purchases, costMap, usdToSyp]);

  const previewUnitPrice = useMemo(() => {
    const q = parseStrictNumber(purchaseQty);
    const t = parseStrictNumber(purchaseTotal);
    if (!Number.isFinite(q) || q <= 0 || !Number.isFinite(t) || t <= 0) return 0;
    return Math.round((t / q) * 100) / 100;
  }, [purchaseQty, purchaseTotal]);

  const openConverter = (
    amount: number,
    from: 'ل.س' | 'USD',
    context: string,
    target: 'purchase_form' | 'preview'
  ) => {
    setConverterAmount(Math.max(0, amount));
    setConverterFrom(from);
    setConverterContext(context);
    setConverterTarget(target);
    setConverterOpen(true);
  };

  const handleApplyConversion = (result: CurrencyConversionResult) => {
    if (converterTarget === 'purchase_form') {
      setPurchaseTotal(formatEditableNumberInput(result.convertedAmount));
      setPurchaseCurrency(result.toCurrency);
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation Tabs & Action Buttons */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start">
          <button
            type="button"
            onClick={() => setSubTab('stock')}
            className={`min-h-[40px] px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors flex items-center gap-2 ${
              subTab === 'stock'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Package className="w-4 h-4 text-teal-600" />
            <span>المخزون والمواد ({inventory.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('stocktaking')}
            className={`min-h-[40px] px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors flex items-center gap-2 ${
              subTab === 'stocktaking'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ClipboardCheck className="w-4 h-4 text-teal-600" />
            <span>الجرد النهائي وسجل المشتريات ({purchases.length})</span>
          </button>
        </div>

        <div className="flex items-center flex-wrap gap-2">
          <button
            type="button"
            onClick={() => openPurchaseModal()}
            disabled={inventory.length === 0}
            className="min-h-[44px] px-4 py-2.5 rounded-xl border border-teal-200 bg-teal-50 text-teal-800 text-sm font-semibold hover:bg-teal-100 disabled:opacity-50 transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>تسجيل شراء مادة</span>
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة مادة للعيادة</span>
          </button>
        </div>
      </div>

      {/* Sub-tab 1: Stock List */}
      {subTab === 'stock' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث في مواد ومستلزمات العيادة..."
                className="w-full min-h-[44px] pr-10 pl-4 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:border-teal-500"
              />
            </div>

            <button
              type="button"
              onClick={() => setLowOnly((v) => !v)}
              className={`min-h-[44px] px-4 py-2 rounded-xl border text-xs font-semibold transition-colors flex items-center gap-2 whitespace-nowrap self-start sm:self-auto ${
                lowOnly
                  ? 'bg-rose-50 border-rose-300 text-rose-800'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <AlertTriangle
                className={`w-4 h-4 ${
                  lowCount > 0 ? 'text-rose-600' : 'text-slate-400'
                }`}
              />
              <span>المواد الناقصة فقط ({lowCount})</span>
            </button>
          </div>

          {loading ? (
            <TableSkeleton rows={5} />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<Package className="w-6 h-6" />}
              title={
                lowOnly
                  ? 'لا توجد مواد ناقصة عن الحد المطلوب'
                  : 'لا توجد مواد مسجلة في مخزون العيادة'
              }
              description={
                lowOnly
                  ? 'جميع المواد المسجلة حالياً متوفرة بكمية تساوي أو تفوق الحد المطلوب.'
                  : 'أضف المواد الاستهلاكية وأدوات التعقيم والحشوات مع تحديد الكمية الموجودة والحد المطلوب لمتابعة النواقص والمشتريات.'
              }
              actionLabel={!lowOnly ? 'إضافة مادة للعيادة' : undefined}
              onAction={!lowOnly ? openCreateModal : undefined}
            />
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
              {filtered.map((item) => {
                const qty = Number(item.quantity);
                const min = Number(item.min_threshold);
                const isLow = qty < min;
                const deficit = Math.max(0, min - qty);
                const trackedCost = costMap[item.id];
                const itemCur = normalizeCurrency(
                  item.currency || trackedCost?.currency
                );

                return (
                  <div
                    key={item.id}
                    className={`p-4 sm:px-5 sm:py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors ${
                      isLow ? 'bg-rose-50/30' : ''
                    }`}
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex items-center flex-wrap gap-2">
                        <h3 className="text-sm sm:text-base font-bold text-slate-900">
                          {item.item_name}
                        </h3>
                        {isLow ? (
                          <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>ناقص (ينقصه {deficit} {item.unit || 'وحدة'})</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-lg bg-emerald-50 text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>متوفر</span>
                          </span>
                        )}
                      </div>

                      <div className="flex items-center flex-wrap gap-2 text-xs text-slate-500">
                        <span>{item.category || 'مستلزمات عامة'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums font-medium text-slate-700">
                          الموجود: {qty} {item.unit || 'وحدة'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          الحد المطلوب: {min} {item.unit || 'وحدة'}
                        </span>
                        {item.expiry_date && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              الصلاحية: {formatDateAr(item.expiry_date)}
                            </span>
                          </>
                        )}
                        {isOwner &&
                          item.last_unit_price !== null &&
                          item.last_unit_price !== undefined &&
                          Number(item.last_unit_price) > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums text-teal-700 font-semibold">
                                آخر سعر وحدة:{' '}
                                {formatCurrency(item.last_unit_price, itemCur)}
                              </span>
                            </>
                          )}
                        {isOwner && trackedCost && trackedCost.cost > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-slate-700 font-medium">
                              التكلفة المسجلة:{' '}
                              {formatCurrency(
                                trackedCost.cost,
                                normalizeCurrency(trackedCost.currency)
                              )}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between lg:justify-end flex-wrap gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openPurchaseModal(item.id)}
                        className="min-h-[38px] px-3 rounded-xl border border-teal-200 bg-teal-50 text-teal-800 text-xs font-semibold hover:bg-teal-100 flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <ShoppingBag className="w-3.5 h-3.5" />
                        <span>شراء +</span>
                      </button>

                      <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl p-1">
                        <button
                          type="button"
                          onClick={() =>
                            onAdjustQuantity(item.id, Math.max(0, qty - 1))
                          }
                          aria-label="إنقاص الكمية"
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span
                          className={`px-3 text-sm font-mono font-bold tabular-nums ${
                            isLow ? 'text-rose-700' : 'text-slate-900'
                          }`}
                        >
                          {qty} {item.unit || ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => onAdjustQuantity(item.id, qty + 1)}
                          aria-label="زيادة الكمية"
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          aria-label="تعديل المادة"
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        {confirmDeleteId === item.id ? (
                          <button
                            type="button"
                            onClick={() => handleDelete(item.id)}
                            className="min-h-[40px] px-3 rounded-xl bg-rose-600 text-white text-xs font-medium"
                          >
                            حذف نهائي
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            aria-label="حذف المادة"
                            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Sub-tab 2: Final Stocktaking & Purchase Ledger */}
      {subTab === 'stocktaking' && (
        <div className="space-y-5">
          {/* Stocktaking KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500">إجمالي المواد</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {inventory.length}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                مادة مسجلة في العيادة
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-emerald-200 bg-emerald-50/30 p-4">
              <p className="text-xs font-medium text-emerald-800">المواد المتوفرة</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                {availableCount}
              </p>
              <p className="text-[11px] text-emerald-700/80 mt-0.5">
                الموجود ≥ الحد المطلوب
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-rose-200 bg-rose-50/30 p-4">
              <p className="text-xs font-medium text-rose-800">المواد الناقصة</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-rose-700 mt-1">
                {lowCount}
              </p>
              <p className="text-[11px] text-rose-700/80 mt-0.5 tabular-nums">
                إجمالي النقص: {totalDeficitUnits} وحدة مطلوبة
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500">فواتير الشراء</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {purchases.length}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                عمليات شراء وتوريد مسجلة
              </p>
            </div>
          </div>

          {/* Owner-Only Financial Stocktaking Totals ("إجمالي المشتريات / الجرد النهائي") */}
          {isOwner ? (
            <section className="rounded-2xl border border-teal-200 bg-white p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    إجمالي المشتريات / الجرد النهائي (خاص بالمالك)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    مجموع فواتير الشراء المسجلة بالليرة السورية والدولار مع خيار التحويل الفوري
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    openConverter(
                      purchaseTotals.usd > 0
                        ? purchaseTotals.usd
                        : purchaseTotals.syp,
                      purchaseTotals.usd > 0 ? 'USD' : 'ل.س',
                      'إجمالي المشتريات',
                      'preview'
                    )
                  }
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-teal-200 bg-teal-50 text-teal-800 text-xs font-semibold hover:bg-teal-100 inline-flex items-center gap-1.5 self-start sm:self-auto"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>محوّل العملات ⇄</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-slate-600">
                      مشتريات بالليرة (ل.س)
                    </p>
                    <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
                      {formatCurrency(purchaseTotals.syp, 'ل.س')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openConverter(
                        purchaseTotals.syp,
                        'ل.س',
                        'مشتريات الليرة السورية',
                        'preview'
                      )
                    }
                    title="تحويل إلى USD"
                    className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 bg-white text-teal-700 hover:bg-teal-50 flex items-center justify-center"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-slate-600">
                      مشتريات بالدولار (USD)
                    </p>
                    <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
                      {formatCurrency(purchaseTotals.usd, 'USD')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openConverter(
                        purchaseTotals.usd,
                        'USD',
                        'مشتريات الدولار',
                        'preview'
                      )
                    }
                    title="تحويل إلى ل.س"
                    className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 bg-white text-teal-700 hover:bg-teal-50 flex items-center justify-center"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="rounded-xl bg-teal-50/70 border border-teal-200 p-3.5">
                  <p className="text-xs font-semibold text-teal-900">
                    الإجمالي الموحد المعادل (ل.س)
                  </p>
                  <p className="text-lg font-bold font-mono tabular-nums text-teal-800 mt-1">
                    {purchaseTotals.totalEquivalentSyp !== null
                      ? formatCurrency(purchaseTotals.totalEquivalentSyp, 'ل.س')
                      : 'اضبط سعر الصرف أو استخدم ⇄'}
                  </p>
                  {usdToSyp && usdToSyp > 0 && (
                    <p className="text-[11px] text-teal-700 mt-0.5 tabular-nums font-mono">
                      1 USD = {formatNumberEn(usdToSyp)} ل.س
                    </p>
                  )}
                </div>
              </div>
            </section>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 flex items-center gap-3 text-xs text-slate-700">
              <Lock className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                إجمالي التكاليف المالية والجرد المالي مخصص لمالك العيادة فقط. يمكنك متابعة الكميات الناقصة وتسجيل وصول الشحنات وتأكيدها.
              </span>
            </div>
          )}

          {/* Shortage Summary Table */}
          {lowItems.length > 0 && (
            <section className="bg-white rounded-2xl border border-rose-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-rose-100 bg-rose-50/60 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                  <h3 className="text-sm sm:text-base font-bold text-rose-950">
                    قائمة النواقص المطلوبة للعيادة ({lowItems.length})
                  </h3>
                </div>
              </div>
              <div className="divide-y divide-slate-100">
                {lowItems.map((item) => {
                  const qty = Number(item.quantity);
                  const min = Number(item.min_threshold);
                  const deficit = Math.max(0, min - qty);
                  return (
                    <div
                      key={item.id}
                      className="px-5 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 truncate">
                          {item.item_name}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          الموجود: {qty} · المطلوب: {min} {item.unit || 'وحدة'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 tabular-nums">
                          ناقص {deficit} {item.unit || ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => openPurchaseModal(item.id)}
                          className="min-h-[36px] px-3 rounded-xl bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700"
                        >
                          تسجيل شراء
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Purchase Ledger List */}
          <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-teal-600" />
                <h3 className="text-base font-bold text-slate-900">
                  سجل مشتريات العيادة ({purchases.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => openPurchaseModal()}
                disabled={inventory.length === 0}
                className="text-xs font-semibold text-teal-700 hover:underline disabled:opacity-50"
              >
                + تسجيل شراء مادة
              </button>
            </div>

            {purchases.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<ShoppingBag className="w-6 h-6" />}
                  title="لا توجد مشتريات مسجلة بعد"
                  description="عند تسجيل شراء مادة جديدة ستزيد الكمية في المخزون تلقائياً ويُسجل بند المشتريات في الجرد النهائي مع تنبيه التأكيد للطرفين."
                  actionLabel={inventory.length > 0 ? 'تسجيل شراء مادة' : undefined}
                  onAction={inventory.length > 0 ? () => openPurchaseModal() : undefined}
                />
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {purchases.map((purchase) => {
                  const linkedItem = itemMap.get(purchase.inventory_item_id);
                  const displayName =
                    purchase.item_name || linkedItem?.item_name || 'مادة مستودع';
                  const unitLabel = linkedItem?.unit || 'وحدة';
                  const ackMeta = resolveRecordAckMeta(
                    purchase,
                    'inventory_purchase',
                    ackMetaMap,
                    profileMap
                  );
                  const canConfirm = canUserConfirmAction(
                    ackMeta,
                    currentUserId,
                    currentUserRole
                  );

                  return (
                    <div
                      key={purchase.id}
                      className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center flex-wrap gap-2">
                          <span className="text-sm font-bold text-slate-900">
                            {displayName}
                          </span>
                          <span className="text-xs font-bold px-2.5 py-0.5 rounded-lg bg-teal-50 text-teal-800 tabular-nums">
                            +{purchase.quantity_added} {unitLabel}
                          </span>
                          {doubleConfirmationEnabled && ackMeta && (
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-lg ${
                                ackMeta.ack_status === 'confirmed'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-amber-50 text-amber-800'
                              }`}
                            >
                              {ackMeta.ack_status === 'confirmed'
                                ? 'مؤكّد'
                                : 'بانتظار التأكيد'}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center flex-wrap gap-2 text-xs text-slate-500">
                          <span className="tabular-nums">
                            التاريخ: {formatDateAr(purchase.purchase_date)}
                          </span>
                          {purchase.supplier && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>المورد: {purchase.supplier}</span>
                            </>
                          )}
                          {purchase.notes && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{purchase.notes}</span>
                            </>
                          )}
                          {ackMeta?.created_by_name && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>سجله: {ackMeta.created_by_name}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center flex-wrap gap-2 shrink-0">
                        {isOwner ? (
                          <div className="text-left">
                            <p className="text-sm font-mono font-bold tabular-nums text-slate-900">
                              {formatCurrency(
                                purchase.total_price,
                                normalizeCurrency(purchase.currency)
                              )}
                            </p>
                            <p className="text-[11px] font-mono tabular-nums text-slate-500">
                              للوحدة:{' '}
                              {formatCurrency(
                                purchase.unit_price,
                                normalizeCurrency(purchase.currency)
                              )}
                            </p>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 px-2 py-1 rounded-lg bg-slate-50">
                            <Lock className="w-3 h-3" />
                            <span>التكلفة للمالك</span>
                          </span>
                        )}

                        {isOwner && (
                          <button
                            type="button"
                            onClick={() =>
                              openConverter(
                                purchase.total_price,
                                normalizeCurrency(purchase.currency),
                                `فاتورة شراء ${displayName}`,
                                'preview'
                              )
                            }
                            title="تحويل العملة ⇄"
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl border border-slate-200 text-teal-700 hover:bg-teal-50"
                          >
                            <ArrowLeftRight className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {doubleConfirmationEnabled && canConfirm && onConfirmPurchase && (
                          <button
                            type="button"
                            onClick={() => onConfirmPurchase(purchase.id)}
                            className="min-h-[36px] px-3 rounded-xl bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>تأكيد</span>
                          </button>
                        )}

                        {isOwner && onDeletePurchase && (
                          confirmDeletePurchaseId === purchase.id ? (
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeletePurchase(purchase.id);
                                setConfirmDeletePurchaseId(null);
                              }}
                              className="min-h-[36px] px-2.5 rounded-xl bg-rose-600 text-white text-xs font-medium"
                            >
                              تأكيد الحذف
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePurchaseId(purchase.id)}
                              aria-label="حذف سجل الشراء"
                              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Add/Edit Inventory Material Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'تعديل مادة في المخزون' : 'إضافة مادة جديدة للعيادة'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {formError}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              اسم المادة *
            </label>
            <input
              type="text"
              required
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="مثال: قفازات طبية، حشوة كمبوزيت A2، مخدر موضعي..."
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                التصنيف
              </label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="ترميم / تعقيم / تخدير"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                الوحدة
              </label>
              <input
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="علبة / قطعة / حقنة"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                العملة الافتراضية
              </label>
              <select
                value={itemCurrency}
                onChange={(e) =>
                  setItemCurrency(e.target.value as 'ل.س' | 'USD')
                }
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold focus:outline-none focus:border-teal-500"
              >
                <option value="ل.س">ل.س</option>
                <option value="USD">USD</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                الموجود (الكمية الحالية)
              </label>
              <input
                type="number"
                min={0}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums focus:outline-none focus:border-teal-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                الحد المطلوب / الناقص
              </label>
              <input
                type="number"
                min={0}
                value={minThreshold}
                onChange={(e) => setMinThreshold(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums focus:outline-none focus:border-teal-500"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  تاريخ الانتهاء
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
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:border-teal-500"
                />
              </div>
            </div>
          </div>

          {isOwner && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-3">
              <p className="text-xs font-semibold text-slate-700">
                تكلفة المخزون التقديرية (اختياري — خاصة بالمالك)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    التكلفة ({costCurrency})
                  </label>
                  <div className="flex items-stretch gap-1.5">
                    <input
                      type="text"
                      inputMode="decimal"
                      dir="ltr"
                      value={purchaseCost}
                      onChange={(e) =>
                        setPurchaseCost(formatEditableNumberInput(e.target.value))
                      }
                      placeholder="0"
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-sm font-mono tabular-nums text-left focus:outline-none focus:border-teal-500"
                    />
                    <select
                      aria-label="عملة الشراء"
                      value={costCurrency}
                      onChange={(e) =>
                        setCostCurrency(e.target.value as 'ل.س' | 'USD')
                      }
                      className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 shrink-0"
                    >
                      <option value="ل.س">ل.س</option>
                      <option value="USD">USD</option>
                    </select>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-[11px] font-medium text-slate-600">
                      تاريخ الشراء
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
                      value={purchaseDate}
                      onChange={(e) => setPurchaseDate(e.target.value)}
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-sm font-mono focus:outline-none focus:border-teal-500"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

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
              disabled={saving}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 disabled:opacity-60"
            >
              {saving ? 'جاري الحفظ...' : editing ? 'حفظ التعديلات' : 'إضافة للعيادة'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Record Material Purchase Modal */}
      <Modal
        open={purchaseModalOpen}
        onClose={() => setPurchaseModalOpen(false)}
        title="تسجيل شراء مادة"
        subtitle="تُضاف الكمية تلقائياً إلى الموجود في المخزون وتُقيّد في سجل المشتريات"
      >
        <form onSubmit={handlePurchaseSubmit} className="space-y-4">
          {purchaseError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {purchaseError}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              المادة *
            </label>
            <select
              required
              value={purchaseItemId}
              onChange={(e) => {
                const nextId = e.target.value;
                setPurchaseItemId(nextId);
                const selected = itemMap.get(nextId);
                if (selected) {
                  setPurchaseCurrency(normalizeCurrency(selected.currency));
                }
              }}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:border-teal-500"
            >
              <option value="">اختر المادة...</option>
              {inventory.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.item_name} (الموجود: {item.quantity}{' '}
                  {item.unit || 'وحدة'})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                الكمية المشتراة المضافة *
              </label>
              <input
                type="number"
                required
                min={1}
                step="any"
                value={purchaseQty}
                onChange={(e) => setPurchaseQty(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono font-bold tabular-nums focus:outline-none focus:border-teal-500"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  تاريخ الشراء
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
                  value={purchaseEntryDate}
                  onChange={(e) => setPurchaseEntryDate(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:border-teal-500"
                />
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                السعر الإجمالي للشراء ({purchaseCurrency}) *
              </label>
              <button
                type="button"
                onClick={() =>
                  openConverter(
                    parseSafeNumber(purchaseTotal, 0),
                    purchaseCurrency,
                    'قيمة شراء المادة',
                    'purchase_form'
                  )
                }
                className="text-xs font-semibold text-teal-700 hover:underline inline-flex items-center gap-1"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>تحويل العملة ⇄</span>
              </button>
            </div>
            <div className="flex items-stretch gap-2">
              <input
                type="text"
                inputMode="decimal"
                dir="ltr"
                required
                value={purchaseTotal}
                onChange={(e) =>
                  setPurchaseTotal(formatEditableNumberInput(e.target.value))
                }
                placeholder="0"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono font-bold tabular-nums text-left focus:outline-none focus:border-teal-500"
              />
              <select
                aria-label="عملة فاتورة الشراء"
                value={purchaseCurrency}
                onChange={(e) =>
                  setPurchaseCurrency(e.target.value as 'ل.س' | 'USD')
                }
                className="min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 shrink-0"
              >
                <option value="ل.س">ل.س</option>
                <option value="USD">USD</option>
              </select>
            </div>
            {previewUnitPrice > 0 && (
              <p className="text-xs text-teal-700 font-mono tabular-nums mt-1.5">
                سعر الوحدة التلقائي:{' '}
                {formatCurrency(previewUnitPrice, purchaseCurrency)}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                المورد / المستودع (اختياري)
              </label>
              <input
                type="text"
                value={purchaseSupplier}
                onChange={(e) => setPurchaseSupplier(e.target.value)}
                placeholder="اسم المورد أو الشركة"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                ملاحظات (اختياري)
              </label>
              <input
                type="text"
                value={purchaseNotes}
                onChange={(e) => setPurchaseNotes(e.target.value)}
                placeholder="رقم الفاتورة أو تفاصيل إضافية"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-500"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setPurchaseModalOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingPurchase}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-60"
            >
              {savingPurchase ? 'جاري التسجيل...' : 'تأكيد تسجيل الشراء'}
            </button>
          </div>
        </form>
      </Modal>

      <CurrencyConverterModal
        open={converterOpen}
        onClose={() => setConverterOpen(false)}
        initialAmount={converterAmount}
        initialFromCurrency={converterFrom}
        settingsExchangeRate={usdToSyp}
        contextLabel={converterContext}
        applyButtonLabel={
          converterTarget === 'purchase_form'
            ? 'اعتماد المبلغ المحوّل'
            : 'إغلاق'
        }
        onApply={
          converterTarget === 'purchase_form' ? handleApplyConversion : undefined
        }
      />
    </div>
  );
};
