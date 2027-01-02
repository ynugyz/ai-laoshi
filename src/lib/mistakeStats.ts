import {isSafeReflection} from './reflect.ts'
import {containsCredential} from './modelLocal.ts'
import type {TryEvent,Learn} from './learn.ts'
import {singleTrapValue,type PTPack,type Problem} from './ptpack.ts'
import {matchesCloze} from './cloze.ts'
import {gradeVariantNumber} from './numeric.ts'

function publicId(id:string){
  if(!/^[a-z0-9][a-z0-9_-]{0,95}$/i.test(id)||/^(?:sk-|ghp_|github_pat_)|1[3-9]\d{9}/i.test(id))
    throw Error('课包编号不适合分享')
  return id
}
function trapIndex(q:Problem,raw?:string){
  if(!raw)return -1
  const answers=q.kind==='multi'?raw.split('|'):[raw]
  return q.traps.findIndex(t=>answers.some((given,i)=>{
    if(t.slot!==undefined && t.slot!==i+1)return false
    if(q.kind==='cloze')return matchesCloze(given,[t.value])
    if(q.kind==='single'){
      const target=singleTrapValue(q,t.value)
      const answer=singleTrapValue(q,q.answers[0])
      const norm=singleTrapValue(q,given)
      if(norm===answer)return false
      return norm===target
    }
    if(gradeVariantNumber(given,q.answers[i])===true)return false
    return gradeVariantNumber(given,t.value)??given===t.value
  }))
}
export function matchedTrap(pt:PTPack|undefined,itemId:string|undefined,raw:string){
  const q=pt?.items.find(q=>q.id===itemId)
  return q?trapIndex(q,raw):-1
}
export function mistakeStats(pt:PTPack,learn?:Learn,includeThoughts=false){
  const attempts=new Map((learn?.log??[]).filter((e):e is TryEvent=>e.k==='try').map((e,i)=>[e.id??'legacy-'+i,e]))
  for(const fact of learn?.profile?.attempts??[]){
    const q=pt.items.find(q=>q.id===fact.itemId&&fact.sectionRef===pt.meta.id+'#'+q.section)
    if(!q||attempts.has(fact.id))continue
    attempts.set(fact.id,{id:fact.id,k:'try',t:fact.timestamp,q:q.id,n:q.section,itemId:q.id,mode:'num',
      lv:q.level,aidMask:0,ok:fact.correct?1:0,raw:fact.answer.join('|'),reflection:fact.reflection??undefined})
  }
  const ordered=[...attempts.values()].sort((a,b)=>a.t-b.t)
  const result={format:'ai-laoshi-stats',version:1,packId:publicId(pt.meta.id),packVersion:pt.meta.version,
    questions:pt.items.map(q=>({
      itemId:publicId(q.id),sectionTitle:pt.lecture.sections.find(section=>section.id===q.section)?.title,
      attempts:ordered.flatMap(e=>{
        if(e.k!=='try'||e.itemId!==q.id||e.n!==q.section||e.mode!=='num'||(e.ok!==0&&e.ok!==1))return []
        const index=e.ok===1?-1:e.packTrap??trapIndex(q,e.raw)
        const trap=q.traps[index]
        const misconception=trap?pt.coach[q.section].misconceptions.findIndex(m=>m.wrong_idea===trap.wrong_idea):-1
        return [{correct:e.ok===1,...(includeThoughts===true&&e.ok===0&&isSafeReflection(e.reflection)?{reflection:e.reflection}:{}),
          elapsedMs:typeof e.ms==='number'&&Number.isSafeInteger(e.ms)&&e.ms>=0&&e.ms<=86400000?e.ms:null,
          trap:trap?index+1:null,misconception:misconception>=0?misconception+1:null}]
      }),
    })).filter(row=>row.attempts.length>0)}
  if(containsCredential(JSON.stringify(result)))throw Error('统计包含密钥')
  return result
}
