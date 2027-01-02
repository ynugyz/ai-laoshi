import {useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {useXunye} from '../state/XunyeContext'
import {advanceAssist,initialAssist,nudge,tagNames} from '../lib/homeroom'
import {readLines,fragments,comparison,locateStep,cropImage,literalPrompt,confirmAndSend,type Line} from '../lib/draftVerify'
import {modelSelection,containsCredential} from '../lib/modelLocal'
import {AID} from '../lib/learn'
import {practiceScope,markAid} from '../lib/practiceLog'
import {MathText} from './MathText'
import {fact,observation,usePilot} from './HomeroomInline'
import type {PTPack,Problem,StepCheckpoint} from '../lib/ptpack'

type Point={x:number;y:number}
export function DraftCamera({q,probe=false,locate}:{q:Problem;probe?:boolean;locate:(c:StepCheckpoint,line:number)=>void}){
  const {server,requestQaConsent,mutateWs,ws}=useXunye()
  const {remember}=usePilot()
  const canvas=useRef<HTMLCanvasElement>(null)
  const file=useRef<HTMLInputElement>(null)
  const drag=useRef<Point>()
  const request=useRef<AbortController>()
  const [open,setOpen]=useState(false)
  const [crop,box]=useState<{x:number;y:number;w:number;h:number}>()
  const [lines,show]=useState<Line[]>([])
  const [choices,pick]=useState<Record<string,string>>({})
  const [message,tell]=useState('')
  const [busy,lock]=useState(false)
  const ref=ws.study?.pack?.id+'#'+q.section
  const selected=modelSelection()
  useEffect(()=>()=>request.current?.abort(),[])
  if(!server.text?.images||!selected?.supportsVision||!q.checkpoints)return null
  function reset(){
    request.current?.abort()
    box(undefined);show([]);pick({});tell('');setOpen(false)
  }
  async function draw(image:File){
    reset()
    setOpen(true)
    lock(true)
    try{
      if(image.size>30*1024*1024)throw Error()
      const bitmap=await createImageBitmap(image,{imageOrientation:'from-image'})
      const c=canvas.current
      if(c){
        const scale=Math.min(1,2400/Math.max(bitmap.width,bitmap.height))
        c.width=Math.round(bitmap.width*scale);c.height=Math.round(bitmap.height*scale)
        c.getContext('2d')!.drawImage(bitmap,0,0,c.width,c.height)
        c.scrollIntoView({block:'nearest'})
      }
      bitmap.close()
    }catch{tell('请换一张清晰的 JPG 或 PNG。')}finally{lock(false)}
  }
  function point(e:React.PointerEvent<HTMLCanvasElement>){
    const r=e.currentTarget.getBoundingClientRect()
    return {x:Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),y:Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))}
  }
  function select(e:React.PointerEvent<HTMLCanvasElement>){
    if(!drag.current||busy||lines.length)return
    const a=drag.current,b=point(e)
    box({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)})
  }
  async function send(compare:boolean){
    if(!crop||busy||!selected?.recipient)return
    const ctrl=new AbortController()
    request.current=ctrl
    const scope=practiceScope(ws)
    const c=canvas.current!
    lock(true);tell('')
    try{
      const values=lines.map((l,i)=>fragments(l).map((f,j)=>choices[i+'-'+j]??f.text).join(''))
      const jpeg=compare?undefined:await cropImage(c,Math.round(crop.x*c.width),Math.round(crop.y*c.height),
        Math.round(crop.w*c.width),Math.round(crop.h*c.height))
      if(ctrl.signal.aborted)return
      const raw=await confirmAndSend(requestQaConsent,selected.recipient,compare?comparison(q,values):literalPrompt,ctrl.signal,jpeg)
      if(!raw||ctrl.signal.aborted)return
      if(!compare){show(readLines(raw));return}
      const hit=locateStep(raw,q,values)
      remember({observations:[observation(values.some((v,i)=>v!==lines[i].text)?'ocr-edited':'ocr-accepted',ref)]})
      if(!hit){tell('没有定位到确定断层，请自己选最早卡住的一步。');return}
      if(scope)mutateWs(prev=>markAid(prev,AID.ai,scope))
      locate(hit.step,hit.line)
      reset()
    }catch{tell('无法可靠核对。请检查模型是否支持读图，重新框选或直接点选卡住的步骤。')}
    finally{lock(false)}
  }
  return <>
    <button type="button" data-draft-camera={probe||undefined} data-homeroom-camera={!probe||undefined}
      className="btn-link hr-camera" aria-label="拍草稿，框选一道题" onClick={()=>file.current?.click()}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
        <path d="M3 6h5l2-3h4l2 3h5v14H3Z"/><circle cx="12" cy="13" r="4"/></svg>拍草稿
    </button>
    <input type="file" hidden accept="image/*" ref={file} data-ocr-file onChange={e=>{
      const f=e.target.files?.[0];if(f)void draw(f);e.target.value=''
    }}/>
    {open&&<section className="hr-crop">
      <p>只框当前一题的 3–5 行。勿拍整页或个人信息，原图只留在当前页面。</p>
      <div className="hr-photo">
        <canvas ref={canvas} data-ocr-canvas onPointerDown={e=>{
          if(busy||lines.length)return
          drag.current=point(e);e.currentTarget.setPointerCapture(e.pointerId)
        }} onPointerMove={select} onPointerUp={e=>{select(e);drag.current=undefined}} onPointerCancel={()=>{drag.current=undefined}}/>
        {crop&&<span style={{left:crop.x*100+'%',top:crop.y*100+'%',width:crop.w*100+'%',height:crop.h*100+'%'}}/>}
      </div>
      {lines.length>0&&<div data-ocr-lines>
        <strong>用 2 秒核字 · 点黄底换符号</strong>
        {lines.map((line,i)=><div key={i}>{line.no}. {fragments(line).map((f,j)=>{
          const k=i+'-'+j,list=[...new Set([f.text,...(f.mark?.choices??[])])]
          const value=choices[k]??f.text
          return f.mark?<button type="button" key={j} className="hr-token" disabled={busy}
            onClick={()=>pick({...choices,[k]:list[(list.indexOf(value)+1)%list.length]})}>{value}</button>:<span key={j}>{value}</span>
        })}</div>)}
      </div>}
      {message&&<p role="alert">{message}</p>}
      <div className="hr-row">
        {lines.length?<button type="button" className="btn btn-primary" disabled={busy} data-ocr-confirm onClick={()=>send(true)}>确认无误，抓断层</button>:
          <button type="button" className="btn btn-primary" disabled={!crop||busy||crop.w*crop.h>=.98}
            data-ocr-send onClick={()=>send(false)}>只抄框内算式</button>}
        <button type="button" className="btn-link" onClick={reset}>取消</button>
      </div>
    </section>}
  </>
}

