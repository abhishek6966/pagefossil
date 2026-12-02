  /* Recursive finite-choice form exploration. Only controls, never submit/next buttons.
     Each captured state owns its exact option lists and sanitized offline form fragment. */
  async function exploreForms(doc, win, ctx, eng, frame) {
    const cfg = ctx.cfg, started = Date.now(), scopes = [], notes = new Set();
    let attempts = 0, serial = 0, stopped = false, totalBytes = 0, reused = 0, rescanned = 0, uncertainReuse = false;
    const previousStage = ctx.stageDeadline;
    ctx.stageDeadline = Math.min(previousStage, started + cfg.recursiveMaxMs);
    const baseOpts = eng.optsMap, baseInfo = Object.assign({}, eng.captureInfo), initialCaptures = [];
    const SEL = 'input:not([type=hidden]):not([type=submit]):not([type=reset]):not([type=button]):not([type=image]),select,textarea,[role="combobox"],[aria-haspopup="listbox"],[aria-haspopup="tree"],input[aria-autocomplete]';
    const excluded = e => !!e.closest('[data-pagefossil-ui],[aria-hidden="true"], [role="listbox"], [role="menu"], [role="tree"]') || (cfg.excludeSelectors || []).some(s => { try { return !!e.closest(s); } catch (_) { return false; } });
    const eligible = e => !excluded(e) && !/^(?:g-recaptcha|h-captcha)/.test(e.name || e.id || '') && (visible(e)||(/^(radio|checkbox)$/.test(e.type||'')&&[...e.labels||[]].some(visible))) && !(e.parentElement?.closest('[role="combobox"]') && !e.matches('[role="combobox"]'));
    const controls = scope => [...scope.querySelectorAll(SEL)].filter(eligible);
    const isCustom = e => e.tagName !== 'SELECT' && (e.hasAttribute('data-ddid') || e.matches('[role="combobox"],[aria-haspopup="listbox"],[aria-haspopup="tree"],input[aria-autocomplete]'));
    const notify = m => { if (!notes.has(m)) { notes.add(m); ctx.warn('Recursive capture: ' + m); } };
    const budget = (activeBranch = false) => {
      ctx.check();
      if (stopped) return false;
      if (ctx.scanExpired() || (!activeBranch && attempts >= cfg.recursiveMaxBranches) || totalBytes >= cfg.recursiveMaxBytes) {
        notify('Safety budget reached; remaining branches were not explored.'); stopped = true; return false;
      }
      return true;
    };
    // Strict by default for branch selection. Some sites fetch choices with POST; only explicit opt-in permits those.
    const restoreGuard = installGuards(win, Object.assign({}, ctx, { cfg: Object.assign({}, cfg, { guardNetwork: cfg.recursiveAllowPost ? cfg.guardNetwork : 'strict' }) }));
    const fp = win.HTMLFormElement?.prototype, submit = fp?.submit, requestSubmit = fp?.requestSubmit;
    if (fp) { try { fp.submit = function () { notify('Blocked programmatic form submission.'); }; fp.requestSubmit = function () { notify('Blocked programmatic form submission.'); }; } catch (_) {} }
    const beforeBlocked = ctx.activity.requests.filter(r => r.blocked).length;
    const sleep = ms => ctx.sleep(ms);
    async function settle(scope) {
      // Observe real DOM changes and busy flags rather than assuming a fixed AJAX delay.
      let last = Date.now(), first = last;
      const mo = new win.MutationObserver(records => { if (records.some(r => !/^data-(?:pf|dd)/.test(r.attributeName || '') && !r.target.closest?.('[data-pagefossil-ui]'))) last = Date.now(); });
      mo.observe(scope, { childList: true, subtree: true, attributes: true, characterData: true });
      try {
        while (true) {
          if (ctx.scanExpired()) { notify('Selection settling stopped at the capture budget.'); return false; }
          await sleep(Math.min(250, cfg.recursiveSettleMs));
          const now = Date.now();
          const busy = [...scope.querySelectorAll('[aria-busy="true"],[role="progressbar"], [class*="spinner"], [class*="loading"]')].some(e => visible(e) && (e.getAttribute('aria-busy') === 'true' || e.getAttribute('role') === 'progressbar' || /loading|spinner/i.test(String(e.className))));
          if (!busy && now - last >= cfg.recursiveSettleMs) return true;
          if (now - first >= cfg.recursiveLoadingMs) { notify('A conditional state did not settle before its loading timeout.'); return false; }
        }
      } finally { mo.disconnect(); }
    }
    function safeFragment(scope) {
      const c = scope.cloneNode(true);
      eng.planClosedSnapshot(scope,c)();
      const liveByKey = new Map(controls(scope).map(e=>[e.getAttribute('data-pf-key'),e]));
      c.querySelectorAll('script, noscript, iframe, object, embed, base, meta, [data-pagefossil-ui], input[type="hidden"], textarea[name*="captcha"]').forEach(e => e.remove());
      for (const e of [c, ...c.querySelectorAll('*')]) {
        for (const a of [...e.attributes]) {
          if (/^on/i.test(a.name) || /^(srcdoc|action|formaction|autofocus|nonce|integrity)$/i.test(a.name) || /^(?:javascript|vbscript):/i.test(a.value.trim())) e.removeAttribute(a.name);
          else if (/^(src|href|poster)$/i.test(a.name) && a.value && !/^(#|data:|mailto:|tel:)/i.test(a.value)) e.setAttribute(a.name, abs(a.value, doc.baseURI));
        }
        // Never serialize transient typed answers into branch fragments. Offline replay preserves common user edits.
        if (e.matches('input:not([type=radio]):not([type=checkbox]),textarea')) { e.removeAttribute('value'); if (e.tagName === 'TEXTAREA') e.textContent = ''; }
        if (e.matches('input[type=radio],input[type=checkbox]')) { const live = liveByKey.get(e.getAttribute('data-pf-key')); if (live?.checked) e.setAttribute('checked',''); else e.removeAttribute('checked'); }
        if (e.tagName === 'SELECT') { const live = liveByKey.get(e.getAttribute('data-pf-key')); [...e.options].forEach((o,i) => live?.options[i]?.selected ? o.setAttribute('selected','') : o.removeAttribute('selected')); }
        if (e.tagName === 'BUTTON' && e.type === 'submit') e.setAttribute('type','button');
      }
      return c.innerHTML;
    }
    const forms = [...doc.querySelectorAll('form')].filter(f => controls(f).length);
    const roots = forms.length ? forms : (controls(doc.body).length ? [doc.body] : []);
    if (forms.length && controls(doc.body).some(e => !e.closest('form'))) notify('Controls outside the detected forms are captured in the ordinary schema, not the recursive graph.');
    try {
      for (const scope of roots) {
        if (!budget()) break;
        if (scope.querySelector('iframe, input[type=file]')) {
          // Capturing is safe, but replacement offline cannot preserve FileList or nested frame state.
          notify('Offline state changes in forms with file inputs or iframes may require reattaching files; embedded frames are captured separately.');
        }
        const sid = 'pf-scope-' + (++serial); scope.setAttribute('data-pf-scope', sid);
        const keyToId = new Map(), nodes = [], issues = [];
        function tag() {
          const seen = new Map();
          return controls(scope).map(e => {
            const type = isCustom(e) ? 'dropdown' : e.tagName === 'SELECT' ? (e.multiple ? 'select-multiple' : 'select') : e.type || e.tagName.toLowerCase();
            const raw = [e.id || e.name || labelFor(doc,e) || type, type, /^(radio|checkbox)$/.test(type) ? e.value : ''].join('|');
            const n = (seen.get(raw)||0)+1; seen.set(raw,n);
            const key = raw+'|'+n; e.setAttribute('data-pf-key',key);
            if (type === 'dropdown') {
              if (!keyToId.has(key)) keyToId.set(key,e.getAttribute('data-ddid') || ('ddr'+sid+'-'+(keyToId.size+1)));
              e.setAttribute('data-ddid',keyToId.get(key));
              const ctl=e.closest('[class*="control"]'); if(ctl) ctl.setAttribute('data-ddwrap',keyToId.get(key));
            }
            return { e,key,type };
          });
        }
        const get = key => tag().find(x => x.key === key);
        const enabled = e => !e.disabled && !e.closest('fieldset[disabled]') && e.getAttribute('aria-disabled') !== 'true';
        const selected = x => x.type === 'dropdown' ? eng.selectedContext(x.e) : x.type === 'select-multiple' ? [...x.e.selectedOptions].map(o=>o.value) : /^(checkbox|radio)$/.test(x.type) ? x.e.checked : x.e.value;
        function choices(x, options, hierarchy) {
          const { e,type }=x;
          if (!enabled(e)) return [];
          if (type === 'select' || type === 'select-multiple') return [...e.options].filter(o=>!o.disabled && !o.closest('optgroup[disabled]')).map(o=>({ value:o.value,label:txt(o), ...(type==='select-multiple'?{multi:true}:{}) }));
          if (type === 'radio') return [{value:true,label:labelFor(doc,e)||e.value}];
          if (type === 'checkbox') return [{value:false,label:'Unchecked'},{value:true,label:'Checked'}];
          if (type === 'dropdown') {
            if (hierarchy?.nodes?.length) return hierarchy.nodes.flatMap(n=>n.options.filter(o=>!o.expandable&&!o.disabled).map(o=>({value:o.label,label:o.label,path:[...n.path,o.label]})));
            return options.map(o=>({value:o,label:o,path:[o]}));
          }
          return [];
        }
        async function describe(initial, path, prior, reuse, selectedKey, dirtyKeys = null) {
          const fields=[], opts={}, hierarchy={};
          for (const x of tag()) {
            const e=x.e, dd=e.getAttribute('data-ddid'); let options=[], optionValues=[], status='native', tree=null;
            if (x.type==='dropdown') {
              const prev = prior?.fields.find(f => f.key === x.key && f.dropdownId === dd && f.disabled === !enabled(e) && (reuse || (!cfg.recursiveVerifyAll && !cfg.recursiveCombinations && dirtyKeys && !dirtyKeys.has(x.key))));
              if (prev) { options=prev.options; status=prev.optionCapture; tree=prior.hierarchy[dd]||null; if(tree)hierarchy[dd]=tree; reused++; }
              else if (initial && (Object.prototype.hasOwnProperty.call(baseOpts,dd) || baseInfo[dd]?.reason==='empty-or-search-required')) { options=baseOpts[dd]||[]; status=baseInfo[dd]?.status||'observed-end'; }
              else if (enabled(e) && budget(true)) { rescanned++; const r=await eng.captureContext(e,dd); options=r.options; status=r.status; }
              else status=enabled(e)?'partial':'disabled';
              // Probe explicitly hierarchical controls even if their root capture looked flat.
              if (!prev && enabled(e) && budget(true) && (e.getAttribute('aria-haspopup')==='tree' || eng.captureInfo[dd]?.hasHierarchy || e.getAttribute('aria-haspopup')==='menu')) {
                tree=await eng.captureHierarchy(e,dd); if(tree){ hierarchy[dd]=tree; if(tree.status==='partial') notify('A nested menu has unexplored or inaccessible branches.'); }
              }
              // A discovered implicit hierarchy belongs to the control, not its selected leaf.
              // Reuse it if root choices are identical; do not treat loss of ARIA hints
              // during a leaf selection as a new tier and recurse into the same tree again.
              if(!tree && prior?.hierarchy[dd] && same(options,prior.opts[dd])) { tree=prior.hierarchy[dd]; hierarchy[dd]=tree; }
              opts[dd]=options;
              if(initial) initialCaptures.push({id:dd,options,info:eng.captureInfo[dd]||{status}});
              if (enabled(e) && !['observed-end'].includes(status)) notify('A custom dropdown has unverified option coverage: '+(labelFor(doc,e)||dd)+' ('+status+').');
            } else if (x.type.startsWith('select')) { options=[...e.options].map(o=>txt(o)); optionValues=[...e.options].map(o=>o.value); }
            const c=choices(x,options,tree);
            fields.push({ key:x.key, id:e.id||'', name:e.name||'', label:labelFor(doc,e), type:x.type, required:!!(e.required||e.getAttribute('aria-required')==='true'||hasStar(labelRaw(doc,e))), disabled:!enabled(e), placeholder:e.getAttribute('placeholder')||'', options, optionValues, optionCapture:status, choices:c, dropdownId:dd||undefined, selected:c.length && (x.type!=='dropdown'||c.some(o=>o.value===selected(x))||selected(x)==='')?selected(x):undefined, section:sectionOf(e) });
          }
          return { fields,opts,hierarchy };
        }
        // Compare dependencies, excluding the choice itself. A changed list, field, visibility, or required flag is a new state.
        const signature = d => JSON.stringify(d.fields.map(f=>[f.key,f.label,f.type,f.required,f.disabled,f.placeholder,f.options,f.optionValues,f.choices.filter(c=>!d.hierarchy[f.dropdownId]?.nodes.some(n=>n.path.length&&same(n.path,c.path))),f.dropdownId&&d.hierarchy[f.dropdownId]||null]));
        function liveSignature() { return JSON.stringify(tag().map(x=>[x.key,x.type,enabled(x.e),x.e.required,[...x.e.options||[]].map(o=>[o.value,txt(o),o.disabled])])); }
        const original = node => new Map(tag().map(x=>{const value=selected(x), f=node.fields.find(z=>z.key===x.key), match=f?.choices.filter(c=>c.value===value)||[]; return [x.key,{type:x.type,value,path:match.length===1?match[0].path:undefined}];}));
        const setNative = (e, value) => {
          if (e.tagName==='SELECT' && e.multiple) [...e.options].forEach(o=>{o.selected=value.includes(o.value);});
          else if(e.tagName==='SELECT') { const setter=Object.getOwnPropertyDescriptor(win.HTMLSelectElement.prototype,'value').set; setter.call(e,value); }
          else if(/^(radio|checkbox)$/.test(e.type)) { if(e.checked===value) return; e.click(); if(e.checked===value)return; const setter=Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype,'checked').set; setter.call(e,value); }
          else { const P=e.tagName==='TEXTAREA'?win.HTMLTextAreaElement.prototype:win.HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(P,'value')?.set.call(e,value); }
          e.dispatchEvent(new win.Event('input',{bubbles:true})); e.dispatchEvent(new win.Event('change',{bubbles:true}));
        };
        const same = (a,b)=>JSON.stringify(a)===JSON.stringify(b);
        async function choose(field,choice) {
          const x=get(field.key); if(!x||!enabled(x.e)) return false;
          if (field.type==='dropdown') return eng.selectContext(x.e,field.dropdownId,choice.path||[choice.label],true);
          if (field.type==='select-multiple') { const v=selected(x); setNative(x.e,v.includes(choice.value)?v.filter(a=>a!==choice.value):[...v,choice.value]); return true; }
          if (field.type==='radio'||field.type==='checkbox'||field.type==='select') { setNative(x.e,choice.value); return same(selected(x),choice.value); }
          return false;
        }
        async function restore(saved) {
          const oldDeadline = ctx.restoreDeadline;
          // All nested unwinding shares one rollback window rather than a fresh timeout per depth.
          ctx.restoreDeadline = oldDeadline || (ctx.rollbackDeadline ||= Date.now() + cfg.restoreMaxMs);
          try {
          // Reapply parent first, then restored descendants; selecting a parent can recreate DOM nodes.
          for(let pass=0;pass<2;pass++) {
            for(const [k,v] of saved) {
              if(ctx.scanExpired()) break;
              const x=get(k); if(!x||same(selected(x),v.value))continue;
              if(!enabled(x.e))continue;
              if(x.type==='dropdown') {
                if(v.value==='') await eng.clearContext(x.e);
                else await eng.selectContext(x.e,x.e.getAttribute('data-ddid'),v.path||[v.value]);
                await sleep(Math.min(250,cfg.recursiveSettleMs));
              } else if(/^(radio|checkbox|select|select-multiple)$/.test(x.type)) { setNative(x.e,v.value); await sleep(Math.min(250,cfg.recursiveSettleMs)); }
              // Free text is not actively altered by the explorer; do not send it through arbitrary input handlers.
              else if(!/^(file|password)$/.test(x.type) && x.e.value!==v.value) { try { x.e.value=v.value; } catch(_){} }
            }
          }
          if(!ctx.scanExpired()) await settle(scope);
          return [...saved].every(([k,v])=>{const x=get(k);return x&&same(selected(x),v.value);});
          } finally { ctx.restoreDeadline=oldDeadline; }
        }
        function addNode(d,path) {
          const html=safeFragment(scope); totalBytes+=html.length*2+JSON.stringify(d).length*2;
          const n={id:nodes.length,path,fields:d.fields,opts:d.opts,hierarchy:d.hierarchy,html,edges:[]}; nodes.push(n); return n;
        }
        async function visit(node,used,depth,changedKeys=null) {
          if(!budget())return;
          if(depth>=cfg.recursiveMaxDepth){notify('Maximum recursive depth reached.');return;}
          const tokenFor=(f,ch)=>f.type==='select-multiple'&&cfg.recursiveCombinations?f.key+'|multi|'+ch.value:f.key;
          const candidates=node.fields.filter(f=>(!changedKeys||changedKeys.has(f.key)||cfg.recursiveCombinations)&&f.choices.some(ch=>!used.has(tokenFor(f,ch)))&&!(f.type==='radio'&&f.selected===true));
          // Prefer native parents and small catalogs; do not skip large catalogs, but respect the total budget.
          candidates.sort((a,b)=>(a.type==='dropdown')-(b.type==='dropdown')||a.choices.length-b.choices.length);
          for(const f of candidates) {
            let stableSamples=0, dependencyFound=false;
            for(const ch of f.choices) {
              if(cfg.quickCapture && !cfg.recursiveVerifyAll && !cfg.recursiveCombinations && !dependencyFound && !node.hierarchy[f.dropdownId] && f.choices.length>12 && stableSamples>=cfg.quickBranchSamples){
                notify('Quick mode sampled '+stableSamples+' stable choices in '+(f.label||f.key)+'; remaining dependency branches are unverified. All collected option labels are retained.');break;
              }
              if(used.has(tokenFor(f,ch)))continue;
              if(node.hierarchy[f.dropdownId]?.nodes.some(n=>n.path.length && same(n.path,ch.path)))continue;
              if(!budget())return;
              const live=get(f.key); if(!live||!enabled(live.e))continue;
              if(f.type!=='select-multiple'&&same(selected(live),ch.value))continue;
              if(f.type==='dropdown' && live.e.tagName!=='INPUT' && !f.choices.some(c=>c.value===selected(live)) && !eng.clearControl(live.e)) { notify('Skipped non-reversible custom choice '+f.label+' (no clear control).'); break; }
              const saved=original(node), baseline=liveSignature(); attempts++;
              // Cache lists by field in the current parent state, not by the entire form.
              // Capture element identity and each owned list, even if currently hidden.
              const tracked = tag().filter(x=>x.type==='dropdown').map(x=>({ ...x,
                wrap:x.e.closest('[class*="control"], [class*="field-wrapper"], [data-field], .field')||(x.e.parentElement?.querySelectorAll(SEL).length===1?x.e.parentElement:x.e),
                owned:(['aria-controls','aria-owns'].flatMap(a=>(x.e.getAttribute(a)||'').split(/\s+/)).filter(Boolean).map(id=>doc.getElementById(id)).filter(Boolean)),
                sig:JSON.stringify([enabled(x.e),x.e.getAttribute('placeholder'),x.e.getAttribute('aria-autocomplete'),x.e.getAttribute('aria-haspopup')])
              }));
              const dirtyKeys=new Set();
              const beforeRequests=ctx.activity.requests.length;
              let externalChange=false;
              const anchor=live.e.closest('[class*="control"]')||live.e;
              const relevant = r => {
                const attr=r.attributeName||'';
                if (/^data-(?:pf|dd)/.test(attr)||/^(aria-expanded|aria-activedescendant|aria-selected|aria-focused|tabindex|style)$/.test(attr)) return false;
                const el=r.target.nodeType===1?r.target:r.target.parentElement;
                if(!el || el.closest('[data-pagefossil-ui]')) return false;
                let touched=false;
                for(const t of tracked){
                  // Selected value/focus changes do not invalidate the selected catalog.
                  // A real submenu is detected by selectContext's dedicated traversal.
                  const owned=t.owned.some(l=>l.contains(el));
                  if(t.key===f.key && !owned)continue;
                  if(owned && t.key===f.key && (r.type==='attributes'||!t.owned.some(l=>l.isConnected && l.contains(el))))continue;
                  if(t.key===f.key && el.closest('[role="listbox"],[role="tree"],[role="menu"],[class*="__menu"],[class*="-menu"]'))continue;
                  if(owned || (t.wrap?.contains(el) && !anchor.contains(el))) {
                    if(attr==='class' && !owned)continue;
                    dirtyKeys.add(t.key);touched=true;
                  }
                }
                if(touched)return true;
                if(anchor.contains(el)||el.closest('[role="listbox"],[role="tree"],[role="menu"],[class*="-menu"],[class*="__menu"]'))return false;
                if(r.type==='childList') {
                  const items=[...r.addedNodes,...r.removedNodes].filter(n=>n.nodeType===1);
                  if(items.length && items.every(n=>n.matches('[role="listbox"],[role="tree"],[role="menu"],[class*="-menu"],[class*="__menu"]')))return false;
                }
                return true;
              };
              const watcher=new win.MutationObserver(rs=>{for(const r of rs)if(relevant(r))externalChange=true;});
              watcher.observe(scope,{subtree:true,childList:true,attributes:true,characterData:true});
              for(const t of tracked)for(const list of t.owned)if(!scope.contains(list))watcher.observe(list,{subtree:true,childList:true,attributes:true,characterData:true});
              ctx.log('  branch '+attempts+': '+(f.label||f.key)+' → '+ch.label);
              if(!frame)ctx.progress(0.40+0.12*Math.min(1,(Date.now()-started)/Math.max(1,cfg.recursiveMaxMs)), 'Exploring branch '+attempts+' · '+(f.label||f.key));
              const edge={key:f.key,value:ch.value,label:ch.label,path:ch.path||undefined,target:null,status:'unverified'}; node.edges.push(edge);
              let applied=false, child=null;
              try {
                applied=await choose(f,ch); if(!applied){edge.status='selection-failed';notify('Could not select an exact option in '+(f.label||f.key));continue;}
                if(applied.drill) {
                  const path=ch.path||[ch.label];
                  const tree=node.hierarchy[f.dropdownId] ||= {nodes:[{path:[],options:f.options.map(label=>({label,expandable:false,disabled:false}))}],status:'observed-end'};
                  const parent=tree.nodes.find(n=>same(n.path,path.slice(0,-1)));
                  const entry=parent?.options.find(o=>o.label===ch.label); if(entry)entry.expandable=true;
                  if(!tree.nodes.some(n=>same(n.path,path)))tree.nodes.push({path,options:applied.drill});
                  if(applied.status!=='observed-end'){tree.status='partial';notify('A discovered submenu was only partially captured.');}
                  // Continue drilling via the same queue; paths, not repeated labels, identify choices.
                  for(const o of applied.drill) if(!o.disabled && path.length<cfg.recursiveMaxDepth && !f.choices.some(c=>same(c.path,[...path,o.label]))) f.choices.push({value:o.label,label:o.label,path:[...path,o.label]});
                  if(path.length>=cfg.recursiveMaxDepth)notify('Maximum nested path depth reached.');
                  dependencyFound=true; edge.status='submenu'; continue;
                }
                if(!await settle(scope)){edge.status='loading-timeout';continue;}
                for(const r of watcher.takeRecords())if(relevant(r))externalChange=true;
                watcher.disconnect(); // subsequent scans must not dirty other catalogs
                const nowFields=tag();
                for(const t of tracked){const x=nowFields.find(x=>x.key===t.key);if(!x||x.e!==t.e||JSON.stringify([enabled(x.e),x.e.getAttribute('placeholder'),x.e.getAttribute('aria-autocomplete'),x.e.getAttribute('aria-haspopup')])!==t.sig)dirtyKeys.add(t.key);}
                const requests=ctx.activity.requests.length!==beforeRequests;
                const unchanged = liveSignature()===baseline && !externalChange && !requests;
                const reuse = unchanged && !cfg.recursiveCombinations && !cfg.recursiveVerifyAll && !dirtyKeys.size;
                // Quick mode uses observable field-local invalidation. A server-only
                // dependency with no DOM evidence cannot be verified without rescanning.
                // Balanced retains a conservative fallback for observed network activity.
                const targeted = !cfg.recursiveVerifyAll && !cfg.recursiveCombinations && (cfg.quickCapture || !requests);
                if(targeted && (externalChange||requests))uncertainReuse=true;
                const d=await describe(false,[...node.path, {key:f.key,label:f.label,value:ch.value,optionPath:ch.path}],node,reuse,f.key,targeted?dirtyKeys:null);
                if(!budget(true)){edge.status='budget-partial'; if(signature(d)!==signature(node)){const path=[...node.path,{key:f.key,label:f.label,value:ch.value,optionPath:ch.path}]; child=addNode(d,path);edge.target=child.id;} continue;}
                const changed=signature(d)!==signature(node);
                if(changed||cfg.recursiveCombinations){
                  dependencyFound=true;
                  const path=[...node.path,{key:f.key,label:f.label,value:ch.value,optionPath:ch.path}];
                  child=addNode(d,path); edge.target=child.id; edge.status='captured';
                  const next=new Set(used); next.add(tokenFor(f,ch));
                  // A select may replace its own menu with another tier. Permit re-entry if its options changed.
                  const cf=d.fields.find(z=>z.key===f.key);
                  const leafChoices=(field,state)=>field.choices.filter(c=>!state.hierarchy[field.dropdownId]?.nodes.some(n=>n.path.length&&same(n.path,c.path)));
                  if(cf&&cf.optionCapture!=='partial'&& !same(leafChoices(cf,d),leafChoices(f,node)))next.delete(f.key);
                  const previousFields=new Map(node.fields.map(f=>[f.key,JSON.stringify([f.type,f.label,f.required,f.disabled,f.options,f.optionValues,leafChoices(f,node)])]));
                  const changedKeys=new Set(d.fields.filter(f=>previousFields.get(f.key)!==JSON.stringify([f.type,f.label,f.required,f.disabled,f.options,f.optionValues,leafChoices(f,d)])).map(f=>f.key));
                  await visit(child,next,depth+1,changedKeys);
                } else {edge.status='no-observed-dependency';stableSamples++;}
              } catch(e) { if(String(e?.message)==='cancelled')throw e; edge.status='error'; notify('Branch failed: '+String(e?.message||e)); }
              finally {
                watcher.disconnect();
                if(!ctx.cancelled) {
                  if(!ctx.scanExpired())ctx.rollbackDeadline=0;
                  if(!await restore(saved)||liveSignature()!==baseline){notify('Original form state could not be fully restored after '+(f.label||f.key)+'. Exploration stopped to avoid further changes.'); stopped=true;edge.restored=false;}
                } else { // cancellation still attempts immediate native rollback without waiting for capture hooks
                  for(const [k,v] of saved){const x=get(k);if(x&&/^(radio|checkbox|select|select-multiple)$/.test(x.type)){try{setNative(x.e,v.value);}catch(_){}}}
                  notify('Cancelled during a branch; custom controls may need manual restoration.');
                }
              }
            }
          }
        }
        const initial=await describe(true,[]), rootNode=addNode(initial,[]);
        Object.assign(eng.hierarchy,initial.hierarchy);
        await visit(rootNode,new Set(),0);
        Object.assign(eng.hierarchy,rootNode.hierarchy);
        // Root choices are retained, even when a leaf could not be explored.
        scopes.push({id:sid,frame:frame||'',nodes,issues});
      }
    } finally {
      ctx.stageDeadline=previousStage; ctx.restoreDeadline=0; ctx.rollbackDeadline=0;
      restoreGuard(); if(fp){try{fp.submit=submit;fp.requestSubmit=requestSubmit;}catch(_){}}
      for(const k of Object.keys(eng.captureInfo))delete eng.captureInfo[k]; Object.assign(eng.captureInfo,baseInfo);
      initialCaptures.forEach(x=>eng.mergeInitial(x.id,x.options,x.info));
    }
    if(ctx.activity.requests.filter(r=>r.blocked).length>beforeBlocked)notify('The read-only guard blocked page requests; remote options may be incomplete.');
    if(uncertainReuse)notify('Targeted capture reused unaffected catalogs; hidden or server-only dependencies may be incomplete. Enable Verify all lists for slower full-context re-scans.');
    const report={version:1,reused,rescanned,mode:cfg.recursiveCombinations?'bounded-combinations':'dependency-paths',status:notes.size||stopped?'partial':'observed-paths',attempts,limits:{branches:cfg.recursiveMaxBranches,depth:cfg.recursiveMaxDepth,ms:cfg.recursiveMaxMs,bytes:cfg.recursiveMaxBytes},warnings:[...notes],scopes};
    eng.recursive=report;
    ctx.log('Recursive capture: '+attempts+' selection attempts, '+scopes.reduce((n,s)=>n+s.nodes.length,0)+' form states.');
    return report;
  }
