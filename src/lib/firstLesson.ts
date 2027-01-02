import {matchesCloze} from './cloze.ts'
import {gradeNumber} from './numeric.ts'
import {addEvent,daysFrom,type Learn,type TryEvent} from './learn.ts'
import {dayKey} from './coach.ts'
import {singleTrapValue,type Problem,type PTPack} from './ptpack.ts'

export function diagnosis(pt:PTPack,q:Problem,pick:string){
  const i=pick.charCodeAt(0)-65
  if(q.kind!=='single'||!q.options?.[i]||q.options[i]===q.answers[0])return
  const trap=q.traps.find(t=>singleTrapValue(q,t.value)===pick)
  return trap&&pt.coach[q.section].misconceptions.find(m=>m.wrong_idea===trap.wrong_idea)
}
export function firstLesson(pt:PTPack,section?:string){
  const singles=pt.items.filter(q=>q.kind==='single'&&q.options?.length)
  const local=singles.filter(q=>q.section===section)
  const choices=local.length?local:singles
  const entry=choices.find(q=>q.options!.some((_,i)=>diagnosis(pt,q,String.fromCharCode(65+i))))??choices[0]
  if(!entry)return
  const others=pt.items.filter(q=>q.section===entry.section&&q.id!==entry.id&&q.kind!=='open')
  const retry=others.find(q=>q.kind==='numeric'||q.kind==='single')??others.find(q=>q.level===1)??others[0]
  const closed=others.filter(q=>q!==retry).sort((a,b)=>a.level-b.level).slice(0,2)
  if(!retry||closed.length!==2)return
  return {entry,retry,closed}
}
export function passed(q:Problem,values:string[]){
  if(!values[0]?.trim())return false
  if(q.kind==='single')return q.options?.[values[0].charCodeAt(0)-65]===q.answers[0]
  if(q.kind==='cloze')return matchesCloze(values[0],q.answers)
  return q.kind!=='open'&&values.length===q.answers.length&&q.answers.every((a,i)=>
    !!values[i]?.trim()&&(gradeNumber(values[i],a)??matchesCloze(values[i],[a])))
}
export const plans=[
  {label:'3 天内',days:3,gap:1},
  {label:'1 周',days:7,gap:2},
  {label:'2 周以上',days:14,gap:3},
  {label:'平时学',days:0,gap:5},
] as const
export type Pace=typeof plans[number]
export function recordClosed(learn:Learn|undefined,items:Problem[],answers:string[][],now:number,id:string){
  if(items.length!==2||items[0].section!==items[1].section||items[0].id===items[1].id)throw Error('需要同节两问')
  const miss=items.findIndex((q,i)=>!passed(q,answers[i]??[]))
  const q=items[miss<0?0:miss]
  const event:TryEvent={id,t:now,k:'try',n:q.section,q:'closed-'+id,itemId:miss<0?'closed-'+id:q.id,
    mode:'num',lv:0,ok:miss<0?1:0,aidMask:0}
  return addEvent(learn??{v:1,log:[]},event)
}
export function schedule(learn:Learn|undefined,attempt:string,pace:Pace,now:number):Learn{
  const base=learn??{v:1 as const,log:[]}
  return {...base,exam:pace.days?dayKey(daysFrom(now,pace.days)):undefined,
    log:base.log.map(e=>e.id===attempt&&e.k==='try'?{...e,recheckDays:pace.gap}:e)}
}
