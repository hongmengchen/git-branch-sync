import {Worker, isMainThread, parentPort, workerData} from 'node:worker_threads'

interface Manifest {id:string; version:string; permissions:string[]}
type Result = {manifest:Manifest} | {error:string}

if (!isMainThread) {
  try {
    const {bytes,entry,stage}=workerData
    const {unpack}=require('./catalog.cjs')
    parentPort!.postMessage({manifest:unpack(Buffer.from(bytes),entry,stage)})
  } catch(error) {
    parentPort!.postMessage({error:error instanceof Error ? error.message : '无法解压插件'})
  }
}

export async function unpackAsync(bytes:Buffer,entry:object,stage:string):Promise<Manifest> {
  // Transfer a dedicated buffer. Never detach Node's shared pool.
  const copy=Uint8Array.from(bytes).buffer
  return new Promise((resolve,reject)=>{
    const task=new Worker(__filename,{workerData:{bytes:copy,entry,stage},transferList:[copy]})
    let result:Result|undefined
    task.once('message', (message:Result)=>{result=message})
    task.once('error',reject)
    task.once('exit',code=>{
      if(code!==0 || !result) reject(new Error('插件解压进程异常退出'))
      else if('error' in result) reject(new Error(result.error))
      else resolve(result.manifest)
    })
  })
}
