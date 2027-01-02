import {CANONICAL_ERROR_TAGS as tags,hasHomeroomPilot,type CanonicalErrorTag as Tag,type CauseKind,type PTPack,type Problem,type StepCheckpoint} from './ptpack.ts'
import {containsCredential} from './modelLocal.ts'

export const DAY=86_400_000
export const linearIds=['linalg-matrix','linalg-ch12-perm-cramer','linalg-ch34-systems-vectors','linalg-ch05-eigen-quadratic']
export const tagNames:Record<Tag,[string,string]>={
  'row-op-sign':['行变换漏变号或漏同步常数列','整行带符号'],
  'det-scale-power':['提公因子漏掉阶数幂','逐行提因子'],
  'cofactor-sign-perm':['余子式或排列漏符号','先数再定号'],
  'matrix-noncommute':['矩阵乘序颠倒','左行右列乘'],
  'rank-condition':['漏查降秩条件','先查矛盾行'],
  'pivot-free-var':['主元与自由变量混读','先圈主元列'],
  'solution-structure':['混淆通解结构或零向量','特解加齐次'],
  'ortho-normalize':['投影颠倒或漏单位化','正交再归一'],
  'eigen-check':['特征值或变换类型混淆','用迹积复核'],
  'quad-half-posdef':['交叉项漏折半或正定条件不全','折半查各阶'],
  'concept-term-boundary':['定理前提或术语混淆','先核对前提']
}
export type ProbeOutcome='blank'|'diagnosed'|'passed'|'dismissed'
export interface HomeroomRecord{
  id:string;ts:number;sectionRef:string;itemId:string;tag:Tag;causeType:CauseKind;stepId?:string
  crutchUsed:boolean;outcome:'miss'|'crutch-pass'|'clean-pass'
}
export interface TagSchedule{
  tag:Tag;step:0|1|2|3;dueAt:number;consecutiveClean:number;status:'watch'|'chronic'|'cleared'
}
export interface Triage {daysLeft:number;targetScore:number;updatedAt:number;dismissedDrops?:string[]}
type Probe={sectionRef:string;ts:number;probeOutcome:ProbeOutcome}
export type Observation={id:string;ts:number;kind:'opened'|'picked'|'ocr-edited'|'ocr-accepted'|'located'|'rejected'|'recall-pass'|'recall-miss';sectionRef:string;tag?:Tag}
export interface HomeroomState{
  v:1;records:HomeroomRecord[];schedules:Partial<Record<Tag,TagSchedule>>;triage?:Triage
  probes?:Probe[];observations?:Observation[]
}
export type DrillAssistPhase='working'|'pick-step'|'round-1'|'round-2'|'revealed'|'crutch-sealed'
export interface HomeroomDrillMachine{phase:DrillAssistPhase;rounds:number;step?:StepCheckpoint;masked?:boolean}
export const initialAssist:HomeroomDrillMachine={phase:'working',rounds:0}
type Action='pick'|'resume'|'second'|'escape'|'cover'|'correct'|'retry'|StepCheckpoint
export function advanceAssist(state:HomeroomDrillMachine,action:Action):HomeroomDrillMachine{
  if(state.phase==='crutch-sealed')return state
  if(state.phase==='revealed'){
    if(action==='cover')return {...state,masked:true}
    if(action==='correct'&&state.masked)return {...state,phase:'crutch-sealed'}
    if(action==='retry')return {...state,masked:false}
    return state
  }
  if(action==='escape')return {...state,phase:'revealed'}
  if(action==='resume')return {...state,phase:'working'}
  if(action==='pick')return {...state,phase:'pick-step'}
  if(action==='second'&&state.phase==='round-1')return {...state,phase:'round-2',rounds:2}
  if(typeof action==='object'){
    if(state.rounds>=2)return {...state,phase:'revealed'}
    return {phase:state.rounds?'round-2':'round-1',rounds:state.rounds+1,step:action}
  }
  return state
}
export function nudge(step:StepCheckpoint){
  return step.cause_type==='stuck'?step.scaffold??step.nudge:step.nudge
}
export function probeVisible(h:HomeroomState|undefined,sectionRef:string,attempts:{sectionRef:string;timestamp:number}[],now:number){
  const day=dayOf(now)
  return !h?.probes?.some(p=>p.sectionRef===sectionRef&&dayOf(p.ts)===day)&&
    !attempts.some(a=>a.sectionRef===sectionRef&&dayOf(a.timestamp)===day)&&
    !h?.records.some(r=>r.sectionRef===sectionRef&&dayOf(r.ts)===day)
}
export const dayOf=(ts:number)=>new Date(ts).toDateString()
export function recurring(rows:HomeroomRecord[]){
  const misses=rows.filter(r=>r.outcome==='miss')
  return new Set(misses.map(m=>m.sectionRef)).size>=2||
    misses.length>=3&&new Set(misses.map(m=>dayOf(m.ts))).size>=2
}
export function remaining(goal:Triage,now:number){
  return Math.max(0,goal.daysLeft-Math.max(0,Math.floor((now-goal.updatedAt)/DAY)))
}
export function scheduleFor(records:HomeroomRecord[],triage?:Triage){
  const result:HomeroomState['schedules']={}
  for(const tag of tags){
    const rows=records.filter(r=>r.tag===tag)
    let previous=0
    const history:HomeroomRecord[]=[]
    for(const r of rows){
      let old:TagSchedule|undefined=result[tag]
      const miss=r.crutchUsed||r.outcome!=='clean-pass'
      if(!miss&&(!old||r.ts-previous<DAY/2||dayOf(r.ts)===dayOf(previous)))continue
      if(miss&&old?.status==='cleared'){history.length=0;old=undefined}
      history.push(r)
      const step=miss?0:Math.min(3,old!.step+1) as TagSchedule['step']
      const count=miss?0:old!.consecutiveClean+1
      const days=triage?remaining(triage,r.ts):Infinity
      const gap=Math.min([1,3,7,14][step],days<=7?Math.max(1,Math.floor(days*.35)):Infinity)
      result[tag]={tag,step,consecutiveClean:count,dueAt:r.ts+gap*DAY,
        status:count>=2?'cleared':recurring(history)?'chronic':'watch'}
      previous=r.ts
    }
  }
  return result
}
export function dueRecall(h:HomeroomState,now:number){
  return Object.values(h.schedules).filter(t=>t.status!=='cleared'&&t.dueAt<=now).sort((a,b)=>a.dueAt-b.dueAt)[0]
}

