"""Recover tmpfs inputs of the existing DEV containers. No resets, migrations or image changes."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import sys
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
DEV = ROOT / '.task-backups/cadastros-unificados-20261109/dev/dev-local.py'


def secrets_are_tmpfs(container):
    # Docker exposes --tmpfs in HostConfig.Tmpfs on some daemon versions,
    # rather than in the Mounts list. An explicit conflicting mount must fail.
    mounts = [mount for mount in container.get('Mounts', []) if mount.get('Destination') == '/run/secrets']
    if mounts:
        return all(mount.get('Type') == 'tmpfs' for mount in mounts)
    return '/run/secrets' in (container.get('HostConfig', {}).get('Tmpfs') or {})


def main():
    os.umask(0o077)
    spec = importlib.util.spec_from_file_location('existing_dev', DEV)
    d = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(d)
    assert d.ROOT == ROOT, 'WRONG_WORKSPACE'
    lock = d.begin_protected_invocation()
    try:
        m = d.m
        d.local_guard()
        image_set = json.loads((d.B / 'image-set.json').read_text())
        d.helper(image_set['helper'])
        vault_path = d.B / 'runtime.encrypted.json'
        original_vault = hashlib.sha256(vault_path.read_bytes()).hexdigest()
        # sudo may not inherit the user's Node installation. Only the existing
        # hexadecimal master key is needed here; keep it in memory and never print it.
        master_lines = []
        for line in (ROOT / '.env').read_text().splitlines():
            match = re.fullmatch(r"\s*(?:export\s+)?AI_CREDENTIALS_ENCRYPTION_KEY\s*=\s*(['\"]?)([0-9a-fA-F]{64})\1\s*(?:#.*)?", line)
            if match:
                master_lines.append(match.group(2))
        assert len(master_lines) == 1, 'EXISTING_LOCAL_MASTER_REQUIRED'
        env = {'AI_CREDENTIALS_ENCRYPTION_KEY': master_lines[0]}
        vault = m.vault_load(env)
        assert not vault.get('pendingResume'), 'PENDING_READMISSION_REQUIRES_REVIEW'
        runtime = dict(vault['runtime'])
        addon = vault.get('telemetryAddon', {})
        if addon.get('item'):
            runtime['telemetry'] = addon['item']
        assert len(runtime) == 24, 'UNEXPECTED_RUNTIME_CATALOG'
        checked = {}
        # Preflight every canonical service before releasing any bootstrap.
        for name, item in runtime.items():
            assert re.fullmatch('[a-z][a-z-]+', name)
            container = m.scoped(m.PREFIX + name + '-1')
            assert container['Image'] == item['imageId'], 'IMAGE_DRIFT:' + name
            actual_env = dict(value.split('=', 1) for value in container['Config']['Env'] if '=' in value)
            assert all(actual_env.get(key) == value for key, value in item['env'].items()), 'ENV_DRIFT:' + name
            assert secrets_are_tmpfs(container), 'SECRETS_NOT_TMPFS:' + name
            checked[name] = container
        infra = [
            ('postgres', vault['postgresPassword'] + '\n', 'pgpass', '/var/lib/postgresql/data'),
            ('redis', 'bind 0.0.0.0\nprotected-mode yes\nrequirepass ' + vault['redisPassword'] + '\nappendonly yes\nappendfsync everysec\ndir /data\n', 'redis.conf', '/data'),
        ]
        for name, value, filename, target in infra:
            container = m.scoped(m.PREFIX + name + '-1')
            assert container['Image'] == vault['images'][name], 'INFRA_IMAGE_DRIFT'
            assert any(mount.get('Name') == vault['volumes'][name] and mount['Destination'] == target for mount in container['Mounts']), 'VOLUME_DRIFT'
            assert secrets_are_tmpfs(container), 'INFRA_SECRETS_NOT_TMPFS'
            if not container['State']['Running']:
                m.docker('start', container['Id'])
            # Populate only a missing file; never overwrite live configuration.
            uid = int(vault[name + 'Uid'])
            secret_path = '/run/secrets/' + filename
            writer = (f'if [ ! -e {secret_path} ]; then umask 077; cat > {secret_path}; '
                      f'chown {uid}:{uid} {secret_path}; chmod 400 {secret_path}; '
                      'else cat > /dev/null; fi')
            m.docker('exec', '-i', '--user', '0', container['Id'], '/bin/sh', '-c', writer, input=value)
        # Infrastructure readiness checks only. Never bootstrap a database or apply schema.
        for _ in range(60):
            result = d.subprocess.run(m.D + ['exec', m.PG, 'pg_isready', '-U', 'postgres', '-d', d.DB], capture_output=True, env=m.ENV)
            if result.returncode == 0:
                break
            time.sleep(0.5)
        else:
            raise RuntimeError('POSTGRES_NOT_READY')
        assert m.sql("SELECT current_setting('trixus.dev_modular_fresh',true)") == vault['resourceToken'], 'DATABASE_MARKER_MISMATCH'
        # Original launcher contract: restore secret files first, release /tmp/start last.
        writer = """const fs=require('fs'),x=JSON.parse(fs.readFileSync(0,'utf8'));
