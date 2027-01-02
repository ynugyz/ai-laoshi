import {CANONICAL_ERROR_TAGS as tags,type CanonicalErrorTag} from './ptpack.ts'
import {pilotSection,safeLedger,scheduleFor,uniqueRows,validRecord,validTriage,type HomeroomRecord,type HomeroomState,type TagSchedule,type Triage} from './homeroom.ts'

export const CACHE_KEY='ai-laoshi:v2:homeroom-cache'
export const LIMIT=20480
type Summary=TagSchedule&{sections:string[];missCount:number}
export type HomeroomLedger={format:'ai-laoshi-ledger';version:1;course:'linear';deviceHint:'web'|'cli'
  exportedAt:number;triage?:Triage;events:HomeroomRecord[];tags:Summary[]}
const size=(s:string)=>new TextEncoder().encode(s).byteLength
function check(ok:unknown):asserts ok{if(!ok)throw Error('账本格式、容量或隐私校验失败，未导入。')}
function shape(o:unknown,allowed:string){
  return o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>allowed.split(' ').includes(k))
}
function summaries(records:HomeroomRecord[],triage?:Triage):Summary[]{
  return Object.values(scheduleFor(records,triage)).map(s=>{
    const rows=records.filter(r=>r.tag===s.tag)
    return {...s,sections:[...new Set(rows.map(e=>e.sectionRef))],missCount:rows.filter(e=>e.outcome==='miss').length}
  })
}
export function toLedger(states:Partial<HomeroomState>[],now=Date.now()):HomeroomLedger{
  const triage=states.flatMap(s=>s.triage?[s.triage]:[]).sort((a,b)=>b.updatedAt-a.updatedAt)[0]
  let events=uniqueRows(states.flatMap(h=>h.records??[]))
  check(events.every(validRecord)&&(!triage||validTriage(triage))&&safeLedger({events,triage}))
  const initial=summaries(events,triage)
  const status=new Map(initial.map(t=>[t.tag,t.status]))
  const priority=(e:HomeroomRecord)=>status.get(e.tag)==='cleared'?0:status.get(e.tag)==='chronic'||e.crutchUsed?2:1
  const rank=[...events].sort((a,b)=>priority(b)-priority(a)||b.ts-a.ts)
  // Reserve recent evidence per tag before filling remaining space with older events.
  const reserved=new Set<string>()
  for(const tag of tags)for(const e of rank.filter(r=>r.tag===tag).slice(0,3))reserved.add(e.id)
  rank.sort((a,b)=>Number(reserved.has(b.id))-Number(reserved.has(a.id)))
  for(let n=Math.min(160,rank.length);n>=0;n--){
    events=uniqueRows(rank.slice(0,n))
    const data:HomeroomLedger={format:'ai-laoshi-ledger',version:1,course:'linear',deviceHint:'web',exportedAt:now,
      ...(triage?{triage}:{}),tags:summaries(events,triage),events}
    if(size(JSON.stringify(data))<=LIMIT){check(safeLedger(data));return data}
  }
  throw Error('账本超过 20 KB。')
}
export function parseLedger(text:string){
  check(typeof text==='string'&&size(text)<=LIMIT)
  const l:HomeroomLedger=JSON.parse(text)
  check(shape(l,'format version course deviceHint exportedAt triage events tags')&&safeLedger(l)&&l.format==='ai-laoshi-ledger'&&
    l.version===1&&l.course==='linear'&&['web','cli'].includes(l.deviceHint)&&Number.isSafeInteger(l.exportedAt)&&
    (l.triage===undefined||validTriage(l.triage))&&Array.isArray(l.events)&&l.events.every(validRecord)&&Array.isArray(l.tags))
  for(const t of l.tags)check(shape(t,'tag step status consecutiveClean dueAt sections missCount')&&tags.includes(t.tag)&&
    ['watch','cleared','chronic'].includes(t.status)&&[0,1,2,3].includes(t.step)&&
    [t.consecutiveClean,t.dueAt,t.missCount].every(v=>Number.isSafeInteger(v)&&v>=0)&&
    Array.isArray(t.sections)&&t.sections.every(pilotSection))
  return toLedger([{records:l.events,triage:l.triage}],l.exportedAt)
}
export function mergeLedger(a:HomeroomLedger,b:HomeroomLedger){
  const rows=[a,b].map(l=>parseLedger(JSON.stringify(l)))
  return toLedger(rows.map(l=>({records:l.events,triage:l.triage})),Math.max(a.exportedAt,b.exportedAt))
}
export function cacheLedger(data:HomeroomLedger){
  try{
    if(!data.events.length&&!data.triage)localStorage.removeItem(CACHE_KEY)
    else localStorage.setItem(CACHE_KEY,JSON.stringify(parseLedger(JSON.stringify(data))))
  }catch{try{localStorage.removeItem(CACHE_KEY)}catch{/* cache is optional */}}
}
