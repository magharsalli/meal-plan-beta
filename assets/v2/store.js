// localStorage wrapper. EVERY key of the site (pages, cook mode, settings) is built from PREFIX:
// the beta deployment rewrites this one line to "mpb." so beta and live data never mix.
export const PREFIX = "mpb.";

const ls = () => { try { return globalThis.localStorage || null; } catch (e) { return null; } };

/** A JSON store over a Storage-like object ({getItem, setItem, removeItem, key, length}); without an
 *  argument, the browser's localStorage, looked up lazily (importing this module touches nothing). */
export function makeStore(storageArg) {
  const S = () => (storageArg === undefined ? ls() : storageArg);
  return {
    key: (k) => PREFIX + k,
    get(k, d = null) {
      try { const storage = S(); const v = storage && storage.getItem(PREFIX + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; }
    },
    set(k, v) { try { const storage = S(); storage && storage.setItem(PREFIX + k, JSON.stringify(v)); } catch (e) { /* quota / private mode */ } },
    del(k) { try { const storage = S(); storage && storage.removeItem(PREFIX + k); } catch (e) { /* ignore */ } },
    /** keys (without PREFIX) that start with `start` */
    keys(start = "") {
      const out = [], storage = S();
      if (!storage) return out;
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (k && k.startsWith(PREFIX + start)) out.push(k.slice(PREFIX.length));
      }
      return out;
    },
  };
}

/** In-memory Storage (tests, or when localStorage is blocked). */
export function memoryStorage() {
  const d = {};
  return {
    d,
    getItem: (k) => (k in d ? d[k] : null),
    setItem: (k, v) => { d[k] = String(v); },
    removeItem: (k) => { delete d[k]; },
    key: (i) => Object.keys(d)[i] ?? null,
    get length() { return Object.keys(d).length; },
  };
}

export const store = makeStore();
