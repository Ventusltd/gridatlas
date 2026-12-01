/* Interface-owned selected asset card. No menu mutation. */
(() => {
  'use strict';
  const W=window, doc=W.document, ID='ukpn_secondary';
  const data=W.__GRIDATLAS_MODULES__?.ukpnSecondary;
  if(!data)throw Error('UKPN data adapter must load before card');
  let map=null;
  const visible=()=>map?.getLayer('l-'+ID) && map.getLayoutProperty('l-'+ID,'visibility')==='visible';
    function augmentPopup() {
      const popup=map?.getContainer().querySelector('.maplibregl-popup-content');
      if (!popup) return;
      const heading=popup.querySelector('b');
      if (!heading || !popup.textContent.includes('Secondary substation (transformer register)')) return;
      if (map.getZoom()<7 || !visible()) {W._closePopupKeepShape?.();return;}
      const feature=map.getSource('src-'+ID)?.serialize().data?.features?.find(f=>f.id===heading.textContent);
      if (!feature) return;
      let card=popup.querySelector('[data-ukpn-detail]');
      if (!card) {
        card=doc.createElement('section');card.dataset.ukpnDetail='1';
        card.style.cssText='font:12px/1.4 monospace;color:#ddd;background:#000;padding:6px;max-height:min(32vh,180px);overflow:auto;overflow-wrap:anywhere';
        card.setAttribute('aria-label','UKPN substation information');
        popup.appendChild(card);
      }
      const detailLevel=map.getZoom()>=16?'full':'summary';
      if (card.dataset.level===detailLevel && card.dataset.site===feature.id) return;
      card.dataset.level=detailLevel;card.dataset.site=feature.id;
      card.replaceChildren();
      const line=(label,value)=>{
        const item=doc.createElement('div');item.textContent=label+': '+(value??'Not supplied');card.appendChild(item);
      };
      const p=feature.properties;
      line('Transformer count',p.transformer_count);
      line('Location',feature.geometry.coordinates.map(v=>v.toFixed(6)).join(', ')+' (longitude, latitude)');
      if (detailLevel==='full') {
        const detailBox=doc.createElement('div');
        detailBox.textContent='Loading transformer records…';card.appendChild(detailBox);
        const current=()=>card.isConnected && card.dataset.level==='full' && card.dataset.site===feature.id && detailBox.isConnected && map.getZoom()>=16 && visible();
        data.detailsFor(feature.id).then(details=>{
          if(!current())return;
          if(new Set(details.map(row=>row[0])).size!==p.transformer_count)throw Error('UKPN transformer count mismatch');
          detailBox.replaceChildren();
          const add=(label,value)=>{const item=doc.createElement('div');item.textContent=label+': '+(value??'Not supplied');detailBox.appendChild(item);};
          const groups=new Map();
          for(const row of details){if(!groups.has(row[0]))groups.set(row[0],[]);groups.get(row[0]).push(row);}
          for(const [id,rows] of groups){
            add('Transformer FLOC',id);
            if(rows.length>1)add('Source records','Conflicting published values retained');
            for(const [,primary,secondary,rating,operating] of rows){
              add('Primary winding (source value)',primary);
              add('Secondary winding (source value)',secondary);
              add('ONAN rating (source value)',rating);
              add('Operating voltage (source value)',operating);
            }
          }
        }).catch(error=>{if(current())detailBox.textContent='Transformer details unavailable: '+String(error.message||error);});
      } else line('Transformer details','Zoom to 16 or higher');
      const credit=doc.createElement('a');
      credit.href='https://ukpowernetworks.opendatasoft.com/explore/assets/ukpn-secondary-site-transformers/';
      credit.target='_blank';credit.rel='noopener noreferrer';credit.style.color='#7eead0';
      credit.textContent='UK Power Networks · 27 Nov 2025 · CC BY 4.0';
      card.appendChild(credit);
      line('Interpretation','Installed ratings are not available capacity');
    }

  let frames=0;
  function attach(){
    map=W.__GRIDATLAS_V9_MAP__ || null;
    if(!map){if(++frames<1200)W.requestAnimationFrame(attach);return;}
    map.on('zoomend',augmentPopup);
    map.on('click',()=>W.setTimeout(augmentPopup,0));
  }
  attach();
})();
