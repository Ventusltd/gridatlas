// Resolve the selected secondary at click time; reuse the destination authority.
export function transferSelectedSecondary({current,selectedOrigin,site,transfer}) {
  if (!current()) return {ok:false,reason:'Selected asset changed'};
  const at=selectedOrigin();
  if (!Array.isArray(at)||at.length!==2||!at.every(Number.isFinite)||Math.abs(at[0])>180||Math.abs(at[1])>90) return {ok:false,reason:'Selected asset unavailable'};
  return transfer({at:[...at],label:'UKPN '+site});
}
