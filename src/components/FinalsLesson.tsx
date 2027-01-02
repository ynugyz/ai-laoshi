import {usePreference} from '../lib/preferences';
import {useContext, useId, useRef, useState, type ReactNode} from 'react';
import type {ConceptLesson, FinalsQuestion, RecallTask, LexicalCard} from '../lib/conceptTypes';
import {chooseFinal, gradeFinal, type PracticeRecord} from '../lib/finalsPractice';
import {StudyPrefsContext} from '../state/StudyPrefsContext';
import {MathText} from './MathText';
import type {DrillInkDrawer} from './DrillLesson';
import '../styles/finals.css';

type Pane = NonNullable<PracticeRecord['pane']>;
type Save = (patch: Partial<PracticeRecord>) => void;

const labels={single:'单选',multiple:'多选',judge:'判断'};
const letters='ABCDEF';
const markLabel={hit:'选对',omitted:'漏选',extra:'误选',excluded:'排除正确'};

function Stepper({total,index,select,label}:{total:number;index:number;select:(n:number)=>void;label:string}){
  return <div className="fin-stepper">
    <button type="button" className="btn-link" data-finals-prev disabled={!index} onClick={()=>select(index-1)}>← 上一{label}</button>
    <span className="mono">{index+1} / {total}</span>
    <button type="button" className="btn-link" data-finals-next disabled={index+1>=total} onClick={()=>select(index+1)}>下一{label} →</button>
  </div>;
}

function Practice({question:q,rec,save,onGrade,passage}:{question:FinalsQuestion;rec?:PracticeRecord;save:Save;onGrade:(pass:boolean)=>void;passage?:string}){
  const [review,setReview]=useState(false);
  const [pick,setPick]=useState(rec?.pick??'');
  const spell=/^E0(?:5[1-9]|60)$/.test(q.code);
  const [typed,setTyped]=useState(rec?.text??'');
  const [showChoices,setShowChoices]=useState(!spell||!!rec?.pick);
  const [unmatched,setUnmatched]=useState(false);
  const marked=review?gradeFinal(q,pick):null;
  const many=q.type==='multiple';
  function submit(letters=pick){
    const result=gradeFinal(q,letters);
    if(!result.valid||review)return;
    setPick(letters);
    save({last:letters,pick:'',solved:result.pass,tries:(rec?.tries??0)+1,missed:(rec?.missed??0)+(result.pass?0:1)});
    setReview(true);
    onGrade(result.pass);
  }
  return <div className="fin-panel" data-finals-question={q.code}>
    <div className="fin-kicker"><strong>{labels[q.type]}</strong>
      <span>{many?'选全且不多选才算对':rec?.tries?'已练 '+rec.tries+' 次':'选好后再核对'}</span>
    </div>
    {passage&&<div className="fin-passage" data-finals-passage>{passage}</div>}
    <h3 className="fin-stem"><MathText text={q.stem}/></h3>
    {spell&&!review&&<form className="fin-spell" data-finals-spell onSubmit={e=>{
      e.preventDefault();
      const value=typed.trim().toLowerCase();
      if(!value)return;
      const row=q.options.findIndex(o=>o.text.toLowerCase()===(q.code==='E054'&&value==='standardise'?'standardize':value));
      setShowChoices(true);
      if(row<0){setUnmatched(true);return}
      setUnmatched(false);
      submit(letters[row]);
    }}>
      <label>先试着拼写
        <input aria-label="填写词形" type="text" autoComplete="off" autoCapitalize="off" spellCheck={false}
          maxLength={64} value={typed} onChange={e=>{setTyped(e.target.value);setUnmatched(false);save({text:e.target.value})}}/>
      </label>
      <div className="fin-meta">
        <button type="submit" className="btn" disabled={!typed.trim()}>核对拼写</button>
        {!showChoices&&<button data-finals-expand type="button" className="btn-link" onClick={()=>setShowChoices(true)}>看选项</button>}
      </div>
      {unmatched&&<p role="status">这个词没有匹配到备选词形。本次不计分，请对照下方选项再选。</p>}
    </form>}
    {showChoices&&<div className="fin-options" role="group" aria-label={many?'可选多项':'选择一项'}>
      {q.options.map((o,i)=>{
        const ch=letters[i],chosen=pick.includes(ch),mark=marked?.marks[i];
        return <div key={ch} className="fin-item" data-mark={mark}>
          <button type="button" aria-pressed={chosen} aria-disabled={review} data-finals-choice={ch}
            onClick={()=>{
              if(review)return;
              const next=chooseFinal(q,pick,ch);
              setPick(next);save({pick:next});
            }}>
            <span className={many?'fin-letter many':'fin-letter'}>{ch}</span>
            <span><MathText text={o.text}/></span>
          </button>
          {mark&&<div className="fin-reason" data-finals-reason>
            <b>{markLabel[mark]}</b> <MathText text={o.reason}/>
          </div>}
        </div>;
      })}
    </div>}
    {showChoices&&(!review?<button type="button" className="btn btn-primary" data-finals-grade disabled={!pick} onClick={()=>submit()}>核对选择</button>:
      <div className="fin-verdict" data-finals-result={marked?.pass?'right':'wrong'} role="status">
        <b>{marked?.pass?'本题答对':'再看一遍选项的依据'}</b>
        <button type="button" className="btn-link" data-finals-retry onClick={()=>{setPick('');setReview(false);setTyped('');setShowChoices(!spell)}}>重新作答</button>
      </div>)}
  </div>;
}

