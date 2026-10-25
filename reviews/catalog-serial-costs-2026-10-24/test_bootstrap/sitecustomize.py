import os,sys
p=os.environ.get('CATALOG_TEST_SOURCE')
if p:sys.path.insert(0,p+'/src')