for(const [key,name] of Object.entries(x.files)){
 if(!/^[a-z][a-z0-9-]{1,95}$/.test(name)||typeof x.secrets[key]!=='string')throw Error('INVALID_SECRET_REFERENCE');
 const path='/run/secrets/'+name;
 if(fs.existsSync(path)){if(fs.readFileSync(path,'utf8')!==x.secrets[key])throw Error('EXISTING_SECRET_DRIFT');}
 else fs.writeFileSync(path,x.secrets[key],{mode:0o400,flag:'wx'});
}
if(!fs.existsSync('/tmp/start'))fs.writeFileSync('/tmp/start','go',{flag:'wx'});
"""
        for name, item in sorted(runtime.items(), key=lambda pair: 0 if pair[0] == 'identity' else 1):
            container = checked[name]
            if not container['State']['Running']:
                m.docker('start', container['Id'])
            m.docker('exec', '-i', container['Id'], '/usr/bin/node', '-e', writer,
                     input=json.dumps({'files': json.loads(item['env']['TRIXUS_SECRET_FILES']), 'secrets': item['secrets']}))
            print(json.dumps({'configurationRecovered': name}), flush=True)
        presentation = m.scoped(m.PRESENT)
        assert presentation['Image'] == vault['images']['presentation'], 'PRESENTATION_IMAGE_DRIFT'
        if not presentation['State']['Running']:
            m.docker('start', presentation['Id'])
        ready = False
        for _ in range(45):
            try:
                with urllib.request.urlopen('http://127.0.0.1:3001/api/health/ready', timeout=3) as response:
                    ready = response.status == 200
                if ready:
                    break
            except Exception:
                pass
            time.sleep(1)
        assert hashlib.sha256(vault_path.read_bytes()).hexdigest() == original_vault, 'VAULT_CHANGED'
        d.protected()
        print(json.dumps({'devOnly': True, 'apiReady': ready, 'servicesConfigured': len(runtime), 'databaseReset': False, 'migrationsExecuted': False, 'imagesChanged': False, 'secretsPrinted': False}), flush=True)
        return 0 if ready else 2
    finally:
        lock.close()


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as error:
        # Docker stderr, vault contents and environment values must never reach terminal output.
        message = str(error)
        safe = message if re.fullmatch(r'[A-Z][A-Z0-9_:a-z-]{1,140}', message) else type(error).__name__
        details = {'recoveryStopped': True, 'reason': safe, 'databaseReset': False}
        if isinstance(error, FileNotFoundError) and error.filename:
            filename = Path(error.filename).name
            if re.fullmatch(r'[A-Za-z0-9_.-]{1,100}', filename):
                details['missingFileOrExecutable'] = filename
        print(json.dumps(details), flush=True)
        sys.exit(1)