function Recall({task,rec,save}:{task:RecallTask;rec?:PracticeRecord;save:Save}){
  const [shown,show]=useState(false);
  const [draft,setDraft]=useState(rec?.text??'');
  const [checked,setChecked]=useState(rec?.checked??'');
  const count=draft.trim()?draft.trim().split(/\s+/).length:0;
  return <section className="fin-panel" data-finals-task={task.code}>
    <div className="fin-kicker"><strong>闭卷自检</strong><span>按要点自查，不按字面判分</span></div>
    <h3 className="fin-stem">{task.prompt}</h3>
    <textarea rows={6} value={draft} aria-label="闭卷草稿" placeholder="先凭记忆写下要点，也可以口述后再对照。" maxLength={4096}
      onChange={e=>{const text=e.target.value;setDraft(text);save({text})}}/>
    <div className="fin-meta"><span>{/^E(09[89]|100)$/.test(task.code)?count+' 词':draft.trim().length+' 字符'} · 随本保存</span>
      <button className="btn-link" type="button" data-finals-show aria-expanded={shown} onClick={()=>show(!shown)}>
        {shown?'收起参考':'展开要点，逐项自查'}</button>
    </div>
    {shown&&<div className="fin-points">
      {task.points.map((p,i)=><label key={p.cue}>
        <input type="checkbox" checked={checked.includes(letters[i])} onChange={e=>{
          const next=e.target.checked?checked+letters[i]:checked.replace(letters[i],'');
          setChecked(next);save({checked:next});
        }}/>
        <span><b>{p.cue}</b>{p.model}</span>
      </label>)}
      <p role="status">自查完成 {checked.length} / {task.points.length} · 勾选自己写到或说清的部分</p>
    </div>}
  </section>;
}

