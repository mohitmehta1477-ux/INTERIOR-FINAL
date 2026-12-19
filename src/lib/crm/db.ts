import type { CrmAdapter } from "./adapter";
import { supabaseAdapter } from "./adapter.supabase";
import { hostingerAdapter } from "./adapter.hostinger";
import { isHostingerBackend } from "./backend";

/**
 * Adapter selection for shared CRM operations.
 *
 * Lovable Cloud builds use the Cloud adapter. Hostinger builds
 * (CRM_BACKEND=hostinger) use the MySQL adapter, which is migrated step by
 * step; unmigrated methods report that clearly instead of using Cloud.
 */
export const db: CrmAdapter = isHostingerBackend ? hostingerAdapter : supabaseAdapter;
