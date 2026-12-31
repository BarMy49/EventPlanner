import { t } from '../i18n.js';

export function isPushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

// iPhones and iPads support notifications only for sites added to the home screen.
export function needsHomeScreen() {
  return !isPushSupported() && (/iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
}

async function currentSubscription() {
  if (!isPushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) || null;
}

function send(api, subscription) {
  return api('/push/subscriptions', { method: 'POST', json: subscription.toJSON() });
}

function toBytes(base64url) {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

// Returns whether notifications are on. Sends the subscription again, because someone else may have
// used this browser in the meantime.
export async function resumePush(api) {
  const subscription = await currentSubscription();
  if (!subscription || Notification.permission !== 'granted') return false;
  await send(api, subscription);
  return true;
}

export async function turnOnPush(api) {
  if (await Notification.requestPermission() !== 'granted') {
    throw new Error(t('notifications.blocked'));
  }
  await navigator.serviceWorker.register('/sw.js');
  const registration = await navigator.serviceWorker.ready;
  const { public_key: publicKey } = await api('/push/key');
  // An old subscription can belong to an earlier key of the server.
  await (await registration.pushManager.getSubscription())?.unsubscribe();
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(publicKey) })
    // Some browsers, such as Brave, block the service that delivers notifications.
    .catch(() => { throw new Error(t('notifications.refused')); });
  await send(api, subscription);
}

// The server forgets the subscription when it next tries to use it.
export async function turnOffPush() {
  await (await currentSubscription())?.unsubscribe();
}
