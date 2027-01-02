import {useState} from 'react'
import {useXunye} from '../state/XunyeContext'
import {usePreference} from '../lib/preferences'
import {AID,addEvent,nodeView} from '../lib/learn'
import {complete,Answer,Solution} from './FirstLesson'
import {recordResponse,enqueue,readingLecture,hasMastery} from '../lib/studyProfile'
import {dayKey} from '../lib/coach'
import {passed} from '../lib/firstLesson'
import {questionKey} from '../lib/practiceLog'

export function ReviewQueue(){
  const {ws,activeNotebookId:book,mutateWs}=useXunye()
  const [dueOnly,filter]=usePreference('due',book,false)
  const [queue,setQueue]=usePreference<string[]>('queue',book,[])
  const pace=ws.learn?.profile?.pace
  const [values,change]=useState<string[]>([])
  const [graded,mark]=useState<boolean>()
  const pt=ws.study?.pack?.ptpack
  if(!pt)return null
  const profile=ws.learn?.profile
  const mastered=profile?pt.lecture.sections.filter(s=>hasMastery(profile,pt.meta.id+'#'+s.id,pt)).length:0
  const log=ws.learn?.log??[]
  const wrong=new Set<string>()
  for(const e of log)if(e.k==='try'&&e.mode==='num'){
    if(e.ok===0)wrong.add(e.itemId)
    else if(e.ok===1)wrong.delete(e.itemId)
  }
  const due=pt.lecture.sections.filter(section=>(nodeView(log,section.id,{exam:ws.learn?.exam}).due??Infinity)<=Date.now())
  const eligible=pt.items.filter(q=>wrong.has(q.id)&&q.kind!=='open'&&(!dueOnly||due.some(s=>s.id===q.section)))
  const q=pt.items.find(q=>q.id===queue[0])
  function next(ids:string[]){
    setQueue(ids);change([]);mark(undefined)
  }
  return <details className="vn-review" open={q?true:undefined}>
    <summary data-queue-toggle>错题重练 · {queue.length||eligible.length} 题{pace?' · '+pace.label:''}</summary>
    {profile&&<p className="t-meta">闭卷、无提示，换题独立做对 · {mastered} / {pt.lecture.sections.length} 节</p>}
    {pace&&<p className="t-meta">导学计划 · {pace.label}，首次复查间隔 {pace.gap} 天</p>}
    {q?<div>
      <Answer key={q.id} q={q} pack={pt} change={change} values={values} locked={graded!==undefined}/>
      {graded!==undefined&&<><p>{graded?'这次做对了。':'对照解析，下次再试。'}</p>{!graded&&<Solution q={q}/>}</>}
      <div className="vn-actions">
        {graded===undefined?<button type="button" data-queue-grade className="btn btn-primary" disabled={!complete(q,values)} onClick={()=>{
          const ok=passed(q,values)
          mark(ok)
          const t=Date.now(),id=crypto.randomUUID()
          mutateWs(prev=>{
            const learn=recordResponse(prev.learn,pt,q,values,ok,{id,timestamp:t,source:'复查',lectureOpen:readingLecture(),hintUsed:false})
            const updated=addEvent(learn,{id,t,k:'try',q:questionKey(q.section,q.stem),
              itemId:q.id,n:q.section,lv:q.level,mode:'num',ok:ok?1:0,aidMask:AID.example})
            const when=nodeView(updated.log,q.section,{exam:updated.exam}).due
            return {...prev,learn:when?enqueue(updated,pt.meta.id+'#'+q.section,dayKey(when),t):updated}
          })
        }}>核对答案</button>:<button type="button" className="btn btn-primary" onClick={()=>next(queue.slice(1))}>{queue.length===1?'完成重练':'下一题'}</button>}
        <button type="button" className="btn-link" onClick={()=>next([])}>结束本组</button>
      </div>
    </div>:<div className="vn-row">
      <label><input type="checkbox" data-only-due checked={dueOnly} onChange={e=>filter(e.target.checked)}/> 只看待复习</label>
      {eligible.length?<button type="button" className="btn" data-start-queue onClick={()=>next(eligible.map(q=>q.id))}>重练 {eligible.length} 题</button>:
        <span className="t-meta">{dueOnly?'今天没有到期的错题':'暂无待重练的错题'}</span>}
    </div>}
  </details>
}
