"""Explicit source selection for detached qualification and source rollback."""
import os,sys
from pathlib import Path
source=Path(os.environ['CPU_SERVING_SOURCE']).resolve()
sys.path[:0]=[str(source/'src'),str(source)]
if __name__=='__main__':
    from seed_search.catalog.http_server import main
    main()
