package application

import (
	"os/exec"
	"strconv"
	"testing"
)

func TestCertificateHandoverRemoteRestoresExactSpecBeforeTerminalCheckpoint(t *testing.T) {
	program := `import json, tempfile, pathlib, copy
namespace={'__name__':'handover_test'}
exec(SOURCE,namespace)
root=pathlib.Path(tempfile.mkdtemp()).resolve()
namespace['ROOT']=root/'gateway'
(root/'gateway/dynamic').mkdir(parents=True)
(root/'gateway/acme').mkdir()
original={'ID':'service-one','Version':{'Index':1},'Spec':{'Name':'gateway','Labels':{'iquops.owner':'iquops','iquops.component':'traefik_gateway'},'Mode':{'Replicated':{'Replicas':1}},'TaskTemplate':{'ContainerSpec':{'Image':'traefik@sha256:example','Args':['--entrypoints.web.address=:80','--providers.file.directory='+str(root/'gateway/dynamic'),'--certificatesresolvers.old.acme.storage='+str(root/'gateway/acme/acme.json'),'--certificatesresolvers.old.acme.httpchallenge.entrypoint=web'],'Mounts':[{'Type':'bind','Source':str(root/'gateway'/part),'Target':str(root/'gateway'/part)} for part in ('dynamic','acme')]}},'EndpointSpec':{'Ports':[{'PublishedPort':443,'TargetPort':443}]}}}
remote={'service':copy.deepcopy(original)}
events=[]
def docker(path,body=None):
 if path=='/services':return [remote['service']]
 if body is not None:
  events.append('update');remote['service']['Spec']=copy.deepcopy(body);remote['service']['Version']['Index']+=1;return {}
 return copy.deepcopy(remote['service'])
namespace['docker']=docker
def command(args,body=None):
 if args==['systemd-run','--help']:return b'--service-type=TYPE'
 assert '--service-type=simple' in args and not any(a.startswith('--property') for a in args)
 events.append('watchdog');return b''
namespace['command']=command
namespace['rpc']=lambda config,method: events.append(method)
namespace['shutil'].which=lambda binary:'/usr/bin/'+binary
rule='PathPrefix('+chr(96)+'/.well-known/acme-challenge/'+chr(96)+')'
challenge={'http':{'routers':{'iquops-acme':{'rule':rule,'entryPoints':['web'],'service':'iquops-acme'}},'services':{'iquops-acme':{'loadBalancer':{'servers':[{'url':'http://cert:9180'}]}}}}}
(root/'gateway/dynamic/iquops-tinyslb.yml').write_text(json.dumps(challenge))
route={'http':{'routers':{'app':{'tls':{'certResolver':'old'},'service':'app'}}}}
(root/'gateway/dynamic/app.yml').write_text(json.dumps(route))
(root/'gateway/acme/acme.json').write_text(json.dumps({'old':{'Account':{'Email':'','PrivateKey':'fixture-key','Registration':{'uri':'https://acme-v02.api.letsencrypt.org/acme/acct/123','body':{'status':'valid'}}},'Certificates':[]}}))
config={'id':'task-one','service':'gateway','directory':str(root/'maintenance'),'socket':'/example.sock','certificateIds':['cert-one'],'domains':['app.example.test'],'responderUrl':'http://cert:9180'}
config['remoteRevision']=namespace['run'](config,'inspect')['revision']
namespace['run'](config,'prepare')
(root/'gateway/dynamic/certificate-7feabecfba444cb380f19575.yml').write_text('{}')
namespace['run'](config,'cutover')
expected=copy.deepcopy(original['Spec']);expected['TaskTemplate']['ContainerSpec']['Args']=['--entrypoints.web.address=:80','--providers.file.directory='+str(root/'gateway/dynamic')]
assert remote['service']['Spec']==expected
assert events==['watchdog','update']
assert 'certResolver' not in (root/'gateway/dynamic/app.yml').read_text()
changed=json.loads((root/'gateway/dynamic/iquops-tinyslb.yml').read_text());changed['http']['services']['autonomous-health']={'healthy':False};(root/'gateway/dynamic/iquops-tinyslb.yml').write_text(json.dumps(changed))
namespace['run'](config,'watchdog')
assert json.loads((root/'gateway/dynamic/iquops-tinyslb.yml').read_text())==changed
assert events[-2:]==['certificate.handover_abort','update']
assert remote['service']['Spec']==original['Spec']
assert json.loads((root/'gateway/dynamic/app.yml').read_text())==route
assert not (root/'gateway/dynamic/certificate-7feabecfba444cb380f19575.yml').exists()
assert namespace['run'](config,'status')['phase']=='rolled_back'
count=len(events);namespace['run'](config,'rollback');assert len(events)==count
state=namespace['run'](config,'status');state['phase']='switching';state['budgetDeadline']=namespace['time'].time()-1
namespace['private'](root/'maintenance/state.json',state)
namespace['run'](config,'rollback')
assert namespace['run'](config,'status')['budgetExceeded'] is True
state=namespace['run'](config,'status');state['deadline']=0;namespace['private'](root/'maintenance/state.json',state)
namespace['time'].sleep=lambda duration: None
attempts=[]
def intermittent(config,action):
 attempts.append(action)
 if len(attempts)<3: raise RuntimeError('CERTIFICATE_HANDOVER_DEACTIVATE_FAILED')
 return {'phase':'rolled_back'}
namespace['run']=intermittent
assert namespace['run_watchdog'](config)['phase']=='rolled_back' and len(attempts)==3
assert json.loads((root/'maintenance/state.json').read_text())['lastErrorCode']=='CERTIFICATE_HANDOVER_DEACTIVATE_FAILED'
def persistent(config,action):
 attempts.append(action);raise RuntimeError('CERTIFICATE_HANDOVER_RECOVERY_REQUIRED')
namespace['run']=persistent;attempts.clear()
try: namespace['run_watchdog'](config);raise AssertionError('无限重试未终止')
except RuntimeError: pass
assert len(attempts)==6
`
	cmd := exec.Command("python3", "-c", "SOURCE="+strconv.Quote(certificateHandoverRemote)+"\n"+program)
	if output, err := cmd.CombinedOutput(); err != nil {
		t.Fatal(err, string(output))
	}
}
