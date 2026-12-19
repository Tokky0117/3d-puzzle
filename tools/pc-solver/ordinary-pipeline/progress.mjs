import {writeSync} from 'node:fs';
import {isMainThread,parentPort,Worker,workerData} from 'node:worker_threads';

function elapsed(start){
  const seconds=Math.max(0,Math.floor((Date.now()-start)/1000));
  return `${Math.floor(seconds/3600)}時間${Math.floor(seconds/60)%60}分${seconds%60}秒`;
}

function print(label,message){
  // The heartbeat must not depend on the main thread draining a stream.
  writeSync(2,`[${label}] ${message}\n`);
}

if(!isMainThread&&workerData?.heartbeatMs){
  let state;
  parentPort.on('message',message=>{state=message;});
  setInterval(()=>{
    if(state)print(state.label,`${state.detail}・処理中（経過 ${elapsed(state.start)}）`);
  },workerData.heartbeatMs);
}

export function runProgress(work,{heartbeatMs=30000}={}){
  const total=Date.now();
  const worker=new Worker(new URL(import.meta.url),{workerData:{heartbeatMs}});
  worker.on('error',error=>print('ログ','生存ログを停止 '+error.message));
  worker.unref();
  let current={label:'準備',detail:'設定を確認中',start:total};
  let failure=null;
  worker.postMessage(current);
  function context(detail){
    current={...current,detail};
    worker.postMessage(current);
  }
  const log={
    context,
    step(detail){
      context(detail);
      print(current.label,`${detail}（経過 ${elapsed(current.start)}）`);
    },
    phase(label,work,{start="開始",end="完了"}={}){
      const previous=current;
      current={label,detail:start==='開始'?'実行中':start,start:Date.now()};
      worker.postMessage(current);
      print(label,start);
      try{
        const result=work();
        print(label,`${end}（経過 ${elapsed(current.start)}）`);
        return result;
      }catch(error){
        failure??={label,detail:current.detail,error};
        throw error;
      }finally{
        current=previous;
        worker.postMessage(current);
      }
    }
  };
  try{
    work(log);
    print('完了','処理時間 '+elapsed(total));
  }catch(error){
    const context=failure??{...current,error};
    print('エラー',`${context.label}・${context.detail} — ${context.error.message??context.error}`);
    print('停止','処理時間 '+elapsed(total));
    process.exitCode=1;
  }finally{
    worker.terminate();
  }
}
