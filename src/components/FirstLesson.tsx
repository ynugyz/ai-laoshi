import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {useXunye} from '../state/XunyeContext'
import {firstLesson,diagnosis,passed,plans,recordClosed,schedule,type Pace} from '../lib/firstLesson'
import {usePreference} from '../lib/preferences'
import {type Problem,type PTPack} from '../lib/ptpack'
import {type Guide,lessonTurn} from '../lib/guide'
import {recordResponse,annotate,emptyProfile,enqueue} from '../lib/studyProfile'
import {daysFrom} from '../lib/learn'
import {dayKey,buildDay} from '../lib/coach'
import {isSafeReflection} from '../lib/reflect'
import {writeView} from '../lib/view'
import {MathText} from './MathText'
import {TopicReview} from './SectionStudy'
import {Feedback} from './Feedback'

export function Welcome({finish}:{finish:()=>void}){
  return <section className="vn-welcome" data-welcome-site>
    <p className="t-meta">艾老师 · Teacher Ai</p>
    <h1>把一门课变成陪你做题的老师</h1>
    <p>选一门课，先看知识点再做题。答错了，写下刚才的想法，再合上讲义换题验证。</p>
    <p className="t-meta">无需登录或模型 Key，学习记录保存在本机。</p>
    <div className="vn-actions"><button className="btn btn-primary" data-welcome-start onClick={finish}>开始选课</button>
      <button className="btn-link" data-welcome-skip onClick={finish}>跳过</button></div>
  </section>
}

export function Answer({pack,q,values,change,locked=false}:{pack:PTPack;q:Problem;values:string[];change:(v:string[])=>void;locked?:boolean}){
  const labels=Array.isArray(q.params.labels)?q.params.labels:[]
  return <fieldset disabled={locked} data-entry-question={q.id} className="vn-question">
    <legend><MathText text={q.stem}/></legend>
    {q.kind==='single'?q.options?.map((text,i)=>{
      const letter=String.fromCharCode(65+i)
      return <button key={letter} data-pick={letter} type="button" aria-pressed={values[0]===letter}
        onClick={()=>change([letter])}><b>{letter}</b><span><MathText text={text}/></span></button>
    }):Array.from({length:q.kind==='multi'?q.answers.length:1},(_,i)=>
      <label key={i}>{labels[i]||'第 '+(i+1)+' 空'}
        <input className="input" autoComplete="off" value={values[i]??''} maxLength={400}
          onChange={e=>{const copy=values.slice();copy[i]=e.target.value;change(copy)}}/>
      </label>)}
    <Feedback pack={pack} question={q}/>
  </fieldset>
}
export function complete(q:Problem,v:string[]){
  return Array.from({length:q.kind==='multi'?q.answers.length:1},(_,i)=>v[i]?.trim()).every(Boolean)
}
export function Solution({q}:{q:Problem}){
  return <div className="vn-solution"><strong>解题思路</strong>
    {q.solution.map((s,i)=><p key={i}><MathText text={s.step+' '+s.why}/></p>)}
    <p>参考答案　<MathText text={q.answers.join('，')}/></p></div>
}

type CourseRequest={id:string;section:string;direct?:boolean;replay?:boolean;fromBrowse?:boolean}
export function FirstLesson(){
  const {ws,mutateWs,teach,followSection,notebookSwitching,ready,activeNotebookId}=useXunye()
  const [request,set]=useState<CourseRequest>()
  const pt=ws.study?.pack?.ptpack
  const guide=ws.guide
  const current=pt&&request?.id===pt.meta.id?request:undefined
  const [seen,mark]=usePreference('tour',pt?.meta.id??'',false)
  useEffect(()=>{
    const open=(e:Event)=>set((e as CustomEvent<CourseRequest>).detail)
    window.addEventListener('open-chapter',open)
    return ()=>window.removeEventListener('open-chapter',open)
  },[])
  function enter(section:string,pace?:Pace){
    if(!guide)return
    const days=pace?.days??guide.plan?.days??0
    const ids=buildDay(guide,{days,goal:'base'})
    const plan={v:1 as const,day:dayKey(Date.now()),days,goal:'base' as const,ids:[section,...ids.filter(id=>id!==section)]}
    const next:Guide={...guide,at:section,plan,paused:false}
    writeView('coach')
    mutateWs(prev=>({...prev,guide:next}))
    const node=next.nodes.find(n=>n.id===section)
    if(node&&!lessonTurn({...ws,guide:next},node))void teach(next)
    else if(node)followSection(node)
  }
  const available=!!pt&&ready&&!notebookSwitching&&!!guide
  // An explicit chapter choice from the in-course picker goes straight to the lesson.
  const lesson=pt&&!current?.fromBrowse&&firstLesson(pt,current?.section)
  useEffect(()=>{
    if(!available||!current||(!seen&&lesson)||current.replay&&lesson)return
    if(current.fromBrowse&&!seen)mark(true)
    set(undefined)
    if(current.direct)enter(current.section)
  },[available,current,seen,pt])
  if(!available||!pt||!lesson||seen&&!current?.replay)return null
  return <TutorDialog key={activeNotebookId} pt={pt} lesson={lesson} finish={(action,pace)=>{
    mark(true);set(undefined)
    if(action==='lecture'||action==='plan'||current?.direct)enter(current?.section??lesson.entry.section,pace)
  }}/>
}

