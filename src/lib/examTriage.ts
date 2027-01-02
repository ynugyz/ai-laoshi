import {hasHomeroomPilot,type PTPack} from './ptpack.ts'
import type {HomeroomLedger} from './homeroomLedger.ts'
import {tagNames,itemsForTag,type PilotItem} from './homeroom.ts'

export function examTriage(daysLeft:number,targetScore:number,packs:PTPack[],ledger:HomeroomLedger,studied:string[]=[]){
  if(!Number.isInteger(daysLeft)||daysLeft<1||daysLeft>14||!Number.isInteger(targetScore)||targetScore<60||targetScore>90)
    throw Error('请填 1 至 14 天、60 至 90 分的整数。')
  const sections=packs.filter(hasHomeroomPilot).flatMap(pt=>pt.lecture.sections.map(s=>({
    pt,ref:pt.meta.id+'#'+s.id,title:s.title,exam:pt.coach[s.id].exam!,
    q:pt.items.find(q=>q.section===s.id&&q.level===0)!
  })))
  const known=new Set([...studied,...ledger.events.map(r=>r.sectionRef)])
  const weak=ledger.tags.filter(t=>t.status!=='cleared'&&t.missCount>0).sort((a,b)=>
    Number(b.status==='chronic')-Number(a.status==='chronic')||b.missCount-a.missCount)
  const recurrent=new Set(weak.filter(t=>t.status==='chronic'||t.missCount>=2).flatMap(t=>t.sections))
  const core=sections.filter(s=>s.exam.tier==='core-floor')
  const drop=sections.filter(s=>s.exam.tier==='droppable')
  if(daysLeft<=5&&targetScore<=75)drop.push(...sections.filter(s=>s.exam.tier==='standard'&&!known.has(s.ref))
    .sort((a,b)=>a.exam.weight-b.exam.weight).slice(0,2))
  const waived=daysLeft<=3?sections.filter(s=>s.exam.tier!=='core-floor'&&!recurrent.has(s.ref)):
    daysLeft<=5&&targetScore<=75?drop:drop.filter(s=>!recurrent.has(s.ref)&&!known.has(s.ref)).slice(0,1)
  const formulas=core.flatMap(s=>s.exam.must_formulas??[]).slice(0,10)
  const questions:PilotItem[]=[]
  for(const w of weak){
    const pool=itemsForTag(packs,w.tag)
    const candidate=pool.find(v=>w.sections.includes(v.ref)&&!questions.some(x=>x.ref===v.ref))??
      pool.find(v=>!questions.some(x=>x.ref===v.ref))
    if(candidate)questions.push(candidate)
    if(questions.length===3)break
  }
  for(const s of [...core].sort((a,b)=>b.exam.weight-a.exam.weight)){
    if(questions.length===3)break
    if(!questions.some(q=>q.ref===s.ref))questions.push({pt:s.pt,q:s.q,ref:s.ref})
  }
  const sum=(rows:typeof sections)=>rows.reduce((a,s)=>a+s.exam.weight,0)
  return {daysLeft,targetScore,waived,formulas,questions,core,coreWeight:sum(core),totalWeight:sum(sections),
    waivedWeight:sum(waived),reminders:weak.slice(0,3).map(t=>tagNames[t.tag][1])}
}
