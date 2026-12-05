# 证书负责人维护仅修改已核验网关的参数与动态证书引用；业务服务和数据保持原样。
import base64, copy, fcntl, hashlib, json, os, pathlib, shutil, subprocess, sys, time, socket, ssl, re
ROOT = pathlib.Path('/opt/iquops/traefik')
operation_deadline = None
def remaining(limit):
    if operation_deadline is None: return limit
    value = min(limit, operation_deadline-time.monotonic())
    if value <= 0: fail('RECOVERY_REQUIRED')
    return value

def fail(code):
    raise RuntimeError('CERTIFICATE_HANDOVER_' + code)

def command(args, body=None):
    result = subprocess.run(args, input=body, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=remaining(5))
    if result.returncode: fail('REMOTE_COMMAND_FAILED')
    return result.stdout

def docker(path, body=None):
    args = ['curl', '-q', '--fail', '--silent', '--show-error', '--noproxy', '*', '--max-time', '5', '--unix-socket', '/var/run/docker.sock']
    if body is not None: args += ['-H', 'Content-Type: application/json', '--data-binary', '@-']
    raw = command(args + ['http://localhost' + path], None if body is None else json.dumps(body).encode())
    return json.loads(raw or b'{}')

def private(path, value):
    raw = json.dumps(value).encode()
    temporary = str(path) + '.pending'
    with open(temporary, 'wb') as stream:
        os.chmod(temporary, 0o600); stream.write(raw); stream.flush(); os.fsync(stream.fileno())
    os.replace(temporary, path)

def inspect(config):
    for binary in ('python3', 'curl', 'systemd-run'):
        if not shutil.which(binary): fail('RECOVERY_RUNTIME_REQUIRED')
    help_text = command(['systemd-run', '--help']).decode(errors='replace')
    if '--service-type=' not in help_text: fail('RECOVERY_RUNTIME_REQUIRED')
    for path in (ROOT, ROOT/'dynamic', ROOT/'acme', ROOT/'acme/acme.json'):
        if path.is_symlink(): fail('DYNAMIC_SCOPE_UNSUPPORTED')
    service = docker('/services/' + config['service'])
    spec = service['Spec']; container = spec['TaskTemplate']['ContainerSpec']
    labels = spec.get('Labels', {})
    if labels.get('iquops.owner') != 'iquops' or labels.get('iquops.component') != 'traefik_gateway': fail('GATEWAY_UNMANAGED')
    if spec.get('Mode', {}).get('Replicated', {}).get('Replicas') != 1: fail('SCOPE_UNSUPPORTED')
    if container.get('Configs') or container.get('Command') or container.get('Secrets'): fail('SCOPE_UNSUPPORTED')
    if any(s.upper().startswith('TRAEFIK_') for s in container.get('Env', [])): fail('SCOPE_UNSUPPORTED')
    args = container.get('Args', [])
    if any(s.lower().startswith(('--configfile', '--providers.file.filename')) or '.certresolver=' in s.lower() for s in args): fail('SCOPE_UNSUPPORTED')
    if '--providers.file.directory='+str(ROOT/'dynamic') not in args: fail('DYNAMIC_SCOPE_UNSUPPORTED')
    mounts = container.get('Mounts', [])
    for relative in ('dynamic', 'acme'):
        path = str(ROOT/relative)
        if not any(m.get('Type')=='bind' and m.get('Source')==path and m.get('Target')==path for m in mounts): fail('SCOPE_UNSUPPORTED')
    for mount in mounts:
        target = mount.get('Target', '')
        if target == '/etc/traefik' or target.startswith('/etc/traefik/') or target in ('/traefik.yml','/traefik.yaml','/traefik.toml'): fail('SCOPE_UNSUPPORTED')
    resolvers = {}
    for arg in args:
        if not arg.lower().startswith('--certificatesresolvers.'): continue
        key, value = arg.split('=', 1); parts = key.split('.')
        if len(parts) < 4 or parts[2].lower() != 'acme': fail('SCOPE_UNSUPPORTED')
        resolvers.setdefault(parts[1], {})['.'.join(parts[3:]).lower()] = value
    if not resolvers: fail('OLD_OWNER_MISSING')
    for resolver in resolvers.values():
        if resolver.get('storage') != str(ROOT / 'acme/acme.json') or resolver.get('httpchallenge.entrypoint') != 'web': fail('SCOPE_UNSUPPORTED')
    acme = json.loads((ROOT / 'acme/acme.json').read_bytes())
    certificates = []
    for name, resolver in resolvers.items():
        data = acme.get(name, {})
        email = data.get('Account', {}).get('Email', '')
        account = data.get('Account', {})
        registration = account.get('Registration', {})
        if not account.get('PrivateKey') or not registration.get('uri') or registration.get('body', {}).get('status') != 'valid': fail('ACCOUNT_REQUIRED')
        directory = resolver.get('caserver', 'https://acme-v02.api.letsencrypt.org/directory')
        if not email and directory not in ('https://acme-v02.api.letsencrypt.org/directory', 'https://acme-staging-v02.api.letsencrypt.org/directory'): fail('ACCOUNT_REQUIRED')
        for item in data.get('Certificates', []):
            certificates.append({'domains': [item['domain']['main']] + item['domain'].get('sans', []), 'email': email, 'directoryUrl': resolver.get('caserver', 'https://acme-v02.api.letsencrypt.org/directory')})
    files = {}
    for file in sorted((ROOT / 'dynamic').iterdir()):
        if file.is_symlink() or not file.is_file(): fail('DYNAMIC_SCOPE_UNSUPPORTED')
        if file.suffix not in ('.yml', '.yaml', '.json'): fail('DYNAMIC_SCOPE_UNSUPPORTED')
        raw = file.read_bytes()
        try: json.loads(raw)
        except ValueError: fail('DYNAMIC_FORMAT_UNSUPPORTED')
        files[file.name] = hashlib.sha256(raw).hexdigest()
    dynamic = json.loads((ROOT/'dynamic/iquops-tinyslb.yml').read_bytes()).get('http', {})
    router = dynamic.get('routers', {}).get('iquops-acme', {})
    endpoints = dynamic.get('services', {}).get('iquops-acme', {}).get('loadBalancer', {}).get('servers', [])
    if router.get('service') != 'iquops-acme' or router.get('entryPoints') != ['web'] or router.get('rule') != 'PathPrefix(`/.well-known/acme-challenge/`)' or endpoints != [{'url': config['responderUrl']}]: fail('CHALLENGE_ROUTE_UNVERIFIED')
    # 其他服务的标签不可修改；仍引用旧签发器时必须先走其所属迁移流程。
    for other in docker('/services'):
        if other['ID'] != service['ID']:
            labels = other['Spec'].get('Labels', {})
            if any(k.lower().endswith('.tls.certresolver') for k in labels): fail('BUSINESS_RESOLVER_REFERENCE')
    digest = hashlib.sha256(json.dumps({'service': service, 'files': files, 'acme': hashlib.sha256((ROOT/'acme/acme.json').read_bytes()).hexdigest()}, sort_keys=True).encode()).hexdigest()
    return {'revision': digest, 'certificates': certificates, 'serviceId': service['ID'], 'serviceVersion': service['Version']['Index']}, service

