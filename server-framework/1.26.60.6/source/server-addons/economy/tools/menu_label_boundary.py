"""Validate the single reviewed presentation-only source before reusing native evidence."""
import json
import re
import unicodedata
from pathlib import Path

PATH = 'src/gameplay/ui/menu_labels.ts'
NATIVE_PATH = 'source/server-addons/economy/' + PATH
CHECKER = 'source/server-addons/economy/tools/menu_label_boundary.py'
CONSUMERS = {
    'arena_modes_ui.ts': {'ranked', 'casualSolo', 'casualPairs', 'ffa', 'leavePractice'},
    'teller_ui.ts': {'deposit', 'withdraw', 'transfer', 'earnings', 'activateCard', 'services', 'recovery', 'template', 'collect', 'openStall'},
}

def unique_fields(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError('Duplicate presentation key')
    return result

def validate(economy):
    root = Path(economy).resolve()
    path = root / PATH
    if path.resolve() != path or path.stat().st_size > 4096:
        raise ValueError('Unsafe menu label file')
    source = path.read_text()
    match = re.fullmatch(r'export const menuLabels = (\{[^;]*\}) as const;\s*', source, re.DOTALL)
    if not match:
        raise ValueError('Menu labels must contain one literal object and no executable code')
    labels = json.loads(match[1], object_pairs_hook=unique_fields)
    keys = set.union(*CONSUMERS.values())
    if keys != labels.keys():
        raise ValueError('Unexpected menu label keys')
    for label in labels.values():
        if type(label) is not str or not label.strip() or label != label.strip() or len(label) > 28 or any(unicodedata.category(c).startswith('C') or c == '§' for c in label):
            raise ValueError('Menu labels must be short visible text')
    # Consumers stay pinned in full. Each imported value is used only as a
    # button label. Action identifiers, transactions and native calls stay pinned.
    for filename, expected in CONSUMERS.items():
        consumer = (root / 'src/gameplay' / filename).read_text()
        imports = "import {menuLabels} from './ui/menu_labels.js';"
        if consumer.count(imports) != 1:
            raise ValueError('Menu label import changed in '+filename)
        body = consumer.replace(imports, '')
        uses = re.findall(r'\blabel:\s*menuLabels\.(\w+)\s*(?=[,}])', body)
        if len(uses) != len(expected) or set(uses) != expected or body.count('menuLabels') != len(uses):
            raise ValueError('Menu label used outside a display field in '+filename)
    for file in (root / 'src').rglob('*.ts'):
        if file == path or file.parent == root/'src/gameplay' and file.name in CONSUMERS:
            continue
        if 'menu_labels' in file.read_text():
            raise ValueError('Unreviewed access to menu labels in '+str(file.relative_to(root)))
    return labels

if __name__ == '__main__':
    import sys
    validate(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1])
