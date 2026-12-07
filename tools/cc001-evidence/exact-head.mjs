// CC001 ROAD SUPPORT A07. Evidence only; no application or publication authority.
// Node 20+: node exact-head.mjs --self-test
// node exact-head.mjs pin.json run.json attempt-jobs.json
// Capture full raw REST responses, not normalized connector summaries.
// Run: GET /repos/{owner}/{repo}/actions/runs/{run_id}
// Jobs: GET /repos/{owner}/{repo}/actions/runs/{run_id}/attempts/{attempt}/jobs?per_page=100
// Combine all pages if total_count exceeds page length. Include every relevant run separately.
// A PASS is for this explicit run and required jobs only, not release readiness or geographic coverage.
import {readFileSync} from 'node:fs';
export function audit(pin,run,page){
  const errors=[];
  const check=(condition,reason)=>{if(!condition)errors.push(reason)};
  if(!pin||!run||!page||!Array.isArray(page.jobs))return {status:"BLOCKED",errors:["missing input"]};
  check(typeof pin.repo==="string"&&/^Ventusltd\/[A-Za-z0-9._-]+$/.test(pin.repo),"invalid repository");
  check(typeof pin.sha==="string"&&/^[a-f0-9]{40}$/.test(pin.sha),"invalid pinned SHA");
  check(Number.isSafeInteger(pin.run)&&pin.run>0&&run.id===pin.run,"run mismatch");
  check(Number.isSafeInteger(pin.attempt)&&pin.attempt>0&&run.run_attempt===pin.attempt,"attempt mismatch");
  check(run.head_sha===pin.sha,"head mismatch");
  check(run.repository?.full_name===pin.repo,"repository mismatch");
  check(run.status==="completed"&&run.conclusion==="success","workflow not successful");
  check(Number.isSafeInteger(page.total_count)&&page.total_count===page.jobs.length,"incomplete job pagination");
  check(Array.isArray(pin.required)&&pin.required.length>0&&new Set(pin.required).size===pin.required.length&&pin.required.every(n=>typeof n==="string"&&n.length>0),"invalid required job list");
  const ids=new Set();
  for(const j of page.jobs){
    check(Number.isSafeInteger(j.id)&&j.id>0&&!ids.has(j.id),"invalid or duplicate job id");
    ids.add(j.id);
    check(j.run_id===pin.run&&j.run_attempt===pin.attempt&&j.head_sha===pin.sha,"job identity mismatch: "+j.name);
    if(j.status==="completed"&&j.conclusion!=="success"&&j.conclusion!=="skipped")errors.push("non-success job: "+j.name+" ("+j.conclusion+")");
    if(j.status!=="completed")errors.push("unfinished job: "+j.name);
  }
  for(const name of Array.isArray(pin.required)?pin.required:[]){
    const matches=page.jobs.filter(j=>j.name===name);
    check(matches.length===1,"required job missing or ambiguous: "+name);
    if(matches.length===1)check(matches[0].status==="completed"&&matches[0].conclusion==="success","required job not successful: "+name);
  }
  return {status:errors.length?"BLOCKED":"PASS",errors};
}
function selfTest(audit){
 const p={repo:"Ventusltd/example",sha:"a".repeat(40),run:12,attempt:1,required:["test"]};
 const r={id:12,run_attempt:1,head_sha:p.sha,repository:{full_name:p.repo},status:"completed",conclusion:"success"};
 const j={id:1,run_id:12,run_attempt:1,head_sha:p.sha,name:"test",status:"completed",conclusion:"success"};
 const good={total_count:1,jobs:[j]};
 const cases=[
 ["green",p,r,good,"PASS"],
 ["stale sha",p,{...r,head_sha:"b".repeat(40)},good,"BLOCKED"],
 ["wrong repo",p,{...r,repository:{full_name:"Ventusltd/other"}},good,"BLOCKED"],
 ["wrong run",p,{...r,id:13},good,"BLOCKED"],
 ["wrong attempt",p,{...r,run_attempt:2},good,"BLOCKED"],
 ["pending workflow",p,{...r,status:"in_progress",conclusion:null},good,"BLOCKED"],
 ["failed workflow",p,{...r,conclusion:"failure"},good,"BLOCKED"],
 ["cancelled workflow",p,{...r,conclusion:"cancelled"},good,"BLOCKED"],
 ["pagination",p,r,{...good,total_count:2},"BLOCKED"],
 ["missing required",p,r,{total_count:0,jobs:[]},"BLOCKED"],
 ["duplicate job",p,r,{total_count:2,jobs:[j,j]},"BLOCKED"],
 ["ambiguous name",p,r,{total_count:2,jobs:[j,{...j,id:2}]},"BLOCKED"],
 ["skip required",p,r,{total_count:1,jobs:[{...j,conclusion:"skipped"}]},"BLOCKED"],
 ["stale job",p,r,{total_count:1,jobs:[{...j,head_sha:"b".repeat(40)}]},"BLOCKED"],
 ["stale job attempt",p,r,{total_count:1,jobs:[{...j,run_attempt:2}]},"BLOCKED"],
 ["wrong job run",p,r,{total_count:1,jobs:[{...j,run_id:99}]},"BLOCKED"],
 ["optional skipped",p,r,{total_count:2,jobs:[j,{...j,id:2,name:"optional",conclusion:"skipped"}]},"PASS"],
 ["optional red",p,r,{total_count:2,jobs:[j,{...j,id:2,name:"optional",conclusion:"failure"}]},"BLOCKED"],
 ["optional running",p,r,{total_count:2,jobs:[j,{...j,id:2,name:"optional",status:"in_progress",conclusion:null}]},"BLOCKED"],
 ["empty requirements",{...p,required:[]},r,good,"BLOCKED"]
 ];
 for(const [name,pin,run,page,expected] of cases){const result=audit(pin,run,page);if(result.status!==expected)throw Error(name+": "+JSON.stringify(result))}
 return cases.length;
}
const args=process.argv.slice(2);
if(args.length===1&&args[0]==='--self-test')console.log(JSON.stringify({passed:selfTest(audit)}));
else if(args.length===3){try{const result=audit(...args.map(p=>JSON.parse(readFileSync(p,'utf8'))));console.log(JSON.stringify(result,null,2));process.exitCode=result.status==='PASS'?0:1;}catch(e){console.error('BLOCKED: '+e.message);process.exitCode=1;}}
else{console.error('Usage: node exact-head.mjs --self-test | pin.json run.json attempt-jobs.json');process.exitCode=2;}
