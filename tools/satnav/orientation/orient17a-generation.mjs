// SPDX-License-Identifier: Apache-2.0
// Resolve the newest ORIENT-17A generation's modules in a target checkout, so
// acceptance suites test what the latest composition actually imports.
// Generation files are named orient17a-v<NNNN>-<role>.mjs; base names are the
// V9.210 originals. Returns paths relative to the target root plus the label.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROLES = {
  navigation: ['tools/satnav/orientation', 'navigation', 'orient17a-navigation.mjs'],
  heading: ['tools/satnav/orientation', 'heading', null],
  direct: ['tools/satnav/walk', 'direct', 'orient17a-continuity-direct.mjs'],
};
export function resolveModules(targetDir) {
  const out = { generation: 'base' };
  for (const [role, [dir, suffix, base]] of Object.entries(ROLES)) {
    const abs = join(targetDir, dir);
    const gens = existsSync(abs) ? readdirSync(abs)
      .map(f => f.match(new RegExp(`^orient17a-v(\\d{4})-${suffix}\\.mjs$`))).filter(Boolean)
      .sort((a, b) => Number(b[1]) - Number(a[1])) : [];
    out[role] = gens.length ? `${dir}/${gens[0][0]}` : base && existsSync(join(abs, base)) ? `${dir}/${base}` : null;
    if (gens.length && (out.generation === 'base' || Number(gens[0][1]) > Number(out.generation.slice(1)))) out.generation = 'v' + gens[0][1];
  }
  return out;
}
