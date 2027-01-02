import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useXunye } from '../state/XunyeContext';
import { activeNode, guideState, lessonTurn, makeGuide, markLabel, nodeChanged, refreshSections, type Depth, type Guide } from '../lib/guide';
import { pretestMarks, type PreQuestion } from '../lib/guideProgress';
import { isQuizAnswerAnswered } from '../lib/quiz';
import type { QuizAnswer } from '../lib/types';
import { CheckInput } from './GuideCheck';
import { lessonStart, revealLesson } from '../lib/lessonPosition';
import { writeView } from '../lib/view';

export function returnToGuide(focus=false,automatic=false) {
  requestAnimationFrame(()=>{
    const element=document.querySelector<HTMLElement>('[data-guide-current], [data-start-section], [data-guide-setup]');
    if(!element)return;
    if(automatic && document.querySelector('dialog[open]'))return;
    const start=lessonStart(element);
    if(element.hasAttribute('data-guide-current'))revealLesson(start);
    else element.scrollIntoView({block:'nearest'});
    if(focus && !(automatic && document.activeElement?.matches('.qa-textarea,[data-drill-input]'))){
      const action=start.querySelector<HTMLElement>('[data-drill-open],[data-drill-input]');
      if(action){action.focus({preventScroll:true});return}
      const target=element.querySelector<HTMLElement>('input:checked')??
        element.querySelector<HTMLElement>('input:not(:disabled),button:not(:disabled)')??element;
      target.focus({preventScroll:true});
    }
  });
}

export function GuideStart({close,sources}:{close:()=>void;sources:()=>void}) {
  const {ws,docs,qaPending,teach,pretest,mutateWs}=useXunye();
  const [depth,setDepth]=useState<Depth>('brief');
  const [questions,setQuestions]=useState<PreQuestion[]>([]);
  const [answers,setAnswers]=useState<QuizAnswer[]>([]);
  const [asked,setAsked]=useState<Guide>();
  const selected=useMemo(()=>docs.filter(d=>ws.checkedDocIds.includes(d.id)),[docs,ws.checkedDocIds]);
  const route=useMemo(()=>{
    try{return {guide:makeGuide(selected,depth)}}catch(e){return {error:(e as Error).message}}
  },[selected,depth]);
  const guide=route.guide;
  useLayoutEffect(()=>{returnToGuide(true)},[]);
  useEffect(()=>{setQuestions([]);setAnswers([]);setAsked(undefined)},[guide]);
  const confirmReset=()=>!ws.guide||window.confirm('重新开始会清掉原路线的学习标记，对话保留。继续吗？');
  const busy=!!qaPending;
  return <section className="guide-start" data-guide-setup tabIndex={-1} aria-label="带学起步卡">
    <div className="guide-spread"><h2 className="t-section">{questions.length?'先测一下':'带我学'}</h2>
      <button className="icon-btn" aria-label="关闭带学起步卡" disabled={busy} onClick={close}>×</button></div>
    {asked&&questions.length ? <form onSubmit={event=>{
      event.preventDefault();
      const marked=pretestMarks(asked,questions,answers);
      mutateWs(prev=>({...prev,guide:marked}));
      close();returnToGuide(true);
    }}>
      {questions.map(({nodeId,question},i)=><CheckInput key={nodeId} question={question} value={answers[i]??''}
        change={value=>setAnswers(old=>{const next=old.slice();next[i]=value;return next})}/>)}
      <button type="submit" className="btn btn-primary"
        disabled={!questions.every((q,i)=>isQuizAnswerAnswered(q.question,answers[i]))}>对答案，查看路线</button>
    </form> : <>
      <div className="guide-spread"><span>范围　已勾选的 {selected.length} 份资料{guide&&' · 约 '+guide.nodes.length+' 节'}</span>
        <button className="btn-link" disabled={busy} onClick={sources}>去左栏改</button></div>
      <div className="lesson-actions">深浅
        <div role="group" className="setting-segments" aria-label="讲解深浅">
          <button aria-pressed={depth==='brief'} disabled={busy} onClick={()=>setDepth('brief')}>精简</button>
          <button aria-pressed={depth==='full'} disabled={busy} onClick={()=>setDepth('full')}>详细</button>
        </div>
      </div>
      {route.error && <p role="status">{route.error}</p>}
      <div className="lesson-actions">
        <button className="btn btn-primary" data-guide-begin disabled={busy||!guide}
          onClick={async()=>{if(guide&&confirmReset()){await teach(guide);close();returnToGuide(true)}}}>开始</button>
        <button className="btn-link" disabled={busy||!guide} onClick={async()=>{
          if(!guide||!confirmReset())return;
          const found=await pretest(guide);
          if(found.length){setAsked(guide);setQuestions(found)}
        }}>先测一下</button>
        <button className="btn-link" disabled={busy||!guide} onClick={async()=>{
          if(guide&&confirmReset()){await teach(guide,{testFirst:true});close();returnToGuide(true)}
        }}>这节我会，直接考</button>
      </div>
    </>}
  </section>;
}

