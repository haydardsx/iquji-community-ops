// 仅创建本次前缀的测试服务和命名卷；不挂载私有目录或已有业务数据。
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const root = fileURLToPath(new URL('../..', import.meta.url));
const prefix = `iquops-plugin-test-${Date.now().toString(36)}`;
const image = `${prefix}:local`, badImage = `${prefix}:bad`, service = `${prefix}-echo`, host = `${prefix}-host`;
const folder = mkdtempSync(path.join(tmpdir(), 'iquops-plugin-test-'));
const volumes = ['plugin-rpc', 'plugin-data', 'host-rpc', 'host-data', 'policy'];
const label = ['--label', `iquops.acceptance=${prefix}`];
function command(binary, args, options = {}) {
  const result = spawnSync(binary, args, {cwd: root, encoding: 'utf8', timeout: 180000, ...options});
  if (result.status !== 0) throw new Error(`${binary} ${args[0]}: ${result.stderr || result.error}`);
  return result.stdout.trim();
}
const docker = (...args) => command('docker', args);
const mount = (name, target = `/${name}`, readonly = false) => `type=volume,source=${prefix}-${name},target=${target}${readonly ? ',readonly' : ''}`;
const env = ['--env', `INSTANCE=${prefix}`, '--env', `SERVICE=${service}`];
const labels = [...label, '--label', 'iquops.owner=iquops', '--label', `iquops.plugin-instance=${prefix}`, '--label', 'iquops.plugin-id=example-echo'];
async function ready(name, previousTask = '') {
  for (let i = 0; i < 60; i++) {
    const ids = docker('service', 'ps', '-q', '--filter', 'desired-state=running', name).split('\n').filter(Boolean);
    if (ids.length) {
      const tasks = JSON.parse(docker('inspect', '--type', 'task', ...ids));
      const running = tasks.find(t => t.Status.State === 'running' && t.ID !== previousTask);
      if (running) return running.ID;
    }
    await delay(1000);
  }
  throw new Error(`测试插件未就绪: ${name}\n${docker('service', 'ps', '--no-trunc', name)}\n${docker('service', 'logs', '--tail', '10', name)}`);
}
function run(mode, extra = []) {
  return docker('run', '--rm', ...label, ...env, ...extra,
    ...volumes.flatMap(name => ['--mount', mount(name)]), image, mode);
}
try {
  const info = JSON.parse(docker('info', '--format', '{{json .}}'));
  if (!info.Swarm.ControlAvailable) throw new Error('需要已初始化的测试 Swarm manager');
  const arch = ({aarch64: 'arm64', x86_64: 'amd64'})[info.Architecture] || info.Architecture;
  if (!['arm64', 'amd64'].includes(arch)) throw new Error('只支持 Linux amd64/arm64');
  for (const [binary, source] of [['harness', './tests/plugins'], ['echo', './cmd/plugin-example'], ['host', './cmd/plugin-host']]) {
    command('go', ['build', '-o', path.join(folder, binary), source], {env: {...process.env, GOOS:'linux', GOARCH:arch, CGO_ENABLED:'0'}});
  }
  writeFileSync(path.join(folder, 'Dockerfile'), 'FROM scratch\nCOPY harness echo host /\nENTRYPOINT ["/harness"]\n');
  docker('build', '-q', '-t', image, folder);
  writeFileSync(path.join(folder, 'Dockerfile'), 'FROM scratch\nENTRYPOINT ["/missing-plugin"]\n');
  docker('build', '-q', '-t', badImage, folder);
  const imageInfo = JSON.parse(docker('image', 'inspect', image))[0];
  const digest = imageInfo.Descriptor?.digest || imageInfo.Id;
  for (const volume of volumes) docker('volume', 'create', ...label, `${prefix}-${volume}`);
  // 包导入使用实际本地构建摘要；本测试不宣称验证外部注册表分发。
  run('seed', ['--env', `PACKAGE_IMAGE=${prefix}/echo@${digest}`]);
  const pin = ['--constraint', `node.id==${info.Swarm.NodeID}`];
  docker('service', 'create', '--detach', '--no-resolve-image', '--name', host, ...labels, ...pin,
    '--read-only', '--cap-drop', 'ALL', '--cap-add', 'CHOWN', '--mount', mount('host-rpc', '/run/iquops-host'),
    '--mount', mount('host-data', '/data'), '--mount', mount('policy', '/policy', true),
    '--mount', 'type=bind,source=/var/run/docker.sock,target=/var/run/docker.sock,readonly', '--entrypoint', '/host', image);
  docker('service', 'create', '--detach', '--no-resolve-image', '--name', service, ...labels, ...pin,
    '--read-only', '--cap-drop', 'ALL', '--user', '65532:65532',
    '--mount', mount('plugin-rpc', '/run/iquops'), '--mount', mount('plugin-data', '/var/lib/iquops-plugin'),
    '--mount', mount('host-rpc', '/run/iquops-host', true), '--entrypoint', '/echo', image);
  await ready(host);
  let task = await ready(service);
  run('start'); run('host');
  docker('service', 'update', '--detach', '--force', service);
  task = await ready(service, task);
  run('verify');
  run('revoke'); run('denied');
  docker('service', 'update', '--detach', '--force', service);
  task = await ready(service, task);
  run('denied');
  run('start');
  docker('service', 'update', '--detach', '--no-resolve-image', '--image', badImage, '--entrypoint', '/missing-plugin', '--update-failure-action', 'pause', service);
  let paused = false;
  for (let i = 0; i < 45; i++) {
    const state = JSON.parse(docker('service', 'inspect', service))[0].UpdateStatus?.State;
    if (state === 'paused') { paused = true; break; }
    await delay(1000);
  }
  if (!paused) throw new Error('故障版本未进入预期暂停状态');
  docker('service', 'update', '--detach', '--no-resolve-image', '--image', image, '--entrypoint', '/echo', '--replicas', '1', service);
  await ready(service, task);
  run('verify'); run('stop');
  const spec = JSON.parse(docker('service', 'inspect', service))[0].Spec.TaskTemplate.ContainerSpec;
  if (spec.Mounts.some(item => item.Source === '/var/run/docker.sock' || item.Source.startsWith('/Users/'))) throw new Error('第三方容器出现宿主敏感挂载');
  process.stdout.write(JSON.stringify({packageImportConfirmed:true, workerImport:true, unixLifecycle:true, restartPersistsPermissions:true,
    hostSecretIsolation:true, hostConfiguration:true, scopedDockerQuery:true, revocation:true, failedImageRecovery:true, privateHostMounts:false})+'\n');
} finally {
  spawnSync('docker', ['service', 'rm', service, host], {stdio:'ignore'});
  for (let i = 0; i < 30; i++) {
    let remaining = 0;
    for (const name of volumes) {
      const result = spawnSync('docker', ['volume', 'rm', `${prefix}-${name}`], {stdio:'ignore'});
      if (result.status !== 0) remaining++;
    }
    if (!remaining) break;
    await delay(1000);
  }
  spawnSync('docker', ['image', 'rm', '--force', image, badImage], {stdio:'ignore'});
  rmSync(folder, {recursive:true, force:true});
}
