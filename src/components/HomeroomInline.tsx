import {useEffect,useState} from 'react'
import {useXunye} from '../state/XunyeContext'
import {homeroomLedger} from '../lib/db'
import {fetchPack,loadPackIndex} from '../lib/packs'
import {readCatalog,type Catalog} from '../lib/catalog'
import {linearIds,newHomeroomId,mergeHomeroom,tagNames,probeVisible,relatedPair,dueRecall,itemsForTag,safeLedger,
  type HomeroomRecord,type HomeroomState,type Observation,type PilotItem} from '../lib/homeroom'
import {type HomeroomLedger} from '../lib/homeroomLedger'
import {hasHomeroomPilot,validatePack,type PTPack,type StepCheckpoint,type CanonicalErrorTag as Tag} from '../lib/ptpack'
import {Answer,complete} from './FirstLesson'
import {passed} from '../lib/firstLesson'
import {reviewCalendar} from '../lib/icsExport'
import {downloadText} from '../lib/export'
import {MathText} from './MathText'


let packsPromise:Promise<PTPack[]>|undefined
export function loadLinear(){
  return packsPromise??=loadPackIndex().then(index=>Promise.all(linearIds.map(async id=>{
    const item=index.find(r=>r.id===id)
    if(!item)throw Error('本课尚未准备好')
    const pack=validatePack(JSON.parse(await (await fetchPack(item)).text()).study.ptpack)
    if(!hasHomeroomPilot(pack)||pack.meta.id!==id)throw Error('缺少分步教案')
    return pack
  }))).catch(e=>{packsPromise=undefined;throw e})
}
export function usePilot(){
  const {ws,mutateWs,activeNotebookId}=useXunye()
  const [saved,refresh]=useState<HomeroomLedger>()
  const [packs,setPacks]=useState<PTPack[]>([])
  const [catalog,setCatalog]=useState<Catalog>()
  const [failure,setFailure]=useState(false)
  useEffect(()=>{
    let live=true
    function load(){homeroomLedger().then(l=>{if(live)refresh(l)},()=>{if(live)setFailure(true)})}
    load()
    Promise.all([loadLinear(),readCatalog()]).then(([p,c])=>{if(live){setPacks(p);setCatalog(c)}},()=>{if(live)setFailure(true)})
    window.addEventListener('linear-ledger',load)
    window.addEventListener('storage',load)
    return ()=>{live=false;window.removeEventListener('linear-ledger',load);window.removeEventListener('storage',load)}
  },[activeNotebookId])
  const local=ws.learn?.homeroom
  const state=mergeHomeroom(local,saved&&{records:saved.events,triage:saved.triage})
  function remember(patch:Partial<HomeroomState>){
    mutateWs(prev=>{
      const learn=prev.learn??{v:1 as const,log:[]}
      const homeroom=mergeHomeroom(learn.homeroom,patch)
      return safeLedger(homeroom)?{...prev,learn:{...learn,homeroom}}:prev
    })
  }
  return {state,packs,remember,catalog,failure,ready:!!saved&&!!packs.length}
}
export type PilotState=ReturnType<typeof usePilot>
export function observation(kind:Observation['kind'],sectionRef:string,tag?:Tag):Observation{
  return {id:newHomeroomId(),kind,sectionRef,ts:Date.now(),...(tag?{tag}:{})}
}
export function fact(ref:string,itemId:string,cp:Pick<StepCheckpoint,'cause_type'|'tag'>&{id?:string},
  outcome:HomeroomRecord['outcome']='miss'):HomeroomRecord{
  return {id:newHomeroomId(),ts:Date.now(),sectionRef:ref,itemId,tag:cp.tag,causeType:cp.cause_type,
    ...(cp.id?{stepId:cp.id}:{}),outcome,crutchUsed:outcome==='crutch-pass'}
}
export function isIosSafariNonStandalone(){
  const ua=navigator.userAgent
  return (/iPhone|iPad|iPod/.test(ua)||/Macintosh/.test(ua)&&navigator.maxTouchPoints>1)&&
    /Safari/.test(ua)&&!/CriOS|FxiOS|EdgiOS/.test(ua)&&!matchMedia('(display-mode: standalone)').matches&&
    !(navigator as Navigator&{standalone?:boolean}).standalone
}
export function SafariNote(){
  const key='ai-laoshi:v2:ios-pwa-hint:'
  const [hidden,dismiss]=useState(()=>{try{return localStorage.getItem(key)==='1'}catch{return false}})
  if(hidden||!isIosSafariNonStandalone())return null
  return <aside data-ios-hint className="hr-safari t-meta">
    Safari 连续 7 天未访问可能清理错题。用「分享 → 添加到主屏幕」，并定期备份。
    <button className="btn-link" type="button" onClick={()=>{dismiss(true);try{localStorage.setItem(key,'1')}catch{/* session only */}}}>知道了</button>
  </aside>
}
type Save=PilotState['remember']
export function ColdQuestion({item,tag,remember,finish,origin}:{item:PilotItem;tag:Tag;remember:Save;finish?:()=>void;origin?:string}){
  const [v,set]=useState<string[]>([])
  const [result,grade]=useState<boolean>()
  const {q,pt,ref}=item
  function submit(){
    const ok=passed(q,v)
    const step=q.checkpoints?.find(c=>c.tag===tag)
    const record=fact(ref,q.id,step??{tag,cause_type:'concept'},ok?'clean-pass':'miss')
    remember({records:[record],observations:[observation(ok?'recall-pass':'recall-miss',origin??ref,tag)]})
    grade(ok)
    if(ok)finish?.()
  }
  return <div className="hr-cold" data-closed-retry>
    <Answer pack={pt} q={q} values={v} change={set} locked={result!==undefined}/>
    {result===undefined?<button className="btn btn-primary" type="button" data-cold-grade disabled={!complete(q,v)} onClick={submit}>闭卷核对</button>:
      <p role="status">{result?'已独立做对。':'这次没对上。明天再闭卷算一次。'}</p>}
  </div>
}

