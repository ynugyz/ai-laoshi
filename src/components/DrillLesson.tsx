import {SectionStudy} from './SectionStudy';
import {readingLecture} from '../lib/studyProfile';
import {Feedback} from './Feedback';
import {Reflection} from './Reflection';
import {reflectionFor} from '../lib/reflect';
import {LessonSketch} from './LessonSketch';
import {lazy,Suspense,useEffect,useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {useXunye} from '../state/XunyeContext';
import type {QaTurn} from '../lib/types';
import {activeNode,lessonTurn,nodeChanged} from '../lib/guide';
import {boardSections,normalizeBoard,hasBoard} from '../lib/board';
import {buildGroundedAnswer} from '../lib/groundedAnswer';
import {firstStep,gradeNumber,submitDrill,updatePractice,type DrillProgress} from '../lib/drill';
import {AID, reviewInScope} from '../lib/learn';
import {exposure,gradeAttempt,markAid,rateAttempt,practiceLabel,latestTry,questionKey,explainAttempt} from '../lib/practiceLog';
import {CARD_HANDS_HINT,LADDER_NEXT_HINT,cardHandsHint,coachScreensFor,drillInputPlaceholder,exampleLastButtonLabel,hasFirstLookWidget,hasNumericAnswer,practicePromptLabel} from '../lib/coachCopy';
import type {LessonCard} from '../lib/lessonCards';
import {cardFor,itemsFor,trapsFor,verifiedLevel} from '#study-bank';
import {bankLoaded} from '../lib/bank';
import {directPre,insertPre,isRedoDue} from '../lib/coach';
import {courseFor} from '../lib/coachRoutes';
import {revealLesson} from '../lib/lessonPosition';
import {onboarding} from '../lib/onboarding';
import {GroundedAnswer} from './GroundedAnswer';
import {DraftDrop} from './DraftDrop';
import {IconNote} from './Icons';
import {InkPad, PanelBoundary} from './InkSurface';
import {sectionInkId,writeSectionInk} from '../lib/sectionInk';
import {liveInk} from '../lib/notebookBackup';
import type {InkDocV1} from '../lib/inkCodec';
import {saveInkWorkspace,saveWorkspace} from '../lib/db';
import {libraryApplying} from '../lib/libraryEngine';
import {mayPersist} from '../lib/libraryAccount';
import {flushAllNoteDrafts} from '../lib/noteDraft';
import {MathText} from './MathText';
import {TrapFeedback} from './DrillSupport';
import {officialCourse,slugFor} from '../lib/courseIds';
import {CopyCourseLink} from './CourseLinks';
import {itemOf, toDrill, LABELS, supportAfterMiss, trapHit, type Item} from '../lib/variantTools';
import {maskSpoilerAnswer} from '../lib/answerLeakGuard';
import {prepareImage} from '../lib/qaImages';

import {MAX_TRIES,allowsFirstStepHint,hasExerciseCatalog,resolveExercise,exerciseChoices,exerciseResult,revealedTrapReasons,type Exercise,type ExerciseMenu} from '../lib/exerciseV27';
import {packSlots,unpackSlots,conventionHint} from '../lib/answerSlots';
import {allowsNextDayVariants,filterNodesByTier} from '../lib/scoreTier';
import {clearLessonPage,readLessonPage,setLessonPage} from '../lib/studyPrefs';
import {useScoreTier} from './ScoreTierSwitch';
import {HighlightOverlay} from './HighlightOverlay';
import {AnswerSlots,SubmittedSteps} from './AnswerSlots';
import {singleTrapValue,hasHomeroomPilot,type StepCheckpoint} from '../lib/ptpack';
import {StepBranchAssist} from './StepBranchAssist';
import {DrillWarning,fact} from './HomeroomInline';
import {mergeHomeroom} from '../lib/homeroom';
import type {Drill} from '../lib/drill';

const FinanceFigure=lazy(()=>import('./FinanceFigure'));
const FirstLookOrCard=lazy(()=>import('./FirstLook').then(m=>({default:m.FirstLookOrCard}))
  .catch(()=>({default:({card}:{card:React.ReactNode})=><>{card}</>})));

function useExercise(pack:string|undefined,id:string|undefined,base:Drill,current:Drill,courseAccess?:boolean,pt?:import('../lib/ptpack').PTPack) {
  const registered=!!id&&hasExerciseCatalog(pack,id,base,pt);
  const key=JSON.stringify([pack,id,base.stem,base.answer,current.stem,current.answer]);
  const [state,setState]=useState<{key:string;menu?:ExerciseMenu;failed?:boolean}>();
  useEffect(()=>{
    let valid=true;
    if(registered&&id)resolveExercise(pack,id,base,current,pt).then(menu=>{
      if(valid)setState({key,menu});
    }).catch(()=>{if(valid)setState({key,failed:true})});
    return ()=>{valid=false};
  },[registered,key,pack,id,base,current,courseAccess,pt]);
  return {pending:registered&&state?.key!==key,failed:state?.key===key&&state.failed,
    menu:registered&&state?.key===key?state.menu:undefined};
}

const LedgerStem=lazy(()=>import('./LedgerStem').catch(()=>({
  default:({text}:{text:string})=><p className="drill-stem" style={{whiteSpace:'pre-line'}}>{text}</p>,
})));

const STUCK_HINT_MS = 10 * 60 * 1000;

function formatHintFrame(frame: string): string {
  if (!frame.includes('\\frac')) return frame;
  return frame
    .replace(/\\frac\b/g, '\\dfrac')
    .replace(/\{\\_\\_\\_\\_\}/g, '{\\rule[-0.45em]{0pt}{1.3em}\\_\\_\\_\\_}');
}

function StickyStem({
  text,
  origin,
  drillStem,
  report,
}: {
  text: string;
  origin: 'example' | 'drill';
  drillStem?: boolean;
  report?: React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setExpanded(false);
  }, [text, origin]);

  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const check = () => {
      if (expanded) return;
      setOverflow(el.scrollHeight > el.clientHeight + 6);
    };
    check();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, expanded]);

  return (
    <div
      className={drillStem ? 'coach-stem drill-stem' : 'coach-stem'}
      data-coach-stem
      data-drill-stem={drillStem ? '' : undefined}
      data-stem-origin={origin}
      data-expanded={expanded ? 'true' : undefined}
    >
      <div className="coach-stem-body" ref={bodyRef}>
        <MathText text={text} />
      </div>
      {(overflow || expanded || report) && (
        <div className="stem-actions">
          {(overflow || expanded) && <button
            type="button"
            className="btn-link coach-stem-toggle"
            data-coach-stem-toggle
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? '收起原题' : '展开原题'}
          </button>}
          {report}
        </div>
      )}
    </div>
  );
}