// A UUID's last group can accidentally look like a phone number to the ledger filter.
export function newHomeroomId(){
  let id=crypto.randomUUID()
  while(/\d{11}/.test(id))id=crypto.randomUUID()
  return id
}
export function safeLedger(value:unknown){
  const text=JSON.stringify(value)
  return !!text&&!containsCredential(text)&&!/(?:sk-|ghp_|github_pat_|Bearer\s|local-model|credential|api[_-]?key|data:image|base64|@|1[3-9]\d{9}(?!\d)|\/Users\/|[\\]u00)/i.test(text.replace(/:\d{13}\b/g,':'))
}
const shape=(v:unknown,keys:string)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).every(k=>keys.split(' ').includes(k))
const timestamp=(v:number)=>Number.isSafeInteger(v)&&v>0&&v<8.63e15
const identity=(id:string)=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(id)
export function pilotSection(ref:string){
  if(typeof ref!=='string')return false
  const [pack,section,other]=ref.split('#')
  const idx=linearIds.indexOf(pack)
  return idx>=0&&other===undefined&&[ /^sec-1-[1-6]$/, /^sec-1-[12]$/, /^sec-2-[1-5]$/, /^sec-5-[1-6]$/ ][idx].test(section)
}
export function validTriage(t:Triage){
  return shape(t,'daysLeft targetScore updatedAt dismissedDrops')&&timestamp(t.updatedAt)&&
    Number.isInteger(t.daysLeft)&&t.daysLeft>=1&&t.daysLeft<=14&&Number.isInteger(t.targetScore)&&t.targetScore>=60&&t.targetScore<=90&&
    (t.dismissedDrops===undefined||Array.isArray(t.dismissedDrops)&&t.dismissedDrops.length<=19&&t.dismissedDrops.every(pilotSection))
}
export function validRecord(e:HomeroomRecord){
  return shape(e,'id ts sectionRef itemId tag causeType stepId crutchUsed outcome')&&identity(e.id)&&timestamp(e.ts)&&pilotSection(e.sectionRef)&&
    typeof e.itemId==='string'&&e.itemId.startsWith(e.sectionRef.split('#')[1]+'-')&&/^sec-\d-\d-(m0|[vc][123])$/.test(e.itemId)&&
    tags.includes(e.tag)&&['slip','stuck','concept'].includes(e.causeType)&&
    (e.stepId===undefined||typeof e.stepId==='string'&&/^s[1-4]$/.test(e.stepId))&&
    typeof e.crutchUsed==='boolean'&&['miss','clean-pass','crutch-pass'].includes(e.outcome)&&
    (e.outcome==='miss'||e.crutchUsed===(e.outcome==='crutch-pass'))
}
export function uniqueRows<T extends {id:string;ts:number}>(rows:T[]){
  const seen=new Map<string,T>()
  for(const r of rows)if(!seen.has(r.id))seen.set(r.id,r)
  return [...seen.values()].sort((a,b)=>a.ts-b.ts||(a.id<b.id?-1:a.id>b.id?1:0))
}
export function mergeHomeroom(...states:(Partial<HomeroomState>|undefined)[]):HomeroomState{
  const records=uniqueRows(states.flatMap(h=>h?.records??[])).slice(-160)
  const triage=states.flatMap(h=>h?.triage?[h.triage]:[]).sort((a,b)=>b.updatedAt-a.updatedAt)[0]
  const probes=new Map<string,Probe>()
  for(const p of states.flatMap(h=>h?.probes??[]))if((probes.get(p.sectionRef)?.ts??0)<p.ts)probes.set(p.sectionRef,p)
  const observations=uniqueRows(states.flatMap(h=>h?.observations??[])).slice(-160)
  return {v:1,records,schedules:scheduleFor(records,triage),...(triage?{triage}:{}),
    ...(probes.size?{probes:[...probes.values()]}:{}),...(observations.length?{observations}:{})}
}
export function readHomeroom(raw:unknown):HomeroomState|undefined{
  const h=raw as HomeroomState
  if(!shape(h,'v records schedules probes triage observations')||h.v!==1||!safeLedger(h)||
    !Array.isArray(h.records)||!h.records.every(validRecord)||(h.triage!==undefined&&!validTriage(h.triage)))return
  if(h.probes!==undefined&&(!Array.isArray(h.probes)||!h.probes.every(p=>shape(p,'ts sectionRef probeOutcome')&&
    timestamp(p.ts)&&pilotSection(p.sectionRef)&&['blank','passed','diagnosed','dismissed'].includes(p.probeOutcome))))return
  if(h.observations!==undefined&&(!Array.isArray(h.observations)||!h.observations.every(o=>shape(o,'id ts sectionRef kind tag')&&
    identity(o.id)&&timestamp(o.ts)&&pilotSection(o.sectionRef)&&(!o.tag||tags.includes(o.tag))&&
    ['opened','picked','ocr-edited','ocr-accepted','located','rejected','recall-pass','recall-miss'].includes(o.kind))))return
  if(!h.schedules||typeof h.schedules!=='object'||Array.isArray(h.schedules)||Object.entries(h.schedules).some(([k,v])=>
    !tags.includes(k as Tag)||!shape(v,'tag step dueAt consecutiveClean status')||v.tag!==k||
    !['watch','chronic','cleared'].includes(v.status)||![0,1,2,3].includes(v.step)||
    !timestamp(v.dueAt)||!Number.isSafeInteger(v.consecutiveClean)||v.consecutiveClean<0))return
  return mergeHomeroom(h)
}

