import {getStoredJson, setStoredJson} from '../types/clinic';

export function doubleConfirmationStorageKey(
  clinicId: string | null | undefined
): string {
  return `mb_double_confirmation_enabled_${clinicId || 'default'}`;
}

export function getDoubleConfirmationEnabled(
  clinicId: string | null | undefined
): boolean {
  if (!clinicId || typeof localStorage === 'undefined') return false;
  try {
    const raw = localStorage.getItem(doubleConfirmationStorageKey(clinicId));
    if (!raw) return false;
    return JSON.parse(raw) === true;
  } catch {
    return false;
  }
}

export function saveDoubleConfirmationEnabled(
  clinicId: string | null | undefined,
  enabled: boolean
): boolean {
  const normalized = Boolean(enabled);
  if (clinicId && typeof localStorage !== 'undefined') {
    setStoredJson(doubleConfirmationStorageKey(clinicId), normalized);
  }
  return normalized;
}

export function resolveDoubleConfirmationEnabled(params: {
  clinicId: string | null | undefined;
  dbValue?: boolean | null;
  cachedValue?: boolean | null;
}): boolean {
  if (typeof params.dbValue === 'boolean') {
    return params.dbValue;
  }
  if (params.clinicId && typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(
        doubleConfirmationStorageKey(params.clinicId)
      );
      if (raw !== null) {
        return JSON.parse(raw) === true;
      }
    } catch {
      // Ignore storage parse errors and fall back cleanly
    }
  }
  if (typeof params.cachedValue === 'boolean') {
    return params.cachedValue;
  }
  return false;
}

export function shouldRequireDoubleConfirmationAck(
  doubleConfirmationEnabled: boolean | null | undefined
): boolean {
  return doubleConfirmationEnabled === true;
}

export function resolveInitialAckStatus(
  doubleConfirmationEnabled: boolean | null | undefined
): 'pending' | 'confirmed' {
  return shouldRequireDoubleConfirmationAck(doubleConfirmationEnabled)
    ? 'pending'
    : 'confirmed';
}

export {getStoredJson};
