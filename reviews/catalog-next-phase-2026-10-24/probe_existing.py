import os,json
from pathlib import Path
from continuous import BASE,config,seed_existing
if __name__=='__main__':
 root=BASE/'B-corpus-fixture-probe-fixed';assert not root.exists();config(root)
 result=seed_existing(root,limit=1)
 from seed_search.catalog import automation
 automation.control(root,'pause')
 print(json.dumps(result))
