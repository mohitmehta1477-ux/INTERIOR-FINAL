/** Static source stays identical in SSR and the client, before module scripts. */
export const chunkRecoveryScript = String.raw`(function (target) {
  const key = "crm:chunk-recovery";
  let recovering = false;
  const recover = (error, event) => {
    const message = error instanceof Error ? error.message : String(error ?? "");
    if (!/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk .* failed/i.test(message)) return;
    if (recovering) return;
    try {
      const previous = Number(target.sessionStorage.getItem(key));
      const now = Date.now();
      if (previous > 0 && now - previous < 60_000) return;
      target.sessionStorage.setItem(key, String(now));
    } catch {
      // Without a persistent retry guard, automatic reload could loop forever.
      return;
    }
    recovering = true;
    event.preventDefault();
    target.location.reload();
  };
  target.addEventListener("vite:preloadError", (event) => {
    recover(event.payload, event);
  });
  target.addEventListener("unhandledrejection", (event) => recover(event.reason, event));
})(window);`;