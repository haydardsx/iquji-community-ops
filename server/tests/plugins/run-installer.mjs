// 完整安装验收只连接临时独立 Docker daemon；不挂载宿主目录或 socket。
import { spawnSync, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const root = fileURLToPath(new URL('../..', import.meta.url));
const prefix = `iquops-plugin-installer-${Date.now().toString(36)}`;
const image = `${prefix}:daemon`, good = `${prefix}:good`, bad = `${prefix}:bad`;
const folder = mkdtempSync(path.join(tmpdir(), 'iquops-plugin-installer-'));
const dind = 'docker:27.5.1-dind@sha256:aa3df78ecf320f5fafdce71c659f1629e96e9de0968305fe1de670e0ca9176ce';
function command(binary, args, options = {}) {
 const result = spawnSync(binary,args,{cwd:root,encoding:'utf8',timeout:180000,...options});
 if(result.status !== 0)throw new Error(`${binary} ${args[0]}: ${result.stderr || result.error}`);
 return result.stdout.trim();
}
const docker = (...args) => command('docker',args);
try {
 const info = JSON.parse(docker('info','--format','{{json .}}'));
 const arch = ({aarch64:'arm64',x86_64:'amd64'})[info.Architecture] || info.Architecture;
 if(!['arm64','amd64'].includes(arch))throw new Error('只支持 Linux amd64/arm64');
 for(const [binary, source] of [['harness','./tests/plugins'],['echo','./cmd/plugin-example'],['host','./cmd/plugin-host']]) {
  command('go',['build','-o',path.join(folder,binary),source],{env:{...process.env,GOOS:'linux',GOARCH:arch,CGO_ENABLED:'0'}});
 }
 writeFileSync(path.join(folder,'Dockerfile'),'FROM scratch\nCOPY echo /plugin\nENTRYPOINT ["/plugin"]\n');
 docker('build','-q','-t',good,folder);
 writeFileSync(path.join(folder,'Dockerfile'),'FROM scratch\nCOPY harness /plugin\nENTRYPOINT ["/plugin","bad-plugin"]\n');
 docker('build','-q','-t',bad,folder);
 mkdirSync(path.join(folder,'fixtures'));
 docker('save','-o',path.join(folder,'fixtures','1.0.0.tar'),good);
 docker('save','-o',path.join(folder,'fixtures','1.1.0.tar'),bad);
 writeFileSync(path.join(folder,'Dockerfile'),`FROM ${dind}\nCOPY harness /fixture/harness\nCOPY host /fixture/runtime/iquops-plugin-host-linux-${arch}\nCOPY fixtures /fixtures\nRUN ln -s /fixture/harness /usr/local/bin/curl\n`);
 docker('build','-q','-t',image,folder);
 docker('run','-d','--privileged','--name',prefix,'--label',`iquops.acceptance=${prefix}`,'--env','DOCKER_TLS_CERTDIR=',image,'dockerd','--host=unix:///var/run/docker.sock');
 let ready=false;
 for(let i=0;i<60;i++) {
  const result=spawnSync('docker',['exec',prefix,'docker','info'],{stdio:'ignore',timeout:5000});
  if(result.status===0){ready=true;break;}await delay(1000);
 }
 if(!ready)throw new Error('测试 Docker daemon 未就绪');
 docker('exec',prefix,'docker','swarm','init');
 await new Promise((resolve,reject)=>{
  const child=spawn('docker',['exec',prefix,'/fixture/harness','installer'],{stdio:'inherit'});
  child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(new Error(`Worker SSH 验收失败: ${code}`)));
 });
} finally {
 spawnSync('docker',['rm','--force','--volumes',prefix],{stdio:'ignore'});
 spawnSync('docker',['image','rm','--force',image,good,bad],{stdio:'ignore'});
 rmSync(folder,{recursive:true,force:true});
}