def rpc(config, method):
    body = {'jsonrpc': '2.0', 'id': 'handover', 'method': method, 'params': {'id': config['id'], 'certificateIds': config['certificateIds']}}
    raw = command(['curl', '-q', '--fail', '--silent', '--noproxy', '*', '--max-time', '5', '--unix-socket', config['socket'], '-H', 'Content-Type: application/json', '--data-binary', '@-', 'http://localhost/rpc'], json.dumps(body).encode())
    if json.loads(raw).get('error'): fail('DEACTIVATE_FAILED')

def restore(directory, config, state):
    global operation_deadline
    budget_left = state.get('budgetDeadline', time.time()+28)-time.time()
    if budget_left <= 0:
        state['budgetExceeded'] = True
        private(directory/'state.json', state)
        # 预算用尽后继续安全恢复，但必须保留超时事实，不能重新宣称预算内成功。
        budget_left = 28
    operation_deadline = time.monotonic() + min(28, budget_left)
    restore_deadline = operation_deadline
    # 必须先确认新签发已停止，才允许旧 resolver 恢复，防止双负责人。
    while True:
        try:
            rpc(config, 'certificate.handover_abort'); break
        except Exception:
            if restore_deadline-time.monotonic() < 18: raise
            time.sleep(min(0.5, remaining(0.5)))
    state['phase'] = 'restoring'; private(directory/'state.json', state)
    original = json.loads((directory/'service.json').read_bytes())
    live = docker('/services/' + original['ID'])
    allowed = copy.deepcopy(original['Spec'])
    allowed['TaskTemplate']['ContainerSpec']['Args'] = [a for a in allowed['TaskTemplate']['ContainerSpec'].get('Args', []) if not a.lower().startswith('--certificatesresolvers.')]
    if live['Spec'] != original['Spec'] and live['Spec'] != allowed: fail('SERVICE_REVISION_CONFLICT')
    managed_names = {'certificate-'+hashlib.sha256(host.encode()).hexdigest()[:24]+'.yml' for host in config.get('domains', [])}
    def restore_refs(original, current):
        if isinstance(original, dict) and isinstance(current, dict):
            for key, value in original.items():
                if key.lower() == 'certresolver': current.setdefault(key, value)
                elif key in current: restore_refs(value, current[key])
        elif isinstance(original, list) and isinstance(current, list):
            for before, after in zip(original, current): restore_refs(before, after)
    for backup in (directory/'dynamic').iterdir():
        target = ROOT/'dynamic'/backup.name
        if backup.name in managed_names: shutil.copy2(backup, target); continue
        if not target.exists(): continue
        previous = json.loads(backup.read_bytes()); current = json.loads(target.read_bytes()); restored = copy.deepcopy(current)
        restore_refs(previous, restored)
        if restored != current: private(target, restored)
    managed_names = {'certificate-'+hashlib.sha256(host.encode()).hexdigest()[:24]+'.yml' for host in config.get('domains', [])}
    for file in (ROOT/'dynamic').iterdir():
        if not (directory/'dynamic'/file.name).exists() and file.name in managed_names: file.unlink()
    if live['Spec'] != original['Spec']: docker('/services/'+live['ID']+'/update?version='+str(live['Version']['Index']), original['Spec'])
    acme = json.loads((directory/'acme.json').read_bytes())
    pins = {}
    for resolver in acme.values():
        for item in resolver.get('Certificates', []):
            pem = base64.b64decode(item['certificate']).decode()
            leaf = re.search(r'-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----', pem, re.S).group(0)
            pin = hashlib.sha256(ssl.PEM_cert_to_DER_cert(leaf)).hexdigest()
            for host in [item['domain']['main']] + item['domain'].get('sans', []): pins[host] = pin
    ports = original['Spec'].get('EndpointSpec', {}).get('Ports', [])
    port = next((p['PublishedPort'] for p in ports if p['TargetPort']==443), None)
    if not port: fail('RECOVERY_REQUIRED')
    while time.monotonic() < restore_deadline:
        try:
            for host, expected in pins.items():
                with socket.create_connection(('127.0.0.1', port), timeout=remaining(2)) as connection:
                    connection.settimeout(remaining(2))
                    with ssl._create_unverified_context().wrap_socket(connection, server_hostname=host) as secure:
                        if hashlib.sha256(secure.getpeercert(binary_form=True)).hexdigest() != expected: fail('RECOVERY_REQUIRED')
            state['phase'] = 'rolled_back'; private(directory/'state.json', state); return
        except Exception:
            if time.monotonic() >= restore_deadline: break
            time.sleep(min(0.5, remaining(0.5)))
    fail('RECOVERY_REQUIRED')