type MemoryCard=LexicalCard & {prompt?:string};
function Word({word,rec,save}:{word:MemoryCard;rec?:PracticeRecord;save:Save}){
  const [flipped,flip]=useState(false);
  return <section className="fin-panel" data-finals-word>
    <div className="fin-kicker"><strong>{word.prompt?'提取练习':'词义辨析'}</strong><span>{rec?.recalled===true?'已记住':rec?.recalled===false?'待复习':word.prompt?'先闭卷说一遍':'先回想意思和搭配'}</span></div>
    {word.prompt&&<p data-finals-memory>{word.prompt}</p>}
    <h3 className="fin-term">{word.term}</h3>
    <button type="button" className="btn" aria-expanded={flipped} data-finals-flip onClick={()=>flip(!flipped)}>{flipped?'收起参考':word.prompt?'翻面看要点':'看释义和例句'}</button>
    {flipped&&<div className="fin-points">
      <p><b>{word.part}</b> {word.meaning}</p>
      {word.example&&<p lang="en">{word.example}</p>}
      <p>{word.clue}</p>
      <div className="fin-meta"><button className="btn-link" type="button" data-finals-again onClick={()=>save({recalled:false})}>再认一次</button>
      <button className="btn btn-primary" type="button" data-finals-known onClick={()=>save({recalled:true})}>我能复述</button></div>
    </div>}
  </section>;
}