function MicroVariant({q}:{q:Problem}){
  const {requestQaConsent,server}=useXunye()
  const [text,set]=useState('')
  const [busy,lock]=useState(false)
  const ctrl=useRef<AbortController>()
  useEffect(()=>()=>ctrl.current?.abort(),[])
  if(!server.connected||!modelSelection())return null
  async function get(){
    const model=modelSelection()?.recipient
    if(!model||busy)return
    const controller=new AbortController()
    ctrl.current=controller
    lock(true)
    try{
      const prompt='按题干只改数字，保持条件可解。参考原题验算规则重新验算。仅返回 JSON {"stem":"新题干","verify":"代回检查方法，不给最终答案"}。'+JSON.stringify({stem:q.stem,verify:q.verify})
      const raw=await confirmAndSend(requestQaConsent,model,prompt,controller.signal,undefined,'只发送原题题干与验算规则，生成一题同型练习。')
      if(!raw)return
      const result=JSON.parse(raw)
      if(!result||typeof result.stem!=='string'||typeof result.verify!=='string'||raw.length>1800||containsCredential(raw)||
        result.stem===q.stem||result.stem.replace(/[\d.]+/g,'#')!==q.stem.replace(/[\d.]+/g,'#'))throw Error()
      set(result.stem+'　验算提示：'+result.verify)
    }catch{set('没有生成可核对的同型题。请用课包里的变式。')}finally{lock(false)}
  }
  return <div><button type="button" className="btn-link" data-micro-variant disabled={busy} onClick={get}>再出 1 道只改数字的微变式</button>
    {text&&<p>AI 临时练习 · 未经课包核对，不计分。<MathText text={text}/></p>}</div>
}

