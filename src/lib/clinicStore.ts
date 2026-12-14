import {supabase} from './supabase';
import {
  AckStatus,
  ActionConfirmationMeta,
  getStoredJson,
  InventoryPurchase,
  LabPayment,
  MemberPermissions,
  PatientDiscountMap,
  PatientPayment,
  PatientPhoto,
  Profile,
  setStoredJson,
} from '../types/clinic';

export function getAckMetaMap(
  clinicId: string | null | undefined
): Record<string, ActionConfirmationMeta> {
  if (!clinicId) return {};
  return getStoredJson<Record<string, ActionConfirmationMeta>>(
    `mb_ack_meta_${clinicId}`,
    {}
  );
}

export function saveAckMetaEntry(
  clinicId: string | null | undefined,
  key: string,
  meta: ActionConfirmationMeta
): Record<string, ActionConfirmationMeta> {
  const current = getAckMetaMap(clinicId);
  const next = {...current, [key]: meta};
  if (clinicId) {
    setStoredJson(`mb_ack_meta_${clinicId}`, next);
  }
  return next;
}

export function resolveRecordAckMeta(
  record: {
    id: string;
    created_by?: string | null;
    ack_status?: AckStatus | string | null;
    acknowledged_by?: string | null;
    acknowledged_at?: string | null;
  },
  prefix: 'appointment' | 'invoice' | 'inventory_purchase',
  ackMetaMap: Record<string, ActionConfirmationMeta>,
  profileMap: Map<string, Profile>
): ActionConfirmationMeta | null {
  const localMeta = ackMetaMap[`${prefix}:${record.id}`];
  const createdBy = record.created_by || localMeta?.created_by || '';
  if (!createdBy && !record.ack_status && !localMeta) {
    return null;
  }

  const creatorProfile = createdBy ? profileMap.get(createdBy) : undefined;
  const ackBy = record.acknowledged_by ?? localMeta?.acknowledged_by ?? null;
  const ackProfile = ackBy ? profileMap.get(ackBy) : undefined;

  const rawStatus = record.ack_status || localMeta?.ack_status || 'confirmed';
  const ackStatus: AckStatus = rawStatus === 'pending' ? 'pending' : 'confirmed';

  return {
    created_by: createdBy,
    created_by_name:
      creatorProfile?.full_name || localMeta?.created_by_name || null,
    created_by_role:
      creatorProfile?.role || localMeta?.created_by_role || null,
    ack_status: ackStatus,
    acknowledged_by: ackBy,
    acknowledged_by_name:
      ackProfile?.full_name || localMeta?.acknowledged_by_name || null,
    acknowledged_at: record.acknowledged_at ?? localMeta?.acknowledged_at ?? null,
  };
}

export function canUserConfirmAction(
  meta: ActionConfirmationMeta | null | undefined,
  currentUserId: string | null | undefined,
  currentUserRole: string | null | undefined
): boolean {
  if (!meta || meta.ack_status !== 'pending') return false;
  if (!currentUserId) return false;
  if (meta.created_by && meta.created_by === currentUserId) return false;

  if (meta.created_by_role === 'owner') {
    return currentUserRole !== 'owner';
  }
  if (meta.created_by_role && meta.created_by_role !== 'owner') {
    return currentUserRole === 'owner';
  }
  return true;
}

export {
  doubleConfirmationStorageKey,
  getDoubleConfirmationEnabled,
  resolveDoubleConfirmationEnabled,
  saveDoubleConfirmationEnabled,
} from './doubleConfirmation';

export function getMemberPermissionsMap(
  clinicId: string | null | undefined
): Record<string, Partial<MemberPermissions>> {
  if (!clinicId) return {};
  return getStoredJson<Record<string, Partial<MemberPermissions>>>(
    `mb_member_permissions_${clinicId}`,
    {}
  );
}

export function saveMemberPermissionsLocal(
  clinicId: string | null | undefined,
  memberId: string,
  perms: MemberPermissions
): Record<string, Partial<MemberPermissions>> {
  const current = getMemberPermissionsMap(clinicId);
  const next = {...current, [memberId]: perms};
  if (clinicId) {
    setStoredJson(`mb_member_permissions_${clinicId}`, next);
  }
  return next;
}

