"""Explicit DEV-only restart/readmission after host reboot. No resets or business migrations."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import sys
import time
import urllib.request
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
B = ROOT / '.task-backups/dev-readmission-20261124'
H = ROOT / '.task-temp/prod-fixes-to-dev-20261123'


def main():
    os.umask(0o077)
    spec = importlib.util.spec_from_file_location('preserved_dev', ROOT / '.task-backups/cadastros-unificados-20261109/dev/dev-local.py')
    d = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(d)
    assert ROOT == d.ROOT, 'WRONG_WORKSPACE'
    lock = d.begin_protected_invocation()
    try:
        m = d.m
        d.local_guard()
        assert not B.is_symlink(), 'UNSAFE_RECOVERY_PATH'
        B.mkdir(exist_ok=True)
        d.helper(json.loads((d.B / 'image-set.json').read_text())['helper'])
        keys = []
        for line in (ROOT / '.env').read_text().splitlines():
            match = re.fullmatch(r"\s*(?:export\s+)?AI_CREDENTIALS_ENCRYPTION_KEY\s*=\s*(['\"]?)([0-9a-fA-F]{64})\1\s*(?:#.*)?", line)
            if match:
                keys.append(match.group(2))
        assert len(keys) == 1, 'EXISTING_LOCAL_MASTER_REQUIRED'
        env = {'AI_CREDENTIALS_ENCRYPTION_KEY': keys[0]}
        vault = m.vault_load(env)
        assert not vault.get('pendingResume'), 'OTHER_READMISSION_PENDING'
        # PostgreSQL/Redis must already have been recovered by the tmpfs recovery command.
        assert m.sql("SELECT current_setting('trixus.dev_modular_fresh',true)") == vault['resourceToken'], 'DATABASE_MARKER_MISMATCH'
        runtime = {**vault['runtime'], 'telemetry': vault['telemetryAddon']['item']}
        assert len(runtime) == 24, 'UNEXPECTED_RUNTIME_CATALOG'
        plan_path = B / 'plan.encrypted.json'
        def seal(plan):
            box = m.rpc_script('runtime-vault.mjs', {'action': 'seal', 'master': keys[0], 'value': plan})
            assert m.rpc_script('runtime-vault.mjs', {'action': 'open', 'master': keys[0], 'value': box}) == plan, 'PLAN_AUTHENTICATION_FAILED'
            m.write_json(plan_path, box)
        if plan_path.exists():
            plan = m.rpc_script('runtime-vault.mjs', {'action': 'open', 'master': keys[0], 'value': json.loads(plan_path.read_text())})
            assert plan['scope'] == 'EXISTING_DEV_READMISSION_20261124', 'WRONG_RECOVERY_PLAN'
        else:
            # Validate the exact preserved runtime before stopping anything.
            before = {}
            for name, item in runtime.items():
                x = m.scoped(m.PREFIX + name + '-1')
                assert x['Image'] == item['imageId'], 'IMAGE_DRIFT:' + name
                actual = dict(value.split('=', 1) for value in x['Config']['Env'] if '=' in value)
                assert all(actual.get(key) == value for key, value in item['env'].items()), 'ENV_DRIFT:' + name
                before[name] = {'id': x['Id'], 'image': x['Image']}
            x = m.scoped(m.PRESENT)
            assert x['Image'] == vault['images']['presentation'], 'PRESENTATION_DRIFT'
            before['presentation'] = {'id': x['Id'], 'image': x['Image']}
            original = d.B / 'runtime.encrypted.json'
            backup = B / 'runtime-before.encrypted.json'
            assert not backup.exists(), 'ORPHAN_RECOVERY_BACKUP_REQUIRES_REVIEW'
            with backup.open('xb') as stream:
                stream.write(original.read_bytes()); stream.flush(); os.fsync(stream.fileno())
            plan = {'scope': 'EXISTING_DEV_READMISSION_20261124', 'phase': 'stopping', 'before': before, 'created': {}, 'suffix': str(time.time_ns())}
            seal(plan)
        # Reuse the reviewed 24-service/32-lane admission contract WITHOUT its software hotfixes.
        sources = {
            'resume24-contract.mjs': (H / 'hotfix-rotate-contract.mjs').read_text(),
            'resume24-plan.mjs': (H / 'hotfix-rotate-plan-contract.mjs').read_text(),
            'resume24-owners.ts': (H / 'hotfix-rotate-owners.ts').read_text(),
            'resume24-manifest.json': (ROOT / 'backend/services.manifest.json').read_text(),
        }
        sources['resume24-plan.mjs'] = re.sub(r'^const TARGET_IMAGES=.*?;\n', 'const TARGET_IMAGES={};\n', sources['resume24-plan.mjs'], count=1)
        assert sources['resume24-plan.mjs'].startswith('const TARGET_IMAGES={};'), 'IMAGE_OVERRIDE_NOT_REMOVED'
        for name in sources:
            sources[name] = sources[name].replace('./hotfix-rotate-contract.mjs', './resume24-contract.mjs').replace('./hotfix-rotate-plan-contract.mjs', './resume24-plan.mjs').replace('/tmp/hotfix-services.manifest.json', '/tmp/resume24-manifest.json')
        pins = {name: hashlib.sha256(content.encode()).hexdigest() for name, content in sources.items()}
        if 'operatorPins' in plan:
            assert pins == plan['operatorPins'], 'RECOVERY_OPERATOR_CHANGED'
        else:
            plan['operatorPins'] = pins; seal(plan)
        for name, content in sources.items():
            m.docker('exec', '-i', m.HELPER, '/usr/bin/node', '-e', "const fs=require('fs');fs.writeFileSync('/tmp/'+process.argv[1],fs.readFileSync(0),{mode:0o600})", name, input=content)
        def rpc(action, **extra):
            raw = m.docker('exec', '-i', m.HELPER, '/usr/bin/node', 'backend/node_modules/tsx/dist/cli.mjs', '--tsconfig', 'backend/tsconfig.json', '/tmp/resume24-owners.ts', input=json.dumps({'action': action, 'adminDbUrl': vault['adminDbUrl'], 'resourceToken': vault['resourceToken'], **extra}), timeout=240)
            return json.loads(raw)
        if plan['phase'] == 'stopping':
            # Stop only the exact current containers. Never stop database, Redis or Evolution.
            for name, previous in plan['before'].items():
                x = m.scoped(previous['id'])
                assert x['Image'] == previous['image'], 'PREVIOUS_IMAGE_CHANGED'
                if x['State']['Running']:
                    m.docker('stop', '--timeout', '45', x['Id'], timeout=65)
            for _ in range(60):
                live = int(m.sql('SELECT count(*) FROM processor_ownership WHERE "leaseUntil">clock_timestamp()'))
                if live == 0:
                    break
                time.sleep(1)
            else:
                raise RuntimeError('PREVIOUS_LEASE_STILL_LIVE')
            result = rpc('plan', runtime=runtime)
            assert result['services'] == 24 and result['lanes'] == 32 and not result['databaseMutated'], 'UNEXPECTED_ADMISSION_PLAN'
            # Do not allow any software or business configuration substitution.
            for name, item in result['plan']['newRuntime'].items():
                assert item['imageId'] == runtime[name]['imageId'], 'SOFTWARE_CHANGE_FORBIDDEN'
                assert item['secrets']['DATABASE_URL'] == runtime[name]['secrets']['DATABASE_URL'], 'BUSINESS_CREDENTIAL_CHANGE_FORBIDDEN'
            plan['admission'] = result['plan']; plan['phase'] = 'planned'; seal(plan)
            print(json.dumps({'phase': 'stopped-and-plan-authenticated', 'services': 24, 'lanes': 32}), flush=True)
        if plan['phase'] == 'planned':
            result = rpc('commit', plan=plan['admission'])
            assert result['committed'], 'ADMISSION_NOT_COMMITTED'
            plan['phase'] = 'committed'; seal(plan)
        if plan['phase'] == 'committed':
            new = plan['admission']['newRuntime']
            vault['runtime'] = {name: item for name, item in new.items() if name != 'telemetry'}
            telemetry = new['telemetry']
            owner = urlsplit(telemetry['secrets']['TRIXUS_PROCESSOR_OWNERSHIP_DATABASE_URL'])
            vault['telemetryAddon'].update(item=telemetry, imageId=telemetry['imageId'], epoch=telemetry['env']['TRIXUS_PROCESSOR_EPOCH'], ownerRole=owner.username, ownerPassword=owner.password)
            m.vault_save(vault, env)
            plan['phase'] = 'booting'; seal(plan)
        assert plan['phase'] in ['booting', 'active'], 'UNEXPECTED_RECOVERY_PHASE'
        new = plan['admission']['newRuntime']
        # Preserve previous containers for software return, then recreate with identical images
        # and the freshly admitted technical epoch/credentials. Existing volumes are reused.
        # Tickets and other producers require Realtime to pass their readiness probe.
        startup_priority = {'realtime': 0, 'identity': 1, 'chat': 2}
        for name, item in sorted(new.items(), key=lambda pair: startup_priority.get(pair[0], 3)):
            canonical = m.PREFIX + name + '-1'
            if m.exists(canonical):
                x = m.scoped(canonical)
                if x['Id'] == plan['before'][name]['id']:
                    assert not x['State']['Running'], 'PREVIOUS_PROCESS_STILL_RUNNING'
                    m.docker('rename', x['Id'], canonical + '-before-readmission-' + plan['suffix'])
                else:
                    assert plan['created'].get(name) == x['Id'] and x['Image'] == item['imageId'] and x['State']['Running'], 'UNEXPECTED_CANONICAL_CONTAINER'
                    continue
            original_docker = m.docker
            def tracked(*args, **kwargs):
                if name == 'telemetry' and args and args[0] == 'run':
                    args = list(args)
                    mount = 'type=volume,source=' + vault['volumes']['files'] + ',target=/var/lib/trixus'
                    assert args.count(mount) == 1, 'TELEMETRY_MOUNT_DRIFT'
                    index = args.index(mount); assert args[index - 1] == '--mount'
                    del args[index - 1:index + 1]
                output = original_docker(*args, **kwargs)
                if args and args[0] == 'run' and '--name' in args and args[args.index('--name') + 1] == canonical:
                    plan['created'][name] = output.strip(); seal(plan)
                return output
            m.docker = tracked
            try:
                d.local_boot(item, vault)
            finally:
                m.docker = original_docker
            print(json.dumps({'serviceReady': name}), flush=True)
        presentation = m.scoped(m.PRESENT)
        assert presentation['Id'] == plan['before']['presentation']['id'] and presentation['Image'] == vault['images']['presentation'], 'PRESENTATION_DRIFT'
        if not presentation['State']['Running']:
            m.docker('start', presentation['Id'])
        d._original_all_ready({'runtime': new})
        counts = json.loads(m.sql('SELECT json_build_object(\'total\',count(*),\'live\',count(*) FILTER(WHERE state=\'RUNNING\' AND "leaseUntil">clock_timestamp())) FROM processor_ownership'))
        assert counts == {'total': 32, 'live': 32}, 'PROCESSORS_NOT_READY'
        with urllib.request.urlopen('http://127.0.0.1:3001/api/health/ready', timeout=10) as response:
            assert response.status == 200, 'API_NOT_READY'
        with urllib.request.urlopen('http://127.0.0.1:3000/login', timeout=10) as response:
            assert response.status == 200, 'FRONTEND_NOT_READY'
        d.protected()
        plan['phase'] = 'active'; seal(plan)
        print(json.dumps({'devReady': True, 'services': 24, 'liveLanes': 32, 'databaseReset': False, 'businessMigrations': 0, 'imagesChanged': False, 'previousContainersPreserved': True}), flush=True)
        return 0
    finally:
        lock.close()


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as error:
        message = str(error)
        safe = message if re.fullmatch(r'[A-Z][A-Z0-9_:a-z-]{1,140}', message) else type(error).__name__
        details = {'recoveryStopped': True, 'reason': safe, 'databaseReset': False}
        if isinstance(error, FileNotFoundError) and error.filename:
            name = Path(error.filename).name
            if re.fullmatch(r'[A-Za-z0-9_.-]{1,100}', name): details['missingFileOrExecutable'] = name
        print(json.dumps(details), flush=True)
        sys.exit(1)
