// SPDX-License-Identifier: Apache-2.0
// PILOTNAV V9.224 (YAWRATE-29): the ONE camera authority's lease book (CONTRACT.md section 3).
// Pure: no DOM, no map. The cartridge (atlas/modules/<G>-pilotnav-flight.js) is the only caller that writes.
// Policy source: SESSIONS/2026-12-02-SATNAV-ORIENT-20/FINDINGS/10.txt (ORIENT-10 single camera authority):
// user gestures beat every automatic writer; one writer at a time; a revoked writer must stop before the next writes.

export const OWNERS = Object.freeze(['user', 'flight', 'follow', 'arrival']); // priority order, highest first

const rank = owner => OWNERS.indexOf(owner);

export function createCameraLease({ onChange = () => {} } = {}) {
  let current = null; // { owner, token, interruptible, onRevoke }
  let next = 0;

  function set(value, reason) {
    const before = current?.owner ?? null;
    current = value;
    const after = current?.owner ?? null;
    if (before !== after) onChange(after, reason);
  }

  function revoke(reason) {
    const old = current;
    set(null, reason);
    if (old?.onRevoke) {
      try { old.onRevoke(reason); } catch (error) { /* a writer's own clean-up must not break the book */ }
    }
  }

  return Object.freeze({
    // Returns { token } or null. A user lease always succeeds. Equal priority replaces (a new flight cancels the
    // old one). A higher-priority owner takes the camera from a lower one only if that one is interruptible.
    acquire(owner, { interruptible = true, onRevoke = null } = {}) {
      const r = rank(owner);
      if (r < 0) throw new Error(`unknown camera owner: ${owner}`);
      if (current) {
        const held = rank(current.owner);
        const wins = r === 0 || r === held || (r < held && current.interruptible);
        if (!wins) return null;
        revoke(r === 0 ? 'user' : r === held ? 'replaced' : 'preempted');
      }
      const token = ++next;
      set({ owner, token, interruptible: Boolean(interruptible), onRevoke }, 'acquired');
      return Object.freeze({ token });
    },
    // Only the current token releases. A stale token (already revoked) is a no-op and returns false.
    release(lease) {
      const token = lease?.token ?? lease;
      if (!current || current.token !== token) return false;
      set(null, 'released');
      return true;
    },
    holds(lease) {
      const token = lease?.token ?? lease;
      return Boolean(current) && current.token === token;
    },
    holder: () => current?.owner ?? null,
    revoke,
  });
}
