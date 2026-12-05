// 仅创建本次命名空间内的容器、网络和卷，不连接公网 CA 或现有入口。
import { spawnSync, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../..', import.meta.url));
const name = `iquops-cert-${Date.now().toString(36)}`;
const folder = mkdtempSync(path.join(tmpdir(), 'iquops-certificates-'));
const image = `${name}:local`, network = `${name}-net`, volume = `${name}-data`;
const containers = [], label = ['--label', `iquops.acceptance=${name}`];
const traefik = process.env.TRAEFIK_IMAGE || 'traefik:v3.3@sha256:2cd5cc75530c8d07ae0587c743d23eb30cae2436d07017a5ff78498b1a43d09f';
if (!/@sha256:[a-f0-9]{64}$/.test(traefik)) throw new Error('Traefik 镜像必须固定 sha256 摘要');
function command(binary, args, options = {}) {
  const r = spawnSync(binary, args, { cwd: root, encoding: 'utf8', timeout: 180000, ...options });
  if (r.status !== 0) throw new Error(`${binary} ${args[0]}: ${r.stderr || r.error}`);
  return r.stdout.trim();
}
const docker = (...args) => command('docker', args);
try {
  const architecture = docker('info', '--format', '{{.Architecture}}');
  const arch = architecture === 'aarch64' ? 'arm64' : architecture === 'x86_64' ? 'amd64' : architecture;
  if (!['amd64', 'arm64'].includes(arch)) throw new Error('测试只支持 Linux amd64/arm64');
  for (const [binary, target] of [['harness', './tests/certificates'], ['tinyslb', './cmd/tinyslb'], ['cert-plugin', './cmd/cert-plugin']]) {
    command('go', ['build', '-trimpath', '-o', path.join(folder, binary), target], { env: { ...process.env, GOOS: 'linux', GOARCH: arch, CGO_ENABLED: '0' } });
  }
  writeFileSync(path.join(folder, 'Dockerfile'), 'FROM scratch\nCOPY harness tinyslb cert-plugin /\nENTRYPOINT ["/harness"]\n');
  docker('build', '-q', '-t', image, folder);
  docker('network', 'create', ...label, network);
  docker('volume', 'create', ...label, volume);
  docker('run', '--rm', ...label, '--network', network, '-v', `${volume}:/data`, '--env', 'PREPARE_ONLY=1', image);
  for (const id of ['one', 'two']) {
    const container = `${name}-${id}`; containers.push(container);
    docker('run', '-d', '--name', container, ...label, '--network', network, '--network-alias', `gateway-${id}`, '--read-only', '-v', `${volume}:/data:ro`, traefik,
      '--entrypoints.web.address=:80', '--entrypoints.websecure.address=:443', `--providers.file.directory=/data/${id}/dynamic`, '--providers.file.watch=true', '--providers.providersThrottleDuration=200ms', '--log.level=ERROR');
  }
  const runner = `${name}-runner`; containers.push(runner);
  await new Promise((resolve, reject) => {
    const child = spawn('docker', ['run', '--rm', '--name', runner, ...label, '--network', network, '--network-alias', 'certificate-runner', '-v', `${volume}:/data`, image], { stdio: 'inherit' });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(new Error(`证书验收失败: ${code}`)));
  });
} finally {
  for (const container of containers.reverse()) spawnSync('docker', ['rm', '-f', container], { stdio: 'ignore' });
  spawnSync('docker', ['network', 'rm', network], { stdio: 'ignore' });
  spawnSync('docker', ['volume', 'rm', volume], { stdio: 'ignore' });
  spawnSync('docker', ['image', 'rm', image], { stdio: 'ignore' });
  rmSync(folder, { recursive: true, force: true });
}