export default function FinalsLesson({lesson,drillOnly,children,onPass,onMiss,ink:Ink}:{
  ink?:typeof DrillInkDrawer;
  lesson:ConceptLesson;drillOnly?:boolean;children:ReactNode;onPass?:()=>void;onMiss?:()=>void;
}){
  const unit=lesson.finals!;
  const inkId=useId();
  const [inkOpen,setInkOpen]=useState(false);
  const root=useRef<HTMLDivElement>(null);
  const book=useContext(StudyPrefsContext);
  const records=book?.prefs?.finals;
  const prefix=lesson.nodeId+'/';
  const record=(key:string)=>records?.[prefix+key];
  const save=(key:string,patch:Partial<PracticeRecord>)=>{
    const old=record(key);
    if(book?.packId===lesson.packId)book.change({finals:{[prefix+key]:{...old,...patch,at:Math.max(Date.now(),(old?.at??0)+1)}}});
  };
  const tabs:{name:Pane;label:string}[]=[{name:'read',label:'讲解'},{name:'practice',label:'练习'}];
  const deck:MemoryCard[]=unit.words??(unit.focus?[{
    prompt:'说出两种容易混淆的表述，再解释它们的判断依据。',
    term:unit.focus[1],part:'易混点 '+unit.focus[0],meaning:unit.focus[2],example:'',clue:lesson.masteryBoundary,
  }]:unit.tasks?.length?unit.tasks[0].points.map((point,i)=>({
    prompt:unit.tasks![0].prompt,term:'第 '+(i+1)+' 段 · '+point.cue,part:'参考',meaning:point.model,example:'',
    clue:['检查开头有没有说清对象与立场。','能否说出概念之间的关系，并用材料解释？','写出一项能实行、能复核的具体行动。'][i],
  })):[]);
  if(deck.length)tabs.push({name:'words',label:unit.words?'词卡':unit.focus?'易混卡':'记忆卡'});
  if(unit.tasks?.length)tabs.push({name:'recall',label:'闭卷自检'});
  const last=record('page');
  const [pane,setPane]=useState<Pane>(()=>drillOnly?'practice':tabs.find(t=>t.name===last?.pane)?.name??'read');
  const scope=lesson.packId+'#'+lesson.nodeId;
  const [queue,setQueue]=usePreference<number[]|undefined>('queue',scope,undefined);
  const [pos,setPos]=useState(last?.position??0);
  const [showOnly,setOnly]=usePreference('due',scope,false);
  const qs=unit.questions;
  const missed=qs.flatMap((q,i)=>record('Q'+q.code)?.solved===false?[i]:[]);
  const correct=qs.filter(q=>record('Q'+q.code)?.solved).length;
  const reviewWords=deck.flatMap((_,i)=>record('WV'+i.toString().padStart(3,'0'))?.recalled===false?[i]:[]);
  const indices=pane==='practice'&&queue?queue:pane==='words'&&showOnly&&reviewWords.length?reviewWords:undefined;
  const length=indices?.length??(pane==='words'?deck.length:pane==='recall'?unit.tasks!.length:qs.length);
  const at=Math.min(pos,length-1);
  const idx=indices?.[at]??at;
  function move(to:Pane,step=0){
    setPane(to);setPos(step);
    save('page',{pane:to,position:step});
    requestAnimationFrame(()=>root.current?.scrollIntoView({behavior:'instant',block:'start'}));
  }
  const q=qs[idx],wordKey='WV'+idx.toString().padStart(3,'0');
  const task=unit.tasks?.[idx];
  return <div className="fin-lesson" ref={root} data-finals-pane={pane}>
    <div className="fin-nav" role="group" aria-label="本节学习方式">
      {tabs.map(t=><button type="button" key={t.name} aria-pressed={pane===t.name} data-finals-tab={t.name}
        onClick={()=>{setQueue(undefined);setOnly(false);move(t.name)}}>{t.label}</button>)}
    </div>
    {pane==='read'&&<>
      {children}
      <button className="btn btn-primary" type="button" data-finals-start onClick={()=>move('practice')}>开始练习 · {qs.length} 题</button>
    </>}
    {pane==='practice'&&<>
      <div className="fin-meta"><span>已答对 {correct} / {qs.length}</span>
        <button type="button" data-finals-wrong className="btn-link" disabled={!queue&&!missed.length}
          onClick={()=>{setQueue(queue?undefined:missed);move('practice')}}>{queue?'返回全部':'重练错题 · '+missed.length}</button></div>
      <div className="fin-map" role="group" aria-label="题号与作答状态">
        {(indices??qs.map((_,i)=>i)).map((actual,i)=>{
          const item=qs[actual],r=record('Q'+item.code);
          const state=r?.solved===true?'已答对':r?.solved===false?'待重练':r?.pick?'有草稿':'未作答';
          return <button type="button" key={item.code} data-finals-jump={item.code} data-status={state}
            aria-label={'第 '+(actual+1)+' 题，'+state} aria-current={at===i?'step':undefined}
            onClick={()=>move('practice',i)}>{actual+1}</button>;
        })}
      </div>
      <Practice key={(queue?'retry':'all')+q.code} rec={record('Q'+q.code)} question={q} passage={unit.passage} save={p=>save('Q'+q.code,p)}
        onGrade={pass=>{
          if(!pass)onMiss?.();
          else if(qs.every(x=>x===q||record('Q'+x.code)?.solved))onPass?.();
        }}/>
    </>}
    {pane==='recall'&&task&&<Recall key={task.code} task={task} rec={record('R'+task.code)} save={p=>save('R'+task.code,p)}/>}
    {pane==='words'&&!!deck.length&&<>
      <div className="fin-meta"><span>能复述 {deck.filter((_,i)=>record('WV'+i.toString().padStart(3,'0'))?.recalled).length} / {deck.length}</span>
        <button className="btn-link" type="button" disabled={!showOnly&&!reviewWords.length} onClick={()=>{setOnly(!showOnly);move('words')}}>
          {showOnly?'返回全部卡片':'再认一次 · '+reviewWords.length}</button></div>
      <Word key={wordKey} word={deck[idx]} rec={record(wordKey)} save={p=>save(wordKey,p)}/>
    </>}
    {book&&Ink&&<Ink nodeId={lesson.nodeId} open={inkOpen} target={inkId} toggle={()=>setInkOpen(v=>!v)}
      stem={pane==='recall'?task?.prompt:pane==='practice'?q.stem:lesson.title}/>}
    {pane!=='read'&&length>1&&<Stepper total={length} index={at} label={pane==='words'?'张':'题'} select={v=>move(pane,v)}/>}
    {pane==='practice'&&correct===qs.length&&<p role="status" className="fin-done">本节 {qs.length} 题已全部答对。</p>}
  </div>;
}
