const DEVICE_KEY = 'dp-delivery-device-id';

/** A stable id of this phone for the sync endpoint, made once and kept in localStorage. */
export const getDeviceId = (): string => {
  const existing = window.localStorage.getItem(DEVICE_KEY);
  if (existing) return existing;
  const created = `pwa-${crypto.randomUUID().slice(0, 8)}`;
  window.localStorage.setItem(DEVICE_KEY, created);
  return created;
};

/** True on a phone that ran the delivery app before: only then is there a queue to start. */
export const isDeliveryDevice = (): boolean => window.localStorage.getItem(DEVICE_KEY) !== null;
