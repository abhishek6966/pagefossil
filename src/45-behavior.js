
  /* ------------------------------------------------------------------ *
   * BEHAVIOUR: this function is stringified and embedded in every saved
   * file, so it must not reference anything outside itself.
   * It makes the dropdowns, menus and popups work again without the
   * original site's JavaScript.
   * ------------------------------------------------------------------ */
  const behaviorFn = function () {
    'use strict';
    var OPTS = window.__DD_OPTS || {}, HIER = window.__DD_HIERARCHY || {}, STYLES = window.__DD_STYLE || {}, pop = null, cur = null, hi = -1, menuPath = [], settingValue = false, previousControls = null;
    document.addEventListener('submit', function (e) { e.preventDefault(); });
    document.addEventListener('click', function (e) { var a = e.target.closest && e.target.closest('a[href="#"]'); if (a) e.preventDefault(); });

    /* ---------- custom dropdowns: one list open at a time ---------- */
    function close() { if (pop) {
      if(cur){cur.setAttribute('aria-expanded','false');cur.removeAttribute('aria-activedescendant');if(previousControls===null)cur.removeAttribute('aria-controls');else cur.setAttribute('aria-controls',previousControls);}
      pop.remove(); pop = null; cur = null; hi = -1; menuPath = []; previousControls=null;
    } }
    function currentText(el) { return el.tagName === 'INPUT' ? el.value : (el.textContent || '').trim(); }

    function setValue(el, v, path) {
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
      settingValue=true; try { el.dispatchEvent(new Event('input', { bubbles: true })); } finally { settingValue=false; }
      el.dispatchEvent(new CustomEvent('pf-choice', { bubbles: true, detail: { value: v, path: path || [v] } }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function items() { return pop ? [].slice.call(pop.querySelectorAll('[data-dd-opt]')) : []; }
    function paintHi() {
      items().forEach(function (d, i) { d.style.background = i === hi ? '#e8f0fe' : (d.getAttribute('data-sel') ? '#f3f6fb' : ''); });
      var it = items()[hi]; if(it&&pop){var a=it.getBoundingClientRect(),b=pop.getBoundingClientRect();if(a.top<b.top)pop.scrollTop-=b.top-a.top;else if(a.bottom>b.bottom)pop.scrollTop+=a.bottom-b.bottom;}
    }

    function render(el, filter) {
      var id = el.getAttribute('data-ddid'), tree = HIER[id], all = OPTS[id] || [], f = (filter || '').toLowerCase();
      var node = tree && tree.nodes.find(function(n){ return JSON.stringify(n.path) === JSON.stringify(menuPath); });
      var entries = node ? node.options : all.map(function(o){return {label:o,expandable:false,disabled:false};});
      var list = f ? entries.filter(function(o){return o.label.toLowerCase().indexOf(f)>-1;}) : entries;
      pop.innerHTML = ''; hi = -1;
      if(menuPath.length){var back=document.createElement('div');back.textContent='‹ Back';back.setAttribute('data-dd-back','');back.style.cssText='padding:8px 12px;cursor:pointer;font-weight:bold;border-bottom:1px solid #ddd';pop.appendChild(back);}
      if (!list.length) {
        var n = document.createElement('div');
        n.textContent = all.length ? 'No matches' : 'No options captured (type-ahead / loads from server)';
        n.style.cssText = 'padding:8px 12px;color:#777'; pop.appendChild(n); return;
      }
      var now = currentText(el);
      list.forEach(function (entry) {
        var o=entry.label; var d = document.createElement('div'); d.setAttribute('role','option'); d.setAttribute('aria-selected',String(o===now)); d.textContent = o + (entry.expandable ? '  ›' : ''); d.setAttribute('data-dd-opt', ''); d.setAttribute('data-dd-label',o); if(entry.expandable)d.setAttribute('data-dd-expand',''); if(entry.disabled)d.setAttribute('aria-disabled','true');
        if (o === now) d.setAttribute('data-sel', '1');
        d.style.cssText = 'padding:8px 12px;cursor:pointer;' + (entry.disabled?'opacity:.5;cursor:not-allowed;':'') + (o === now ? 'background:#f3f6fb;' : '');
        Object.assign(d.style,(STYLES[id]||{}).row||{});
        d.onmouseenter = function () { hi = items().indexOf(d); paintHi(); };
        pop.appendChild(d);
      });
    }

    function disabled(el){return el.disabled||el.getAttribute('aria-disabled')==='true'||!!el.closest('fieldset[disabled],[aria-disabled="true"]');}
    function positionPopup(){
      if(!pop||!cur)return;
      if(!cur.isConnected){close();return;}
      var host=cur.closest('[data-ddwrap]')||cur,r=host.getBoundingClientRect(), style=STYLES[cur.getAttribute('data-ddid')]||{};
      var below=window.innerHeight-r.bottom-4,above=r.top-4,up=below<Math.min(style.height||280,140)&&above>below;
      pop.style.width=Math.max(0,Math.min(window.innerWidth-8,r.width||220))+'px';
      pop.style.left=Math.max(4,Math.min(r.left,window.innerWidth-pop.offsetWidth-4))+'px';
      pop.style.maxHeight=Math.max(32,Math.min(style.height||280,up?above:below))+'px';
      pop.style.top=up?Math.max(4,r.top-pop.offsetHeight-2)+'px':(r.bottom+2)+'px';
    }
    function open(el, showAll) {
      close(); if(disabled(el))return;
      cur = el; pop = document.createElement('div'); pop.className = 'dd-popup'; pop.id='pf-active-dropdown';pop.setAttribute('role','listbox');
      previousControls=el.getAttribute('aria-controls');el.setAttribute('aria-controls',pop.id);el.setAttribute('aria-expanded','true');
      pop.style.cssText = 'position:fixed;z-index:2147483000;background:#fff;color:#222;border:1px solid #bbb;border-radius:4px;' +
        'box-shadow:0 4px 14px rgba(0,0,0,.25);max-height:280px;overflow:auto;overscroll-behavior:contain;font:14px/1.3 sans-serif;box-sizing:border-box;';
      Object.assign(pop.style,(STYLES[el.getAttribute('data-ddid')]||{}).menu||{});
      if(pop.style.backgroundColor==='rgba(0, 0, 0, 0)'||pop.style.backgroundColor==='transparent')pop.style.backgroundColor='#fff';
      document.body.appendChild(pop); render(el, showAll ? '' : currentText(el));positionPopup();
    }
    window.addEventListener('resize',positionPopup);
    document.addEventListener('scroll',function(e){if(pop&&!pop.contains(e.target))positionPopup();},true);

    function targetFor(t) {
      var w = t.closest('[data-ddwrap]');
      if (w) return w.querySelector('[data-ddid]') || document.querySelector('[data-ddid="' + w.getAttribute('data-ddwrap') + '"]');
      return t.closest('[data-ddid]');
    }

    function pickOption(opt){
      if(!cur||opt.getAttribute('aria-disabled')==='true')return;
      var label=opt.getAttribute('data-dd-label')||opt.textContent;
      if(opt.hasAttribute('data-dd-expand')){menuPath.push(label);render(cur,'');positionPopup();return;}
      var el=cur,path=menuPath.concat([label]);close();setValue(el,label,path);close();
    }
    document.addEventListener('click', function (e) {
      if(e.target.closest('[data-dd-back]')&&cur){menuPath.pop();render(cur,'');positionPopup();return;}
      var opt = e.target.closest('[data-dd-opt]');
      if (opt && cur) { pickOption(opt); return; }
      if (e.target.closest('.dd-popup')) return;
      var el = targetFor(e.target);
      if (el) { if(disabled(el)){close();return;} if (cur === el) { if(e.target!==el || el.tagName!=='INPUT') close(); } else open(el, true); return; }
      close();
    }, true);
    document.addEventListener('input', function (e) {
      var el = e.target.closest && e.target.closest('[data-ddid]');
      if (settingValue || !el || el.tagName !== 'INPUT' || disabled(el)) return;
      if (cur !== el) open(el, false); else {render(el, el.value);positionPopup();}
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' || e.key==='Tab') { close(); return; }
      if ((!pop || !cur) && (e.key==='ArrowDown'||e.key==='ArrowUp')) {var el=targetFor(e.target);if(el&&!disabled(el)){e.preventDefault();open(el,true);}}
      if (!pop || !cur) return;
      var list = items();
      if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.min(list.length - 1, hi + 1); paintHi(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); hi = Math.max(0, hi - 1); paintHi(); }
      else if (e.key === 'Enter') {
        var pick = list[hi >= 0 ? hi : 0];
        if (pick) { e.preventDefault(); pickOption(pick); }
      }
    });

    /* ---------- captured conditional form states ---------- */
    var GRAPHS=window.__PF_RECURSIVE||[], activeStates={};
    GRAPHS.forEach(function(g){var n=g.nodes[0];if(n){Object.keys(n.opts||{}).forEach(function(id){OPTS[id]=n.opts[id];});Object.keys(n.hierarchy||{}).forEach(function(id){HIER[id]=n.hierarchy[id];});}});
    function same(a,b){return JSON.stringify(a)===JSON.stringify(b);}
    function scopeFor(el){return el.closest&&el.closest('[data-pf-scope]');}
    function byKey(scope,key){return [].slice.call(scope.querySelectorAll('[data-pf-key]')).find(function(e){return e.getAttribute('data-pf-key')===key;});}
    function copyValue(el){if(el.type==='radio'||el.type==='checkbox')return el.checked;if(el.tagName==='SELECT'&&el.multiple)return [].slice.call(el.selectedOptions).map(function(o){return o.value;});return el.value;}
    function applyValue(el,v){if(el.type==='file'||el.type==='password')return;if(el.type==='radio'||el.type==='checkbox')el.checked=v;else if(el.tagName==='SELECT'&&el.multiple)[].slice.call(el.options).forEach(function(o){o.selected=v.indexOf(o.value)!==-1;});else if('value' in el&&v!==undefined)el.value=v;}
    function meta(f){return JSON.stringify([f.type,f.disabled,f.required,f.options,f.optionValues]);}
    function announce(scope,msg){var n=scope.querySelector('[data-pf-replay-status]');if(!n){n=document.createElement('div');n.setAttribute('data-pf-replay-status','');n.setAttribute('role','status');n.style.cssText='padding:8px;color:#765400;font:13px sans-serif';scope.prepend(n);}n.textContent=msg;}
    function graphChange(el,value,path){
      var scope=scopeFor(el),key=el.getAttribute('data-pf-key');if(!scope||!key)return;
      var sid=scope.getAttribute('data-pf-scope'), graph=GRAPHS.find(function(g){return g.id===sid;});if(!graph||!graph.nodes.length)return;
      var current=graph.nodes[activeStates[sid]||0], base=current, edge=null;
      function matching(n){return n.edges.find(function(e){return e.key===key&&same(e.value,value)&&(!path||!e.path||same(e.path,path));});}
      edge=matching(current);
      // When an ancestor choice changes, return to the nearest captured ancestor, then follow its corresponding edge.
      if(!edge){for(var i=current.path.length-1;i>=0;i--){var prefix=current.path.slice(0,i);var prior=graph.nodes.find(function(n){return same(n.path,prefix);});if(prior&&(edge=matching(prior))){base=prior;break;}}}
      // A selection already represented by an ancestor state can restore that state (including initial placeholders).
      var dest=edge&&edge.target!==null?graph.nodes[edge.target]:null, applyChoiceAfter=false;
      if(edge&&edge.status==='no-observed-dependency'&&base!==current){dest=base;applyChoiceAfter=true;}
      if(!edge){for(var j=current.path.length-1;j>=0;j--){var p=current.path.slice(0,j);var n=graph.nodes.find(function(x){return same(x.path,p);});var f=n&&n.fields.find(function(x){return x.key===key;});if(f&&same(f.selected,value)){dest=n;break;}}}
      if(!dest){if(edge&&edge.status==='no-observed-dependency')return;if(edge&&edge.status!=='captured')announce(scope,'This branch was not fully captured ('+edge.status+').');else if(!edge&&current.path.some(function(c){return c.key===key;}))announce(scope,'No captured state for this selection.');return;}
      if(dest===current)return;
      close();
      var oldByKey={}, priorFields={}, nextFields={};current.fields.forEach(function(f){priorFields[f.key]=f;});dest.fields.forEach(function(f){nextFields[f.key]=f;});
      [].slice.call(scope.querySelectorAll('[data-pf-key]')).forEach(function(e){oldByKey[e.getAttribute('data-pf-key')]=e;});
      var changed={};current.path.concat(dest.path).forEach(function(c){var a=current.path.find(function(x){return x.key===c.key;}),b=dest.path.find(function(x){return x.key===c.key;});if(!same(a,b))changed[c.key]=true;});changed[key]=true;
      var template=document.createElement('template');template.innerHTML=dest.html;
      [].slice.call(template.content.querySelectorAll('[data-pf-key]')).forEach(function(e){var k=e.getAttribute('data-pf-key'),old=oldByKey[k],prev=priorFields[k],next=nextFields[k];if(!next)return;if(next.type==='dropdown'&&next.selected!==undefined&&e.tagName==='INPUT'&&(changed[k]||!old||!prev||meta(prev)!==meta(next))){e.value=next.selected;}if(!old||!prev||changed[k]||meta(prev)!==meta(next))return;
        if(old.type==='file'){e.replaceWith(old);return;}
        if(next.type==='dropdown'){var oldCtl=old.closest('[class*="control"]'),newCtl=e.closest('[class*="control"]');if(oldCtl&&newCtl){var ov=oldCtl.querySelector('[class*="single-value"],[class*="singleValue"]'),nv=newCtl.querySelector('[class*="single-value"],[class*="singleValue"]');if(ov){if(nv)nv.replaceWith(ov.cloneNode(true));else e.parentNode.insertBefore(ov.cloneNode(true),e);var ph=newCtl.querySelector('[class*="placeholder"]');if(ph)ph.style.display='none';}}}
        applyValue(e,copyValue(old));
      });
      Object.keys(dest.opts||{}).forEach(function(id){OPTS[id]=dest.opts[id];delete HIER[id];});Object.keys(dest.hierarchy||{}).forEach(function(id){HIER[id]=dest.hierarchy[id];});
      scope.replaceChildren(template.content);activeStates[sid]=dest.id;
      if(applyChoiceAfter){var picked=byKey(scope,key);if(picked){if(picked.hasAttribute('data-ddid')){if('value' in picked)picked.value=value;else picked.textContent=value;var ctl=picked.closest('[class*="control"]');var sv=ctl&&ctl.querySelector('[class*="single-value"]');if(sv)sv.textContent=value;}else if(picked.tagName==='SELECT'&&picked.multiple){var vs=copyValue(picked);applyValue(picked,vs.indexOf(value)>=0?vs.filter(function(v){return v!==value;}):vs.concat([value]));}else applyValue(picked,value);}}
    }
    document.addEventListener('pf-choice',function(e){if(e.target.hasAttribute('data-pf-key'))graphChange(e.target,e.detail.value,e.detail.path);});
    document.addEventListener('change',function(e){var el=e.target;if(!el.hasAttribute||!el.hasAttribute('data-pf-key')||el.hasAttribute('data-ddid'))return;if(el.tagName==='SELECT'&&el.multiple){var scope=scopeFor(el),g=scope&&GRAPHS.find(function(x){return x.id===scope.getAttribute('data-pf-scope');});var state=g&&g.nodes[activeStates[g.id]||0],f=state&&state.fields.find(function(x){return x.key===el.getAttribute('data-pf-key');});var before=f&&f.selected||[],after=copyValue(el);var diff=before.concat(after).filter(function(v){return before.indexOf(v)===-1||after.indexOf(v)===-1;});if(diff.length===1)graphChange(el,diff[0]);else if(diff.length>1)announce(scope,'Multiple selection changes: this combination may not have been captured.');}else if(el.tagName==='SELECT'||el.type==='radio'||el.type==='checkbox')graphChange(el,copyValue(el));});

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
      if(e.target.closest('[data-ddwrap],[data-ddid],.dd-popup')) {if(openT&&openT.mode==='click')setTog(openT,false);return;}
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