export function GuideBar({restart,onCoach}:{restart:()=>void;onCoach?:()=>void}) {
  const {ws,docs,qaPending,mutateWs,teach,showToast,followSection}=useXunye();
  const guide=ws.guide,node=activeNode(ws);
  const dialog=useRef<HTMLDialogElement>(null);
  const [edit,setEdit]=useState('');
  const current=node&&lessonTurn(ws,node);
  const busy=!!qaPending;
  useEffect(()=>{
    if(guide && !guide.paused && current && ws.qaTurns.at(-1)?.id===current.id && !busy)returnToGuide(true,true);
  },[current?.id,busy]);
  if(!guide||!node)return null;
  const index=guide.nodes.indexOf(node),count=guide.nodes.length;
  const position=(index+1)+'/'+count;
  const hasAside=!!current && current!==ws.qaTurns.at(-1);
  const changed=nodeChanged(node,docs);
  function update(next:Guide) {mutateWs(prev=>({...prev,guide:next}))}
  function pause(){
    dialog.current?.close();
    if(guide)update({...guide,paused:true});
  }
  function jump(id:string){
    if(!guide)return;
    dialog.current?.close();
    const target=guide.nodes.find(n=>n.id===id);
    if(target)followSection(target);
    update({...guide,at:id,paused:false});
    returnToGuide(true);
  }
  const coachAction=guide.plan
    ? <button type="button" className="btn-link" data-coach-enter title="切换到导师带练" disabled={busy} onClick={()=>writeView('coach')}>回到带练</button>
    : onCoach
      ? <button type="button" className="btn-link" data-coach-replan disabled={busy} onClick={onCoach}>按考试时间重排</button>
      : null;
  if(guide.paused)return <div className="guide-bar">
    <button className="btn-link" disabled={busy} onClick={()=>jump(node.id)}>
      {ws.study?.pack&&!guide.nodes.some(n=>n.doneAt)&&!current?'开始带学 · 0/'+count:'继续带学 · '+node.title+' '+position}
    </button>
    {coachAction}
  </div>;
  return <>
    <div className="guide-bar">
      <span className="guide-progress" style={{width:(index+1)/count*100+'%'}}/>
      <span className="guide-name"><b>{node.title}</b><span className="mono">{position}</span></span>
      {coachAction}
      <button className="btn-link" data-guide-route disabled={busy} onClick={()=>dialog.current?.showModal()}>路线</button>
      <button className="btn-link guide-pause" disabled={busy} onClick={pause}>暂停</button>
      {hasAside && <button className="btn-link" disabled={busy} onClick={()=>returnToGuide(true)}>接着学</button>}
    </div>
    <dialog className="popover guide-route" ref={dialog} aria-label="带学路线" onClose={()=>setEdit('')}>
      <div className="guide-spread"><h2 className="t-section">带学路线</h2>
        <button className="icon-btn" aria-label="关闭路线" onClick={()=>dialog.current?.close()}>×</button></div>
      {guide.nodes.map((n,i)=><div className="guide-route-row" key={n.id} data-current={n.id===node.id||undefined}>
        {edit===n.id ? <form onSubmit={event=>{
          event.preventDefault();
          const title=String(new FormData(event.currentTarget).get('title')??'').trim();
          if(title){update({...guide,nodes:guide.nodes.map(it=>it===n?{...it,title}:it)});setEdit('')}
        }}>
          <input className="input" autoFocus name="title" aria-label="节名" maxLength={80} defaultValue={n.title}/>
          <button className="btn-link" type="submit">保存</button></form> : <>
          <button onClick={()=>jump(n.id)}><span>{i+1}　{n.title}{(n.lesson?.drill||lessonTurn(ws,n)?.drill) && <span className="drill-tag">例题</span>}</span>
            <small>{nodeChanged(n,docs)?'原文已更新，建议重学':n.id===node.id&&current&&!n.mark?'学习中':markLabel(n)}</small></button>
          <button className="btn-link" aria-label={'改名 '+n.title} onClick={()=>setEdit(n.id)}>改名</button>
        </>}
      </div>)}
      <div className="lesson-actions"><button className="btn-link" onClick={pause}>暂停</button>
        <button className="btn-link" onClick={()=>{dialog.current?.close();restart()}}>重新开始</button></div>
    </dialog>
    {!busy && (changed||guideState(ws,node)==='start') && <div className="lesson-actions guide-launch" data-start-section>
      {changed ? <><span>原文已更新，建议重学</span>
        <button className="btn" onClick={()=>{
          try{update(refreshSections(guide,node,docs))}
          catch(err){showToast((err as Error).message)}
        }}>只重排已更新的资料</button>
        <button className="btn-link" onClick={restart}>重新选范围</button></> :
      <>
        <button className="btn btn-primary" onClick={async()=>{await teach(guide);returnToGuide(true)}}>
          {current?.aborted?'重讲这一节':'开始这一节'}</button>
        <button className="btn-link" onClick={async()=>{await teach(guide,{testFirst:true});returnToGuide(true)}}>这节我会，直接考</button>
        <button className="btn-link" onClick={()=>dialog.current?.showModal()}>查看路线</button>
      </>}
    </div>}
  </>;
}

