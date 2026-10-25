import json,sys
from experiment import BASE,run
from run_D import env,PYTHON,HERE
if __name__=='__main__':
 e=env(1);e.update(CPU_SOURCE=str(BASE/'after-D'),SERIAL_PROFILE='1')
 label=sys.argv[1] if len(sys.argv)>1 else 'E-native-profile'
 seed=sys.argv[2] if len(sys.argv)>2 else '5057215709995716245'
 print(json.dumps(run('E',label,[PYTHON,str(HERE/'production_benchmark.py'),'world','--candidate','--label',label,'--seed',seed,'--trace','none'],env=e,timeout=80)),flush=True)
