"""Rebuild the initial Phase 4 comparison only. This never writes release outputs."""
import os,sys,subprocess as sp,tempfile,shutil,json
from pathlib import Path
from assemble import assemble,BASE,R,E,digest,tree
def reproduce():
    reference=BASE/'packages/base'
    with tempfile.TemporaryDirectory(dir=R,prefix='comparison-') as temp:
        path=Path(temp)
        # Preserve exactly the existing control's feature switches for this historical A/B.
        # The release validators must still reject these two prior-engine evidence files.
        src=path/'economy'
        shutil.copytree(E.parent/'compatibility/shared',path/'compatibility/shared')
        shutil.copytree(E/'src',src/'src')
        for file in ['competitive_qualification.ts','bank_setup_evidence.ts']:
            shutil.copyfile(R/'build58/source/server-addons/economy/src/runtime'/file,src/'src/runtime'/file)
        script=path/'comparison.js'
        sp.run([E/'node_modules/.bin/esbuild','src/main.ts','--bundle','--format=esm','--target=es2022','--platform=neutral','--outfile='+str(script),'--external:@minecraft/*'],cwd=src,check=True)
        assert digest(script)==digest(next((reference/'behavior_packs').glob('pack_8f3b*/scripts/main.js')))
        for name in ['one','two']:
            assemble(path/name,comparison=script)
            assert tree(path/name)==tree(reference)
        print('Two comparison assemblies match the original full-stack test. This is not a release.')
if __name__=='__main__':reproduce()