/** 有路线、还没有任何对话时的首页。课程包导入后先看到这里。 */
export function GuideWelcome({ask}:{ask:()=>void}) {
  const {ws,activeNotebook,qaPending,teach,viewport}=useXunye();
  const guide=ws.guide,node=activeNode(ws);
  if(!guide||!node)return null;
  const tip=ws.study?.tip||ws.study?.pack?.note;
  const shown=viewport.width<=600?5:6;
  const count=guide.nodes.length,ready=guide.nodes.filter(n=>n.lesson).length,index=guide.nodes.indexOf(node);
  return <div className="qa-empty" data-welcome="course">
    <h1 className="t-title qa-empty-title">{activeNotebook.name}</h1>
    <p className="t-body qa-empty-desc">共 {count} 节{ready===count?'，讲解都已备好，断网也能学':ready?`，${ready} 节已备好讲解`:''}。</p>
    {tip && <p className="t-body qa-empty-desc" data-author-note>学习建议　{tip}</p>}
    {guide.paused&&<div className="qa-welcome-actions">
      <button type="button" className="btn btn-primary" data-course-begin disabled={!!qaPending}
        onClick={async()=>{await teach(guide);returnToGuide(true)}}>从第 {index+1} 节开始</button>
      <button type="button" className="btn" onClick={ask}>先自己问</button>
    </div>}
    <ol className="course-outline">{guide.nodes.slice(0,shown).map(n=><li key={n.id}>{n.title}</li>)}</ol>
    {count>shown&&<p className="t-meta">后面还有 {count-shown} 节</p>}
    {ws.study?.pack?.license && <p className="t-meta qa-empty-desc" data-course-license>{ws.study.pack.license}</p>}
  </div>;
}
