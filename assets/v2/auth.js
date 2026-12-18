// Accounts: Supabase Auth (OAuth: Google now; the code is provider-generic, Facebook can be added in
// config.js AUTH_PROVIDERS later) with guest fallback.
//   * Not configured (config.js values null): guest mode, everything in localStorage, sign-in = "coming soon".
//   * Configured: supabase-js v2 is imported from the ESM CDN; signInWithOAuth redirects to the provider and
//     back to the site; profile (prefs incl. favourites + seeds) and plan edits are synced to the tables
//     `profile` and `plan_edit` (db/schema.sql, row-level security: own rows only).
//   * First sign-in merge rule: if the account has no profile yet, the local guest data is uploaded;
//     otherwise the account's data replaces the local data (the local copy is kept under "guest_backup").
import * as CFG from "./config.js?v=beta";

export function authConfigured(cfg = CFG) { return !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY); }

/** plan_edit rows <-> edits {weekKey: {cell: {recipe, variants}}} */
export function editsToRows(userId, edits) {
  const rows = [];
  for (const [wk, cells] of Object.entries(edits || {}))
    for (const [cell, e] of Object.entries(cells || {})) rows.push({ user_id: userId, week_key: wk, cell, recipe: e.recipe, variants: [...(e.variants || [])] });
  return rows;
}
export function rowsToEdits(rows) {
  const out = {};
  for (const r of rows || []) (out[r.week_key] ||= {})[r.cell] = { recipe: r.recipe, variants: [...(r.variants || [])] };
  return out;
}

/** Stored profile row payload: {prefs, switches} -> profile.prefs jsonb + profile.switches jsonb.
 *  `switches` ({source id: target id}, absent = no switch) lives in its own column, out of prefs. */
export function profilePayload(st) {
  const p = { ...(st.profile || {}) };
  const switches = p.switches && typeof p.switches === "object" ? { ...p.switches } : {};
  delete p.switches;
  return { prefs: { ...p, _seeds: st.seeds || {}, _onboarded: !!st.onboarded }, switches };
}
export function stateFromRemote(profileRow, editRows) {
  const p = { ...(profileRow.prefs || {}) };
  const seeds = p._seeds || {}, onboarded = !!p._onboarded;
  delete p._seeds; delete p._onboarded;
  const switches = profileRow.switches && typeof profileRow.switches === "object" ? profileRow.switches : {};
  return { profile: { ...p, switches }, seeds, onboarded, edits: rowsToEdits(editRows) };
}

/** First sign-in merge: remote = {profile: row | null, edits: rows}. Returns {action, state}:
 *  "upload" (account empty: local guest data goes up, state = local) or "download" (state = account's). */
export function mergeOnSignIn(remote, local) {
  if (!remote || !remote.profile) return { action: "upload", state: local };
  return { action: "download", state: stateFromRemote(remote.profile, remote.edits || []) };
}

