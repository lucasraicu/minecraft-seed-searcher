"""Bounded read-only source evidence; no dependencies or external processes."""
from pathlib import Path

root=Path(__file__).resolve().parents[2]/'server-addons/economy/src'
for rel, spans in {
    'core/engine.ts':[(110,140),(310,401),(535,577),(1515,1620),(1785,1941),(1989,2128)],
    'core/ledger.ts':[(1,135)],
    'core/storage.ts':[(49,80),(120,158),(240,318),(443,482)],
    'core/registered_storage.ts':[(1,127)],
    'runtime/inventory.ts':[(75,135),(220,370)],
}.items():
    lines=(root/rel).read_text().splitlines()
    for start,end in spans:
        print(f'\n{rel}:{start}-{end}')
        for i in range(start-1,min(end,len(lines))):print(f'{i+1}: {lines[i]}')
