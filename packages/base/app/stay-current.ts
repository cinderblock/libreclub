import { useEffect, useEffectEvent, useRef } from 'react';
import { useFetchers, useLocation, useNavigation, useRevalidator } from 'react-router';

const EVERY_MS = 5 * 60_000;
/** Someone going back and forth between two apps doesn't need a check each time. */
const SOONEST_MS = 30_000;
const PATIENCE_MS = 10_000;
const RELOADED_FOR = 'libreclub-reloaded-for';

/** Undefined when there's no telling, such as without a connection. */
async function liveVersion(): Promise<string | undefined> {
  try {
    const response = await fetch('/version', { cache: 'no-store', signal: AbortSignal.timeout(PATIENCE_MS) });
    if (!response.ok) throw new Error(`The version check answered ${response.status}`);
    return ((await response.json()) as { version: string }).version;
  } catch (error) {
    console.warn('Couldn’t check for a new version', error);
    return undefined;
  }
}

/** Only once for each version. If a reload brings back the old one, such as halfway through a deploy, stop there. */
function reloadFor(version: string) {
  try {
    if (sessionStorage.getItem(RELOADED_FOR) === version) return;
    sessionStorage.setItem(RELOADED_FOR, version);
  } catch (error) {
    // Without storage, nothing would stop it from reloading forever.
    console.warn('This browser can’t remember a reload, so the next link gets the new version', error);
    return;
  }
  location.reload();
}

/** A button that changes only this page, such as one that opens a form. What it did would be lost. */
const opensSomething = (target: EventTarget | null) =>
  target instanceof Element && target.closest('button:not([type=submit]), input[type=file]') !== null;

/**
 * Keeps an open page up to date: when someone comes back to it, and every few minutes while they look at it. Usually
 * that only loads its data again. After a deploy the whole page reloads, but only when they come back and have
 * nothing unfinished on it. Otherwise the next link they follow does it.
 */
export function useStayCurrent() {
  const { pathname } = useLocation();
  const navigation = useNavigation();
  const fetchers = useFetchers();
  const { state, revalidate } = useRevalidator();
  const idle = navigation.state === 'idle' && state === 'idle' && fetchers.every(fetcher => fetcher.state === 'idle');
  const inUse = useRef(false);
  const outdated = useRef(false);
  const checkedAt = useRef(0);

  useEffect(() => {
    inUse.current = false;
  }, [pathname]);

  const check = useEffectEvent(async () => {
    checkedAt.current = Date.now();
    const version = await liveVersion();
    if (version) outdated.current = version !== import.meta.env.BUILD_ID;
    return version;
  });
  // These see the page as it is once the answer is here, not as it was when the check began.
  const settle = useEffectEvent((version: string | undefined, returned: boolean) => {
    if (!version || !idle || document.visibilityState !== 'visible') return;
    if (outdated.current) {
      // New data could be more than the old page understands.
      if (returned && !inUse.current) reloadFor(version);
      return;
    }
    void revalidate();
  });
  const follow = useEffectEvent((event: MouseEvent) => {
    if (opensSomething(event.target)) inUse.current = true;
    if (!outdated.current || inUse.current || !idle) return;
    const link = event.target instanceof Element && event.target.closest('a');
    // Without React Router's own handler, the browser follows the link itself, which gets the new version.
    if (link && link.origin === location.origin) event.stopPropagation();
  });

  useEffect(() => {
    // The website editor's preview.
    if (window.parent !== window) return;
    checkedAt.current = Date.now();
    const look = async (returned: boolean) => settle(await check(), returned);
    const onReturn = () => {
      if (document.visibilityState === 'visible' && Date.now() - checkedAt.current >= SOONEST_MS) void look(true);
    };
    const onType = () => {
      inUse.current = true;
    };
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void look(false);
    }, EVERY_MS);
    const until = new AbortController();
    const { signal } = until;
    document.addEventListener('visibilitychange', onReturn, { signal });
    // Back from the browser's own copy of the page.
    window.addEventListener('pageshow', onReturn, { signal });
    window.addEventListener('input', onType, { signal, capture: true });
    window.addEventListener('change', onType, { signal, capture: true });
    // Before React's handlers.
    window.addEventListener('click', event => follow(event), { signal, capture: true });
    return () => {
      clearInterval(timer);
      until.abort();
    };
  }, []);
}
