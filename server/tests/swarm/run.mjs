// 仅创建本次命名空间内的测试资源；已有 Swarm、网关和应用均不修改。
import { spawnSync, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
const root = fileURLToPath(new URL('../..', import.meta.url));
const prefix = `iquops-test-${Date.now().toString(36)}`;
const folder = mkdtempSync(path.join(tmpdir(), 'iquops-swarm-'));
const serviceNames = [];
const net = `${prefix}-net`, volume = `${prefix}-data`, image = `${prefix}:local`, runner = `${prefix}-run`;
const traefik = process.env.TRAEFIK_IMAGE || 'traefik:v3.3@sha256:2cd5cc75530c8d07ae0587c743d23eb30cae2436d07017a5ff78498b1a43d09f';
const digestPinned = image => /@sha256:[a-f0-9]{64}$/.test(image);
if (!digestPinned(traefik) || (process.env.BACKEND_IMAGE && !digestPinned(process.env.BACKEND_IMAGE))) {
  throw new Error('外部测试镜像必须固定 sha256 摘要');
}
function command(binary, args, options = {}) {
  const result = spawnSync(binary, args, { cwd: root, encoding: 'utf8', timeout: 180000, ...options });
  if (result.status !== 0) throw new Error(`${binary} ${args[0]}: ${result.stderr || result.error}`);
  return result.stdout.trim();
}
const docker = (...args) => command('docker', args);
const json = (...args) => JSON.parse(docker(...args));
const label = ['--label', `iquops.acceptance=${prefix}`];
async function taskAddress(service, networkID) {
  for (let i = 0; i < 90; i++) {
    const ids = docker('service', 'ps', '-q', '--filter', 'desired-state=running', service).split('\n').filter(Boolean);
    if (ids.length) {
      const tasks = json('inspect', '--type', 'task', ...ids);
      const active = tasks.find(t => t.Status.State === 'running');
      const address = active?.NetworksAttachments?.find(n => n.Network.ID === networkID)?.Addresses?.[0];
      if (address) return address.split('/')[0];
    }
    await delay(1000);
  }
  throw new Error(`等待测试服务就绪超时: ${service}`);
}
try {
  const info = json('info', '--format', '{{json .}}');
  if (!info.Swarm.ControlAvailable || info.Swarm.LocalNodeState !== 'active') throw new Error('需要已初始化的测试 Swarm manager');
  const arch = info.Architecture === 'aarch64' ? 'arm64' : info.Architecture === 'x86_64' ? 'amd64' : info.Architecture;
  if (!['arm64','amd64'].includes(arch)) throw new Error('测试只支持 Linux amd64/arm64');
  command('go', ['build', '-o', path.join(folder, 'harness'), './tests/swarm'], { env: { ...process.env, GOOS: 'linux', GOARCH: arch, CGO_ENABLED: '0' } });
  writeFileSync(path.join(folder, 'Dockerfile'), 'FROM scratch\nCOPY harness /harness\nENTRYPOINT ["/harness"]\n');
  docker('build', '-q', '-t', image, folder);
  const networkID = docker('network', 'create', '--driver', 'overlay', '--attachable', ...label, net);
  docker('volume', 'create', ...label, volume);
  const localNode = info.Swarm.NodeID;
  const oldNode = process.env.OLD_NODE_ID || localNode, newNode = process.env.NEW_NODE_ID || localNode;
  // 多节点测试由调用者把同一测试镜像提前传到指定节点；此脚本不配置节点 SSH。
  if (oldNode !== localNode || newNode !== localNode) {
    if (!process.env.BACKEND_IMAGE) throw new Error('多节点测试需要各节点可拉取的 BACKEND_IMAGE');
  }
  for (const [name, node] of [['old', oldNode], ['new', newNode]]) {
    const service = `${prefix}-${name}`; serviceNames.push(service);
    docker('service', 'create', '--detach', '--name', service, ...label, '--label', 'iquops.owner=iquops', '--label', 'iquops.application-id=app-scaling', '--label', 'iquops.service-slot=web', '--network', net, '--constraint', `node.id==${node}`, '--env', `BACKEND=${name}`, '--env', 'SWARM_SLOT={{.Task.Slot}}', process.env.BACKEND_IMAGE || image);
  }
  const gateway = `${prefix}-traefik`; serviceNames.push(gateway);
  docker('service', 'create', '--detach', '--name', gateway, ...label, '--network', net, '--constraint', `node.id==${localNode}`, '--mount', `type=volume,source=${volume},target=/data`, traefik,
    '--entrypoints.web.address=:80', '--entrypoints.websecure.address=:443', '--providers.file.directory=/data', '--providers.file.watch=true', '--providers.providersThrottleDuration=200ms', '--log.level=ERROR');
  const oldIP = await taskAddress(`${prefix}-old`, networkID), newIP = await taskAddress(`${prefix}-new`, networkID);
  const oldID = docker('service', 'inspect', '--format', '{{.ID}}', `${prefix}-old`), newID = docker('service', 'inspect', '--format', '{{.ID}}', `${prefix}-new`);
  await taskAddress(gateway, networkID);
  await new Promise((resolve, reject) => {
    const child = spawn('docker', ['run', '--rm', '--name', runner, ...label, '--network', net, '--mount', `type=volume,source=${volume},target=/data`, '--mount', 'type=bind,source=/var/run/docker.sock,target=/var/run/docker.sock',
      '--env', `ACCEPTANCE_NAMESPACE=${prefix}`, '--env', `NETWORK_ID=${networkID}`, '--env', `OLD_SERVICE_ID=${oldID}`, '--env', `NEW_SERVICE_ID=${newID}`,
      '--env', `OLD_IP=${oldIP}`, '--env', `NEW_IP=${newIP}`, '--env', `OLD_SERVICE=${prefix}-old`, '--env', `GATEWAY_SERVICE=${gateway}`, image], { stdio: 'inherit' });
    child.once('error', reject); child.once('exit', code => code === 0 ? resolve() : reject(new Error(`验收失败: ${code}`)));
  });
} finally {
  spawnSync('docker', ['rm', '-f', runner], { stdio: 'ignore' });
  if (serviceNames.length) spawnSync('docker', ['service', 'rm', ...serviceNames], { stdio: 'ignore' });
  for (let i = 0; i < 30; i++) {
    const result = spawnSync('docker', ['network', 'rm', net], { stdio: 'ignore' });
    if (result.status === 0) break;
    await delay(1000);
  }
  spawnSync('docker', ['volume', 'rm', volume], { stdio: 'ignore' });
  spawnSync('docker', ['image', 'rm', '--force', image], { stdio: 'ignore' });
  rmSync(folder, { recursive: true, force: true });
}
