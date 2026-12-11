"""Explicit local Docker regression. No current databases, integrations or remote Docker.
Run: python3 services/audio-transcriber/test_healthcheck_docker.py
Requires a cached python:3.12-slim image. Evidence stays in ignored .task-temp.
"""
from pathlib import Path
import subprocess,json,time,hashlib,uuid,tempfile
root=Path(__file__).resolve().parents[2]; scratch=root/'.task-temp';scratch.mkdir(exist_ok=True);p=Path(tempfile.mkdtemp(prefix='transcriber-health-exec-',dir=scratch));scope='transcriber-health-exec-'+uuid.uuid4().hex;docker=['docker','--host','unix:///var/run/docker.sock'];ids=[];images=[];records=[]
def cmd(a,**kw):return subprocess.check_output(docker+a,text=True,**kw).strip()
try:
 product=root/'services/audio-transcriber/Dockerfile'
 health_line=next(line for line in product.read_text().splitlines() if line.startswith('HEALTHCHECK '))
 health_args=json.loads(health_line.split(' CMD ',1)[1])
 assert health_args[:2]==['python','-c'] and '127.0.0.1:8080/ready' in health_args[2]
 product_sha=hashlib.sha256(product.read_bytes()).hexdigest()
 cmd(['image','inspect','python:3.12-slim'])  # Cached base required; never download a model/image.
 for mode in ['shell','exec']:
  context=p/mode;context.mkdir(exist_ok=True)
  health='CMD python -c "import time; time.sleep(15)"'if mode=='shell'else'CMD ["python", "-c", "import time; time.sleep(15)"]'
  (context/'Dockerfile').write_text(f'FROM python:3.12-slim\nLABEL trixus.scope="{scope}"\nHEALTHCHECK --interval=1s --timeout=1s --retries=1 '+health+'\nCMD ["python", "-c", "import time; time.sleep(90)"]\n')
  iid=context/'image-id';subprocess.run(docker+['build','--network','none','--pull=false','--iidfile',str(iid),str(context)],check=True,stdout=(context/'build.log').open('w'),stderr=subprocess.STDOUT,timeout=60);image=iid.read_text().strip();images.append(image)
  ident=cmd(['run','-d','--pull=never','--network','none','--read-only','--cpus','.1','--memory','64m','--pids-limit','32','--label','trixus.scope='+scope,image]);ids.append(ident)
  records.append({'mode':mode,'image':image,'id':ident})
 time.sleep(32)
 for rec in records:
  x=json.loads(cmd(['inspect',rec['id']]))[0];top=cmd(['top',rec['id'],'-eo','pid,ppid,stat,comm']);children=[]
  # Docker top enumerates cgroup live tasks and can omit zombies; inspect /proc by exact parent PID.
  parent=x['State']['Pid']
  for status in Path('/proc').glob('[0-9]*/status'):
   try:
    values=dict(line.split(':',1) for line in status.read_text().splitlines() if ':'in line)
    if int(values.get('PPid','-1'))==parent:children.append({'pid':int(status.parent.name),'state':values['State'].strip()})
   except (OSError,ValueError):pass
  rec.update({'top':top,'parentPid':parent,'children':children,'zombies':sum(v['state'].startswith('Z')for v in children),'healthFailures':x['State']['Health']['FailingStreak'],'timedOut':any(e['ExitCode']==-1 for e in x['State']['Health']['Log'])});assert rec['timedOut'];
 assert records[0]['zombies']>=2,records
 assert records[1]['zombies']==0,records
 result={'outcome':'PASSED','checks':['legacy shell health timeout leaves adopted zombies','exec-form timeout repeated leaves zero zombies'],'records':records,'productionAltered':False,'productDockerfileSha256':product_sha}
except Exception as e:
 result={'outcome':'FAILED','error':str(e),'records':records};raise
finally:
 for ident in ids:
  x=json.loads(cmd(['inspect',ident]))[0];assert x['Config']['Labels']['trixus.scope']==scope;cmd(['rm','-f',ident])
 for image in images:
  x=json.loads(cmd(['image','inspect',image]))[0];assert x['Config']['Labels']['trixus.scope']==scope;cmd(['image','rm',image])
 result['exactLabResourcesRemoved']=True;(p/'result.json').write_text(json.dumps(result,indent=2));print(json.dumps(result,indent=2))
