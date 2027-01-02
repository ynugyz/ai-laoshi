import {useEffect,useId,useRef,useState} from 'react'
import type {TryEvent} from '../lib/learn'
import type {Mistake} from '../lib/ptpack'
import {attachReflection,followUpRequest,guidedFollowUp,isSafeReflection,reflectionLimit} from '../lib/reflect'
import {requestChatStream} from '../lib/api'
import {useXunye} from '../state/XunyeContext'
import {MathText} from './MathText'

type Props={
  event:TryEvent
  mistake:Mistake
  next?:()=>void
  disabled:boolean
  canRetry?:boolean
}

export function Reflection({event,mistake,next,disabled,canRetry}:Props){
  const {mutateWs,server}=useXunye()
  const [draft,setDraft]=useState('')
  const [busy,wait]=useState(false)
  const [prompt,follow]=useState('')
  const [error,notice]=useState('')
  const field=useId()
  const panel=useRef<HTMLElement>(null)
  const task=useRef<AbortController>()
  useEffect(()=>()=>task.current?.abort(),[])
  useEffect(()=>{
    const frame=requestAnimationFrame(()=>{
      panel.current?.scrollIntoView({block:'nearest',behavior:'instant'})
    })
    return ()=>cancelAnimationFrame(frame)
  },[event.reflection,prompt])

  function submit(){
    if(disabled||event.reflection)return
    if(!isSafeReflection(draft)){
      notice('请只写解题思路，去掉密钥和个人信息。')
      return
    }
    mutateWs(ws=>({...ws,learn:attachReflection(ws.learn,ws.study?.pack?.ptpack,event.id,draft)}))
    setDraft('')
    notice('')
  }

  async function askAgain(){
    if(!event.reflection||!server.connected||busy||!isSafeReflection(event.reflection))return
    const controller=new AbortController()
    task.current=controller
    wait(true);notice('')
    try{
      const result=await requestChatStream(followUpRequest(mistake,event.reflection),{
        model:server.model,requestId:event.id,signal:controller.signal
      })
      if(!controller.signal.aborted&&result.status==='completed')follow(guidedFollowUp(mistake,result.text))
    }catch{
      if(!controller.signal.aborted)notice('暂时没能追问。可以直接换题验证。')
    }finally{
      if(!controller.signal.aborted)wait(false)
    }
  }

  return <section className="reflection" data-coach-reflect ref={panel} aria-live="polite">
    {event.reflection?<div data-reflected>
      <p className="t-meta" data-reflect-saved>已记下你的想法（保存在本机）：{event.reflection}</p>
      <h3>什么时候算真懂</h3>
      <p data-mastery-standard><MathText text={mistake.mastered_when}/></p>
      {canRetry&&<p className="t-meta">可以改完上面的答案再点“对答案”，或先换一道再试。</p>}
      {next&&<button type="button" className={canRetry?'btn':'btn btn-primary'} data-verify-variant disabled={disabled} onClick={next}>换一道再试</button>}
      {server.connected&&mistake.wrong_idea&&<div className="drill-help">
        {prompt?<p data-followup><MathText text={prompt}/></p>:busy?
          <button className="btn-link" onClick={()=>{task.current?.abort();wait(false)}}>停止追问</button>:
          <><button className="btn-link" type="button" data-reflect-ai disabled={disabled} onClick={askAgain}>让 AI 再追问一句</button>
            <span className="t-meta">点击后会把你写的想法和这道题发给 {server.model}（按你的 Key 计费）。</span></>}
      </div>}
    </div>:<form onSubmit={e=>{e.preventDefault();submit()}}>
      <h3><label htmlFor={field}>你刚才是怎么想的？</label></h3>
      <p data-reflect-ask><MathText text={mistake.ask}/></p>
      <div className="drill-form">
        <input id={field} className="input" data-reflect-input value={draft} autoComplete="off"
          disabled={disabled} maxLength={reflectionLimit} placeholder="用自己的话写下这一步" onChange={e=>{setDraft(e.target.value);notice('')}}/>
        <button className="btn" data-reflect-submit type="submit" disabled={!draft.trim()||disabled}>提交想法</button>
      </div>
      <div className="t-meta">随便写，不计分，只存在当前浏览器里（导出错题统计时会一并带出）。</div>
    </form>}
    {error&&<p role="alert">{error}</p>}
  </section>
}
