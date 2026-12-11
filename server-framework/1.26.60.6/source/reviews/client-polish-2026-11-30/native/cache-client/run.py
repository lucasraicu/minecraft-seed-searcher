"""Use an ordinary loopback Bedrock client inside an isolated, networkless BDS."""
import argparse
import hashlib
import importlib.util
import ipaddress
import json
import os
from pathlib import Path
import shutil
import subprocess
import uuid

HERE=Path(__file__).resolve().parent
REVIEW=HERE.parents[2]/'competitive-survival-2026-10-28'
spec=importlib.util.spec_from_file_location('cache_client_integrated',REVIEW/'integrated_native.py')
runner=importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


class LocalOnlyProcess:
    """Route the harness-owned BDS through a dedicated network with no published ports."""
    def __init__(self, phase, network):
        self.network=network
        self.phase=phase

    def __getattr__(self,name):
        return getattr(subprocess,name)

    def run(self,cmd,*args,**kwargs):
        if cmd[:2] in (['docker','stop'],['docker','kill']) and cmd[-1].startswith('bds-econ-test-') and self.phase=='capture':
            logs=subprocess.run(['docker','exec',cmd[-1],'tail','-40','/tmp/cache-client.log'],capture_output=True,text=True,timeout=10)
            print(logs.stdout[-4000:],flush=True)
        if cmd[:2]!=['docker','run']:
            return subprocess.run(cmd,*args,**kwargs)
        assert '--network=bridge' in cmd and not any(arg.startswith(('-p','--publish')) for arg in cmd)
        name=cmd[cmd.index('--name')+1]
        assert name.startswith('bds-econ-test-') and any(arg.startswith('economy-harness-owner=') for arg in cmd)
        cmd=cmd.copy()
        cmd[cmd.index('--network=bridge')]='--network='+self.network
        result=subprocess.run(cmd,*args,**kwargs)
        if result.returncode==0 and self.phase=='capture':
            subprocess.run(['docker','exec','-d',name,'sh','-c','/staging/cache-client 2>&1 | tee /tmp/cache-client.log >/proc/1/fd/1'],check=True,timeout=15)
        return result


