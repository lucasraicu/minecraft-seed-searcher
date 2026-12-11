"""Inventory which menus use the shared house-style helper (review finding #7).

Read-only. Counts, per source file, direct Bedrock form constructors versus calls to the
shared helper (Economy: src/gameplay/ui/menu.ts; vendor packs: menu-style.js).
  python3 -B menu_coverage.py [--candidate DIR]   # default: the working source tree
With --candidate, scans an unpacked release candidate instead, and records its hash.
"""
import argparse, hashlib, json, re, sys
from pathlib import Path

SOURCE = Path(__file__).resolve().parents[2]
# Bundlers rename on collision (ActionFormData2, showMenu3) and publishers alias imports
# (import {ActionFormData as F}); both are resolved, as A1's audit_forms.cjs does.
FORM_TYPES = ('ActionFormData', 'MessageFormData', 'ModalFormData')
DIRECT = re.compile(r'new\s+(ActionFormData|MessageFormData|ModalFormData)\d*\s*\(')
HELPER = re.compile(r'\b(showMenu|buildMenu|showConfirm|buildConfirm)\d*\s*[<(]')
ALIAS = re.compile(r'\b(ActionFormData|MessageFormData|ModalFormData)\s+as\s+([A-Za-z_$][\w$]*)')


def direct_constructors(text: str) -> list[str]:
    """Form type of every direct `new <Form>(…)`, including renamed and aliased names."""
    found = DIRECT.findall(text)
    for original, alias in set(ALIAS.findall(text)):
        if alias not in FORM_TYPES and not re.fullmatch(r'(ActionFormData|MessageFormData|ModalFormData)\d*', alias):
            found += [original] * len(re.findall(r'new\s+' + re.escape(alias) + r'\s*\(', text))
    return found
SKIP = ('node_modules', '.generated', 'economy_bp/scripts/main.js', 'hud-notice-client', 'menu-style.js', '/ui/menu.ts', '/tests/', 'vendor/vcmc', 'dedicated/vcmc')
# Forms that stay native on purpose: text/number entry and dropdowns need ModalFormData,
# which the helper deliberately doesn't wrap (STYLE.md: keep native input controls).
INPUT_ONLY = 'ModalFormData'


def scan(root: Path):
    rows = []
    for path in sorted(list(root.rglob('*.ts')) + list(root.rglob('*.js'))):
        rel = str(path.relative_to(root))
        if any(s in '/' + rel for s in SKIP):
            continue
        text = path.read_text(errors='replace')
        direct = direct_constructors(text)
        helper = HELPER.findall(text)
        if not direct and not helper:
            continue
        rows.append({'file': rel, 'helper': len(helper),
                     'directMenus': sum(1 for d in direct if d != INPUT_ONLY),
                     'directInputForms': sum(1 for d in direct if d == INPUT_ONLY)})
    return rows


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--candidate', type=Path)
    args = parser.parse_args()
    root = args.candidate or SOURCE / 'server-addons'
    rows = scan(root)
    report = {'scanned': str(root), 'rows': rows,
              'totals': {k: sum(r[k] for r in rows) for k in ('helper', 'directMenus', 'directInputForms')}}
    if args.candidate:
        h = hashlib.sha256()
        for p in sorted(args.candidate.rglob('*')):
            if p.is_file():
                h.update(str(p.relative_to(args.candidate)).encode() + p.read_bytes())
        report['candidateSha256'] = h.hexdigest()
    json.dump(report, sys.stdout, indent=1)


if __name__ == '__main__':
    main()