function TutorDialog({pt,lesson,finish}:{pt:PTPack;lesson:NonNullable<ReturnType<typeof firstLesson>>;
  finish:(action:'skip'|'lecture'|'plan',pace?:Pace)=>void}){
  const {mutateWs,ws}=useXunye()
  const {entry,retry,closed}=lesson
  const topic=pt.lecture.sections.find(s=>s.id===entry.section)!
  const [consulted,consult]=useState(false)
  const dialog=useRef<HTMLDialogElement>(null)
  const [step,go]=useState(1)
  const [pick,choose]=useState<string[]>([])
  const [thought,write]=useState('')
  const [shared,share]=useState(false)
  const [warn,warning]=useState('')
  const [attempt,answer]=useState<string[]>([])
  const [checked,check]=useState(false)
  const [answers,respond]=useState<string[][]>([[],[]])
  const [score,grade]=useState<number>()
  const [attemptId]=useState(()=>crypto.randomUUID())
  const [pace,select]=useState<Pace>(plans[1])
  const [minutes,setMinutes]=useState(String(ws.learn?.profile?.dailyMinutes??''))
  const [exam,setExam]=useState(ws.learn?.profile?.examDate??'')
  const sectionRef=pt.meta.id+'#'+entry.section
  function record(q:Problem,values:string[],suffix:string,hint=false){
    const timestamp=Date.now()
    mutateWs(prev=>({...prev,learn:recordResponse(prev.learn,pt,q,values,passed(q,values),{
      id:attemptId+suffix,timestamp,lectureOpen:suffix==='-start'&&consulted,hintUsed:hint||(suffix==='-start'&&consulted),source:'导学'
    })}))
  }
  function notStudied(){
    const timestamp=Date.now()
    mutateWs(prev=>{
      const learn=prev.learn??{v:1 as const,log:[]}
      const profile=learn.profile??emptyProfile()
      const event={id:attemptId,sectionRef,itemId:entry.id,timestamp}
      return {...prev,learn:{...learn,profile:{...profile,notStudied:[...profile.notStudied,event]}}}
    })
    finish('lecture')
  }
  const mistake=pick.length?diagnosis(pt,entry,pick[0]):undefined
  useLayoutEffect(()=>{
    const el=dialog.current!
    el.showModal()
    return ()=>el.close()
  },[])
  useLayoutEffect(()=>{dialog.current?.scrollTo(0,0);dialog.current?.focus()},[step,shared])
  function submitThought(){
    if(!isSafeReflection(thought))return warning('请用一句话写下判断依据，别写个人信息或密钥。')
    mutateWs(prev=>prev.learn?{...prev,learn:annotate(prev.learn,attemptId+'-start',thought)}:prev)
    share(true)
  }
  function submitClosed(){
    if(score!==undefined)return
    const now=Date.now()
    grade(closed.filter((q,i)=>passed(q,answers[i])).length)
    closed.forEach((q,i)=>record(q,answers[i],'-closed-'+i))
    mutateWs(prev=>({...prev,learn:enqueue(recordClosed(prev.learn,closed,answers,now,attemptId),sectionRef,dayKey(daysFrom(now,1)),now)}))
  }
  function save(){
    const now=Date.now()
    mutateWs(prev=>{
      const timed=schedule(prev.learn,attemptId,pace,now)
      const profile={...(timed.profile??emptyProfile()),examDate:exam||null,dailyMinutes:minutes?Number(minutes):null,pace,goalUpdatedAt:now}
      const learn=enqueue({...timed,exam:exam||timed.exam,profile},sectionRef,dayKey(daysFrom(now,pace.gap)),now)
      return {...prev,learn}
    })
    finish('plan',pace)
  }
  return <dialog ref={dialog} className="public-dialog tutor-dialog" data-tutor-step={step} aria-label="首次带练" tabIndex={-1}
    onCancel={e=>{e.preventDefault();finish('skip')}}>
    <header className="vn-row"><span className="t-meta">课包带练 · {step} / 5</span>
      <button className="btn-link" data-skip-tour onClick={()=>finish('skip')}>跳过导学</button></header>
    {step===1&&<>
      <p>{pt.meta.title}</p><h2>先看要点，再试一道题。</h2>
      <p>这是课包里预写的带练，没有真人或实时 AI 在答。无需模型 Key。</p>
      <TopicReview section={topic} initiallyOpen/>
      <button className="btn btn-primary" data-begin-tour onClick={()=>go(2)}>试一道题</button></>}
    {step===2&&<>
      <TopicReview section={topic} onConsult={()=>consult(true)}/>
      <h2>你会选哪一个？</h2>
      <Answer pack={pt} q={entry} values={pick} change={choose}/>
      <div className="vn-actions"><button className="btn btn-primary" data-entry-judge disabled={!pick.length} onClick={()=>{record(entry,pick,'-start');go(passed(entry,pick)?4:3)}}>对答案</button>
        <button className="btn-link" data-not-yet onClick={notStudied}>还没学过，先看讲义</button></div></>}
    {step===3&&!shared&&<>
      <h2>你根据哪句话判断的？</h2>
      {mistake?<p data-possible>可能是这里　<MathText text={mistake.wrong_idea}/></p>:<p>这次选错了，先回想题干里的条件。</p>}
      <p className="t-meta">离线版读不懂这句话，只替你记在本机，不判分。整站备份会包含原文。</p>
      <textarea aria-label="我的判断依据" className="textarea" rows={3} data-thought value={thought} onChange={e=>write(e.target.value)} maxLength={400}/>
      {warn&&<p role="alert">{warn}</p>}
      <button className="btn btn-primary" data-thought-save disabled={!thought.trim()} onClick={submitThought}>记下来，看解析</button></>}
    {step===3&&shared&&<>
      <h2>换一道，看看同一条规则还能不能用</h2>
      <Solution q={entry}/>
      <p>过关标准　<MathText text={mistake?.mastered_when??'能说明判断依据，再不看讲义独立做对两问。'}/></p>
      <Answer pack={pt} q={retry} values={attempt} change={answer} locked={checked}/>
      {checked?<><p role="status">{passed(retry,attempt)?'这道做对了。':'再核对这一步。'}</p>
        {!passed(retry,attempt)&&<Solution q={retry}/>}
        <button className="btn btn-primary" data-close-book onClick={()=>go(4)}>合上讲义，做两问</button></>:
        <button className="btn btn-primary" data-retry-judge disabled={!complete(retry,attempt)} onClick={()=>{record(retry,attempt,"-retry",true);check(true)}}>核对这道题</button>}</>}
    {step===4&&<>
      <h2>闭卷做两问</h2>
      <p>{!shared?'第一题答对了，还不算真懂。':''}讲义已收起，两问都对才记一次独立做对。</p>
      {closed.map((q,i)=><div key={q.id}><b>第 {i+1} 问</b>
        <Answer pack={pt} q={q} values={answers[i]} change={v=>respond(answers.map((row,j)=>i===j?v:row))} locked={score!==undefined}/>
        {score!==undefined&&!passed(q,answers[i])&&<Solution q={q}/>}</div>)}
      {score===undefined?<button className="btn btn-primary" data-closed-judge disabled={!closed.every((q,i)=>complete(q,answers[i]))} onClick={submitClosed}>提交两问</button>:
        <><p role="status" data-closed-score>{score} / 2 · {score===2?'已记一次独立做对，稍后再复查。':'还不稳，已记下待复查。'}</p>
        <button className="btn btn-primary" data-to-plan onClick={()=>go(5)}>排复习计划</button></>}</>}
    {step===5&&<>
      <h2>离考试还有多久？</h2>
      <div className="vn-actions">{plans.map(p=><button key={p.label} className="btn" aria-pressed={pace===p} data-pace={p.days} onClick={()=>select(p)}>{p.label}</button>)}</div>
      <p>{pace.days?'先按 '+pace.days+' 天安排':'按日常节奏安排'}，{pace.gap} 天后复查这两问所在的小节。</p>
      <div className="vn-target">
        <label>考试日期（选填）<input className="input" type="date" data-exam-date value={exam} onChange={e=>setExam(e.target.value)}/></label>
        <label>每天可用分钟（选填）<input className="input" type="number" min="1" max="1440" data-minutes value={minutes} onChange={e=>setMinutes(e.target.value)}/></label>
      </div>
      <button className="btn btn-primary" data-save-pace disabled={!!minutes&&(!Number.isInteger(+minutes)||+minutes<1||+minutes>1440)} onClick={save}>保存计划，开始学习</button></>}
  </dialog>
}
