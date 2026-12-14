import test from 'node:test';
import assert from 'node:assert/strict';
import {
  doubleConfirmationStorageKey,
  getDoubleConfirmationEnabled,
  resolveDoubleConfirmationEnabled,
  resolveInitialAckStatus,
  saveDoubleConfirmationEnabled,
  shouldRequireDoubleConfirmationAck,
} from './doubleConfirmation';

function installMockLocalStorage() {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, val: string) => {
      store.set(key, String(val));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
  return store;
}

test('Double confirmation defaults strictly to OFF (false) for solo clinics', () => {
  installMockLocalStorage();
  assert.equal(getDoubleConfirmationEnabled('clinic-1'), false);
  assert.equal(
    resolveDoubleConfirmationEnabled({clinicId: 'clinic-1'}),
    false
  );
  assert.equal(shouldRequireDoubleConfirmationAck(false), false);
  assert.equal(shouldRequireDoubleConfirmationAck(undefined), false);
  assert.equal(resolveInitialAckStatus(false), 'confirmed');
});

test('Double confirmation toggles cleanly between OFF and ON and persists per clinic', () => {
  const store = installMockLocalStorage();

  // Enable for clinic-1
  assert.equal(saveDoubleConfirmationEnabled('clinic-1', true), true);
  assert.equal(
    store.get(doubleConfirmationStorageKey('clinic-1')),
    'true'
  );
  assert.equal(getDoubleConfirmationEnabled('clinic-1'), true);
  assert.equal(
    resolveDoubleConfirmationEnabled({clinicId: 'clinic-1'}),
    true
  );
  assert.equal(resolveInitialAckStatus(true), 'pending');

  // Other clinic remains OFF by default
  assert.equal(getDoubleConfirmationEnabled('clinic-2'), false);

  // Disable back to OFF
  assert.equal(saveDoubleConfirmationEnabled('clinic-1', false), false);
  assert.equal(getDoubleConfirmationEnabled('clinic-1'), false);
  assert.equal(
    resolveDoubleConfirmationEnabled({clinicId: 'clinic-1'}),
    false
  );
  assert.equal(resolveInitialAckStatus(false), 'confirmed');
});

test('DB setting overrides cached setting when explicitly present', () => {
  installMockLocalStorage();
  saveDoubleConfirmationEnabled('clinic-1', true);

  assert.equal(
    resolveDoubleConfirmationEnabled({
      clinicId: 'clinic-1',
      dbValue: false,
      cachedValue: true,
    }),
    false
  );

  assert.equal(
    resolveDoubleConfirmationEnabled({
      clinicId: 'clinic-2',
      dbValue: null,
      cachedValue: true,
    }),
    true
  );
});