function PracticeText({text,turn}:{text:string;turn:QaTurn}) {
  const {docs}=useXunye();
  const {cleanAnswer,verification}=useMemo(()=>{
    const answer=normalizeBoard(text);
    return buildGroundedAnswer({noSpoiler:!!turn.drill?.open&&!turn.drill.shown,question:turn.question,resolvedQuestion:[turn.drill?.drill.stem,turn.drill?.drill.answer].join(' '),answer,hits:turn.hits,docs,
      scope:turn.scope,board:hasBoard(answer)?'lesson':undefined});
  },[text,turn.hits,turn.question,turn.scope,turn.drill?.drill,turn.drill?.open,turn.drill?.shown,docs]);
  return <GroundedAnswer verification={verification} hits={turn.hits} board={hasBoard(cleanAnswer)?cleanAnswer:undefined}/>;
}

function LessonCardView({card,compact=false}:{card:LessonCard;compact?:boolean}) {
  return (
    <div className="lesson-card" data-lesson-card>
      <p className="lesson-card-say" data-lesson-card-say>
        <MathText text={card.say} />
      </p>
      {'tex' in card.core ? (
        <div className="lesson-card-core" data-lesson-card-core="tex">
          <div className="lesson-card-formulas">
            {card.core.tex.map((formula, idx) => (
              <div className="lesson-card-formula" key={idx} data-lesson-card-formula>
                <MathText text={`$$${formula}$$`} />
              </div>
            ))}
          </div>
          <p className="lesson-card-where" data-lesson-card-where>
            <MathText text={card.core.where} />
          </p>
        </div>
      ) : (
        <div className="lesson-card-core lesson-card-rule" data-lesson-card-core="rule">
          <p className="lesson-card-rule-text">
            <MathText text={card.core.rule} />
          </p>
        </div>
      )}
      {compact?<details className="lesson-steps-toggle">
        <summary>通用步骤 · {card.steps.length} 步</summary>
        <CardSteps card={card}/>
      </details>:<div className="lesson-card-steps-wrap">
        <div className="lesson-card-label">通用步骤</div>
        <CardSteps card={card}/>
      </div>}
    </div>
  );
}

function CardSteps({card}:{card:LessonCard}){
  return <ol className="lesson-card-steps" data-lesson-card-steps>
    {card.steps.map((step,i)=><li key={i}><MathText text={step}/></li>)}
  </ol>;
}

// 纸面只在展开后挂载。例题和换你做共用本节的同一篇笔记。
export function DrillInkDrawer({nodeId,open,toggle,target,stem,action}:{action?:React.ReactNode;nodeId:string;open:boolean;toggle:()=>void;target:string;stem?:string}){
  const {ws,mutateWs,theme,activeNotebookId,notebookSwitching,showToast,ensureTab}=useXunye();
  const noteId=sectionInkId(nodeId);
  const value=liveInk(ws).find(row=>row.key==='ink:'+noteId)?.value;
  const panel=useRef<HTMLDivElement>(null);
  const [saving,setSaving]=useState(false);
  const [failed,setFailed]=useState(false);
  const blocked=()=>notebookSwitching || libraryApplying() || !mayPersist();
  function problem(){
    setFailed(true);
    showToast('手写稿没存上，先别关页面，建议下载这个学习本的备份');
  }
  function commit(doc:InkDocV1){
    if(blocked()){showToast('正在切换学习本，请稍后再写');return false}
    let accepted=false;
    mutateWs(prev=>{
      const changed=writeSectionInk(prev,nodeId,doc);
      if(!changed)return prev;
      accepted=true;
      void saveInkWorkspace(changed.base,changed.next,noteId,activeNotebookId).catch(problem);
      return changed.next;
    });
    return accepted;
  }
  async function save(){
    if(saving || blocked() || !value?.strokes.length)return;
    setSaving(true);
    try{
      flushAllNoteDrafts('switch-note');
      let write:Promise<void>|undefined;
      mutateWs(prev=>{
        if(prev.guide?.at!==nodeId || !prev.notes.some(n=>n.id===noteId))return prev;
        const next={...prev,activeNoteId:noteId};
        write=saveWorkspace(next,activeNotebookId);
        return next;
      });
      if(!write)return;
      await write;
      if(!panel.current?.isConnected)return;
      setFailed(false);
      showToast('已存进本节笔记手写页',{label:'查看',onClick:()=>{
        if(panel.current?.isConnected)ensureTab('notes');
      }});
    }catch{problem()}
    finally{setSaving(false)}
  }
  function expand(){
    toggle();
    if(!open)requestAnimationFrame(()=>panel.current?.scrollIntoView({block:'nearest',behavior:'instant'}));
  }
  return <div ref={panel} className="drill-ink" data-drill-ink data-open={open||undefined}>
    <div className="drill-ink-head">
      <button type="button" className="drill-ink-toggle" data-drill-ink-toggle aria-expanded={open}
        aria-controls={open?target:undefined} onClick={expand}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m4 16 12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4M13 20h8"/>
        </svg>
        {open?'收起演算白板':'打开演算白板'}
      </button>
      {action}
      {open && <button type="button" className="drill-ink-save" disabled={!value?.strokes.length||saving}
        data-ink-save onClick={()=>void save()}><IconNote size={16}/>{saving?'保存中…':'存进笔记手写页'}</button>}
    </div>
    {failed && <span className="t-meta" role="alert">保存未完成，请保留此页并导出草稿。</span>}
    {open && <div className="drill-ink-body" id={target}>
      <PanelBoundary onError={()=>{toggle();showToast('手写工具未能加载，请联网刷新后重试')}}>
        <Suspense fallback={<p className="t-meta" role="status">正在打开演算白板…</p>}>
          <InkPad value={value} dark={theme==='dark'} draftTarget={target} stem={stem}
            notice={failed ? '手写稿没存上，先别关页面，建议下载这个学习本的备份' : undefined}
            onChange={commit} notify={showToast}/>
        </Suspense>
      </PanelBoundary>
    </div>}
  </div>;
}

