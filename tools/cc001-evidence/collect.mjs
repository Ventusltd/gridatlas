import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {reconcile} from "./reconcile.mjs";
const [planPath,snapshotPath]=process.argv.slice(2);
if(!planPath) throw Error("usage: node collect.mjs PLAN.json [SNAPSHOTS.json]");
const plan=JSON.parse(readFileSync(planPath,"utf8"));
reconcile(plan,[]); // validate before any external calls
function gh(path,paginated=false){return JSON.parse(execFileSync("gh",["api",...(paginated?["--paginate","--slurp"]:[]),path],{encoding:"utf8",maxBuffer:32*1024*1024}));}
const snapshots=snapshotPath?JSON.parse(readFileSync(snapshotPath,"utf8")):[];
if(!snapshotPath){for(const p of plan){if(p.run===null||snapshots.some(s=>s.repo===p.repo&&s.run.id===p.run))continue;const base="repos/"+p.repo+"/actions/runs/"+p.run;const run=gh(base);const pages=gh(base+"/attempts/"+run.run_attempt+"/jobs?per_page=100",true);const jobs=pages.flatMap(page=>page.jobs);if(jobs.length!==pages[0].total_count)throw Error("incomplete job pagination");const after=gh(base);if(after.run_attempt!==run.run_attempt||after.status!==run.status||after.conclusion!==run.conclusion)throw Error("run changed during collection; retry");snapshots.push({repo:p.repo,run,jobs});}}
const result=reconcile(plan,snapshots);console.log(JSON.stringify(result,null,2));if(result.status!=="PASS")process.exitCode=2;
