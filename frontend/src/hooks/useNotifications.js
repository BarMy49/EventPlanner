import { useEffect, useRef, useState } from 'react';
import { request } from '../utils/api.js';
import { isPushSupported, resumePush, turnOffPush, turnOnPush } from '../utils/push.js';

const CHECK_EVERY_MS = 60_000;

// Loads notifications now and then, and at once when the browser receives one. `onNews` runs when a
// new one arrives, and `onOpen` when the person clicks one outside the app.
export function useNotifications({ token, onNews, onOpen }) {
  const [notifications, setNotifications] = useState([]);
  const [isPushOn, setIsPushOn] = useState(false);
  const callbacks = useRef({});
  callbacks.current = { onNews, onOpen };

  useEffect(() => {
    setNotifications([]);
    setIsPushOn(false);
    if (!token) return undefined;

    let isCurrent = true;
    let newestId = null;
    async function check() {
      if (document.hidden) return;
      // Without a connection, the next check tries again.
      const loaded = await request('/notifications', { token }).catch(() => null);
      if (!isCurrent || !loaded) return;
      const loadedId = loaded[0]?.id ?? 0;
      if (newestId !== null && loadedId > newestId) callbacks.current.onNews();
      newestId = loadedId;
      setNotifications(loaded);
    }
    function onMessage({ data }) {
      if (data.type === 'notification') check();
      if (data.type === 'open') callbacks.current.onOpen(data.proposalId);
    }

    check();
    resumePush(token).then((isOn) => isCurrent && setIsPushOn(isOn), () => {});
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', check);
    if (isPushSupported()) navigator.serviceWorker.addEventListener('message', onMessage);
    return () => {
      isCurrent = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      if (isPushSupported()) navigator.serviceWorker.removeEventListener('message', onMessage);
    };
  }, [token]);

  async function markRead() {
    setNotifications(await request('/notifications/read', { method: 'POST', token }));
  }

  async function togglePush() {
    if (isPushOn) await turnOffPush();
    else await turnOnPush(token);
    setIsPushOn(!isPushOn);
  }

  return { notifications, isPushOn, markRead, togglePush };
}
