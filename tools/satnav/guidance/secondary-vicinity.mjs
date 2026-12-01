// SPDX-License-Identifier: Apache-2.0
// Candidate-only transformation of the two immutable V9.197 Vicinity modules.
// Reuses the existing 30/30/30 engine, swipe, CSV and map. Never invents a REPD ID.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
const pins = [
  {
    "path": "atlas/modules/202611222000-uk-offtakers-overlay.js",
    "sha256": "badb2745d6e339d0d863e6369ad76139f9d3690e98bf4153ab849154ead38a46"
  },
  {
    "path": "atlas/modules/202611222130-vicinity-focus.js",
    "sha256": "8ea2546b2a1fab3007d3b7a81aa509baae323051b888afd252edb6bc4726f14e"
  }
];
const engineEdits = [
  [
    "project=!!o.project,w=DMW(p)",
    "project=!!o.project,secondary=project&&p.origin_kind==='ukpn-secondary',w=DMW(p)"
  ],
  [
    "project?'Project vicinity (screening)':'Data centre (screening)'",
    "secondary?'Secondary substation vicinity (screening)':project?'Project vicinity (screening)':'Data centre (screening)'"
  ],
  [
    "project?`${NM(r)} · REPD ${cs(p.repd_ref)}`",
    "secondary?`${NM(r)} · UKPN secondary ${cs(p.site_id)}`:project?`${NM(r)} · REPD ${cs(p.repd_ref)}`"
  ],
  [
    "project?`${cs(p.technology||'Technology not stated')} · ${p.capacity_mw>0?N(p.capacity_mw)+' MW registered':'MW not stated'}`",
    "secondary?'UKPN transformer register · installed ratings are not available capacity':project?`${cs(p.technology||'Technology not stated')} · ${p.capacity_mw>0?N(p.capacity_mw)+' MW registered':'MW not stated'}`"
  ],
  [
    "project?'REPD project vicinity. Distances are straight-line; connectivity and capacity unknown.':DHEAD",
    "secondary?'UKPN secondary substation vicinity. Distances are straight-line; connectivity and capacity unknown.':project?'REPD project vicinity. Distances are straight-line; connectivity and capacity unknown.':DHEAD"
  ],
  [
    "${c.project?'Project vicinity':'Data centre'}",
    "${c.r.p.origin_kind==='ukpn-secondary'?'Secondary vicinity':c.project?'Project vicinity':'Data centre'}"
  ],
  [
    "a.download=`datacentre-vicinity-${GEN}-",
    "a.download=`${c.r.p.origin_kind==='ukpn-secondary'?'secondary':'datacentre'}-vicinity-${GEN}-"
  ],
  [
    "[(c.project?'REPD project':'data centre'),0,NM(r),id,c.project?cs(r.p.technology||'not stated'):'data centre',sl,'','',c.project?(r.p.capacity_mw||'not stated'):M(w.it),c.project?'registered MW':'IT load',0,x,y,'site',c.project?'PipelineNews map origin':r.dc?'data-centre dataset':'OpenStreetMap',c.project?'REPD (DESNZ)':'ODbL 1.0','']",
    "[r.p.origin_kind==='ukpn-secondary'?'UKPN secondary':c.project?'REPD project':'data centre',0,NM(r),id,r.p.origin_kind==='ukpn-secondary'?'secondary substation':c.project?cs(r.p.technology||'not stated'):'data centre',sl,'','',r.p.origin_kind==='ukpn-secondary'?'not stated':c.project?(r.p.capacity_mw||'not stated'):M(w.it),r.p.origin_kind==='ukpn-secondary'?'not stated':c.project?'registered MW':'IT load',0,x,y,'site',r.p.origin_kind==='ukpn-secondary'?'UKPN transformer register':c.project?'PipelineNews map origin':r.dc?'data-centre dataset':'OpenStreetMap',r.p.origin_kind==='ukpn-secondary'?'CC BY 4.0':c.project?'REPD (DESNZ)':'ODbL 1.0','']"
  ],
  [
    "${c.project?'REPD project':'data-centre'} vicinity sheet",
    "${r.p.origin_kind==='ukpn-secondary'?'UKPN secondary':c.project?'REPD project':'data-centre'} vicinity sheet"
  ],
  [
    "c.project?'# REPD project context from PipelineNews MAP URL; MW does not establish connection capacity.'",
    "r.p.origin_kind==='ukpn-secondary'?'# Origin: UKPN secondary transformer register; no connection or available capacity inferred.':c.project?'# REPD project context from PipelineNews MAP URL; MW does not establish connection capacity.'"
  ],
  [
    "function initProjectSwipe(map,card){",
    "function openSecondaryVicinity(input){\n const site=typeof input?.site==='string'?input.site.trim():'',at=input?.at;\n if(!site||site.length>180||!Array.isArray(at)||at.length!==2||!at.every(Number.isFinite)||at[0]<-11||at[0]>3||at[1]<49.5||at[1]>61.5)return false;\n const map=mh();if(!map||!NS.gridScope||typeof NS.gridScope.scope!=='function')return false;\n const source=map.getSource('src-ukpn_secondary');\n const feature=source?.serialize()?.data?.features?.find(f=>String(f.id)===site);\n if(!feature||feature.geometry?.type!=='Point'||feature.geometry.coordinates.some((v,i)=>v!==at[i]))return false;\n try{W.__GRIDATLAS_NEON_LINKS__?.enableSubstationLayer?.()}catch(_){}\n const centre=map.getCenter(),cam={center:[centre.lng,centre.lat],zoom:map.getZoom()};\n const record={id:'ukpn:'+site,site_id:site,origin_kind:'ukpn-secondary',sources:[],status:'unknown'};\n dcc(map,{k:'c',t:'un',dc:0,n:site,op:'UK Power Networks',a:at.slice(),p:record},15,{project:true,cam});\n return true;\n}\nfunction initProjectSwipe(map,card){"
  ],
  [
    "setOn:so,openProjectVicinity});",
    "setOn:so,openProjectVicinity,openSecondaryVicinity});"
  ]
];
const focusEdits = [
  [
    "     return{title:card.r?.n||'Selected REPD project',kind:'REPD project (origin)',",
    "     if(p.origin_kind==='ukpn-secondary')return{title:card.r?.n||'Selected secondary substation',kind:'UKPN secondary (origin)',\n       source:'UK Power Networks transformer register · CC BY 4.0',\n       rows:[['Distance','0 km straight line (origin)'],['UKPN site reference',safely(p.site_id)],['Interpretation','Installed ratings are not available capacity']],\n       index:'origin',count:s.entries?.length||0};\n     return{title:card.r?.n||'Selected REPD project',kind:'REPD project (origin)',"
  ],
  [
    "card.setAttribute('aria-label','Project vicinity asset browser');",
    "card.setAttribute('aria-label',card.r?.p?.origin_kind==='ukpn-secondary'?'Secondary substation vicinity asset browser':'Project vicinity asset browser');"
  ]
];
function patch(source,edits) {
  for (const [from,to] of edits) {
    if (source.split(from).length!==2) throw Error('Vicinity anchor mismatch: '+from.slice(0,100));
    source=source.replace(from,to);
  }
  new vm.Script(source);
  return source;
}
export function buildSecondaryVicinity(root=new URL('../../../',import.meta.url)) {
  const originals=pins.map(({path,sha256})=>{
    const bytes=readFileSync(new URL(path,root));
    if(createHash('sha256').update(bytes).digest('hex')!==sha256)throw Error('Vicinity predecessor integrity mismatch: '+path);
    return bytes.toString('utf8');
  });
  return {engine:patch(originals[0],engineEdits),focus:patch(originals[1],focusEdits)};
}
