import test from 'node:test'
import assert from 'node:assert/strict'
import {modelSelection,saveConnection,clearConnection} from '../../src/lib/modelLocal.ts'
import {requestChatStream} from '../../src/lib/api.ts'

const frame=text=>'data: '+JSON.stringify({choices:[{delta:{content:text}}]})+'\r\n\r\n'
const end='data: [DONE]\n\n'
function chunks(...parts){
  const encoder=new TextEncoder()
  return new Response(new ReadableStream({
    start(controller){
      for(const part of parts)controller.enqueue(typeof part==='string'?encoder.encode(part):part)
      controller.close()
    }
  }),{headers:{'Content-Type':'text/event-stream; charset=utf-8'}})
}
function setup(t,response){
  const storage=new Map()
  for(const k of ['localStorage','window','fetch']){
    const descriptor=Object.getOwnPropertyDescriptor(globalThis,k)
    t.after(()=>{if(descriptor)Object.defineProperty(globalThis,k,descriptor);else delete globalThis[k]})
  }
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}})
  globalThis.window={isSecureContext:true,dispatchEvent(){}}
  const credential=crypto.randomUUID()
  saveConnection('deepseek','sample-model',credential)
  const abort=new AbortController()
  const updates=[]
  globalThis.fetch=async(url,init)=>{
    assert.equal(url,'https://api.deepseek.com/chat/completions')
    assert.equal(JSON.parse(init.body).stream,true)
    assert.ok(!init.body.includes(credential))
    return response(credential)
  }
  const request=onDelta=>requestChatStream([{role:'user',content:'请提示第一步。'}],{
    model:modelSelection().recipient,signal:abort.signal,requestId:'stream-test',
    onDelta:text=>{updates.push(text);onDelta?.(text)}
  })
  return {request,updates,abort}
}

test('兼容接口 SSE 跨 UTF-8 字节分片后逐次显示，不重复尾帧',async t=>{
  const bytes=new TextEncoder().encode(frame('先画图。'))
  const split=bytes.findIndex(b=>b>=128)+1
  const {request,updates}=setup(t,()=>chunks(bytes.slice(0,split),bytes.slice(split),frame('再标条件。'),end))
  const result=await request()
  assert.equal(result.status,'completed')
  assert.deepEqual(updates,['先画图。','先画图。再标条件。'])
  assert.equal(result.text,updates.at(-1))
})
test('SSE 中途停止保留已显示内容，迟到帧丢弃',async t=>{
  const {request,updates,abort}=setup(t,()=>chunks(frame('第一句。'),frame('第二句。'),end))
  const result=await request(()=>abort.abort())
  assert.equal(result.status,'aborted')
  assert.equal(result.text,'第一句。')
  assert.deepEqual(updates,['第一句。'])
})
test('SSE 没有完成帧时只返回中断前的文字',async t=>{
  const {request}=setup(t,()=>chunks(frame('已收到。'),'data: {"choices":['))
  const result=await request()
  assert.equal(result.status,'interrupted')
  assert.equal(result.text,'已收到。')
})
test('跨帧回显密钥时拦截，前缀也不会短暂显示',async t=>{
  const {request,updates}=setup(t,key=>chunks(frame('开头。'+key.slice(0,9)),frame(key.slice(9)),end))
  await assert.rejects(request(),err=>err.status===502)
  assert.deepEqual(updates,['开头。'])
})
test('清除配置时中止 SSE，不再显示后续内容',async t=>{
  const {request,updates}=setup(t,()=>chunks(frame('本句。'),frame('下一句。'),end))
  assert.equal((await request(clearConnection)).status,'aborted')
  assert.deepEqual(updates,['本句。'])
})
test('非流式 JSON 只通知一次并沿用本机选定模型',async t=>{
  const {request,updates}=setup(t,()=>Response.json({choices:[{message:{content:'完整答复。'}}]}))
  const result=await request()
  assert.equal(result.status,'completed')
  assert.equal(result.model,'sample-model')
  assert.deepEqual(updates,['完整答复。'])
})