export function Chronic({pilot,tag}:{pilot:PilotState;tag:Tag}){
  const {catalog,state,packs,remember}=pilot
  const [chosen,select]=useState<PilotItem>()
  if(state.schedules[tag]?.status!=='chronic')return null
  const chapters=catalog?.books.find(b=>b.id==='linear')?.chapters
  const refs=[...new Set(state.records.filter(e=>e.tag===tag&&e.outcome==='miss').map(e=>e.sectionRef))]
  const pair=relatedPair(packs,tag)
  return <aside className="hr-warn" data-homeroom-chronic>
    <strong>这一步又卡住了 · {tagNames[tag][1]}</strong>
    <p>{tagNames[tag][0]}。{refs.slice(-3).map(ref=>{
      const chapter=chapters?.findIndex(c=>c.refs.includes(ref))??-1
      return chapter<0?'本节':'第 '+(chapter+1)+' 章 '+catalog!.sections[ref]
    }).join('、')} 都有记录。</p>
    <div className="hr-row">{pair.map((item,i)=><button key={item.ref+item.q.id} type="button" className="btn" data-related={i}
      onClick={()=>select(chosen?.q.id===item.q.id&&chosen.ref===item.ref?undefined:item)}>闭卷重算 {i+1} · {catalog?.sections[item.ref]?.split(' ')[0]}</button>)}
    <button type="button" className="btn-link" data-ics onClick={()=>downloadText('linear-review.ics',reviewCalendar(tag),'text/calendar;charset=utf-8')}>塞进手机日历 (.ics)</button></div>
    {chosen&&<ColdQuestion key={chosen.ref+chosen.q.id} item={chosen} tag={tag} remember={remember}/>}
  </aside>
}
export function DrillWarning({pt,section}:{pt:PTPack;section:string}){
  const pilot=usePilot()
  const ref=pt.meta.id+'#'+section
  if(!completed.has('linear')&&dueRecall(pilot.state,Date.now()))return null
  const row=[...pilot.state.records].reverse().find(e=>e.sectionRef===ref&&pilot.state.schedules[e.tag]?.status==='chronic')
  return row?<Chronic pilot={pilot} tag={row.tag}/>:null
}
const completed=new Set<string>()
export function Recall(){
  const pilot=usePilot()
  const {packs,state,remember}=pilot
  const [done,finish]=useState(false)
  const due=dueRecall(state,Date.now())
  if(!due||done||completed.has('linear'))return null
  const prev=state.records.filter(e=>e.tag===due.tag&&e.outcome!=='clean-pass').at(-1)
  const pool=itemsForTag(packs,due.tag)
  const item=pool.find(r=>r.ref===prev?.sectionRef&&r.q.level===0)??pool[0]
  if(!item)return null
  return <section data-homeroom-recall className="hr-box">
    <h3>60 秒冷回访 · 先遮住讲义</h3>
    <ColdQuestion item={item} tag={due.tag} origin={prev?.sectionRef} remember={remember}
      finish={()=>{completed.add('linear');finish(true)}}/>
    {due.status==='chronic'&&<Chronic pilot={pilot} tag={due.tag}/>}
  </section>
}
export function Probe({pt,section,blank,start,variant,camera}:{pt:PTPack;section:string;blank:()=>void;start:()=>void;
  variant:(cp:StepCheckpoint)=>void;camera:(choose:(cp:StepCheckpoint)=>void)=>React.ReactNode}){
  const {ws}=useXunye()
  const [checking,check]=useState(false)
  const [selected,choose]=useState<StepCheckpoint>()
  const pilot=usePilot()
  const {state,remember}=pilot
  const q=pt.items.find(q=>q.section===section&&q.level===0)!
  const question=q.stem.replace(/\s+/g,' ')
  const main=section==='sec-1-1'&&pt.meta.id==='linalg-matrix'?
    question.split('。')[0]+'。用行变换化成上三角，求 D。':question
  const ref=pt.meta.id+'#'+section
  function set(probeOutcome:'blank'|'passed'|'diagnosed'|'dismissed',cp?:StepCheckpoint){
    remember({probes:[{sectionRef:ref,ts:Date.now(),probeOutcome}],records:cp?[fact(ref,q.id,cp)]:[]})
  }
  function identify(cp:StepCheckpoint){set('diagnosed',cp);choose(cp)}
  if(selected)return <section data-probe-diagnosis className="hr-box">
    <p>{tagNames[selected.tag][0]}。{selected.nudge}</p>
    <button className="btn" type="button" onClick={()=>variant(selected)}>换一道专练这一步</button>
  </section>
  if(!probeVisible(state,ref,ws.learn?.profile?.attempts??[],Date.now()))return null
  return <section className="hr-probe" data-homeroom-probe>
    <div className="hr-row"><strong>3 分钟摸底</strong>
      <button type="button" className="btn-link" data-probe-skip onClick={()=>set('dismissed')}>我直接看讲义 / 跳过</button>
      {camera(identify)}
    </div>
    <div className="hr-problem" tabIndex={0}><MathText text={checking?q.stem:main}/></div>
    <div className="hr-row">
      <button type="button" className="btn-link" data-probe-blank onClick={()=>{set('blank');blank()}}>白纸卡死，看不出起手</button>
      <button type="button" className="btn-link" data-probe-check onClick={()=>check(true)}>纸上算完了，核对关键步</button>
    </div>
    {checking&&<div className="hr-steps">{q.checkpoints?.map((cp,i)=><button type="button" key={cp.id}
      onClick={()=>identify(cp)}>{i+1}. {cp.label}</button>)}
      <button type="button" onClick={()=>{set('passed');start()}}>各步都对，直接做本节练习</button></div>}
  </section>
}
