// Accounts configuration (Supabase Auth). While SUPABASE_URL / SUPABASE_ANON_KEY are null the site
// runs in guest mode: everything stays in this browser (localStorage) and the sign-in button says
// "coming soon". Setup steps for the owner: docs/accounts.md. The anon key is public by design
// (row-level security protects the data); never put the service_role key here.
export const SUPABASE_URL = "https://rdqwbdjhyhgminvjpjzk.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable_Cxhjpeyo872a9wMy8TAjGA_Z09grLKL";   // publishable (public) key
// supabase-js v2 from the official ESM CDN, loaded only when the two values above are set
export const SUPABASE_JS_URL = "https://esm.sh/@supabase/supabase-js@2";
// sign-in buttons shown, in order (the auth code is provider-generic: "facebook" can be added later)
export const AUTH_PROVIDERS = ["google"];
// where OAuth returns; null = the site's own folder (https://magharsalli.github.io/meal-plan-beta/ on the
// beta, http://localhost:8000/ locally). Both must be listed in Supabase > Auth > URL configuration.
export const AUTH_REDIRECT_URL = null;
