# Accounts (Google sign-in with Supabase): owner setup

Plain-English steps for the site owner. Until these are done the site runs in **guest mode**: the
profile, favourites and plan changes are kept in the visitor's browser (localStorage) and the
"Sign in with Google" button answers "Accounts are coming soon".

Code: `assets/v2/auth.js` (provider-generic; Google is the only button for now) and
`assets/v2/config.js` (the two values to fill in). Tables: `db/schema.sql` (`profile`, `plan_edit`).

## 1. Create the Supabase project

1. Sign in at https://supabase.com and create a project (region: an EU one, e.g. Paris or Frankfurt).
2. *SQL editor* -> paste the whole `db/schema.sql` -> Run. This creates the recipe tables (public
   read-only) and the two user tables:
   * `profile` (one row per user: `user_id`, `prefs` jsonb, `updated_at`),
   * `plan_edit` (one row per changed meal: `user_id`, `week_key` = `winter`/`summer`, `cell` =
     `monday.lunch`, `recipe`, `variants`),
   both with row-level security **"own rows"**: a signed-in user can only read and write rows with
   their own `user_id`; visitors who are not signed in can't read them at all.
3. *Project settings -> API*: copy the **Project URL** and the **anon public** key.
4. Put them in `assets/v2/config.js`:
   ```js
   export const SUPABASE_URL = "https://<your-project>.supabase.co";
   export const SUPABASE_ANON_KEY = "<anon public key>";
   ```
   The anon key is meant to be public (row-level security protects the data). Never put the
   `service_role` key in the site.

## 2. Google sign-in

1. Google Cloud console (https://console.cloud.google.com) -> create a project (or reuse one).
2. *APIs & Services -> OAuth consent screen*: External, app name "Meal plan", support e-mail, the
   scopes `email` and `profile` (defaults). Publish it (testing mode only lets listed test users in).
3. *APIs & Services -> Credentials -> Create credentials -> OAuth client ID* -> type **Web application**:
   * Authorised JavaScript origins: `https://magharsalli.github.io` and `http://localhost:8000`
   * Authorised redirect URI: `https://<your-project>.supabase.co/auth/v1/callback`
     (shown in Supabase under *Authentication -> Providers -> Google*).
4. Copy the client ID and client secret into Supabase *Authentication -> Providers -> Google* and enable it.

## 3. Where Supabase may send people back

Supabase *Authentication -> URL configuration*:
* Site URL: `https://magharsalli.github.io/meal-plan-beta/`
* Additional redirect URLs: `https://magharsalli.github.io/meal-plan-beta/**` and `http://localhost:8000/**`

The site asks to come back to its own folder (`AUTH_REDIRECT_URL = null` in config.js); set
`AUTH_REDIRECT_URL` only to force one address.

## 4. What happens when someone signs in

* The button calls `signInWithOAuth({provider: "google"})`, Google asks for consent, Supabase sends the
  visitor back to the site, and supabase-js (loaded from `https://esm.sh/@supabase/supabase-js@2` only
  when config.js is filled in) restores the session.
* **First sign-in on a browser:** if the account has no saved profile yet, the guest data of this
  browser (profile, favourites, plan changes, seeds) is uploaded. If the account already has a profile,
  the account's data replaces the browser's data (a copy of the browser's data is kept locally under
  `guest_backup`).
* After that, every change is saved to the account (about a second later).
* Signing out keeps the local copy in the browser.

## 5. Later: Facebook sign-in

The code already handles any Supabase OAuth provider. To add Facebook later:
1. Meta for Developers (https://developers.facebook.com) -> create an app (type *Consumer*), add
   **Facebook Login**, set the valid OAuth redirect URI to
   `https://<your-project>.supabase.co/auth/v1/callback`, add a privacy-policy URL, switch the app to Live.
2. Copy the App ID and App secret into Supabase *Authentication -> Providers -> Facebook* and enable it.
3. In `assets/v2/config.js`: `AUTH_PROVIDERS = ["google", "facebook"]` (the button text exists in en/fr/ar).

## 6. Checks

* `node tests/v2.test.mjs` checks guest mode, the merge rule (with a fake Supabase client) and the schema.
* Live check after setup: open the beta site, sign in, change a meal, open the site in another browser,
  sign in: the change is there. In Supabase *Table editor* the `plan_edit` rows carry your user id only.

No health data is stored: the profile holds dietary preferences and restrictions (cuisines, diet,
gluten-free, low-calorie, pork/alcohol, mild dinners, slow carbs, calorie and protein targets).