/** Auth controller. deps: {cfg, store, loadClient(url) -> module with createClient, location}. */
export function createAuth(deps = {}) {
  const cfg = deps.cfg || CFG;
  const store = deps.store;
  const listeners = new Set();
  const state = { mode: authConfigured(cfg) ? "signed_out" : "guest", user: null, error: null };
  let client = null, pushTimer = null;
  const emit = () => { for (const f of listeners) try { f({ ...state }); } catch (e) { /* ignore */ } };
  const loc = () => deps.location || globalThis.location;
  // OAuth returns to the page the user signed in from (so returning users land where they were);
  // must be covered by the Supabase redirect allow-list (<site>/**).
  const redirectTo = () => {
    if (cfg.AUTH_REDIRECT_URL) return cfg.AUTH_REDIRECT_URL;
    const l = loc();
    return l ? l.origin + l.pathname + (l.search || "") : undefined;
  };
  // First sign-in of a new account (no profile row yet): send the user to the profile page so they set
  // their own preferences (the local data uploaded may be the sample profile).
  const PROFILE_PAGE = "profile.html";
  function goToProfile() {
    const l = loc();
    if (!l || /(^|\/)profile\.html$/.test(l.pathname)) return false;
    const url = l.origin + l.pathname.replace(/[^/]*$/, "") + PROFILE_PAGE + "?welcome=1";
    if (typeof l.assign === "function") l.assign(url); else l.href = url;
    return true;
  }

  async function getClient() {
    if (client || !authConfigured(cfg)) return client;
    const mod = deps.loadClient ? await deps.loadClient(cfg.SUPABASE_JS_URL) : await import(cfg.SUPABASE_JS_URL);
    client = mod.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, detectSessionInUrl: true } });
    return client;
  }

  async function fetchRemote(uid) {
    const c = await getClient();
    const p = await c.from("profile").select("prefs, switches, updated_at").eq("user_id", uid).maybeSingle();
    if (p.error) throw p.error;
    const e = await c.from("plan_edit").select("week_key, cell, recipe, variants").eq("user_id", uid);
    if (e.error) throw e.error;
    return { profile: p.data, edits: e.data || [] };
  }

  async function upload(uid, st) {
    const c = await getClient();
    const payload = profilePayload(st);
    const r1 = await c.from("profile").upsert({ user_id: uid, prefs: payload.prefs, switches: payload.switches, updated_at: new Date().toISOString() });
    if (r1.error) throw r1.error;
    const r2 = await c.from("plan_edit").delete().eq("user_id", uid);
    if (r2.error) throw r2.error;
    const rows = editsToRows(uid, st.edits);
    if (rows.length) { const r3 = await c.from("plan_edit").insert(rows); if (r3.error) throw r3.error; }
  }

  return {
    state,
    providers: () => [...(cfg.AUTH_PROVIDERS || ["google"])],
    configured: () => authConfigured(cfg),
    onChange(f) { listeners.add(f); return () => listeners.delete(f); },
    /** Restore the session (after the OAuth redirect too) and merge. getLocal() -> local state;
     *  applyState(st) saves the merged state locally (and re-renders). */
    async init(getLocal, applyState) {
      if (!authConfigured(cfg)) { emit(); return state; }
      try {
        const c = await getClient();
        const { data } = await c.auth.getSession();
        const user = data && data.session && data.session.user;
        if (user) await this._signedIn(user, getLocal, applyState);
        c.auth.onAuthStateChange((ev, session) => {
          if (ev === "SIGNED_OUT") { state.mode = "signed_out"; state.user = null; emit(); }
          else if (session && session.user && (!state.user || state.user.id !== session.user.id)) this._signedIn(session.user, getLocal, applyState);
        });
      } catch (e) { state.error = String(e.message || e); }
      emit();
      return state;
    },
    async _signedIn(user, getLocal, applyState) {
      state.user = { id: user.id, email: user.email || "", name: (user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name)) || "" };
      state.mode = "signed_in";
      const syncedFor = store && store.get("synced_user", null);
      try {
        if (syncedFor !== user.id) {
          const local = getLocal();
          const m = mergeOnSignIn(await fetchRemote(user.id), local);
          if (m.action === "upload") await upload(user.id, local);
          else { if (store) store.set("guest_backup", local); applyState(m.state); }
          if (store) store.set("synced_user", user.id);
          if (m.action === "upload") { state.newAccount = true; emit(); goToProfile(); return; }
        }
      } catch (e) { state.error = String(e.message || e); }
      emit();
    },
    /** Start OAuth. Returns {comingSoon: true} in guest mode (no Supabase project yet). */
    async signIn(provider = "google") {
      if (!authConfigured(cfg)) return { comingSoon: true };
      const c = await getClient();
      const { error } = await c.auth.signInWithOAuth({ provider, options: { redirectTo: redirectTo() } });
      if (error) { state.error = error.message; emit(); }
      return { started: !error };
    },
    async signOut() {
      if (!client) return;
      await client.auth.signOut();
      if (store) store.del("synced_user");
      state.mode = "signed_out"; state.user = null; emit();
    },
    /** Push the local state to the account (debounced); no-op for guests. */
    push(st, delayMs = 800) {
      if (state.mode !== "signed_in" || !state.user) return false;
      clearTimeout(pushTimer);
      const uid = state.user.id;
      pushTimer = setTimeout(() => upload(uid, st).catch((e) => { state.error = String(e.message || e); emit(); }), delayMs);
      return true;
    },
  };
}
