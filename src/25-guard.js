
  /* ------------------------------------------------------------------ *
   * GUARD: while PageFossil clicks things, the page's own code runs (that
   * is how lazy dropdowns fill up). So that a click can never quietly
   * change data, we temporarily:
   *   - log every request the page makes (fetch, XHR, sendBeacon)
   *   - block write requests (see cfg.guardNetwork)
   *   - answer confirm / alert / prompt with "no" and stop window.open
   * Everything is put back when the capture ends.
   *
   * What this CANNOT stop: code that saved a reference to the original
   * fetch before PageFossil ran, Web Workers, service workers, WebSockets,
   * GET requests that have side effects, and (in the default mode) POST
   * requests, because many apps read data with POST (GraphQL, Aura).
   * ------------------------------------------------------------------ */
  const READ_METHODS = { GET: 1, HEAD: 1, OPTIONS: 1 };

  function installGuards(win, ctx) {
    const cfg = ctx.cfg, act = ctx.activity;
    const undo = [];

    const swap = (obj, name, make) => {
      try {
        const own = Object.prototype.hasOwnProperty.call(obj, name);
        const orig = obj[name];
        if (typeof orig !== 'function') return;
        obj[name] = make(orig);
        undo.push(() => { if (own) obj[name] = orig; else delete obj[name]; });
      } catch (e) { /* locked-down page: nothing we can do */ }
    };
    const shortUrl = u => {
      try { const x = new URL(String(u), win.location.href); return (x.origin === win.location.origin ? '' : x.origin) + x.pathname; }
      catch (e) { return String(u).slice(0, 80); }
    };
    const blocks = method => cfg.guardNetwork === 'strict' ? !READ_METHODS[method]
      : cfg.guardNetwork === 'writes' ? (method === 'PUT' || method === 'PATCH' || method === 'DELETE')
      : false;
    const note = (method, url, blocked) => { if (act.requests.length < 2000) act.requests.push({ method: method, url: shortUrl(url), blocked: !!blocked }); };

    // fetch
    swap(win, 'fetch', orig => function (input, init) {
      let method = 'GET', url = '';
      try {
        method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
        url = typeof input === 'string' ? input : ((input && (input.url || input.href)) || String(input));
      } catch (e) {}
      const blocked = blocks(method);
      note(method, url, blocked);
      if (blocked) return Promise.reject(new TypeError('PageFossil blocked a ' + method + ' request while capturing'));
      return orig.apply(this, arguments);
    });

    // XMLHttpRequest
    const XP = win.XMLHttpRequest && win.XMLHttpRequest.prototype;
    if (XP) {
      swap(XP, 'open', orig => function (method, url) { this.__pf = [String(method).toUpperCase(), url]; return orig.apply(this, arguments); });
      swap(XP, 'send', orig => function () {
        const info = this.__pf || ['GET', ''];
        const blocked = blocks(info[0]);
        note(info[0], info[1], blocked);
        if (blocked) {
          const x = this;
          setTimeout(() => { try { x.dispatchEvent(new win.ProgressEvent('error')); x.dispatchEvent(new win.ProgressEvent('loadend')); } catch (e) {} }, 0);
          return;
        }
        return orig.apply(this, arguments);
      });
    }

    // sendBeacon: fire-and-forget POSTs (analytics, "save on unload"). Never needed to read a page.
    if (win.navigator && win.navigator.sendBeacon) {
      swap(win.navigator, 'sendBeacon', orig => function (url) {
        const blocked = cfg.guardNetwork !== 'off';
        note('BEACON', url, blocked);
        return blocked ? false : orig.apply(this, arguments);
      });
    }

    // dialogs and pop-up windows
    if (cfg.blockDialogs) {
      const say = (type, m) => { if (act.dialogs.length < 200) act.dialogs.push({ type: type, message: String(m == null ? '' : m).replace(/\s+/g, ' ').slice(0, 140) }); };
      swap(win, 'confirm', () => function (m) { say('confirm', m); return false; });
      swap(win, 'alert', () => function (m) { say('alert', m); });
      swap(win, 'prompt', () => function (m) { say('prompt', m); return null; });
      swap(win, 'open', () => function (u) { say('window.open', u); return null; });
    }

    return function uninstall() { undo.splice(0).reverse().forEach(fn => { try { fn(); } catch (e) {} }); };
  }
