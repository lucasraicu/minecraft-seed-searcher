"""Emit actual protocol and game version from an isolated Endstone server."""
from pathlib import Path
import sys,zipfile,hashlib,base64
from probe import R,BASE
from stage import stage
def setup(label):
    stage(BASE/'packages/base',label,'fresh')
    plugins=R/'tests'/label/'plugins'
    plugins.mkdir(exist_ok=True)
    meta='endstone_ctprotocol-1.0.0.dist-info/'
    files={'endstone_ctprotocol/__init__.py':"""from endstone.plugin import Plugin
class Capture(Plugin):
    api_version='0.11'
    def on_enable(self):
        self.logger.info('CT_PROTOCOL='+str(self.server.protocol_version))
""",meta+'WHEEL':'Wheel-Version: 1.0\nGenerator: Central Town\nRoot-Is-Purelib: true\nTag: py3-none-any\n',
           meta+'METADATA':'Metadata-Version: 2.1\nName: endstone-ctprotocol\nVersion: 1.0.0\nSummary: Local protocol observation\n',
           meta+'entry_points.txt':'[endstone]\nctprotocol = endstone_ctprotocol:Capture\n'}
    def row(p,s):
        h=base64.urlsafe_b64encode(hashlib.sha256(s.encode()).digest()).decode().rstrip('=')
        return f'{p},sha256={h},{len(s.encode())}\n'
    files[meta+'RECORD']=''.join(row(k,v) for k,v in files.items())+meta+'RECORD,,\n'
    with zipfile.ZipFile(plugins/'endstone_ctprotocol-1.0.0-py3-none-any.whl','x') as z:
        for name,body in files.items():z.writestr(name,body)
if __name__=='__main__':setup(sys.argv[1])