def run(config, action):
    if action == 'inspect': return inspect(config)[0]
    if action == 'verify_stopped':
        service = docker('/services/' + config['service'])
        if any(a.lower().startswith('--certificatesresolvers.') for a in service['Spec']['TaskTemplate']['ContainerSpec'].get('Args', [])): fail('OLD_OWNER_RUNNING')
        found = False
        for container in docker('/containers/json'):
            if container.get('Labels', {}).get('com.docker.swarm.service.id') != service['ID']: continue
            found = True
            details = docker('/containers/' + container['Id'] + '/json')
            if any(a.lower().startswith('--certificatesresolvers.') for a in details.get('Config', {}).get('Cmd', [])): fail('OLD_OWNER_RUNNING')
        if not found: fail('GATEWAY_NOT_RUNNING')
        return {'stopped': True}
    directory = pathlib.Path(config['directory'])
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    if directory.is_symlink() or any(p.is_symlink() for p in directory.parents): fail('BACKUP_PATH_INVALID')
    os.chmod(directory, 0o700)
    if any(p.is_symlink() for p in directory.iterdir()): fail('BACKUP_PATH_INVALID')
    with open(directory/'maintenance.lock', 'a') as lock:
        os.chmod(directory/'maintenance.lock', 0o600)
        lock_deadline = time.monotonic()+1
        while True:
            try: fcntl.flock(lock, fcntl.LOCK_EX|fcntl.LOCK_NB); break
            except BlockingIOError:
                if time.monotonic() >= lock_deadline: fail('RECOVERY_LOCK_BUSY')
                time.sleep(0.05)
        state = json.loads((directory/'state.json').read_bytes()) if (directory/'state.json').exists() else {'phase': 'new'}
        if action == 'status': return state
        if action == 'prepare':
            if state['phase'] != 'new': return state
            report, service = inspect(config)
            if report['revision'] != config['remoteRevision']: fail('REVISION_CHANGED')
            private(directory/'service.json', service); private(directory/'config.json', config)
            shutil.copytree(ROOT/'dynamic', directory/'dynamic')
            shutil.copy2(ROOT/'acme/acme.json', directory/'acme.json'); os.chmod(directory/'acme.json', 0o600)
            state = {'phase': 'prepared'}; private(directory/'state.json', state); return state
        if action == 'cutover':
            if state['phase'] != 'prepared': fail('CHECKPOINT_CONFLICT')
            state = {'phase': 'switching', 'deadline': time.time()+85, 'budgetDeadline': time.time()+120}; private(directory/'state.json', state)
            try:
                command(['systemd-run', '--quiet', '--unit=iquops-cert-handover-'+config['id'], '--service-type=simple', sys.executable, str(directory/'runner.py'), 'watchdog', str(directory/'config.json')])
            except Exception: fail('WATCHDOG_START_FAILED')
            service = json.loads((directory/'service.json').read_bytes()); live = docker('/services/'+service['ID'])
            if live['Spec'] != service['Spec']: fail('SERVICE_REVISION_CONFLICT')
            def strip(value):
                if isinstance(value, dict): return {k: strip(v) for k, v in value.items() if k.lower() != 'certresolver'}
                if isinstance(value, list): return [strip(v) for v in value]
                return value
            for file in (ROOT/'dynamic').iterdir():
                original = json.loads(file.read_bytes()); updated = strip(original)
                if original != updated: private(file, updated)
            spec = copy.deepcopy(service['Spec']); c = spec['TaskTemplate']['ContainerSpec']
            c['Args'] = [a for a in c.get('Args', []) if not a.lower().startswith('--certificatesresolvers.')]
            try: docker('/services/'+service['ID']+'/update?version='+str(live['Version']['Index']), spec)
            except Exception: fail('GATEWAY_UPDATE_FAILED')
            return state
        if action == 'finish':
            if state['phase'] != 'switching' or time.time() >= state['deadline']: fail('DEADLINE_EXCEEDED')
            state['phase'] = 'completed'; private(directory/'state.json', state); return state
        if action in ('rollback', 'watchdog'):
            if state['phase'] in ('prepared', 'switching', 'restoring'):
                restore(directory, config, state)
            return state
        fail('ACTION_INVALID')