export type PilotItem={pt:PTPack;q:Problem;ref:string}
export function itemsForTag(packs:PTPack[],tag:Tag){
  const matched:PilotItem[]=[]
  for(const pt of packs.filter(hasHomeroomPilot)){
    for(const q of pt.items){
      if(q.level>1||q.kind==='open')continue
      const matches=q.checkpoints?.some(c=>c.tag===tag)||q.traps.some(t=>
        pt.coach[q.section].misconceptions.some(m=>m.tag===tag&&m.wrong_idea===t.wrong_idea))
      if(matches)matched.push({pt,q,ref:pt.meta.id+'#'+q.section})
    }
  }
  return matched.sort((a,b)=>a.q.level-b.q.level)
}
export function relatedPair(packs:PTPack[],tag:Tag){
  const rows=itemsForTag(packs,tag)
  const first=rows[0]
  const second=rows.find(r=>r.pt!==first?.pt&&r.ref!==first.ref)??rows.find(r=>r.ref!==first?.ref)??rows[1]
  return [first,second].filter((x):x is PilotItem=>!!x)
}
export function pilotMetrics(h:HomeroomState,packs:PTPack[]){
  const count=(kind:Observation['kind'])=>h.observations?.filter(r=>r.kind===kind).length??0
  const rate=(n:number,d:number)=>d?Math.min(1,n/d):null
  const all=packs.flatMap(p=>p.items)
  const ocr=count('ocr-edited')+count('ocr-accepted')
  const located=count('located')+count('rejected')
  const returns=h.records.filter(r=>r.outcome==='crutch-pass').flatMap(crutch=>{
    const r=h.observations?.find(o=>o.tag===crutch.tag&&o.sectionRef===crutch.sectionRef&&
      o.ts>=crutch.ts+DAY&&o.ts<=crutch.ts+3*DAY&&o.kind.startsWith('recall-'))
    return r?[r]:[]
  })
  return {pickRate:rate(count('picked'),count('opened')),ocrSamples:ocr,correctionRate:rate(count('ocr-edited'),ocr),
    locationRate:rate(count('located'),located),coverage:rate(all.filter(q=>q.checkpoints&&q.breakthrough).length,all.length),
    coldPassRate:rate(returns.filter(r=>r.kind==='recall-pass').length,returns.length)}
}