export function DrillLesson({turn,coach,onScreenChange,initialPage}:{turn:QaTurn;coach?:boolean;onScreenChange?:(label:string)=>void;initialPage?:number}) {
  const {ws,docs,mutateWs,qaPending,server,refreshServerStatus,checkDraft,showToast,activeNotebookId,viewport}=useXunye();
  const state=turn.drill!;
  const {drill,open,hint,first,shown,tries,result}=state;
  const node=activeNode(ws);
  const active=!!(node && !ws.guide?.paused && lessonTurn(ws,node)===turn && !nodeChanged(node,docs));
  const disabled=!active||!!qaPending;
  const input=useRef<HTMLInputElement>(null);
  const area=useRef<HTMLElement>(null);
  const feedback=useRef<HTMLDivElement>(null);
  const boardWrap=useRef<HTMLDivElement>(null);
  const screenTitle=useRef<HTMLHeadingElement>(null);
  const reviewDetails=useRef<HTMLDetailsElement>(null);
  const [working,setWorking]=useState(false);
  const [inkOpen,setInkOpen]=useState(false);
  const draftTarget=useId();
  const root=useRef<HTMLElement>(null);
  const [review,setReview]=useState<string>();
  const [shakyChoice,setShakyChoice]=useState<{kind:'pre';title:string}|{kind:'calc'}|null>(null);
  const [stuckHint,setStuckHint]=useState(false);
  const userSwitchedPage=useRef(false);
  const canRead=server.connected && server.text?.images===true && !server.text.cropOnly;
  const packId=ws.study?.pack?.id;
  const pt=ws.study?.pack?.ptpack;
  const ready=bankLoaded();
  const nodeId=turn.guide?.nodeId ?? node?.id;
  const legacyCard=useMemo(()=>coach && packId && nodeId ? cardFor(packId,nodeId,drill.stem,pt) : undefined,
    [coach,packId,nodeId,drill.stem,server.courseAccess,ready,pt]);
  const original=node?.lesson?.drill??drill;
  const items=useMemo(()=>nodeId?itemsFor(packId,nodeId,drill,pt):[],[packId,nodeId,drill,server.courseAccess,ready,pt]);
  const item=itemOf(items,drill);
  const tier=useScoreTier(packId);
  const {menu,pending,failed}=useExercise(packId,nodeId,original,drill,server.courseAccess,pt);
  const exercise=menu?.current;
  const card=coach ? exercise?.card ?? (exercise?.key==='base' ? menu?.card : undefined) ?? legacyCard : undefined;
  const spec=exercise?.spec;
  const grouped=!!spec&&(spec.kind==='seq'||spec.slots.length>1||spec.slots[0]?.format==='text');
  const singleText=!!spec&&spec.kind!=='seq'&&spec.slots.length===1&&spec.slots[0]?.format==='text';
  const choices=exerciseChoices(menu,tier);
  const swap=choices.find(x=>x.key==='variant');
  const extra=choices.find(x=>x.key!=='base'&&x.key!=='variant');
  const values=state.input?(singleText?[state.input]:unpackSlots(state.input)):[];
  const graded=exercise&&state.input?exerciseResult(exercise,state.input):undefined;
  const [alternate,setAlternate]=useState(false);
  const gradeVisible=!!state.input&&(alternate||state.input===tries.at(-1));
  const hasWidget=hasFirstLookWidget(packId,nodeId,Boolean(card));
  const publishedLevel=nodeId?verifiedLevel(packId,nodeId,drill,pt):undefined;
  const level=item?.level??publishedLevel??(exercise?.key==='variant'?1:0);
  const advanced=level>=2;
  const slug=slugFor(packId);
  const [convention,setConvention]=useState('');
  const question=pt?.items.find(q=>q.section===nodeId&&q.stem===drill.stem);
  const canShowFirstStep=!advanced&&allowsFirstStepHint(question);
  const showFirst=Boolean(first&&canShowFirstStep);
  const visibleStem=publishedLevel!==undefined?drill.stem.replace(/^【CH\d+-L\d[A-Z]? [^】]*】/,''):drill.stem;
  const availableTraps=useMemo(()=>nodeId?trapsFor(packId,nodeId,drill,pt):[],[packId,nodeId,drill,server.courseAccess,ready,pt]);
  const hasLadder=Boolean(card||item||availableTraps.length||spec?.slots.some(s=>s.traps?.length));
  const currentQ=questionKey(nodeId??'',drill.stem);
  const mask=exposure(ws.learn,nodeId??'',currentQ);
  const modeled=!!(mask&AID.hint);
  const nextItem=items.slice(items.indexOf(item!)+1).find(x=>!slug||x.level!==1||allowsNextDayVariants(tier));
  const reviewItem=result==='passed'&&(!slug||allowsNextDayVariants(tier))?items.find(v=>v.level===1&&v.stem!==drill.stem):undefined;
  const course=courseFor(ws.study?.pack);
  const due=useMemo(()=>{
    if(!ws.learn||!nodeId)return false;
    const scope=slug?filterNodesByTier(ws.guide?.nodes??[],packId,tier):undefined;
    return reviewInScope(ws.learn,scope,Date.now(),id=>id===nodeId&&!!(items.length||swap))?.due.includes(nodeId);
  },[ws.learn,ws.guide?.nodes,packId,slug,tier,nodeId,items,swap]);
  const redoDue=Boolean(coach && active && node && result && (isRedoDue(node) && result==='shaky'||due));
  const elapsed=useRef(0);
  const since=useRef(0);
  const aid=(mask:number)=>mutateWs(prev=>markAid(prev,mask));
  const last=nodeId?latestTry(ws.learn,nodeId,questionKey(nodeId,drill.stem)):undefined;
  const matched=active&&question&&last?.itemId===question.id&&tries.length>0&&(shown||gradeVisible)
    ? reflectionFor(pt,last):undefined;
  const verifyItem=matched&&items.find(v=>v.id!==question?.id&&v.level>=1&&
    pt?.items.some(q=>q.id===v.id&&q.section===nodeId&&q.kind===question?.kind))
    ||matched&&items.find(v=>v.id!==question?.id&&v.level>=1)
  const retryItem=items.find(v=>v.id!==question?.id&&v.level===1&&
    pt?.items.some(q=>q.id===v.id&&q.section===nodeId&&['numeric','multi'].includes(q.kind)))??verifyItem
  const reflection=matched&&last?<Reflection key={'reflect-'+last.id} event={last} mistake={matched.mistake}
    next={verifyItem?()=>startItem(verifyItem):undefined} disabled={disabled} canRetry={!shown}/>:null
  const mastery=nodeId?practiceLabel(ws,nodeId,state):undefined;
  const showingPractice=Boolean(open && !redoDue);
  const section=coach&&active&&pt?.lecture.sections.find(s=>s.id===nodeId);
  const pilot=!!section&&hasHomeroomPilot(pt)
  const branching=pilot&&question?.checkpoints&&question.breakthrough
  const [cameraHost,setCameraHost]=useState<HTMLSpanElement|null>(null)
  function variantFor(cp:StepCheckpoint){
    const variants=items.filter(i=>i.id!==question?.id)
    const next=variants.find(v=>pt?.items.some(q=>q.id===v.id&&q.checkpoints?.some(c=>c.tag===cp.tag)))??
      variants.find(v=>v.level===1)??variants[0]
    if(next)startItem(next)
    else openPractice()
  }
  const centerLesson=section&&pt&&<SectionStudy variant={variantFor} key={turn.id} section={section} pt={pt}
    question={questionKey(section.id,drill.stem)} practice={showingPractice}
    disabled={disabled||!!(redoDue&&(pending||failed))}
    start={redoDue?startRedo:openPractice} consult={()=>{if(showingPractice&&!shown)aid(AID.source)}}
    review={()=>{if(!shown)aid(AID.example)}} reviewRef={reviewDetails} onPhase={onScreenChange}/>;
  useEffect(()=>setReview(undefined),[showingPractice]);
  const exampleLead=useMemo(()=>{
    const firstPart=boardSections(turn.answer || normalizeBoard(drill.example))[0];
    return firstPart && !firstPart.kind ? firstPart.text.trim() : '';
  },[turn.answer,drill.example]);
  const inkStem = showingPractice ? visibleStem : exampleLead;
  const report=active&&showingPractice&&question&&pt&&<>
    {branching&&!shown&&server.text?.images&&<span className="hr-camera-host" ref={setCameraHost}/>}
    <Feedback pack={pt} question={question} inline={coach}/>
  </>;
  const sheet=active && nodeId && <DrillInkDrawer key={activeNotebookId+':'+nodeId} nodeId={nodeId}
    open={inkOpen} toggle={()=>setInkOpen(v=>!v)} target={draftTarget} stem={inkStem || undefined}
    action={coach
      ? showingPractice&&!shown&&!inkOpen&&<p className="drill-hands-note" data-drill-hands-note>{practicePromptLabel(drill)}</p>
      : report}/>;
  const needed=coach&&active&&ws.guide?directPre(slug?
    {...ws.guide,nodes:filterNodesByTier(ws.guide.nodes,packId,tier)}:ws.guide,course):undefined;
  const preNode=needed&&!ws.learn?.scope?.off.includes(needed.id)?needed:undefined;
  const pitfalls=nodeId?pt?.coach[nodeId]?.misconceptions:undefined;
  const screens = coachScreensFor({ hasCard: Boolean(card), hasWidget, redoDue, hasPitfalls:!!pitfalls?.length });
  const savedPage = !redoDue ? readLessonPage(ws.studyPrefs, nodeId, screens.length) : 0;
  const targetPage = initialPage !== undefined
    ? Math.max(0, Math.min(screens.length - 1, initialPage))
    : savedPage;
  const [pageIndex, setPageIndex] = useState(targetPage);

  useEffect(()=>{
    setPageIndex(targetPage);
    setShakyChoice(null);
    setStuckHint(false);
    userSwitchedPage.current=false;
    setReview(undefined);setConvention('');setAlternate(false);
  },[turn.id,drill.stem]);

  useEffect(()=>{
    setPageIndex(targetPage);
  },[targetPage]);

  useEffect(()=>{
    if(active && redoDue && nodeId && ws.studyPrefs?.lessonPages?.[nodeId]!==undefined){
      mutateWs(prev=>clearLessonPage(prev,nodeId));
    }
  },[active,redoDue,nodeId,ws.studyPrefs?.lessonPages,mutateWs]);

  useEffect(()=>{
    if(!active||!showingPractice||shown)return;
    elapsed.current=0;
    const tick=()=>{
      const now=performance.now();
      if(since.current)elapsed.current+=now-since.current;
      since.current=document.hidden?0:now;
    };
    const readSource=(event:Event)=>{
      if(event.target instanceof Element && event.target.closest('[data-coach-left-tab="source"],[data-coach-source],.reader-scroll,.reader-search-toggle,.cite'))
        mutateWs(prev=>markAid(prev,AID.source));
    };
    tick();
    document.addEventListener('visibilitychange',tick);
    document.addEventListener('click',readSource,true);
    document.addEventListener('wheel',readSource,{capture:true,passive:true});
    return ()=>{
      since.current=0;
      document.removeEventListener('visibilitychange',tick);
      document.removeEventListener('click',readSource,true);
      document.removeEventListener('wheel',readSource,true);
    };
  },[turn.id,drill.stem,active,showingPractice,shown,mutateWs]);

  // 同型题打开 10 分钟仍未看起手提示/第一步时，轻提亮对应提示按钮
  useEffect(()=>{
    setStuckHint(false);
    if(!coach || !active || !showingPractice || shown || showFirst || (hasLadder && hint)) return;
    const timer=window.setTimeout(()=>setStuckHint(true),STUCK_HINT_MS);
    return ()=>window.clearTimeout(timer);
  },[coach,active,showingPractice,shown,showFirst,hasLadder,hint,turn.id]);

  const currentScreen = screens[pageIndex] ?? screens[0];
  const displayStep = Math.min(pageIndex + 1, screens.length);

  useLayoutEffect(()=>{
    if(section || !coach || !onScreenChange) return;
    if(showingPractice) { onScreenChange('换你做'); return; }
    if(redoDue && currentScreen.kind==='board' && currentScreen.page===1) { onScreenChange('再做一遍'); return; }
    onScreenChange(currentScreen.title);
  },[section,coach,onScreenChange,showingPractice,redoDue,currentScreen.kind,currentScreen.page,currentScreen.title,turn.id]);

  // 同步非当前屏节点的 aria-hidden，确保读屏与键盘无法触及隐藏屏
  useLayoutEffect(()=>{
    if(!coach || showingPractice || currentScreen.kind !== 'board') return;
    const host=boardWrap.current;
    if(!host) return;
    const allowed=new Set(currentScreen.parts);
    host.querySelectorAll<HTMLElement>('.qa-board-part').forEach(el=>{
      const kind=el.dataset.boardKind ?? '';
      if(allowed.has(kind)) el.removeAttribute('aria-hidden');
      else el.setAttribute('aria-hidden','true');
    });
  },[coach,showingPractice,currentScreen,turn.id,turn.answer]);

  // 键盘与读屏：切屏或切入练习后焦点落在新屏标题；切例题屏时对齐顶栏避免露边
  useEffect(()=>{
    if(!coach || !userSwitchedPage.current) return;
    userSwitchedPage.current=false;
    requestAnimationFrame(()=>{
      if(!showingPractice && boardWrap.current){
        revealLesson(boardWrap.current.closest<HTMLElement>('[data-drill]') ?? boardWrap.current);
      }
      screenTitle.current?.focus({preventScroll:true});
    });
  },[coach,pageIndex,showingPractice]);

  async function photograph(file:File,ink=false){
    if(disabled||working||!canRead)return;
    setWorking(true);setReview(undefined);
    try{
      const image=await prepareImage(file);
      if(!root.current?.isConnected || root.current.dataset.draftScope!==(showingPractice?'practice':'example'))return;
      const result=await checkDraft(turn.id,image,ink?(showingPractice?'practice':'example'):undefined);
      if(result){if(showingPractice&&!shown)aid(AID.ai);setReview(result)}
    }catch{showToast('这张草稿打不开，请换一张清楚的照片。')}
    finally{setWorking(false)}
  }
  useLayoutEffect(()=>{
    if(!review)return;
    const frame=requestAnimationFrame(()=>{if(feedback.current)revealLesson(feedback.current)});
    return ()=>cancelAnimationFrame(frame);
  },[review]);
  const update=(fn:(current:DrillProgress)=>DrillProgress)=>{
    if(disabled)return;
    const now=Date.now();
    mutateWs(prev=>updatePractice(prev,turn.id,fn,now));
  };
  useLayoutEffect(()=>{
    if(active&&showingPractice&&area.current)revealLesson(shown?area.current:area.current.parentElement??area.current);
  },[active,showingPractice,shown,drill.stem]);
  // 只在主动请求帮助时滚到新内容。重载和输入不能抢走用户的滚动位置。
  function revealHelp(selector:string){
    requestAnimationFrame(()=>{
      const el=area.current?.querySelector<HTMLElement>(selector);
      if(el?.isConnected)el.scrollIntoView({block:'nearest',behavior:'instant'});
    });
  }

  function judge(mental=false){
    if(disabled||shown)return;
    if(pending||failed)return;
    const raw=grouped?(state.input??''):(input.current?.value??'');
    const mode=mental||(!drill.answer&&!spec)?'self':'num';
    if(mode==='num'&&(exercise?!graded:gradeNumber(raw,drill.answer)===null))return;
    if(graded?.otherConv){
      setAlternate(true);setConvention(conventionHint(graded.otherConv,spec?.conv));return;
    }
    const ms=elapsed.current+(since.current?performance.now()-since.current:0);
    if(mode==='self'&&advanced)return;
    const miss=grouped?undefined:trapHit(raw,availableTraps,drill.answer);
    if(mode==='num'&&miss?.convention){
      setConvention(miss.why[0]);aid(AID.hint);
      input.current?.select();return;
    }
    setConvention('');
    mutateWs(prev=>{const next=gradeAttempt(prev,turn.id,{
      mode,raw,ms,lectureOpen:readingLecture(),lv:level,itemId:item?.id??exercise?.id,exercise:mental?undefined:exercise,
      trap:graded?.trap??(miss?.why.length===1?miss.kind:undefined),
      tests:[...new Set([...availableTraps.flatMap(t=>t.kinds??[t.kind]),...(spec?.slots.flatMap(s=>s.traps?.map(t=>t.kind)??[])??[])])],
      advance:(state,value)=>gradeNumber(value,state.drill.answer)===false?
        supportAfterMiss(state,value,hasLadder&&!advanced):submitDrill(state,value,hasLadder),
    })
      if(!pilot||!pt||!question||next===prev||!next.learn)return next
      const event=next.learn.log.at(-1)
      if(event?.k!=='try'||event.packTrap===undefined||event.ok!==0)return next
      const trap=question.traps[event.packTrap]
      const m=pt.coach[question.section].misconceptions.find(v=>v.wrong_idea===trap?.wrong_idea)
      if(!m?.tag||!m.cause_type)return next
      const record=fact(pt.meta.id+'#'+question.section,question.id,{tag:m.tag,cause_type:m.cause_type})
      return {...next,learn:{...next.learn,homeroom:mergeHomeroom(next.learn.homeroom,{records:[record]})}}
    })
    if(mode==='num'&&(graded?.pass??(gradeNumber(raw,drill.answer)===true)))onboarding.record('lesson');
    else requestAnimationFrame(()=>{
      if(grouped)area.current?.querySelectorAll<HTMLInputElement>('[data-slot-form] input')[spec?.kind==='seq'?0:(graded?.firstBad??0)]?.focus({preventScroll:true});
      else {input.current?.focus({preventScroll:true});input.current?.select()}
    });
  }
  function rate(value:'passed'|'shaky'){
    mutateWs(prev=>rateAttempt(prev,turn.id,value));
    revealHelp(value==='passed'&&nextItem?'[data-next-variant]':'[data-drill-full] .drill-result');
    onboarding.record('lesson');
  }
  function goPage(nextIdx:number){
    const clamped=Math.max(0,Math.min(screens.length-1,nextIdx));
    userSwitchedPage.current=true;
    setPageIndex(clamped);
    if(active && !redoDue && nodeId){
      mutateWs(prev=>setLessonPage(prev,nodeId,clamped));
    }
  }
  function openPractice(){
    userSwitchedPage.current=true;
    update(prev=>({...prev,open:true}));
  }
  function startItem(next:Item){
    userSwitchedPage.current=true;
    update(()=>({drill:toDrill(next,original),tries:[],open:true}));
    requestAnimationFrame(()=>input.current?.focus({preventScroll:true}));
  }
  function startExercise(next:Exercise){
    userSwitchedPage.current=true;
    update(()=>({drill:{...next.drill},tries:[],open:true}));
  }
  function startRedo(){
    userSwitchedPage.current=true;
    setShakyChoice(null);
    if(nodeId)mutateWs(prev=>clearLessonPage(prev,nodeId));
    if(swap)return startExercise(swap);
    if(reviewItem)return startItem(reviewItem);
    update(p=>({drill:node?.lesson?.drill??p.drill,tries:[],open:true}));
  }
  function pickPre(){
    if(!ws.guide?.plan || !preNode)return;
    const title=preNode.title;
    if(last)mutateWs(prev=>explainAttempt(prev,last.id,'idea'));
    mutateWs(prev=>{
      if(!prev.guide?.plan)return prev;
      const ids=insertPre(prev.guide,course);
      return {...prev,guide:{...prev.guide,plan:{...prev.guide.plan,ids}}};
    });
    setShakyChoice({kind:'pre',title});
  }
  function openReviewExample(){
    const el=reviewDetails.current;
    if(!el)return;
    el.open=true;
    el.scrollIntoView({block:'nearest'});
  }

  const example=(!exercise||exercise.key==='base'||exercise.key==='variant')&&turn.verification && turn.answer
    ? <GroundedAnswer board={turn.answer} verification={turn.verification} hits={turn.hits}/>
    : <PracticeText text={drill.example} turn={turn}/>;
  const chapter=slug && docs.find(d=>d.id===node?.spans[0]?.docId)?.title.match(/^第[一二三四五六七八九十0-9]+章/)?.[0];
  const source=turn.guide?.fromPack||!drill.own?'讲义里的例题':'AI 编的例题';
  const lastButtonLabel=exampleLastButtonLabel(drill);
  const numericDrill=!!exercise||hasNumericAnswer(drill);
  const inputPlaceholder=drillInputPlaceholder(drill);
  const canSubmit=!pending&&!failed&&(exercise?!!graded:!numericDrill||gradeNumber(state.input??'',drill.answer)!==null);
  const lastTry=tries[tries.length-1]?.trim();
  const previous=exercise&&lastTry?exerciseResult(exercise,lastTry):undefined;
  const hit=lastTry?(trapHit(lastTry,availableTraps,drill.answer)??(previous?.trap&&previous.why?
    {value:lastTry,kind:previous.trap,why:[previous.why]}:undefined)):undefined;
  const revealedTraps=useMemo(()=>revealedTrapReasons(tries,Boolean(shown),exercise,availableTraps,drill.answer),
    [tries,shown,exercise,availableTraps,drill.answer]);
  const modelHint=exercise?.hint??item?.hint??(card?.steps.find(step=>!/[0-9$]/.test(step)) || '先说出要求的量，再想它和哪些已知量有关。');
  const wrongLead=lastTry?`你填的是 ${lastTry}，和答案对不上。`:'和答案对不上。';

  const switcher=exercise&&active&&choices.length>0&&<div className="exercise-switch" data-exercise-switch>
    {extra&&<button type="button" className="btn-link" data-extra={extra.key} disabled={disabled}
      onClick={()=>startExercise(extra)}>再来一道{extra.key==='nextval'?' · nextval':extra.key==='postfix'?' · 后缀式':extra.key==='level-order'?' · 层序':''}</button>}
    {swap&&<button type="button" className="btn-link" data-swap={swap.id} disabled={disabled}
      onClick={()=>startExercise(swap)}>换个数</button>}
    {choices.filter(x=>x.key==='base').map(x=><button key={x.id} type="button" className="btn-link" data-original
      disabled={disabled} onClick={()=>startExercise(x)}>回原题</button>)}
  </div>;
  return <HighlightOverlay packId={packId??activeNotebookId} nodeId={nodeId??turn.id} surface="lesson">
  <section className="drill" ref={root} data-drill data-edition={slug} data-exercise={exercise?.key}
    data-draft-scope={showingPractice?'practice':'example'}>
    {active && inkOpen && canRead && (!showingPractice || shown) &&
      <DraftDrop inkOnly draftTarget={draftTarget} disabled={disabled} working={working} onFile={photograph}/>}
    {centerLesson || (showingPractice ? <details className="drill-example" ref={reviewDetails} onToggle={event=>{if(event.currentTarget.open&&active)aid(AID.example)}}><summary>回看例题 · {source}</summary>{example}</details> :
      coach ? <div className="drill-example coach-example" data-example data-coach-page={currentScreen.page} data-coach-redo-screen={redoDue?'true':undefined} ref={boardWrap}>
        <div className="coach-screen-head">
          <h2 className="coach-screen-title" ref={screenTitle} tabIndex={-1} data-coach-screen-title>
            {redoDue && currentScreen.kind==='board' && currentScreen.page===1 ? (result==='shaky'?'昨天还不稳，再做一遍':'合上例题，再试一次') : currentScreen.title}
          </h2>
          <span className="coach-screen-step mono" data-coach-screen-step aria-label={`第 ${displayStep} 屏，共 ${screens.length} 屏`}>
            {displayStep}/{screens.length}
          </span>
        </div>
        {currentScreen.kind === 'card' && card ? (
          hasWidget&&packId&&nodeId?<Suspense fallback={<LessonCardView card={card}/>}>
            <FirstLookOrCard key={nodeId} packId={packId} nodeId={nodeId} card={<LessonCardView card={card}/>}/>
          </Suspense>:<LessonCardView card={card} compact={!!slug&&viewport.height<800} />
        ) : (
          <>
            {currentScreen.kind === 'board' && currentScreen.page >= 2 && exampleLead && <StickyStem text={exampleLead} origin="example" />}
            <div className="drill-caption">{source}</div>
            {currentScreen.page===1&&nodeId&&pt?.coach[nodeId]&&<p data-pack-coach><MathText text={pt.coach[nodeId].say}/></p>}
            {currentScreen.page===3&&!!pitfalls?.length&&<section className="common-errors" data-common-errors>
              <h3>做题前先问自己</h3>
              {pitfalls.map((m,i)=><div key={i}>
                <p><MathText text={m.ask}/></p>
              </div>)}
            </section>}
            {example}
            {currentScreen.page===1&&card?.sketches&&<LessonSketch items={card.sketches}/>}
            {menu && ((currentScreen.page===1 && menu.table)||(currentScreen.page===2 && menu.chart)) &&
              <Suspense fallback={null}><FinanceFigure chart={currentScreen.page===2?menu.chart:undefined}
                table={currentScreen.page===1?menu.table:undefined}/></Suspense>}
          </>
        )}
      </div> :
      <div className="drill-example" data-example><div className="drill-caption">{source}</div>{example}</div>)}

    {!showingPractice && (section || !coach || currentScreen.kind==='board' || inkOpen) && sheet}
    {(!showingPractice || shown) && review && <div className="drill-step" role="status" data-draft-feedback ref={feedback}>
      <div className="drill-caption">AI 核对 · 仅供参考，不改本节记录</div>
      <div className="drill-review"><MathText text={review}/></div>
    </div>}
    {active && !showingPractice && !section && (coach ? <div className="coach-screen-actions">
      {currentScreen.kind === 'card' && !hasWidget && (
        <p className="coach-hands-hint lesson-card-hands" data-lesson-card-hands>{card ? cardHandsHint(card) : CARD_HANDS_HINT}</p>
      )}
      {redoDue && currentScreen.kind === 'board' && currentScreen.page === 1 ? (
        <>
          <button type="button" className="btn btn-primary coach-main-btn" data-coach-redo disabled={disabled||pending||failed}
            onClick={startRedo}>{swap||reviewItem?'复练 · 换个数':'再做一遍'}</button>
          <button type="button" className="btn-link" data-coach-next-page disabled={disabled}
            onClick={()=>goPage(1)}>先看步骤</button>
        </>
      ) : pageIndex < screens.length - 1 ? (
        <>
          <button type="button" className="btn btn-primary coach-main-btn" data-coach-next-page disabled={disabled}
            onClick={()=>goPage(pageIndex+1)}>{currentScreen.primaryLabel}</button>
          {pageIndex === 0 ? (
            <button type="button" className="btn-link" data-coach-skip-to-drill disabled={disabled}
              onClick={openPractice}>这类我会，直接做</button>
          ) : (
            <button type="button" className="btn-link" data-coach-prev-page disabled={disabled}
              onClick={()=>goPage(pageIndex-1)}>上一屏</button>
          )}
        </>
      ) : (
        <>
          <button type="button" className="btn btn-primary coach-main-btn" data-drill-open data-coach-redo={redoDue?'true':undefined} disabled={disabled||!!(redoDue&&(pending||failed))}
            onClick={redoDue ? startRedo : openPractice}>{redoDue ? '再做一遍' : currentScreen.kind === 'card' ? currentScreen.primaryLabel : lastButtonLabel}</button>
          <button type="button" className="btn-link" data-coach-prev-page disabled={disabled}
            onClick={()=>goPage(pageIndex-1)}>上一屏</button>
        </>
      )}
    </div> : <div className="drill-start">
      <button type="button" className="btn btn-primary" data-drill-open disabled={disabled}
        onClick={()=>update(prev=>({...prev,open:true}))}>{lastButtonLabel}</button>
    </div>)}

    {showingPractice && <section className="drill-practice" data-practice ref={area}>
      {coach ? <div className="coach-screen-head">
        <h2 className="coach-screen-title" ref={screenTitle} tabIndex={-1} data-coach-screen-title>换你做</h2>
        <span className="drill-caption-meta" data-practice-kind>
          {question?.kind==='single'?'单选':question?.kind==='cloze'?'填空':question?.kind==='open'?'简答':
            item?LABELS[item.level]:turn.guide?.fromPack?'本节练习':'AI 编的题'}
        </span>
      </div> : <div className="drill-caption"><strong>换你做</strong><span>{turn.guide?.fromPack?'本节练习':'AI 编的题'}</span></div>}
      {coach ? <StickyStem text={visibleStem} origin="drill" drillStem report={report}/> :
        <p className="drill-stem" data-drill-stem><MathText text={drill.stem}/></p>}
      {pilot&&section&&pt&&<DrillWarning pt={pt} section={section.id}/>}
      <div className="drill-answers">
        {!shown && active && <>
          {sheet}
          {failed?<p role="alert">本题判分资料暂时没读到，请刷新后重试。</p>:pending?<p role="status">正在准备练习…</p>:
            grouped&&spec?<form className="slot-form" data-slot-form key={currentQ} onSubmit={e=>{e.preventDefault();judge()}}>
              {question?.kind==='single'&&question.options?<div className="single-choice-group" role="group" aria-label="单选题选项">
                {question.options.map((label,index)=>{
                  const choice=String.fromCharCode(65+index)
                  const activeChoice=state.input===choice
                  const choiceState=activeChoice&&gradeVisible&&graded?(graded.pass?'ok':'wrong'):undefined
                  return <button type="button" key={choice} className="single-choice-option" data-choice={choice}
                    data-choice-state={choiceState}
                    disabled={disabled} aria-pressed={activeChoice}
                    onClick={()=>update(prev=>({...prev,input:choice}))}>
                    <span className="single-choice-key mono" aria-hidden="true">{choiceState==='ok'?'✓':choice}</span>
                    <span className="single-choice-label"><MathText text={label}/></span>
                  </button>
                })}
              </div>:<AnswerSlots spec={spec} values={values} disabled={disabled} result={gradeVisible?graded:undefined} hideTrapWhy={!shown}
                onChange={rows=>{const value=singleText?(rows[0]??''):packSlots(rows);setAlternate(false);setConvention('');update(prev=>({...prev,input:value}))}}/>}
              <button className="btn btn-primary" type="submit" disabled={disabled||!canSubmit} data-drill-judge>对答案</button>
            </form>:<form className="drill-form" onSubmit={e=>{e.preventDefault();judge()}}>
            <input className="input" ref={input} data-drill-input aria-label="同型题答案" autoComplete="off" maxLength={120}
              value={state.input??''} onChange={e=>{const value=e.target.value;update(prev=>({...prev,input:value}))}}
              placeholder={inputPlaceholder} disabled={disabled}/>
            <button className="btn btn-primary" type="submit" disabled={disabled||!canSubmit} data-drill-judge>对答案</button>
          </form>}
          {!grouped&&!pending&&!failed&&numericDrill && !advanced && <button className="btn-link mental-check" type="button" data-mental-check
            disabled={disabled} onClick={()=>judge(true)}>没带纸笔·心算看步骤</button>}
          {canRead && <DraftDrop draftTarget={draftTarget} disabled={disabled} working={working} numeric={numericDrill} onFile={photograph} />}
          {!grouped&&!!convention&&<p className="model-question" role="status" data-kmp-convention><MathText text={convention}/></p>}
          {question?.kind==='single'&&lastTry&&gradeVisible&&<p role="status" className="drill-ladder-status">这个选项不对，再看题干。</p>}
          {question&&lastTry&&<p className="t-meta" data-attempts-left role="status">
            已试 {tries.length} 次，还能试 {MAX_TRIES-tries.length} 次
          </p>}
          {reflection}
          {!grouped&&lastTry&&!convention&&<TrapFeedback key={last?.id??lastTry} hit={hit} last={last} lead={wrongLead} hideWhy={Boolean(question&&!shown)}/>}
          {branching&&pt&&question?<StepBranchAssist key={currentQ} pt={pt} q={question} host={cameraHost} variant={variantFor}/>:<div className="drill-help">
            {!showFirst&&!hint&&(!modeled?<button className={stuckHint?'btn coach-stuck-hint':'btn-link'} type="button" disabled={disabled}
              data-drill-hint data-hint-stage="model" data-coach-stuck-hint={stuckHint?'true':undefined}
              onClick={()=>{aid(AID.hint);revealHelp('[data-model-hint]')}}>{stuckHint?'这题卡了一会儿，扶我起手':'没思路，扶我起手'}</button>
              : !advanced&&hasLadder?<button className="btn-link" type="button" data-drill-hint data-drill-ladder-btn="1" disabled={disabled}
                onClick={()=>{aid(AID.step);update(prev=>({...prev,hint:true}));revealHelp('[data-drill-ladder="1"]')}}>看公式提示</button>:null)}
            {canShowFirstStep&&!showFirst&&(hint||(!hasLadder&&modeled))&&
              <button className="btn-link" type="button" data-drill-hint data-drill-ladder-btn="2" disabled={disabled}
                onClick={()=>{aid(AID.step);update(prev=>({...prev,first:true}));revealHelp('[data-drill-first]')}}>看第 1 步怎么列</button>}
            {coach && (showFirst || hint || lastTry) && <button className="btn-link" type="button" data-coach-review-example
              onClick={openReviewExample}>回看例题</button>}
          </div>}
          {switcher}
          {!branching&&modeled&&!hint&&!showFirst&&!convention&&<p className="model-question" data-model-hint><MathText text={modelHint}/></p>}
          {hint&&!card&&!showFirst&&!advanced&&<div className="drill-step" data-drill-ladder="1" data-drill-frame>
            <MathText text={modelHint}/>
          </div>}
          {review && <div ref={feedback} data-draft-feedback className="drill-step" role="status">
            <div className="drill-caption">AI 核对 · 仅供参考，不改本节记录</div>
            <div className="drill-review"><MathText text={review}/></div>
          </div>}
          {hasLadder && card && hint && !showFirst && <div className="drill-step drill-ladder" data-drill-ladder="1">
            <div className="drill-ladder-section">
              <div className="drill-ladder-label">已知什么</div>
              <ul className="drill-ladder-known" data-drill-known>
                {card.hint.known.map((item, idx) => (
                  <li key={idx}>
                    <span className="drill-known-quote"><MathText text={item.quote}/></span>
                    <span className="drill-known-meaning">
                      <span className="drill-known-sep" aria-hidden="true">→</span>
                      <span className="drill-known-as"><MathText text={item.as}/></span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="drill-ladder-section">
              <div className="drill-ladder-label">代入哪个公式</div>
              <div className="drill-ladder-frame" data-drill-frame><MathText text={formatHintFrame(card.hint.frame)}/></div>
            </div>
            <p className="drill-ladder-nudge" data-drill-nudge><MathText text={card.hint.nudge}/></p>
          </div>}
          {showFirst && <div className="drill-step" data-drill-first data-drill-ladder={hasLadder?'2':undefined}>
            <PracticeText text={maskSpoilerAnswer(firstStep(drill.solution),drill.answer,drill.stem,true,spec).text} turn={turn}/>
            {hasLadder && <p className="drill-ladder-next" data-drill-ladder-next>{LADDER_NEXT_HINT}</p>}
          </div>}
        </>}
        {question?.kind==='open'&&<details className="drill-example" onToggle={e=>{if(e.currentTarget.open)aid(AID.hint)}}>
          <summary>作答后核对要点</summary>
          <p>{question.rubric.join('　')}</p><p>本题需要复核，不按文字自动计分。</p>
        </details>}
        {active&&pt&&items.length>0&&<details className="drill-example" data-pack-practice>
          <summary>本节更多练习</summary>
          <div className="drill-help">{items.map(v=>{
            const meta=pt.items.find(q=>q.id===v.id);
            return <button key={v.id} type="button" className="btn" data-pack-question={v.id}
              aria-current={item?.id===v.id?'true':undefined}
              onClick={()=>startItem(v)} disabled={disabled||item?.id===v.id}>
              {meta?.kind==='single'?'单选':meta?.kind==='cloze'?'填空':meta?.kind==='open'?'简答':LABELS[v.level]}
            </button>
          })}</div>
        </details>}
        {shown && <div data-drill-full data-learning-word={mastery}>
          {result ? <p className="drill-result" data-result={result} role="status">
            {result==='passed'
              ?(mastery?(/做对|答对/.test(mastery)?mastery:`答对了 · ${mastery}`):'做对了 · 已过')
              :(mastery??(coach?'这类还不稳，明天先回来':'有出入 · 不稳'))}
          </p> : <p className="t-meta">对照解法，看看自己哪一步有出入。</p>}
          {result==='passed' && question?.kind==='single' && question.options && (() => {
            const picked = lastTry ? singleTrapValue(question, lastTry) : singleTrapValue(question, question.answers[0]);
            return <div className="single-choice-group is-settled" role="list" aria-label="单选题已答结果" data-single-settled>
              {question.options.map((label, index) => {
                const choice = String.fromCharCode(65 + index);
                const ok = picked === choice;
                return <div key={choice} role="listitem" className="single-choice-option" data-choice={choice}
                  data-choice-state={ok ? 'ok' : undefined}>
                  <span className="single-choice-key mono" aria-hidden="true">{ok ? '✓' : choice}</span>
                  <span className="single-choice-label"><MathText text={label}/></span>
                </div>;
              })}
            </div>;
          })()}
          {result==='passed' && spec && <SubmittedSteps spec={spec} input={lastTry} result={previous}/>}
          {active&&result==='passed'&&nextItem&&<button type="button" className="btn practice-swap" data-next-variant={nextItem.level}
            disabled={disabled} onClick={()=>startItem(nextItem)}>{swap&&nextItem.level===1?'换个数再练':'再来一道 · '+LABELS[nextItem.level]}</button>}
          {revealedTraps.length>0&&<div className="drill-step" data-revealed-traps>
            <div className="drill-caption">刚才踩中的错因</div>
            {revealedTraps.map((why,i)=><p key={i}><MathText text={why}/></p>)}
          </div>}
          {sheet}
          {question&&result==='shaky'&&<p data-attempts-left className="t-meta">{tries.length} 次都试过了，先对照解法看看卡在哪，再换一道练练。</p>}
          {question&&result==='shaky'&&active&&retryItem&&<button type="button" className="btn practice-swap" data-retry-variant
            disabled={disabled} onClick={()=>startItem(retryItem)}>再来一道 · {LABELS[retryItem.level]}</button>}
          {reflection}
          <PracticeText text={drill.solution} turn={turn}/>
          {!result&&active && <div className="drill-help">
            <button type="button" className="btn" data-self-pass disabled={disabled} onClick={()=>rate('passed')}>我做对了</button>
            <button type="button" className="btn" data-self-miss disabled={disabled} onClick={()=>rate('shaky')}>有出入</button>
          </div>}
          {result&&switcher}
          {coach && active && result==='shaky' && !item && <div className="coach-shaky-branch" data-coach-shaky-branch>
            {shakyChoice ? (
              <p className="coach-shaky-note" role="status" data-coach-pre-inserted={shakyChoice.kind==='pre'?'true':undefined} data-coach-calc-noted={shakyChoice.kind==='calc'?'true':undefined}>
                {shakyChoice.kind==='pre' ? `先补《${shakyChoice.title}》，再往下走` : '记下了，明天先回来再做一遍。'}
              </p>
            ) : (
              <div className="drill-help">
                {preNode && <button type="button" className="btn" data-coach-need-pre disabled={disabled} onClick={pickPre}>思路没想到</button>}
                <button type="button" className="btn-link" data-coach-calc-slip disabled={disabled} onClick={()=>{if(last)mutateWs(prev=>explainAttempt(prev,last.id,'slip'));setShakyChoice({kind:'calc'})}}>只是算错</button>
              </div>
            )}
          </div>}
        </div>}
      </div>
    </section>}
    {active&&open&&slug&&nodeId&&publishedLevel!==undefined&&<CopyCourseLink label="复制本题挑战链接" link={{mode:'challenge',pack:slug,step:nodeId}}/>}
  </section></HighlightOverlay>;
}
