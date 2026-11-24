
  /* ------------------------------------------------------------------ *
   * BEHAVIOUR: this function is stringified and embedded in every saved
   * file, so it must not reference anything outside itself.
   * It makes the dropdowns, menus and popups work again without the
   * original site's JavaScript.
   * ------------------------------------------------------------------ */
  const behaviorFn = function () {
    'use strict';
    var OPTS = window.__DD_OPTS || {}, pop = null, cur = null, hi = -1;
    document.addEventListener('submit', function (e) { e.preventDefault(); });
    document.addEventListener('click', function (e) { var a = e.target.closest && e.target.closest('a[href="#"]'); if (a) e.preventDefault(); });

    /* ---------- custom dropdowns: one list open at a time ---------- */
    function close() { if (pop) { pop.remove(); pop = null; cur = null; hi = -1; } }
    function currentText(el) { return el.tagName === 'INPUT' ? el.value : (el.textContent || '').trim(); }

    function setValue(el, v) {
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        el.value = v; el.setAttribute('value', v);
      } else { el.textContent = v; }
      var ctl = el.closest('[class*="control"]');
      if (ctl) {                                               // react-select style "selected value" display
        var ph = ctl.querySelector('[class*="placeholder"]'); if (ph) ph.style.display = 'none';
        var sv = ctl.querySelector('[class*="single-value"]');
        if (!sv) {
          sv = document.createElement('div'); sv.className = 'select__single-value';
          sv.style.cssText = 'grid-area:1/1/2/3;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
          var host = (ph && ph.parentNode) || el.parentNode; host.insertBefore(sv, host.firstChild);
        }
        sv.textContent = v; sv.style.display = '';
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function items() { return pop ? [].slice.call(pop.querySelectorAll('[data-dd-opt]')) : []; }
    function paintHi() {
      items().forEach(function (d, i) { d.style.background = i === hi ? '#e8f0fe' : (d.getAttribute('data-sel') ? '#f3f6fb' : ''); });
      var it = items()[hi]; if (it && it.scrollIntoView) it.scrollIntoView({ block: 'nearest' });
    }

    function render(el, filter) {
      var all = OPTS[el.getAttribute('data-ddid')] || [], f = (filter || '').toLowerCase();
      var list = f ? all.filter(function (o) { return o.toLowerCase().indexOf(f) > -1; }) : all;
      pop.innerHTML = ''; hi = -1;
      if (!list.length) {
        var n = document.createElement('div');
        n.textContent = all.length ? 'No matches' : 'No options captured (type-ahead / loads from server)';
        n.style.cssText = 'padding:8px 12px;color:#777'; pop.appendChild(n); return;
      }
      var now = currentText(el);
      list.forEach(function (o) {
        var d = document.createElement('div'); d.textContent = o; d.setAttribute('data-dd-opt', '');
        if (o === now) d.setAttribute('data-sel', '1');
        d.style.cssText = 'padding:8px 12px;cursor:pointer;' + (o === now ? 'background:#f3f6fb;' : '');
        d.onmouseenter = function () { hi = items().indexOf(d); paintHi(); };
        pop.appendChild(d);
      });
    }

    function open(el, showAll) {
      close();                                   // opening a new one always closes the previous one
      cur = el; pop = document.createElement('div'); pop.className = 'dd-popup';
      var host = el.closest('[data-ddwrap]') || el, r = host.getBoundingClientRect();
      pop.style.cssText = 'position:absolute;z-index:2147483000;background:#fff;color:#222;border:1px solid #bbb;border-radius:4px;' +
        'box-shadow:0 4px 14px rgba(0,0,0,.25);max-height:280px;overflow:auto;font:14px/1.3 sans-serif;left:' + (r.left + window.scrollX) +
        'px;top:' + (r.bottom + window.scrollY + 2) + 'px;min-width:' + Math.max(r.width, 220) + 'px';
      document.body.appendChild(pop); render(el, showAll ? '' : currentText(el));
    }

    function targetFor(t) {
      var w = t.closest('[data-ddwrap]');
      if (w) return w.querySelector('[data-ddid]') || document.querySelector('[data-ddid="' + w.getAttribute('data-ddwrap') + '"]');
      return t.closest('[data-ddid]');
    }

    document.addEventListener('click', function (e) {
      var opt = e.target.closest('[data-dd-opt]');
      if (opt && cur) { setValue(cur, opt.textContent); close(); return; }
      if (e.target.closest('.dd-popup')) return;
      var el = targetFor(e.target);
      if (el && OPTS[el.getAttribute('data-ddid')] !== undefined) { if (cur === el) close(); else open(el, true); return; }
      close();
    }, true);
    document.addEventListener('input', function (e) {
      var el = e.target.closest && e.target.closest('[data-ddid]');
      if (!el || el.tagName !== 'INPUT') return;
      if (cur !== el) open(el, false); else render(el, el.value);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { close(); return; }
      if (!pop || !cur) return;
      var list = items();
      if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.min(list.length - 1, hi + 1); paintHi(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); hi = Math.max(0, hi - 1); paintHi(); }
      else if (e.key === 'Enter') {
        var pick = list[hi >= 0 ? hi : 0];
        if (pick) { e.preventDefault(); setValue(cur, pick.textContent); close(); }
      }
    });

    /* ---------- recorded menus: language switchers, hover menus, FAQ buttons ---------- */
    var TOG = window.__DD_TOGGLES || [], openT = null;
    function byM(id) { return document.querySelector('[data-ddm="' + id + '"]'); }
    function setTog(t, on) {
      t.changes.forEach(function (c) {
        var el = byM(c.el); if (!el) return;
        var v = on ? c.open : c.closed;
        if (v === null) el.removeAttribute(c.attr); else el.setAttribute(c.attr, v);
      });
      (t.added || []).forEach(function (a) {
        var ex = document.querySelector('[data-ddadd="' + a.id + '"]');
        if (on && !ex) {
          var p = byM(a.parent); if (!p) return;
          var w = document.createElement('div'); w.innerHTML = a.html;
          var n = w.firstElementChild; if (!n) return;
          n.setAttribute('data-ddadd', a.id); p.appendChild(n);
        } else if (!on && ex) ex.remove();
      });
      openT = on ? t : (openT === t ? null : openT);
    }
    function within(t, node) {
      var tr = byM(t.trig); if (tr && tr.contains(node)) return true;
      if (node.closest && node.closest('[data-ddadd]')) return true;
      return t.changes.some(function (c) { var el = byM(c.el); return el && el.contains(node); });
    }
    document.addEventListener('click', function (e) {
      var hit = null;
      TOG.forEach(function (t) { if (!hit && t.mode === 'click') { var tr = byM(t.trig); if (tr && tr.contains(e.target)) hit = t; } });
      if (hit) {
        e.preventDefault();
        if (openT === hit) setTog(hit, false); else { if (openT) setTog(openT, false); setTog(hit, true); }
        return;
      }
      if (openT && openT.mode === 'click' && !within(openT, e.target)) setTog(openT, false);
    }, true);
    document.addEventListener('mouseover', function (e) {
      TOG.forEach(function (t) {
        if (t.mode !== 'hover' || openT === t) return;
        var tr = byM(t.trig);
        if (tr && tr.contains(e.target)) { if (openT) setTog(openT, false); setTog(t, true); }
      });
    });
    document.addEventListener('mouseout', function (e) {
      var t = openT; if (!t || t.mode !== 'hover') return;
      var to = e.relatedTarget; if (!to || !within(t, to)) setTog(t, false);
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && openT) setTog(openT, false); });

    /* ---------- popups & banners: make "Not now", "Close", "x" work without the site's JS ---------- */
    var DISMISS = /^(not now|no,? thanks?|no thank you|maybe later|later|close|dismiss|cancel|skip|got it|\u00d7|x|\u2715|\u2716|\u2717)$/i;
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('button, a, [role="button"]'); if (!b) return;
      var label = ((b.textContent || '').trim() || b.getAttribute('aria-label') || b.getAttribute('title') || '').trim();
      if (!DISMISS.test(label)) return;
      var n = b.parentElement, rootEl = null;
      while (n && n !== document.body && n !== document.documentElement) {
        if (getComputedStyle(n).position === 'fixed') rootEl = n;
        n = n.parentElement;
      }
      var dlg = b.closest('[role="dialog"], [aria-modal="true"], [class*="modal"], [class*="popup"], [class*="overlay"], [class*="banner"]');
      var target = rootEl || dlg; if (!target) return;
      if (rootEl && !dlg && !(parseInt(getComputedStyle(rootEl).zIndex, 10) >= 100)) return;
      e.preventDefault(); target.style.display = 'none';
      [].forEach.call(document.querySelectorAll('[class*="backdrop"], [class*="overlay"]'), function (x) {
        if (getComputedStyle(x).position === 'fixed') x.style.display = 'none';
      });
      document.documentElement.style.overflow = ''; document.body.style.overflow = '';
      document.body.className = (document.body.className || '').replace(/\bmodal-open\b/g, '');
    }, true);
  };
