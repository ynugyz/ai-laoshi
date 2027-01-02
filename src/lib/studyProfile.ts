import type {Learn,Level} from './learn.ts'
import type {PTPack,Problem} from './ptpack.ts'
import {matchedTrap} from './mistakeStats.ts'
import {containsCredential} from './modelLocal.ts'

export type Source='导学'|'练习'|'复查'
export interface ResponseFact {
  id:string;sectionRef:string;itemId:string;timestamp:number;answer:string[]
  correct:boolean;misconceptionId:string|null;hintUsed:boolean;lectureOpen:boolean
  level:Level;source:Source;reflection:string|null
}
export interface StudyProfile {
  version:1;examDate:string|null;dailyMinutes:number|null;goalUpdatedAt:number
  attempts:ResponseFact[]
  notStudied:{id:string;sectionRef:string;itemId:string;timestamp:number}[]
  reviews:{sectionRef:string;dueDate:string;updatedAt:number}[]
  pace?:{days:0|3|7|14;gap:number;label:string}
}
export function emptyProfile():StudyProfile{
  return {version:1,examDate:null,dailyMinutes:null,goalUpdatedAt:0,attempts:[],notStudied:[],reviews:[]}
}
const section=(s:string)=>typeof s==='string'&&/^[\w.-]+#[\w.-]+$/.test(s)
const day=(s:string)=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))
const fact=(a:ResponseFact|StudyProfile['notStudied'][number])=>a&&typeof a.id==='string'&&a.id.length>0&&
  section(a.sectionRef)&&typeof a.itemId==='string'&&Number.isSafeInteger(a.timestamp)
export function validProfile(p:StudyProfile){
  return p?.version===1&&(p.examDate===null||day(p.examDate))&&Number.isFinite(p.goalUpdatedAt)&&
    (p.dailyMinutes===null||(Number.isInteger(p.dailyMinutes)&&p.dailyMinutes>0&&p.dailyMinutes<=1440))&&
    !Object.hasOwn(p,'mastered')&&(!p.pace||typeof p.pace.label==='string'&&[0,3,7,14].includes(p.pace.days)&&[1,2,3,5].includes(p.pace.gap))&&
    Array.isArray(p.attempts)&&p.attempts.every(a=>fact(a)&&Array.isArray(a.answer)&&a.answer.every(v=>typeof v==='string')&&
      [0,1,2,3].includes(a.level)&&['导学','练习','复查'].includes(a.source)&&
      [a.correct,a.hintUsed,a.lectureOpen].every(v=>typeof v==='boolean')&&
      (a.misconceptionId===null||typeof a.misconceptionId==='string')&&(a.reflection===null||typeof a.reflection==='string'))&&
    Array.isArray(p.notStudied)&&p.notStudied.every(fact)&&Array.isArray(p.reviews)&&
    p.reviews.every(r=>r&&section(r.sectionRef)&&day(r.dueDate)&&Number.isFinite(r.updatedAt))
}
export function mergeProfiles(a?:StudyProfile,b?:StudyProfile):StudyProfile{
  if(!a||!b)return a??b??emptyProfile()
  const attempts=new Map(a.attempts.map(e=>[e.id,e]))
  for(const e of b.attempts){
    const old=attempts.get(e.id)
    if(!old)attempts.set(e.id,e)
    else if(e.reflection&&!old.reflection&&old.itemId===e.itemId&&old.sectionRef===e.sectionRef)
      attempts.set(e.id,{...old,reflection:e.reflection})
  }
  const reviews=new Map(a.reviews.map(r=>[r.sectionRef,r]))
  for(const r of b.reviews)if((reviews.get(r.sectionRef)?.updatedAt??0)<=r.updatedAt)reviews.set(r.sectionRef,r)
  return {...(a.goalUpdatedAt>b.goalUpdatedAt?a:b),attempts:[...attempts.values()].sort((x,y)=>x.timestamp-y.timestamp),
    notStudied:[...new Map([...a.notStudied,...b.notStudied].map(e=>[e.id,e])).values()],
    reviews:[...reviews.values()]}
}
export function recordResponse(learn:Learn|undefined,pt:PTPack,q:Problem,answer:string[],correct:boolean,
  options:Pick<ResponseFact,'id'|'timestamp'|'hintUsed'|'lectureOpen'|'source'>):Learn{
  const base=learn??{v:1 as const,log:[]}
  const profile=base.profile??emptyProfile()
  if(profile.attempts.some(a=>a.id===options.id))return base
  const sectionRef=pt.meta.id+'#'+q.section
  const trap=correct?undefined:q.traps[matchedTrap(pt,q.id,answer.join('|'))]
  const index=trap?pt.coach[q.section].misconceptions.findIndex(m=>m.wrong_idea===trap.wrong_idea):-1
  const entry:ResponseFact={...options,sectionRef,itemId:q.id,answer:answer.map(a=>containsCredential(a)?'[已隐藏]':a),
    correct,misconceptionId:index<0?null:sectionRef+'/m'+(index+1),level:q.level,reflection:null}
  return {...base,profile:{...profile,attempts:[...profile.attempts,entry]}}
}
export function annotate(learn:Learn,id:string,text:string):Learn{
  const p=learn.profile
  if(!p||containsCredential(text))return learn
  return {...learn,profile:{...p,attempts:p.attempts.map(e=>e.id===id&&!e.reflection&&!e.correct?{...e,reflection:text}:e)}}
}
export function enqueue(learn:Learn,sectionRef:string,dueDate:string,updatedAt:number):Learn{
  const p=learn.profile??emptyProfile()
  return {...learn,profile:{...p,reviews:[...p.reviews.filter(r=>r.sectionRef!==sectionRef),{sectionRef,dueDate,updatedAt}]}}
}
export function hasMastery(profile:StudyProfile,sectionRef:string,pack:PTPack){
  if(!sectionRef.startsWith(pack.meta.id+'#'))return false
  const previous=new Set<string>()
  for(const a of profile.attempts){
    if(a.sectionRef!==sectionRef)continue
    const item=pack.items.find(q=>q.id===a.itemId&&pack.meta.id+'#'+q.section===sectionRef)
    if(!item)continue
    // A cloned stem with only different constants is not a new context.
    const context=item.stem.normalize('NFKC').replace(/\d+(?:[.\/]\d+)?%?/g,'#').replace(/\s+/g,'')
    if(a.correct&&!a.hintUsed&&!a.lectureOpen&&a.level>0&&!previous.has(context)&&previous.size>0)return true
    previous.add(context)
  }
  return false
}
export function readingLecture(){
  if(typeof document==='undefined')return false
  if(document.querySelector('dialog[open],.quiz-curtain'))return false
  const readers=document.querySelectorAll('[data-drill] [data-knowledge-body],[data-coach-left-source] [data-lecture-body],.left-panel .reader-scroll')
  return Array.from(readers).some(el=>el.getClientRects().length>0)
}
