import {supabase} from './supabase';

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export function getVapidPublicKey(): string {
  const raw = import.meta.env.VITE_VAPID_PUBLIC_KEY;
  return typeof raw === 'string' ? raw.trim() : '';
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const registration = await navigator.serviceWorker.getRegistration('/');
    if (!registration) return null;
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export interface SubscribeDeviceParams {
  userId: string;
  clinicId: string | null;
}

export async function subscribeDeviceToPush({
  userId,
  clinicId,
}: SubscribeDeviceParams): Promise<{subscription: PushSubscription; endpoint: string}> {
  if (!isPushSupported()) {
    throw new Error(
      'هذا المتصفح لا يدعم إشعارات الدفع الفورية حالياً. على أجهزة iOS/iPadOS يرجى تثبيت التطبيق أولاً عبر "إضافة إلى الشاشة الرئيسية".'
    );
  }

  const vapidPublicKey = getVapidPublicKey();
  if (!vapidPublicKey || vapidPublicKey === 'MY_VAPID_PUBLIC_KEY') {
    throw new Error(
      'مفتاح إشعارات الخادم العام (VITE_VAPID_PUBLIC_KEY) غير مضبوط بعد في متغيرات البيئة.'
    );
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }

  if (permission === 'denied') {
    throw new Error(
      'تم حظر إذن الإشعارات في المتصفح. يرجى السماح بالإشعارات من إعدادات الموقع ثم المحاولة مجدداً.'
    );
  }

  if (permission !== 'granted') {
    throw new Error('لم يتم منح إذن إظهار الإشعارات.');
  }

  let registration = await navigator.serviceWorker.getRegistration('/');
  if (!registration) {
    registration = await navigator.serviceWorker.register('/sw.js', {scope: '/'});
  }
  const readyRegistration = await navigator.serviceWorker.ready;

  let subscription = await readyRegistration.pushManager.getSubscription();
  if (!subscription) {
    const applicationServerKey = urlBase64ToUint8Array(vapidPublicKey);
    subscription = await readyRegistration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    });
  }

  const json = subscription.toJSON();
  const endpoint = subscription.endpoint || json.endpoint || '';
  const p256dh = json.keys?.p256dh || '';
  const auth = json.keys?.auth || '';

  if (!endpoint || !p256dh || !auth) {
    throw new Error('تعذر استخراج بيانات اشتراك الإشعارات من المتصفح.');
  }

  // Persist into Supabase push_subscriptions (check existing endpoint to avoid duplicates cleanly)
  const {data: existingRow, error: lookupErr} = await supabase
    .from('push_subscriptions')
    .select('id')
    .eq('endpoint', endpoint)
    .maybeSingle();

  if (lookupErr) {
    throw new Error(`تعذر التحقق من اشتراك الإشعارات: ${lookupErr.message}`);
  }

  if (existingRow?.id) {
    const {error: updateErr} = await supabase
      .from('push_subscriptions')
      .update({
        user_id: userId,
        clinic_id: clinicId,
        p256dh,
        auth,
      })
      .eq('id', existingRow.id);

    if (updateErr) {
      throw new Error(`تعذر تحديث اشتراك الإشعارات: ${updateErr.message}`);
    }
  } else {
    const {error: insertErr} = await supabase.from('push_subscriptions').insert([
      {
        user_id: userId,
        clinic_id: clinicId,
        endpoint,
        p256dh,
        auth,
      },
    ]);

    if (insertErr) {
      throw new Error(`تعذر حفظ اشتراك الإشعارات: ${insertErr.message}`);
    }
  }

  return {subscription, endpoint};
}

export async function unsubscribeDeviceFromPush(): Promise<void> {
  const existing = await getExistingPushSubscription();
  if (!existing) return;

  const endpoint = existing.endpoint;
  await existing.unsubscribe();

  if (endpoint) {
    const {error} = await supabase
      .from('push_subscriptions')
      .delete()
      .eq('endpoint', endpoint);
    if (error) {
      throw new Error(`تعذر حذف اشتراك الإشعارات: ${error.message}`);
    }
  }
}
