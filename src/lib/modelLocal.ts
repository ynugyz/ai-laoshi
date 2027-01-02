import {consumeChatStream,type ChatStreamOutcome} from './chatStream.ts'

// One local credential, bound to one fixed provider. Never export the token.
export const providers={
  deepseek:{supportsVision:false,host:'api.deepseek.com',path:'/chat/completions',model:'deepseek-v4-flash'},
  openai:{supportsVision:true,host:'api.openai.com',path:'/v1/chat/completions',model:'gpt-4.1-mini'}
} as const
export type ProviderId=keyof typeof providers
const storageKey='pagetrace:local-model:v1'
type Connection={provider:ProviderId;model:string;credential:string}
function valid(c:Connection){
  return c && Object.hasOwn(providers,c.provider) &&
    typeof c.model==='string' && /^[a-z0-9][a-z0-9_.-]{0,79}$/i.test(c.model) &&
    typeof c.credential==='string' && /^[\x21-\x7e]{4,512}$/.test(c.credential) &&
    !c.model.includes(c.credential)&&!/^sk-/i.test(c.model)
}
function current():Connection|undefined{
  try{
    const v=JSON.parse(localStorage.getItem(storageKey)??'null')
    if(valid(v))return v
  }catch{/* no persistence available */}
}
export function containsCredential(text:string){
  const key=current()?.credential
  return !!key&&text.includes(key)
}
export function modelSelection(){
  const v=current()
  if(v)return {provider:v.provider,model:v.model,supportsVision:providers[v.provider].supportsVision,recipient:providers[v.provider].host+' · '+v.model}
}
export const credentialEvent='pagetrace-model-changed'
const cancel=new Set<AbortController>()
function changed(){
  for(const controller of cancel)controller.abort()
  window.dispatchEvent(new Event(credentialEvent))
}
if(typeof window!=='undefined')window.addEventListener('storage',e=>{
  if(e.key===storageKey||e.key===null)changed()
})
export function saveConnection(provider:ProviderId,model:string,credential:string){
  const next={provider,model:model.trim(),credential:credential.trim()}
  if(!valid(next))throw Error('请检查服务商、模型名称和密钥')
  if(!window.isSecureContext)throw Error('请在 HTTPS 或本机回环地址使用模型')
  localStorage.setItem(storageKey,JSON.stringify(next))
  changed()
}
export function clearConnection(){
  localStorage.removeItem(storageKey)
  changed()
}
type ModelResult={status:number;answer?:string;model?:string;stream?:ChatStreamOutcome}

// A key echoed across multiple frames must never reach the UI, even in part.
// Hold only a suffix that could still turn into the current credential.
function safePrefix(text:string,key:string){
  for(let n=Math.min(text.length,key.length-1);n>0;n--){
    if(text.endsWith(key.slice(0,n)))return text.slice(0,-n)
  }
  return text
}

export type ModelPart={type:'text';text:string}|{type:'image_url';image_url:{url:string}}
export type ModelMessage={role:string;content:string|ModelPart[]}
function checkedMessages(messages:readonly ModelMessage[],vision:boolean){
  let count=0
  const safe=(text:string)=>{
    if(typeof text!=='string'||containsCredential(text))throw Error('发送内容含密钥或无效')
    return text
  }
  return messages.map(({role,content})=>({role:safe(role),content:typeof content==='string'?safe(content):
    content.map(part=>{
      if(part.type==='text')return {type:'text',text:safe(part.text)}
      if(part.type!=='image_url'||role!=='user'||!vision||++count>1)throw Error('仅视觉模型支持单张裁剪图')
      const url=safe(part.image_url.url)
      if(url.length>450000||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(url))
        throw Error('请使用压缩后的 JPEG')
      return {type:'image_url',image_url:{url}}
    })}))
}
export async function sendToModel(messages:readonly ModelMessage[],expected:string|undefined,
  controller:AbortController,onDelta?:(text:string)=>void):Promise<ModelResult>{
  const c=current()
  if(!c||!window.isSecureContext)throw Error('模型未配置')
  const dest=providers[c.provider]
  if(expected!==dest.host+' · '+c.model)throw Error('接收方已变化，请重新确认')
  const body=JSON.stringify({model:c.model,messages:checkedMessages(messages,dest.supportsVision),stream:true})
  if(body.includes(c.credential)||dest.host.includes(c.credential))throw Error('发送内容含密钥')
  cancel.add(controller)
  try {
    const response=await fetch('https://'+dest.host+dest.path,{
      method:'POST',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',signal:controller.signal,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+c.credential},body
    })
    if(!response.ok)return {status:response.status}
    if(/^text\/event-stream\b/i.test(response.headers?.get('content-type')??'')){
      if(!response.body)return {status:502}
      let blocked=false
      let visible=''
      const stream=await consumeChatStream(response.body.getReader(),{
        signal:controller.signal,
        onDelta:text=>{
          if(containsCredential(text)||text.includes(c.credential)){
            blocked=true
            controller.abort()
            return
          }
          const safe=safePrefix(text,c.credential)
          if(safe!==visible){visible=safe;onDelta?.(visible)}
        }
      })
      if(blocked||containsCredential(stream.text)||stream.text.includes(c.credential))return {status:502}
      // Do not trust model names or errors supplied by the endpoint as UI text.
      if(stream.status!=='completed'){
        return {status:200,stream:{status:stream.status,text:visible,model:c.model,
          code:stream.status==='aborted'?'aborted':'stream_interrupted'}}
      }
      if(!stream.text.trim())return {status:502}
      if(stream.text!==visible)onDelta?.(stream.text)
      return {status:200,answer:stream.text,model:c.model}
    }
    const choice=(await response.json())?.choices?.[0],answer=choice?.message?.content
    if(typeof answer!=='string'||!answer.trim()||answer.includes(c.credential)||containsCredential(answer))return {status:502}
    if(!controller.signal.aborted)onDelta?.(answer)
    return {status:200,answer,model:c.model}
  } finally {cancel.delete(controller)}
}