def phone_address(value):
    address=ipaddress.IPv4Address(value)
    if any(address in ipaddress.IPv4Network(net) for net in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16')):
        return str(address)
    if address in ipaddress.IPv4Network('100.64.0.0/10'):
        tailscale = shutil.which('tailscale') or shutil.which('/Applications/Tailscale.app/Contents/MacOS/Tailscale')
        if not tailscale:
            raise ValueError('Tailscale CLI is required to verify the local Tailscale IPv4 address')
        try:
            result = subprocess.run([tailscale, 'ip', '-4'], check=True, capture_output=True, text=True, timeout=5)
        except (OSError, subprocess.SubprocessError) as error:
            raise ValueError('Could not verify the local Tailscale IPv4 address') from error
        if result.stdout.strip() == str(address):
            return str(address)
        raise ValueError('Phone address must match the local Tailscale IPv4 address')
    raise ValueError('Select a private LAN IPv4 address or the local Tailscale IPv4 address')


class PhoneProcess:
    def __init__(self, address, port=19142):
        self.address=phone_address(address)
        self.port=port

    def __getattr__(self,name):
        return getattr(subprocess,name)

    def run(self,cmd,*args,**kwargs):
        if cmd[:2]==['docker','run']:
            assert '--network=bridge' in cmd and not any(arg.startswith(('-p','--publish')) for arg in cmd)
            assert cmd[cmd.index('--name')+1].startswith('bds-econ-test-')
            assert 'economy-harness-owner=economy-probe' in cmd
            cmd=cmd.copy()
            offset=cmd.index('--network=bridge')
            mapping=f'{self.address}:{self.port}:19132'
            cmd[offset:offset]=['-p',mapping+'/udp','-p',mapping+'/tcp']
        return subprocess.run(cmd,*args,**kwargs)


def configure_phone(folder, gamertag, address, known_allowlist, port=19142):
    props=folder/'server.properties'
    text=props.read_text()
    required=['online-mode=true','server-port=19132','default-player-permission-level=operator']
    if any(line not in text.splitlines() for line in required):
        raise ValueError('Unexpected capture server configuration')
    matches=[row for row in json.loads(known_allowlist.read_text())
             if row.get('name','').casefold()==gamertag.casefold() and str(row.get('xuid','')).isascii() and str(row.get('xuid','')).isdigit()]
    if len(matches)!=1:
        raise ValueError('Expected exactly one previously authenticated account matching the tester')
    xuid=str(matches[0]['xuid'])
    settings={'white-list':'true','allow-list':'true',
              'enable-lan-visibility':'false','server-udp-ports':f'{phone_address(address)}:{port}:19132'}
    lines=[line for line in text.splitlines() if line.partition('=')[0] not in settings]
    props.write_text('\n'.join(lines+[k+'='+v for k,v in settings.items()])+'\n')
    (folder/'allowlist.json').write_text(json.dumps([{'name':matches[0]['name'],'xuid':xuid,'ignoresPlayerLimit':False}]))
    (folder/'permissions.json').write_text(json.dumps([{'permission':'member','xuid':xuid}]))


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('stage',choices=['capture','restore'])
    parser.add_argument('--seed-bank-backup',type=Path)
    parser.add_argument('--capture-result',type=Path)
    parser.add_argument('--restore',type=Path)
    parser.add_argument('--execute',action='store_true')
    parser.add_argument('--phone-lan', type=phone_address, metavar='IPV4',
                        help='Private LAN IPv4 or this host’s verified Tailscale IPv4 for phone capture')
    parser.add_argument('--phone-port', type=int, metavar='PORT', help='Published phone port, defaults to 19142')
    parser.add_argument('--tester',metavar='GAMERTAG')
    parser.add_argument('--tester-allowlist',type=Path,help='Read the authenticated account ID from an existing local allowlist')
    args=parser.parse_args()
    if len({bool(args.phone_lan),bool(args.tester),bool(args.tester_allowlist)})!=1 or (args.phone_lan and args.stage!='capture'):
        parser.error('--phone-lan and --tester are used together for capture')
    if args.tester and not args.tester.strip():
        parser.error('Supply the signed-in tester gamertag')
    if args.phone_port is not None and (not args.phone_lan or not 1024 <= args.phone_port <= 65535):
        parser.error('--phone-port requires a phone capture and a port from 1024 to 65535')
    phone_port=19142 if args.phone_port is None else args.phone_port
    args.phase='competitive_market_'+args.stage
    if not args.execute:
        runner.main(args)
        return
    binary=None
    if args.stage=='capture' and not args.phone_lan:
        binary=Path(os.environ['TOWN_CACHE_CLIENT_BINARY']).resolve()
        assert binary.read_bytes()[:4]==b'\x7fELF'
    network='native-cache-test-'+uuid.uuid4().hex[:10]
    original=runner.load
    def load(name,path):
        module=original(name,path)
        if name!='integrated_native_harness':
            return module
        module.subprocess=PhoneProcess(args.phone_lan,phone_port) if args.phone_lan else LocalOnlyProcess(args.stage,network)
        execute=module.run_bds_harness
        def run(folder,*values,**options):
            previous=module.setup_staging
            def stage(target,probe,bank=None):
                previous(target,probe,bank)
                props=target/'server.properties'
                if args.phone_lan:
                    configure_phone(target,args.tester.strip(),args.phone_lan,args.tester_allowlist,phone_port)
                elif args.stage=='capture':
                    content=props.read_text()
                    assert 'online-mode=true' in content
                    props.write_text(content.replace('online-mode=true','online-mode=false'))
                    shutil.copy2(binary,target/'cache-client')

            module.setup_staging=stage
            return execute(folder,*values,**options)
        module.run_bds_harness=run
        return module
    runner.load=load
    if args.phone_lan:
        runner.main(args)
        return
    network_options=['--internal'] if args.stage=='capture' else ['--driver','bridge']
    # The exact stopped phone backup requires online authentication during BDS startup.
    subprocess.run(['docker','network','create',*network_options,'--label','purpose=disposable-cache-input',network],
                   check=True,stdout=subprocess.DEVNULL)
    try:
        runner.main(args)
    finally:
        subprocess.run(['docker','network','rm',network],check=True,stdout=subprocess.DEVNULL)


if __name__=='__main__':
    main()
