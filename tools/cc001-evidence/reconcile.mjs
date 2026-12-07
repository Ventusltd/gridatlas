export function reconcile(plan, snapshots) {
  const sha = /^[a-f0-9]{40}$/;
  const seen = new Set();
  if (!Array.isArray(plan) || !plan.length || !Array.isArray(snapshots)) throw Error("nonempty plan and snapshot array required");
  const rows = plan.map(p => {
    if (!p || typeof p.key !== "string" || seen.has(p.key) || !/^Ventusltd\/[A-Za-z0-9._-]+$/.test(p.repo) || !sha.test(p.head) || !["push","pull_request","workflow_dispatch"].includes(p.event) || !Array.isArray(p.jobs) || !p.jobs.length || p.jobs.some(j=>typeof j!=="string"||!j.length) || new Set(p.jobs).size!==p.jobs.length) throw Error("invalid or duplicate requirement");
    seen.add(p.key);
    const row = (status, reason, jobs=[])=>({key:p.key,repo:p.repo,head:p.head,run:p.run??null,status,reason,jobs});
    if (p.run===null) return row("UNVERIFIED","no run assigned");
    if (!Number.isSafeInteger(p.run)||p.run<=0) throw Error("invalid run ID");
    const matches=snapshots.filter(s=>s.repo===p.repo&&s.run?.id===p.run);
    if(matches.length!==1) return row("UNVERIFIED","missing or ambiguous run receipt");
    const {run,jobs}=matches[0];
    if(run.head_sha!==p.head||run.event!==p.event||!Number.isSafeInteger(run.run_attempt)||run.run_attempt<1) return row("UNVERIFIED","run head, event or attempt does not match");
    if(!Array.isArray(jobs)) return row("UNVERIFIED","job receipt missing");
    const results=p.jobs.map(name=>{
      const found=jobs.filter(j=>j.name===name);
      if(found.length!==1) return {name,status:"UNVERIFIED",reason:"missing or duplicate job"};
      const j=found[0];
      if(j.run_id!==run.id||j.run_attempt!==run.run_attempt||j.head_sha!==p.head) return {name,status:"UNVERIFIED",reason:"job identity mismatch"};
      if(j.status!=="completed") return {name,id:j.id,status:"PENDING"};
      if(j.conclusion==="success") return {name,id:j.id,status:"PASS"};
      if(["failure","cancelled","timed_out","action_required","startup_failure","stale"].includes(j.conclusion)) return {name,id:j.id,status:"FAIL",reason:j.conclusion};
      return {name,id:j.id,status:"UNVERIFIED",reason:j.conclusion??"no conclusion"};
    });
    if(results.some(j=>j.status==="FAIL")||run.status==="completed"&&["failure","cancelled","timed_out","action_required","startup_failure","stale"].includes(run.conclusion)) return row("FAIL","required job or run failed",results);
    if(results.some(j=>j.status==="UNVERIFIED")) return row("UNVERIFIED","required job not proved",results);
    if(run.status!=="completed"||results.some(j=>j.status==="PENDING")) return row("PENDING","run or required job incomplete",results);
    if(run.conclusion!=="success") return row("UNVERIFIED","run not successful",results);
    return row("PASS","required jobs passed on same exact head and attempt",results);
  });
  return {schema:"cc001-ci-evidence.v1",status:rows.every(r=>r.status==="PASS")?"PASS":"BLOCKED",rows,limitation:"CI metadata only; not coverage certification, test-log inspection, physical acceptance, or release permission."};
}
