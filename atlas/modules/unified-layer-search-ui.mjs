// G201-06: additive search projection over the existing native Grid menu.
// No layer is hydrated here. Native proxy inputs retain their original listeners.
import {createLayerCatalogue} from './unified-layer-catalogue.mjs';
const installations = new WeakMap();
const selector = 'input[type="checkbox"][data-layer-id],input[type="checkbox"][data-pn-layer]';
const proxySelector = '.gm-layer[data-gridatlas-layer-key]';
const tidy = text => String(text || '').replace(/\s+/g,' ').trim();
export function installUnifiedLayerSearch(doc = document) {
  if (installations.has(doc)) return installations.get(doc);
  const host = doc.getElementById('scada-ui-container');
  const panel = doc.querySelector('.gm-panel-grid');
  const head = panel?.querySelector('.gm-panel-head');
  const body = panel?.querySelector('.gm-panel-body');
  if (!host || !head || !body) return null;
  function inventory() {
    const native = new Map(), proxies = new Map(), entries = [];
    for (const input of host.querySelectorAll(selector)) {
      const engine = input.getAttribute('data-layer-id');
      const key = engine ? 'engine:'+engine : 'pipeline:'+input.getAttribute('data-pn-layer');
      const label = input.closest('label');
      const span = label?.querySelector('[data-base-label],[data-pn-label],span');
      const stable = tidy(span?.getAttribute('data-base-label') || span?.textContent || label?.textContent || key);
      const name = stable.replace(/\s+\[(?:WAIT|LOAD|OK|FAIL)[^\]]*\]\s*$/i,'');
      if (native.has(key) || !name) return null;
      native.set(key,input);
      const category = tidy(input.closest('.key-group')?.querySelector('.key-title')?.textContent);
      const aliases = /(^|[:_\-])ukpn($|[:_\-])/i.test(key) ? ['UKPN','UK Power Networks'] : [];
      entries.push({id:key,label:name,category,aliases});
    }
    for (const row of body.querySelectorAll(proxySelector)) {
      const key = row.getAttribute('data-gridatlas-layer-key');
      if (!native.has(key) || proxies.has(key)) return null;
      proxies.set(key,row);
    }
    if (!native.size || native.size !== proxies.size) return null;
    return {native,proxies,entries};
  }
  let data = inventory();
  if (!data) return null; // never conceal an incomplete native menu
  let index = createLayerCatalogue(data.entries), page=1, disposed=false;
  const ui=doc.createElement('section'); ui.id='unified-layer-search';
  ui.setAttribute('aria-label','Search infrastructure layers');
  const make=(tag,text)=>{const e=doc.createElement(tag); if(text)e.textContent=text; return e;};
  const query=make('input'); query.type='search'; query.placeholder='Search layers'; query.setAttribute('aria-label','Search layers');
  const button=text=>{const e=make('button',text);e.type='button';return e;};
  const clear=button('Clear'), prev=button('Previous'), next=button('Next');
  const selected=make('input'); selected.type='checkbox';
  const selectedLabel=make('label'); selectedLabel.append(selected,doc.createTextNode(' Selected only'));
  const count=make('span'); count.setAttribute('role','status'); count.setAttribute('aria-live','polite');
  const line=make('div'); line.className='unified-layer-search-line'; line.append(query,clear);
  const controls=make('div'); controls.className='unified-layer-search-line'; controls.append(selectedLabel,count);
  const pager=make('div'); pager.className='unified-layer-search-line'; pager.append(prev,next);
  ui.append(line,controls,pager);
  // Search controls are not native menu commands. Keep the existing Grid
  // panel open on Clear, filter, and pagination; native proxy clicks are untouched.
  ui.addEventListener('click',event=>event.stopPropagation());
  const style=make('style'); style.textContent=`
    #unified-layer-search{padding:4px 0;color:inherit;font:inherit}
    #unified-layer-search .unified-layer-search-line{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
    #unified-layer-search input[type=search]{min-width:0;flex:1;min-height:44px;font-size:16px;color:inherit;background:#071418;border:1px solid #4a8b96;padding:4px 8px}
    #unified-layer-search button{width:auto;min-height:44px;flex:0 0 auto}
    #unified-layer-search label{min-height:44px;display:flex;align-items:center;cursor:pointer}
    #unified-layer-search [role=status]{flex:1;text-align:right}
    .gm-panel-grid .gm-layer[data-unified-layer-filtered]{display:none!important}
    #unified-layer-search [hidden]{display:none!important}`;
  function clearProjection() {for(const row of data.proxies.values()) row.removeAttribute('data-unified-layer-filtered');}
  function render() {
    if (disposed) return null;
    const start=doc.defaultView.performance.now();
    const selectedIds=new Set([...data.native].filter(([,input])=>input.checked).map(([key])=>key));
    const options={page,pageSize:100,selectedOnly:selected.checked,selectedIds};
    let result=index.search(query.value,options);
    const pages=Math.max(1,Math.ceil(result.total/100));
    if(page>pages){page=pages;result=index.search(query.value,{...options,page});}
    const visible=new Set(result.rows.map(r=>r.id));
    for(const [key,row] of data.proxies) row.toggleAttribute('data-unified-layer-filtered',!visible.has(key));
    if(doc.activeElement?.closest?.('[data-unified-layer-filtered]'))query.focus();
    count.textContent=result.total+' of '+index.size+' layers';
    prev.disabled=page===1;next.disabled=page===pages;pager.hidden=pages===1;
    ui.dataset.page=String(page);ui.dataset.total=String(result.total);
    ui.dataset.searchRenderMs=String(doc.defaultView.performance.now()-start);
    return result;
  }
  function resetPage(){page=1;render();}
  function refresh(){
    const latest=inventory();
    if(!latest){clearProjection();ui.hidden=true;return null;}
    clearProjection();data=latest;index=createLayerCatalogue(data.entries);ui.hidden=false;return render();
  }
  query.addEventListener('input',resetPage);
  clear.addEventListener('click',()=>{query.value='';resetPage();query.focus();});
  selected.addEventListener('change',resetPage);
  prev.addEventListener('click',()=>{page=Math.max(1,page-1);render();});
  next.addEventListener('click',()=>{page++;render();});
  function onNativeChange(){if(!panel.hidden)render();}
  doc.addEventListener('change',onNativeChange);
  const observer=new doc.defaultView.MutationObserver(()=>{if(!panel.hidden)refresh();});
  observer.observe(panel,{attributes:true,attributeFilter:['hidden']});
  head.append(ui); (doc.head||doc.documentElement).append(style);
  const api=Object.freeze({render,refresh,dispose(){
    if(disposed)return;disposed=true;observer.disconnect();doc.removeEventListener('change',onNativeChange);
    clearProjection();ui.remove();style.remove();installations.delete(doc);
  }});
  installations.set(doc,api); render(); return api;
}
