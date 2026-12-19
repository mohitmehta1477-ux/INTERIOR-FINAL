import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

/** The typed database client, whether it acts as the signed-in user or as the service. */
export type DbClient = SupabaseClient<Database>;

/**
 * The same client without the generated types, for the few calls whose generated signature is
 * out of date: a database function that accepts null where the types say text. Results of
 * these calls are untyped, so keep them to the single statement that needs it.
 */
export function untypedDb(client: DbClient): SupabaseClient {
  return client;
}
