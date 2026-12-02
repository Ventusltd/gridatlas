"""V9.201 additive change gate. Run from a full Git checkout of the exact candidate.
Complements (does not replace) tools/twin/preserve.mjs and browser regressions.
"""
import json
import subprocess
from pathlib import Path

BASE = 'a31234b180c991509e81621dc12d67c051ac6a59'
REGISTER = 'tools/ci/unified-authorised-changes.json'
PROTECTED = ('atlas/v/', 'atlas/releases/', 'atlas/cartridges/', 'data/')
POINTERS = {'atlas/current.json', 'atlas/index.html'}


def git(root, *args):
    return subprocess.check_output(['git', '-C', str(root), *args])


def paths(root, rev):
    return set(git(root, 'ls-tree', '-r', '--name-only', '-z', rev).decode().split('\0')[:-1])


def check(root, base, head, register):
    errors = []
    if register.get('baseline') != base:
        raise ValueError('register baseline mismatch')
    rules = register['paths']
    for path, rule in rules.items():
        if rule.get('status') not in ('A', 'M') or not rule.get('purpose', '').strip():
            raise ValueError(f'invalid authorisation: {path}')
    git(root, 'merge-base', '--is-ancestor', base, head)
    raw = git(root, 'diff', '--name-status', '--no-renames', '-z', base, head).decode().split('\0')[:-1]
    if len(raw) % 2:
        raise ValueError('malformed diff')
    changed = list(zip(raw[::2], raw[1::2]))
    for status, path in changed:
        print(f'{status}\t{path}')
        if path in POINTERS or (status != 'A' and path.startswith(PROTECTED)):
            errors.append(f'protected path: {path}')
        if status not in ('A', 'M') or rules.get(path, {}).get('status') != status:
            errors.append(f'unauthorised {status}: {path}')
    before, after = paths(root, base), paths(root, head)
    def workflows(items):
        return {p for p in items if p.startswith('.github/workflows/') and p.endswith(('.yml', '.yaml'))}
    if len(workflows(before)) != 9 or workflows(before) != workflows(after):
        errors.append('nine-workflow identity not preserved')
    # Mode changes to existing files are not authorised by text edits.
    summary = git(root, 'diff', '--summary', '--no-renames', base, head).decode()
    if any(line.lstrip().startswith('mode change ') for line in summary.splitlines()):
        errors.append('existing file mode changed')
    return changed, errors


def main():
    root = Path(git(Path.cwd(), 'rev-parse', '--show-toplevel').decode().strip())
    head = git(root, 'rev-parse', 'HEAD').decode().strip()
    register = json.loads(git(root, 'show', f'{head}:{REGISTER}'))
    changed, errors = check(root, BASE, head, register)
    print(f'Baseline {BASE}; candidate {head}; {len(changed)} changed paths')
    for error in errors:
        print('FAIL:', error)
    if errors:
        return 1
    print('PASS: authorised path delta, protected pointers, nine workflow identities')
    print('Historical SHA-256 and behavioural checks remain separate mandatory gates.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
