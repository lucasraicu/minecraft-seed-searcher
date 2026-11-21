"""Read-only bounded claim-policy evidence for the approved worker wrapper."""
from pathlib import Path

root=Path(__file__).resolve().parents[2]
files={
 'server-addons/compatibility/vendor/landclaim/scripts/config.js':None,
 'server-addons/compatibility/vendor/landclaim/scripts/protection-manager.js':None,
 'server-addons/compatibility/vendor/landclaim/scripts/bank-bridge.js':None,
 'server-addons/compatibility/vendor/landclaim/scripts/database.js':['settings','allow','deny','default','policy'],
 'server-addons/compatibility/vendor/landclaim/scripts/ui-main.js':['settings','allow','deny','locked','disabled','policy','force'],
 'server-addons/economy/src/runtime/bank.ts':['teleport','pearl','chorus','explosion','beforeEvents','playerPlaceBlock','isOperator','staffMinY'],
}
for rel,tokens in files.items():
 print('\nFILE '+rel)
 lines=(root/rel).read_text().splitlines()
 if tokens is None:
  for i,line in enumerate(lines[:900],1):print(f'{i}: {line}')
 else:
  indexes={j for i,line in enumerate(lines) if any(t.lower() in line.lower() for t in tokens) for j in range(max(0,i-3),min(len(lines),i+5))}
  for i in sorted(indexes):print(f'{i+1}: {lines[i]}')
