import {geometry,createArrival,relativeGuidance} from './orient17a-navigation.mjs';
function tests(geometry,createArrival,relativeGuidance){
 let count=0; const assert=(ok,msg)=>{if(!ok)throw Error(msg);count++};
 const n=100000,f=(t=0,a=3,x=0,y=0)=>({longitude:x,latitude:y,accuracyM:a,timestampMs:n+t});
 const m=geometry(f(),[0,0.001],n);assert(Math.abs(m.distanceM-111.31949)<.0001,"distance");assert(m.bearingDeg===0,"north");
 for(let i=0;i<8;i++){const h=i*45;assert(relativeGuidance(m,{reference:"true",degrees:h,accuracyDeg:2,timestampMs:n},n).relativeDeg===((540-h)%360)-180,"heading "+i);}
 assert(geometry(f(),[180,0],n).bearingDeg===null,"antipode");assert(geometry(f(0,3,180),[-180,0],n).bearingDeg===null,"dateline alias");assert(geometry(f(0,3,0,90),[1,89],n).bearingDeg===null,"pole");assert(geometry(f(0,0),[0,1],n).distanceM===null,"zero accuracy");assert(geometry(f(),[0,0.00001],n).bearingDeg===null,"within GPS error");
 const h={reference:"true",degrees:0,accuracyDeg:2,timestampMs:n};
 for(const v of [{...h,reference:"magnetic"},{...h,accuracyDeg:null},{...h,timestampMs:n-3001},{...h,timestampMs:n+1},{...h,disturbed:true}])assert(relativeGuidance(m,v,n).relativeDeg===null,"uncertainty");
 let a=createArrival();const o=(t,key="a",accuracyM=3,eligible=true)=>a.observe({fix:f(t,accuracyM),metrics:{distanceM:2},key,now:n+t,eligible});
 assert(!o(0),"one");assert(!o(0),"duplicate");assert(!o(1000),"two");assert(o(2000),"three");assert(!o(2100,"b"),"target reset");assert(!o(3100,"b",0),"bad accuracy");assert(!o(4100,"b"),"reset after bad");assert(!o(7101,"b"),"gap");assert(!o(8101,"b"),"two after gap");assert(o(9101,"b"),"three after gap");assert(!o(9200,"b",3,false),"suspend");assert(!o(9300,"b"),"resume");a.reset();assert(!o(9400),"stop");return count;
}
console.log('ORIENT17A core checks',tests(geometry,createArrival,relativeGuidance));
