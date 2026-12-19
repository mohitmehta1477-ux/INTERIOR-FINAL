/**
 * Which backend this build talks to. Set at build time from CRM_BACKEND by
 * scripts/hostinger/build.mjs. Lovable Cloud builds leave it empty.
 */
export const isHostingerBackend = import.meta.env["VITE_CRM_BACKEND"] === "hostinger";

/** Shown when a screen has not been moved to the Hostinger database yet. */
export const HOSTINGER_PENDING_MESSAGE =
  "This section is still being migrated to the Hostinger database and is not available yet.";
