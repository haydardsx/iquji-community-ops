// 两个独立 Docker daemon 构成测试 Swarm；不加入宿主集群，测试 socket 只在内层使用。
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const root = fileURLToPath(new URL('../..', import.meta.url));
const prefix = `iquops-nodes-${Date.now().toString(36)}`;
const manager = `${prefix}-manager`, worker = `${prefix}-worker`, net = `${prefix}-net`;
const image = `${prefix}:local`, folder = mkdtempSync(path.join(tmpdir(), 'iquops-nodes-'));
const traefikTag = `${prefix}-traefik:local`;
const dind = 'docker:27.5.1-dind@sha256:aa3df78ecf320f5fafdce71c659f1629e96e9de0968305fe1de670e0ca9176ce';
const traefik = 'traefik:v3.3@sha256:2cd5cc75530c8d07ae0587c743d23eb30cae2436d07017a5ff78498b1a43d09f';
function command(args, options = {}) {
  const r = spawnSync('docker', args, { encoding: 'utf8', timeout: 180000, ...options });
  if (r.status !== 0) throw new Error(`docker ${args[0]}: ${r.stderr || r.error}`);
  return r.stdout.trim();
}
const remote = (node, ...args) => command(['exec', node, 'docker', ...args]);
async function ready(node) {
  for (let i = 0; i < 60; i++) {
    const r = spawnSync('docker', ['exec', node, 'docker', 'info'], { stdio: 'ignore', timeout: 5000 });
    if (r.status === 0) return;
    await delay(1000);
  }
  throw new Error(`测试 Docker daemon 未就绪: ${node}`);
}
async function loadImage(node, source) {
  await new Promise((resolve, reject) => {
    const save = spawn('docker', ['save', source], { stdio: ['ignore', 'pipe', 'pipe'] });
    const load = spawn('docker', ['exec', '-i', node, 'docker', 'load'], { stdio: ['pipe', 'ignore', 'pipe'] });
    save.stdout.pipe(load.stdin);
    let errors = '', finished = 0;
    for (const child of [save, load]) {
      child.stderr.on('data', data => { errors += data; });
      child.once('error', reject);
      child.once('exit', code => {
        if (code !== 0) reject(new Error(`测试镜像传输失败: ${errors}`));
        else if (++finished === 2) resolve();
      });
    }
  });
}
async function taskAddress(service, networkID) {
  for (let i = 0; i < 90; i++) {
    const ids = remote(manager, 'service', 'ps', '-q', '--filter', 'desired-state=running', service).split('\n').filter(Boolean);
    if (ids.length) {
      const tasks = JSON.parse(remote(manager, 'inspect', '--type', 'task', ...ids));
      const task = tasks.find(item => item.Status.State === 'running');
      const address = task?.NetworksAttachments?.find(n => n.Network.ID === networkID)?.Addresses?.[0];
      if (address) return address.split('/')[0];
    }
    await delay(1000);
  }
  throw new Error(`等待测试服务超时: ${service}\n${remote(manager, 'service', 'ps', '--no-trunc', service)}`);
}
try {
  const info = JSON.parse(command(['info', '--format', '{{json .}}']));
  const arch = ({aarch64: 'arm64', x86_64: 'amd64'})[info.Architecture] || info.Architecture;
  if (!['arm64', 'amd64'].includes(arch)) throw new Error('只支持 Linux amd64/arm64');
  const build = spawnSync('go', ['build', '-o', path.join(folder, 'harness'), './tests/swarm'], {
    cwd: root, encoding: 'utf8', env: {...process.env, GOOS: 'linux', GOARCH: arch, CGO_ENABLED: '0'}, timeout: 180000,
  });
  if (build.status !== 0) throw new Error(build.stderr || String(build.error));
  writeFileSync(path.join(folder, 'Dockerfile'), 'FROM scratch\nCOPY harness /harness\nENTRYPOINT ["/harness"]\n');
  command(['build', '-q', '-t', image, folder]);
  command(['network', 'create', '--label', `iquops.acceptance=${prefix}`, net]);
  for (const node of [manager, worker]) {
    command(['run', '-d', '--privileged', '--name', node, '--network', net, '--label', `iquops.acceptance=${prefix}`,
      '--env', 'DOCKER_TLS_CERTDIR=', dind, 'dockerd', '--host=unix:///var/run/docker.sock']);
    await ready(node);
  }
  const address = command(['inspect', '--format', `{{(index .NetworkSettings.Networks "${net}").IPAddress}}`, manager]);
  remote(manager, 'swarm', 'init', '--advertise-addr', address);
  const token = remote(manager, 'swarm', 'join-token', '-q', 'worker');
  remote(worker, 'swarm', 'join', '--token', token, `${address}:2377`);
  const managerID = remote(manager, 'info', '--format', '{{.Swarm.NodeID}}');
  const workerID = remote(worker, 'info', '--format', '{{.Swarm.NodeID}}');
  await loadImage(manager, image);
  await loadImage(worker, image);
  // 两代 Docker 的 image ID 语义不同，先为锁定摘要建立专属标签再导入内层。
  command(['tag', traefik, traefikTag]);
  await loadImage(manager, traefikTag);
  const networkID = remote(manager, 'network', 'create', '--driver', 'overlay', '--attachable', 'acceptance-net');
  remote(manager, 'volume', 'create', 'acceptance-data');
  for (const [name, node] of [['old', workerID], ['new', managerID]]) {
    remote(manager, 'service', 'create', '--detach', '--no-resolve-image', '--name', name, '--network', 'acceptance-net',
      '--label', `iquops.acceptance=${prefix}`, '--label', 'iquops.owner=iquops', '--label', 'iquops.application-id=app-scaling', '--label', 'iquops.service-slot=web',
      '--constraint', `node.id==${node}`, '--env', `BACKEND=${name}`, '--env', 'SWARM_SLOT={{.Task.Slot}}', image);
  }
  remote(manager, 'service', 'create', '--detach', '--no-resolve-image', '--name', 'traefik', '--network', 'acceptance-net',
    '--constraint', `node.id==${managerID}`, '--mount', 'type=volume,source=acceptance-data,target=/data', traefikTag,
    '--entrypoints.web.address=:80', '--entrypoints.websecure.address=:443', '--providers.file.directory=/data',
    '--providers.file.watch=true', '--providers.providersThrottleDuration=200ms', '--log.level=ERROR');
  const oldIP = await taskAddress('old', networkID), newIP = await taskAddress('new', networkID);
  const oldID = remote(manager, 'service', 'inspect', '--format', '{{.ID}}', 'old'), newID = remote(manager, 'service', 'inspect', '--format', '{{.ID}}', 'new');
  await taskAddress('traefik', networkID);
  const result = remote(manager, 'run', '--rm', '--network', 'acceptance-net', '--mount', 'type=volume,source=acceptance-data,target=/data',
    '--mount', 'type=bind,source=/var/run/docker.sock,target=/var/run/docker.sock', '--env', `ACCEPTANCE_NAMESPACE=${prefix}`, '--env', `NETWORK_ID=${networkID}`,
    '--env', `OLD_SERVICE_ID=${oldID}`, '--env', `NEW_SERVICE_ID=${newID}`,
    '--env', `OLD_IP=${oldIP}`, '--env', `NEW_IP=${newIP}`, '--env', 'OLD_SERVICE=old', '--env', 'GATEWAY_SERVICE=traefik', image);
  process.stdout.write(`${JSON.stringify({...JSON.parse(result), nodes: 2, separateDockerDaemons: true})}\n`);
} finally {
  for (const node of [manager, worker]) spawnSync('docker', ['rm', '--force', '--volumes', node], {stdio: 'ignore'});
  spawnSync('docker', ['network', 'rm', net], {stdio: 'ignore'});
  spawnSync('docker', ['image', 'rm', '--force', image], {stdio: 'ignore'});
  spawnSync('docker', ['image', 'rm', traefikTag], {stdio: 'ignore'});
  rmSync(folder, {recursive: true, force: true});
}