# 旧 systemd 不支持服务 Restart 属性；一次性守护自行有限重试，绝不重置维护预算。
def record_error(config, action, error):
    message = str(error)
    if not message.startswith('CERTIFICATE_HANDOVER_') or len(message)>100: message = 'CERTIFICATE_HANDOVER_REMOTE_FAILED'
    try:
        checkpoint = pathlib.Path(config['directory'])/'state.json'
        if checkpoint.exists():
            with open(checkpoint.parent/'maintenance.lock', 'a') as error_lock:
                fcntl.flock(error_lock, fcntl.LOCK_EX|fcntl.LOCK_NB)
                state = json.loads(checkpoint.read_bytes()); state['lastErrorCode'] = message; state['lastErrorAction'] = action
                private(checkpoint, state)
    except Exception: pass
    return message

def run_watchdog(config):
    state = json.loads((pathlib.Path(config['directory'])/'state.json').read_bytes())
    time.sleep(max(0, state.get('deadline', time.time())-time.time()))
    for attempt in range(6):
        try: return run(config, 'watchdog')
        except Exception as error:
            record_error(config, 'watchdog', error)
            if attempt == 5: raise
            time.sleep(2)

if __name__ == '__main__':
    try:
        action = sys.argv[1]
        config = json.loads(pathlib.Path(sys.argv[2]).read_bytes()) if len(sys.argv)>2 else json.load(sys.stdin)
        result = run_watchdog(config) if action == 'watchdog' else run(config, action)
        print(json.dumps(result))
    except Exception as error:
        message = record_error(config, action, error)
        print(json.dumps({'error': message})); sys.exit(1 if action == 'watchdog' else 0)
