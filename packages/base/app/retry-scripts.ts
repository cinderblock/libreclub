/**
 * Runs before anything else on the page. Right after a deploy, or on a bad connection, some of a page's scripts can
 * fail to load, and then none of its buttons work. So the page reloads, a few times at most, waiting longer each time.
 * Once it has started, React Router reloads by itself when a script is missing. This is plain text, because it can't
 * be in one of those scripts.
 */
export const retryScripts = `(() => {
  const waits = [1000, 5000, 15000], key = 'libreclub-retries';
  let failed = false;
  addEventListener('error', ({ target }) => {
    if (failed || 'started' in document.documentElement.dataset) return;
    const own = target instanceof HTMLScriptElement ? target.type === 'module'
      : target instanceof HTMLLinkElement && /^(modulepreload|stylesheet)$/.test(target.rel);
    if (!own) return;
    failed = true;
    let wait;
    try {
      const last = JSON.parse(sessionStorage.getItem(key) || '{}');
      const tries = Date.now() - last.at < 300000 ? last.tries : 0;
      wait = waits[tries];
      sessionStorage.setItem(key, JSON.stringify({ tries: tries + 1, at: Date.now() }));
    } catch (error) {
      console.warn('This browser can’t count reloads, so this page won’t try again', error);
    }
    if (wait === undefined) return;
    const again = () => {
      // It got going after all.
      if (target.rel !== 'stylesheet' && 'started' in document.documentElement.dataset) return;
      if (navigator.onLine) location.reload();
      else addEventListener('online', () => location.reload());
    };
    setTimeout(again, wait);
  }, true);
})()`;