export function StepBranchAssist({pt,q,host,variant}:{pt:PTPack;q:Problem;host:HTMLElement|null;variant:(c:StepCheckpoint)=>void}){
  const {mutateWs}=useXunye()
  const {remember}=usePilot()
  const [machine,move]=useState(initialAssist)
  const [line,showLine]=useState<number>()
  const [wrong,mark]=useState(false)
  const [evaluated,rate]=useState(false)
  const region=useRef<HTMLElement>(null)
  const ref=pt.meta.id+'#'+q.section
  const cp=machine.step??q.checkpoints![0]
  const phase=machine.phase
  const answer=q.breakthrough!
  const aid=()=>mutateWs(prev=>markAid(prev,AID.step|AID.hint))
  function go(action:Parameters<typeof advanceAssist>[1]){
    const next=advanceAssist(machine,action)
    if(next.phase==='revealed'||next.phase==='round-2'||typeof action==='object')aid()
    if(action==='pick')remember({observations:[observation('opened',ref)]})
    if(typeof action==='object'){
      remember({records:[fact(ref,q.id,action)],observations:[observation('picked',ref,action.tag)]})
    }
    if((next.phase==='round-2'||next.phase==='revealed')&&phase!=='revealed'&&phase!=='round-2'){
      remember({records:[{...fact(ref,q.id,cp),crutchUsed:true}]})
    }
    move(next)
    requestAnimationFrame(()=>region.current?.scrollIntoView({block:'nearest'}))
  }
  function seal(i:number){
    if(i!==answer.answer){mark(true);return}
    aid()
    remember({records:[fact(ref,q.id,cp,'crutch-pass')]})
    go('correct')
  }
  const revealed=phase==='revealed'||phase==='round-2'
  return <section className="hr-help" ref={region} data-hr-phase={phase}>
    {host&&!revealed&&phase!=='crutch-sealed'&&createPortal(<DraftCamera q={q} locate={(c,n)=>{
      showLine(n);rate(false);go(c)
    }}/>,host)}
    {phase==='working'&&<button type="button" className="btn-link" data-homeroom-stuck onClick={()=>go('pick')}>我卡住了 / 逐行对账</button>}
    {phase==='pick-step'&&<div className="hr-steps">
      <b>最早从哪一步走偏？</b>
      {q.checkpoints!.map((c,i)=><button key={c.id} type="button" data-hr-step={c.id} onClick={()=>{showLine(undefined);go(c)}}>{i+1}. {c.label}</button>)}
    </div>}
    {phase==='round-1'&&<div data-hr-cause={cp.cause_type}>
      <p><b>{line?'草稿第 '+line+' 行':'第 '+cp.id.slice(1)+' 步'}</b>　{nudge(cp)}</p>
      {line&&!evaluated&&<div className="hr-row">{['定位对了','没说中'].map((text,i)=>
        <button key={i} type="button" className="btn-link" onClick={()=>{
          remember({observations:[observation(i?'rejected':'located',ref,cp.tag)]});rate(true)
        }}>{text}</button>)}</div>}
      <div className="hr-row">
        <button type="button" className="btn" onClick={()=>go('resume')}>改好了，继续填答案</button>
        <button type="button" className="btn-link" data-second-nudge onClick={()=>go('second')}>还是卡住，再扶一步</button>
      </div>
    </div>}
    {!revealed&&phase!=='crutch-sealed'&&<button type="button" className="btn-link hr-escape" data-homeroom-escape onClick={()=>go('escape')}>赶时间，直接看标准解</button>}
    {revealed&&!machine.masked&&<div data-hr-solution>
      <b>{phase==='round-2'?'第二轮到这里。对照这一行。':'对照标准解'}</b>
      <p>{cp.label}</p>
      {phase==='round-2'&&cp.scaffold&&<p>{cp.scaffold}</p>}
      {q.solution.map((s,i)=><div key={i} className={cp.id==='s'+(i+1)?'hr-hit':''}>
        <MathText text={s.step}/><p className="t-meta"><MathText text={s.why}/></p>
      </div>)}
      <button type="button" className="btn btn-primary" data-cover-solution onClick={()=>{mark(false);move({...machine,phase:'revealed',masked:true})}}>看懂了，去核验</button>
    </div>}
    {revealed&&machine.masked&&<div className="hr-steps" data-breakthrough>
      <b>20 秒 · {answer.prompt}</b>
      {answer.options.map((o,i)=><button type="button" key={i} data-break-choice={i} onClick={()=>seal(i)}>{o}</button>)}
      {wrong&&<p>再想想，哪一步决定了后面怎么算？</p>}
      <button type="button" className="btn-link" onClick={()=>go('retry')}>再看一次标准解</button>
    </div>}
    {phase==='crutch-sealed'&&<div data-crutch-sealed>
      <p>这次借了标准解，不算独立做对。24 小时后再闭卷验一次。</p>
      <button type="button" className="btn-link" onClick={()=>variant(cp)}>换一道同类题</button>
      <MicroVariant q={q}/>
    </div>}
  </section>
}
