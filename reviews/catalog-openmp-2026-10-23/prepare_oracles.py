import shutil,json
from pathlib import Path
BASE=Path('/Users/lucasraicu/Downloads/minecraft-catalog-openmp-20261023')
OLD=Path('/Users/lucasraicu/Downloads/minecraft-cpu-steps123-20261023')
for name in ('source-config.json','source-registry.json','cohort.json'):
 shutil.copyfile(OLD/name,BASE/name)
print('Copied verified config/registry/saved cohort; all replay roots new')
