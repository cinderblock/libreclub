import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

/** Whether this is the installed app, not a browser tab. */
const isInstalled = () =>
  matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** False on the server, which can't know. An app doesn't stop being one while it's open, so there's nothing to watch. */
export const useInstalled = () =>
  useSyncExternalStore(
    () => () => {},
    isInstalled,
    () => false,
  );

/** iPads say they are Macs, but no Mac has a touch screen. */
const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);

export type DeviceState =
  | 'checking'
  /** This browser has no notifications. */
  | 'unsupported'
  /** An iPhone or iPad, which only allows them in an installed app. */
  | 'install'
  /** Turned off in the browser's or phone's own settings, which only the person can change. */
  | 'blocked'
  | 'off'
  | 'on';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function currentSubscription() {
  if (!supported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

async function readState(): Promise<DeviceState> {
  if (!supported()) return isIos() && !isInstalled() ? 'install' : 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return (await currentSubscription()) ? 'on' : 'off';
}

async function post(fields: Record<string, string>) {
  const response = await fetch('/me/device', { method: 'POST', body: new URLSearchParams(fields) });
  if (!response.ok) throw new Error(`The server answered ${response.status}`);
}

async function subscribe(key: string) {
  const { pushManager } = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey: key };
  try {
    return await pushManager.subscribe(options);
  } catch (error) {
    // Left over from a different key, such as before the club's database was replaced.
    const old = await pushManager.getSubscription();
    if (!old) throw error;
    await old.unsubscribe();
    return pushManager.subscribe(options);
  }
}

/** Asks for permission. Must run straight from a tap, or browsers refuse. */
const allowed = async () => (await Notification.requestPermission()) === 'granted';

export function useDevice() {
  const [state, setState] = useState<DeviceState>('checking');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    void readState().then(setState);
  }, []);

  const run = useCallback(async (work: () => Promise<unknown>) => {
    setBusy(true);
    setFailed(false);
    try {
      await work();
    } catch (error) {
      console.error(error);
      setFailed(true);
    }
    setState(await readState());
    setBusy(false);
  }, []);

  return {
    state,
    busy,
    failed,
    turnOn: (key: string) =>
      run(async () => {
        if (!(await allowed())) return;
        const subscription = await subscribe(key);
        try {
          await post({ intent: 'add', first: 'yes', subscription: JSON.stringify(subscription) });
        } catch (error) {
          await subscription.unsubscribe();
          throw error;
        }
      }),
    turnOff: () => run(forgetDevice),
    /** Shows one without the server, for the demo. */
    example: (title: string, body: string) =>
      run(async () => {
        if (!(await allowed())) return;
        const registration = await navigator.serviceWorker.ready;
        await registration.showNotification(title, { body, icon: '/app-icon', data: { path: '/schedule' } });
      }),
  };
}

/** Stops notifications here. Also for signing out, so the next person on this device doesn't get them. */
export async function forgetDevice() {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await subscription.unsubscribe();
  await post({ intent: 'remove' });
}

/** Tells the server about this device again, because browsers can change its address, and sign-ins end. */
export async function refreshDevice() {
  const subscription = await currentSubscription();
  if (subscription) await post({ intent: 'add', subscription: JSON.stringify(subscription) });
}