// --- Patient Clinical Photos ---
function photosStorageKey(clinicId: string | null | undefined, patientId: string) {
  return `mb_patient_photos_${clinicId || 'default'}_${patientId}`;
}

export async function compressClinicalImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('تنسيق الصورة غير مدعوم.'));
      img.onload = () => {
        const maxDim = 1400;
        let {width, height} = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export async function loadPatientPhotos(
  clinicId: string | null | undefined,
  patientId: string
): Promise<PatientPhoto[]> {
  const local = getStoredJson<PatientPhoto[]>(
    photosStorageKey(clinicId, patientId),
    []
  );
  try {
    const {data, error} = await supabase
      .from('patient_photos')
      .select('*')
      .eq('patient_id', patientId)
      .order('created_at', {ascending: false});

    if (error || !data) {
      return local;
    }

    const dbPhotos = data as PatientPhoto[];
    const seen = new Set(dbPhotos.map((p) => p.id));
    const merged = [...dbPhotos, ...local.filter((p) => !seen.has(p.id))];
    setStoredJson(photosStorageKey(clinicId, patientId), merged);
    return merged;
  } catch {
    return local;
  }
}

export async function addPatientPhoto(params: {
  clinicId: string | null;
  patientId: string;
  file: File;
  caption?: string;
  userId: string | null;
}): Promise<PatientPhoto> {
  const dataUrl = await compressClinicalImage(params.file);
  const photoId =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `photo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let finalUrl = dataUrl;
  // Best-effort upload to Supabase Storage bucket if configured
  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const path = `${params.clinicId || 'clinic'}/${params.patientId}/${photoId}.jpg`;
    const {error: uploadErr} = await supabase.storage
      .from('patient-photos')
      .upload(path, blob, {contentType: 'image/jpeg', upsert: true});

    if (!uploadErr) {
      const {data: pub} = supabase.storage
        .from('patient-photos')
        .getPublicUrl(path);
      if (pub?.publicUrl) {
        finalUrl = pub.publicUrl;
      }
    }
  } catch {
    // Fallback to compressed inline dataUrl
  }

  const newPhoto: PatientPhoto = {
    id: photoId,
    clinic_id: params.clinicId,
    patient_id: params.patientId,
    image_url: finalUrl,
    caption: params.caption?.trim() || params.file.name.replace(/\.[^.]+$/, '') || null,
    created_by: params.userId,
    created_at: new Date().toISOString(),
  };

  try {
    const {data, error} = await supabase
      .from('patient_photos')
      .insert([newPhoto])
      .select('*')
      .single();
    if (!error && data) {
      const saved = data as PatientPhoto;
      const existing = getStoredJson<PatientPhoto[]>(
        photosStorageKey(params.clinicId, params.patientId),
        []
      );
      setStoredJson(photosStorageKey(params.clinicId, params.patientId), [
        saved,
        ...existing.filter((p) => p.id !== saved.id),
      ]);
      return saved;
    }
  } catch {
    // Fallback to localStorage below
  }

  const existing = getStoredJson<PatientPhoto[]>(
    photosStorageKey(params.clinicId, params.patientId),
    []
  );
  setStoredJson(photosStorageKey(params.clinicId, params.patientId), [
    newPhoto,
    ...existing,
  ]);
  return newPhoto;
}

export async function deletePatientPhoto(
  clinicId: string | null | undefined,
  patientId: string,
  photoId: string
): Promise<void> {
  try {
    await supabase.from('patient_photos').delete().eq('id', photoId);
  } catch {
    // Ignore DB errors when table is not present
  }
  const existing = getStoredJson<PatientPhoto[]>(
    photosStorageKey(clinicId, patientId),
    []
  );
  setStoredJson(
    photosStorageKey(clinicId, patientId),
    existing.filter((p) => p.id !== photoId)
  );
}

// --- Patient Overall Account Discount & Payments ---
function discountStorageKey(
  clinicId: string | null | undefined,
  patientId: string
) {
  return `mb_patient_discount_${clinicId || 'default'}_${patientId}`;
}

export function loadPatientDiscounts(
  clinicId: string | null | undefined,
  patientId: string
): PatientDiscountMap {
  return getStoredJson<PatientDiscountMap>(
    discountStorageKey(clinicId, patientId),
    {}
  );
}

export function savePatientDiscount(
  clinicId: string | null | undefined,
  patientId: string,
  currency: 'ل.س' | 'USD',
  discountPercent: number
): PatientDiscountMap {
  const clamped = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  const current = loadPatientDiscounts(clinicId, patientId);
  const next = {...current, [currency]: clamped};
  setStoredJson(discountStorageKey(clinicId, patientId), next);
  return next;
}

function paymentsStorageKey(
  clinicId: string | null | undefined,
  patientId: string
) {
  return `mb_patient_payments_${clinicId || 'default'}_${patientId}`;
}

export function loadPatientPayments(
  clinicId: string | null | undefined,
  patientId: string
): PatientPayment[] {
  return getStoredJson<PatientPayment[]>(
    paymentsStorageKey(clinicId, patientId),
    []
  );
}

export function loadAllClinicPayments(
  clinicId: string | null | undefined,
  patientIds: string[]
): PatientPayment[] {
  const all: PatientPayment[] = [];
  for (const pid of patientIds) {
    all.push(...loadPatientPayments(clinicId, pid));
  }
  return all.sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
}

export function savePatientPaymentEntry(
  clinicId: string | null | undefined,
  payment: PatientPayment
): PatientPayment[] {
  const current = loadPatientPayments(clinicId, payment.patient_id);
  const next = [
    payment,
    ...current.filter((p) => p.id !== payment.id),
  ];
  setStoredJson(paymentsStorageKey(clinicId, payment.patient_id), next);
  return next;
}

export function updatePatientPaymentAck(
  clinicId: string | null | undefined,
  patientId: string,
  paymentId: string,
  ackUserId: string,
  ackUserName: string | null
): PatientPayment[] {
  const current = loadPatientPayments(clinicId, patientId);
  const next = current.map((p) =>
    p.id === paymentId
      ? {
          ...p,
          ack_status: 'confirmed' as const,
          acknowledged_by: ackUserId,
          acknowledged_by_name: ackUserName,
          acknowledged_at: new Date().toISOString(),
        }
      : p
  );
  setStoredJson(paymentsStorageKey(clinicId, patientId), next);
  return next;
}

// --- Appointment Auto-Completion Metadata ---
export function getAutoCompletedMap(
  clinicId: string | null | undefined
): Record<string, boolean> {
  if (!clinicId) return {};
  return getStoredJson<Record<string, boolean>>(
    `mb_appt_auto_completed_${clinicId}`,
    {}
  );
}

export function saveAutoCompletedEntries(
  clinicId: string | null | undefined,
  entries: Record<string, boolean>
): Record<string, boolean> {
  const current = getAutoCompletedMap(clinicId);
  const next = {...current, ...entries};
  if (clinicId) {
    setStoredJson(`mb_appt_auto_completed_${clinicId}`, next);
  }
  return next;
}

export function getManualAppointmentOverrideMap(
  clinicId: string | null | undefined
): Record<string, boolean> {
  if (!clinicId) return {};
  return getStoredJson<Record<string, boolean>>(
    `mb_appt_manual_override_${clinicId}`,
    {}
  );
}

export function saveManualAppointmentOverride(
  clinicId: string | null | undefined,
  appointmentId: string,
  overridden: boolean
): Record<string, boolean> {
  const current = getManualAppointmentOverrideMap(clinicId);
  const next = {...current};
  if (overridden) {
    next[appointmentId] = true;
  } else {
    delete next[appointmentId];
  }
  if (clinicId) {
    setStoredJson(`mb_appt_manual_override_${clinicId}`, next);
  }
  return next;
}

// --- Appointment WhatsApp Reminder Persistence ---
export interface WhatsAppReminderMeta {
  reminded: boolean;
  reminded_at: string | null;
}

export function getWhatsAppRemindedMap(
  clinicId: string | null | undefined
): Record<string, WhatsAppReminderMeta> {
  if (!clinicId) return {};
  return getStoredJson<Record<string, WhatsAppReminderMeta>>(
    `mb_appt_whatsapp_reminded_${clinicId}`,
    {}
  );
}

export function saveWhatsAppRemindedEntry(
  clinicId: string | null | undefined,
  appointmentId: string,
  reminded: boolean,
  remindedAt?: string | null
): Record<string, WhatsAppReminderMeta> {
  const current = getWhatsAppRemindedMap(clinicId);
  const next: Record<string, WhatsAppReminderMeta> = {
    ...current,
    [appointmentId]: {
      reminded,
      reminded_at: reminded ? remindedAt ?? new Date().toISOString() : null,
    },
  };
  if (clinicId) {
    setStoredJson(`mb_appt_whatsapp_reminded_${clinicId}`, next);
  }
  return next;
}

// --- Clinic Inventory Meta & Purchase Ledger ---
export interface InventoryItemMeta {
  currency: 'ل.س' | 'USD';
  last_unit_price?: number | null;
}

export function getInventoryItemMetaMap(
  clinicId: string | null | undefined
): Record<string, InventoryItemMeta> {
  if (!clinicId) return {};
  return getStoredJson<Record<string, InventoryItemMeta>>(
    `mb_inventory_item_meta_${clinicId}`,
    {}
  );
}

export function saveInventoryItemMeta(
  clinicId: string | null | undefined,
  itemId: string,
  meta: InventoryItemMeta
): Record<string, InventoryItemMeta> {
  const current = getInventoryItemMetaMap(clinicId);
  const next = {...current, [itemId]: meta};
  if (clinicId) {
    setStoredJson(`mb_inventory_item_meta_${clinicId}`, next);
  }
  return next;
}

function purchasesStorageKey(clinicId: string | null | undefined) {
  return `mb_inventory_purchases_${clinicId || 'default'}`;
}

export function getLocalInventoryPurchases(
  clinicId: string | null | undefined
): InventoryPurchase[] {
  if (!clinicId) return [];
  return getStoredJson<InventoryPurchase[]>(purchasesStorageKey(clinicId), []);
}

export function saveInventoryPurchaseLocal(
  clinicId: string | null | undefined,
  purchase: InventoryPurchase
): InventoryPurchase[] {
  const current = getLocalInventoryPurchases(clinicId);
  const next = [purchase, ...current.filter((p) => p.id !== purchase.id)].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
  if (clinicId) {
    setStoredJson(purchasesStorageKey(clinicId), next);
  }
  return next;
}

export function updateInventoryPurchaseAckLocal(
  clinicId: string | null | undefined,
  purchaseId: string,
  ackUserId: string,
  ackUserName: string | null
): InventoryPurchase[] {
  const current = getLocalInventoryPurchases(clinicId);
  const next = current.map((p) =>
    p.id === purchaseId
      ? {
          ...p,
          ack_status: 'confirmed' as const,
          acknowledged_by: ackUserId,
          acknowledged_by_name: ackUserName,
          acknowledged_at: new Date().toISOString(),
        }
      : p
  );
  if (clinicId) {
    setStoredJson(purchasesStorageKey(clinicId), next);
  }
  return next;
}

export function deleteInventoryPurchaseLocal(
  clinicId: string | null | undefined,
  purchaseId: string
): InventoryPurchase[] {
  const current = getLocalInventoryPurchases(clinicId);
  const next = current.filter((p) => p.id !== purchaseId);
  if (clinicId) {
    setStoredJson(purchasesStorageKey(clinicId), next);
  }
  return next;
}

export async function loadInventoryPurchases(
  clinicId: string | null | undefined
): Promise<InventoryPurchase[]> {
  if (!clinicId) return [];
  const local = getLocalInventoryPurchases(clinicId);
  try {
    const {data, error} = await supabase
      .from('clinic_inventory_purchases')
      .select('*')
      .eq('clinic_id', clinicId)
      .order('created_at', {ascending: false});

    if (error || !data) {
      return local;
    }

    const dbRows = data as InventoryPurchase[];
    const seen = new Set(dbRows.map((p) => p.id));
    const merged = [
      ...dbRows,
      ...local.filter((p) => !seen.has(p.id)),
    ].sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
    setStoredJson(purchasesStorageKey(clinicId), merged);
    return merged;
  } catch {
    return local;
  }
}

// --- Clinic Logo & Patient PDF Storage Helpers ---
export async function compressClinicLogo(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الشعار.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('صيغة الصورة غير مدعومة للشعار.'));
      img.onload = () => {
        const maxDim = 420;
        let {width, height} = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export async function uploadClinicLogo(
  clinicId: string | null | undefined,
  file: File
): Promise<string> {
  const dataUrl = await compressClinicLogo(file);
  if (!clinicId) return dataUrl;

  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const path = `${clinicId}/clinic-logo-${Date.now()}.png`;
    for (const bucket of ['clinic-assets', 'patient-photos']) {
      const {error: uploadErr} = await supabase.storage
        .from(bucket)
        .upload(path, blob, {contentType: 'image/png', upsert: true});
      if (!uploadErr) {
        const {data: pub} = supabase.storage.from(bucket).getPublicUrl(path);
        if (pub?.publicUrl) {
          return pub.publicUrl;
        }
      }
    }
  } catch {
    // Fallback to inline PNG dataUrl when storage bucket isn't provisioned
  }
  return dataUrl;
}

export async function uploadPatientPdfBestEffort(
  clinicId: string | null | undefined,
  patientId: string,
  pdfFile: File
): Promise<string | null> {
  if (!clinicId) return null;
  try {
    const safeName = `report-${Date.now()}.pdf`;
    const path = `${clinicId}/${patientId}/${safeName}`;
    const {error} = await supabase.storage
      .from('patient-reports')
      .upload(path, pdfFile, {contentType: 'application/pdf', upsert: true});
    if (error) return null;
    const {data: pub} = supabase.storage
      .from('patient-reports')
      .getPublicUrl(path);
    return pub?.publicUrl || null;
  } catch {
    return null;
  }
}

// --- Clinic Lab Payments Ledger ("دفعات المخابر") ---
function labPaymentsStorageKey(clinicId: string | null | undefined) {
  return `mb_lab_payments_${clinicId || 'default'}`;
}

export function getLocalLabPayments(
  clinicId: string | null | undefined
): LabPayment[] {
  if (!clinicId) return [];
  return getStoredJson<LabPayment[]>(labPaymentsStorageKey(clinicId), []);
}

export function saveLabPaymentLocal(
  clinicId: string | null | undefined,
  payment: LabPayment
): LabPayment[] {
  const current = getLocalLabPayments(clinicId);
  const next = [payment, ...current.filter((p) => p.id !== payment.id)].sort(
    (a, b) => {
      const dateCmp = (b.payment_date || '').localeCompare(a.payment_date || '');
      if (dateCmp !== 0) return dateCmp;
      return (
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    }
  );
  if (clinicId) {
    setStoredJson(labPaymentsStorageKey(clinicId), next);
  }
  return next;
}

export function deleteLabPaymentLocal(
  clinicId: string | null | undefined,
  paymentId: string
): LabPayment[] {
  const current = getLocalLabPayments(clinicId);
  const next = current.filter((p) => p.id !== paymentId);
  if (clinicId) {
    setStoredJson(labPaymentsStorageKey(clinicId), next);
  }
  return next;
}

export async function loadLabPayments(
  clinicId: string | null | undefined
): Promise<LabPayment[]> {
  if (!clinicId) return [];
  const local = getLocalLabPayments(clinicId);
  try {
    const {data, error} = await supabase
      .from('clinic_lab_payments')
      .select('*')
      .eq('clinic_id', clinicId)
      .order('payment_date', {ascending: false})
      .order('created_at', {ascending: false});

    if (error || !data) {
      return local;
    }

    const dbRows = data as LabPayment[];
    const seen = new Set(dbRows.map((p) => p.id));
    const merged = [
      ...dbRows,
      ...local.filter((p) => !seen.has(p.id)),
    ].sort((a, b) => {
      const dateCmp = (b.payment_date || '').localeCompare(a.payment_date || '');
      if (dateCmp !== 0) return dateCmp;
      return (
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    });
    setStoredJson(labPaymentsStorageKey(clinicId), merged);
    return merged;
  } catch {
    return local;
  }
}


