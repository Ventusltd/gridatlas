/* GridAtlas base path (development preview 202612060240).
   One derived base, so the same build serves both from
   https://ventusltd.github.io/gridatlas/ and from a custom domain root such as
   https://gridatlas.globalgrid2050.com/.

   The base is this page's origin plus '/gridatlas/' when location.pathname
   sits under '/gridatlas/', otherwise the origin plus '/'.

   Earlier cartridges are hash-pinned and immutable, and several of them
   address this site's own data by its published GitHub Pages URL
   (https://ventusltd.github.io/gridatlas/data/...). Once the Pages custom
   domain is set, that URL answers with a cross-origin redirect to the
   domain, and the overlays deliberately refuse redirected responses (the
   REPD record rows then read "REPD record unavailable"). This module
   rewrites only that one prefix to the derived base, at the places those
   cartridges read through: window.fetch, XMLHttpRequest, and the SQL text of
   the page's shared DuckDB runtime. It also sends same-origin
   '/uk_renewables_pipeline/...' requests to globalgrid2050.com, which owns
   that path. Nothing else is touched.

   - On the home address the derived base equals the home prefix, so every
     rewrite is the identity and the page behaves byte for byte as before.
   - Root-absolute '/gridatlas/...' strings are NOT rewritten: the only ones
     in runtime code are virtual routes intercepted by same-origin pathname
     (for example '/gridatlas/ukpn-secondary-sites.map-ready'), which match
     at either base and never reach the network.
   - An XMLHttpRequest that this module rewrote, and that was not redirected
     again, reports the URL it was asked for as responseURL, so the overlays'
     own redirect check still passes. A request that is redirected after the
     rewrite still reports its real final URL and is still refused.

   Exposed read-only as window.__GRIDATLAS_BASE__. Counts start unknown
   (null) until the first request through each path, never zero by default. */
(() => {
  'use strict';
  const W = window;
  const HOME = 'https://ventusltd.github.io/gridatlas/';
  const PREFIX = '/gridatlas/';
  const RUNTIME_KEY = '__GRIDATLAS_DUCKDB_RUNTIME__';
  /* Site-relative paths owned by the sibling site globalgrid2050.com (which
     ventusltd.github.io itself now redirects to). On the old address they
     resolved through that redirect; at a custom domain root they would 404. */
  const SIBLINGS = Object.freeze([['/uk_renewables_pipeline/', 'https://globalgrid2050.com/uk_renewables_pipeline/']]);
  if (W.__GRIDATLAS_BASE__) return;

  function deriveBase(location) {
    const path = String(location.pathname || '/');
    const under = path === '/gridatlas' || path.startsWith(PREFIX);
    return String(location.origin) + (under ? PREFIX : '/');
  }

  const base = deriveBase(W.location);
  const rewriting = base !== HOME;
  const counts = { fetch: null, xhr: null, sql: null };
  const bump = key => { counts[key] = (counts[key] || 0) + 1; };

  /* The rewritten absolute URL as a string, or null when nothing changes. */
  function rewrite(value) {
    if (!rewriting || value == null) return null;
    const text = String(value);
    if (text.startsWith(HOME)) return base + text.slice(HOME.length);
    if (!SIBLINGS.some(([prefix]) => text.includes(prefix))) return null;
    let url;
    try { url = new URL(text, W.location.href); } catch { return null; }
    if (url.origin !== W.location.origin) return null;
    for (const [prefix, target] of SIBLINGS) {
      if (url.pathname.startsWith(prefix)) return target + url.href.slice((url.origin + prefix).length);
    }
    return null;
  }

  function resolve(value) {
    const out = rewrite(value);
    return out === null ? String(value) : out;
  }

  if (rewriting && typeof W.fetch === 'function') {
    const previousFetch = W.fetch;
    W.fetch = function gridatlasBasePathFetch(input, init) {
      if (typeof input === 'string' || input instanceof URL) {
        const out = rewrite(input instanceof URL ? input.href : input);
        if (out !== null) { bump('fetch'); return previousFetch.call(W, out, init); }
      } else if (input && typeof input.url === 'string') {
        const out = rewrite(input.url);
        if (out !== null) { bump('fetch'); return previousFetch.call(W, new Request(out, input), init); }
      }
      return previousFetch.call(W, input, init);
    };
  }

  if (rewriting && W.XMLHttpRequest && W.XMLHttpRequest.prototype) {
    const proto = W.XMLHttpRequest.prototype;
    const previousOpen = proto.open;
    const nativeResponseURL = Object.getOwnPropertyDescriptor(proto, 'responseURL');
    proto.open = function gridatlasBasePathOpen(method, url, ...rest) {
      const requested = url instanceof URL ? url.href : url;
      const out = rewrite(requested);
      if (out === null) return previousOpen.call(this, method, url, ...rest);
      bump('xhr');
      if (nativeResponseURL && nativeResponseURL.get) {
        const getter = nativeResponseURL.get;
        Object.defineProperty(this, 'responseURL', {
          configurable: true,
          get() {
            const actual = getter.call(this);
            return actual === out ? String(requested) : actual;
          }
        });
      }
      return previousOpen.call(this, method, out, ...rest);
    };
  }

  /* DuckDB reads Parquet over HTTP inside its own worker, where window.fetch
     does not reach, so the one shared runtime's SQL text is rewritten instead:
     read_parquet('https://ventusltd.github.io/gridatlas/data/x.parquet')
     becomes read_parquet('<base>data/x.parquet'). */
  const patchedModules = new WeakSet();
  function patchDuckDB(duckdb) {
    const Connection = duckdb && duckdb.AsyncDuckDBConnection;
    if (!Connection || !Connection.prototype || patchedModules.has(Connection)) return;
    patchedModules.add(Connection);
    for (const name of ['query', 'send', 'prepare']) {
      const previous = Connection.prototype[name];
      if (typeof previous !== 'function') continue;
      Connection.prototype[name] = function gridatlasBasePathSql(text, ...rest) {
        if (typeof text === 'string' && text.includes(HOME)) {
          bump('sql');
          text = text.split(HOME).join(base);
        }
        return previous.call(this, text, ...rest);
      };
    }
  }

  function adopt(held) {
    if (held && held.promise && typeof held.promise.then === 'function') {
      held.promise.then(result => patchDuckDB(result && result.duckdb), () => W.setTimeout(watchRuntime, 0));
    }
  }

  function watchRuntime() {
    const descriptor = Object.getOwnPropertyDescriptor(W, RUNTIME_KEY);
    if (descriptor && descriptor.get) return;
    let held = W[RUNTIME_KEY];
    adopt(held);
    Object.defineProperty(W, RUNTIME_KEY, {
      configurable: true,
      enumerable: true,
      get() { return held; },
      set(value) { held = value; adopt(value); }
    });
  }

  if (rewriting) watchRuntime();

  W.__GRIDATLAS_BASE__ = Object.freeze({
    schema: 'gridatlas.base-path.v1',
    generation: '202612060240',
    home: HOME,
    base,
    rewriting,
    resolve,
    counts
  });
})();
