"""Apply reviewed text patches to a copy. Every old text must occur exactly once.
Usage: apply_patches.py <patches.json> <copy of source/server-addons> <group> [<group> ...]"""
import json,sys
from pathlib import Path
def apply(patches,root,group,rename=lambda name:name):
    for row in json.loads(Path(patches).read_text())[group]:
        path=Path(root)/rename(row['file']);text=path.read_text()
        if text.count(row['old'])!=1:raise ValueError('Unexpected source in '+row['file'])
        path.write_text(text.replace(row['old'],row['new']))
if __name__=='__main__':
    for group in sys.argv[3:]:apply(sys.argv[1],sys.argv[2],group)
