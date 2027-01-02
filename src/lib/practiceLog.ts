import {recordResponse,enqueue} from './studyProfile.ts';
import {matchedTrap} from './mistakeStats.ts';
import { GUIDE_NODE_LIMIT } from './guideLimits.ts';
import {exerciseResult,recordExercise,type Exercise} from './exerciseV27.ts';
import { activeNode,lessonTurn } from './guide.ts';
import { gradeNumber,submitDrill,updatePractice,type DrillProgress } from './drill.ts';
import { AID,addEvent,nodeView,type Learn,type Level,type TrapKind,type TryEvent } from './learn.ts';
import { dayKey } from './coach.ts';
import { uid } from './provenance.ts';
import { clearLessonPage } from './studyPrefs.ts';
import type {WorkspaceState} from './types.ts';

// 同号章节可能换题。只用本地稳定编号做题目去重，日志不复制题干。
export function questionKey(node:string,stem:string){
  let v=2166136261;
  for(const c of stem.normalize('NFKC').replace(/\s+/g,''))v=Math.imul(v^c.codePointAt(0)!,16777619);
  return node+'.'+(v>>>0).toString(36);
}
export function currentPractice(ws:WorkspaceState){
  const node=activeNode(ws);
  if(!node||ws.guide?.paused)return;
  const turn=lessonTurn(ws,node);
  if(!turn?.drill?.open||turn.drill.shown)return;
  return {node,turn,state:turn.drill,q:questionKey(node.id,turn.drill.drill.stem)};
}
export const exposure=(learn:Learn|undefined,n:string,q:string)=>learn?.pending?.find(p=>p.n===n&&p.q===q)?.mask??0;

// 仅用作当前页面内的缓存键和异步请求快照，不进入日志、课包或消息。
export function practiceScope(ws:WorkspaceState):string|null {
  const ctx=currentPractice(ws);
  return ctx ? JSON.stringify([ws.study?.pack?.id,ctx.node.id,ctx.turn.id,ctx.state.drill.stem,ctx.state.drill.answer]) : null;
}

export function markAid(ws:WorkspaceState,flag:number,expected?:string|null):WorkspaceState {
  if(expected!==undefined&&practiceScope(ws)!==expected)return ws;
  const ctx=currentPractice(ws);
  if(!ctx||!flag||(flag&~63))return ws;
  const {node:{id:n},q}=ctx;
  const learn=ws.learn??{v:1,log:[]};
  const prior=exposure(learn,n,q),mask=prior|flag;
  if(mask===prior)return ws;
  const pending=[...(learn.pending??[]).filter(p=>p.n!==n),{n,q,mask}].slice(-GUIDE_NODE_LIMIT);
  return {...ws,learn:{...learn,pending}};
}

type AttemptInput={
  exercise?:Exercise;
  lectureOpen?:boolean;mode:'num'|'self';raw?:string;t?:number;ms?:number;lv?:Level;itemId?:string;
  trap?:TrapKind;tests?:TrapKind[];ladder?:boolean;advance?:(state:DrillProgress,input:string)=>DrillProgress;
};
export function gradeAttempt(ws:WorkspaceState,id:string,opts:AttemptInput):WorkspaceState{
  const ctx=currentPractice(ws);
  if(!ctx||ctx.turn.id!==id)return ws;
  const {state,q,node}=ctx;
  const n=node.id,t=opts.t??Date.now(),numeric=opts.mode==='num';
  if(!numeric&&(opts.lv??0)>=2)return ws;
  // 多格用竖线分隔，回看时每格开头的数学减号和键盘负号统一显示。
  const input=opts.raw?.normalize('NFKC').trim().replace(/(^|\|)−/g,'$1-')??'';
  const item=opts.exercise;
  if(item&&(item.drill.stem!==state.drill.stem||item.drill.answer!==state.drill.answer||!numeric))return ws;
  const gradedSlots=item?exerciseResult(item,input):undefined;
  if(item&&(!gradedSlots||gradedSlots.otherConv))return ws;
  const verdict=gradedSlots?.pass??(numeric?gradeNumber(input,state.drill.answer):null);
  if(numeric&&verdict===null)return ws;
  const learn:Learn=ws.learn??{v:1,log:[]};
  const repeated=learn.log.some(e=>e.k==='try'&&e.q===q&&dayKey(e.t)===dayKey(t)&&(e.ok===1||e.mode==='self'||e.revealed));
  let mask=exposure(learn,n,q);
  if(!numeric||repeated)mask|=AID.example;
  if(state.first)mask|=AID.step;
  if(state.hint)mask|=AID.hint;
  const packTrap=verdict===false?matchedTrap(ws.study?.pack?.ptpack,opts.itemId,input):-1
  const ev:TryEvent={...(packTrap>=0?{packTrap}:{}),k:'try',id:uid('try'),t,n,q,itemId:opts.itemId??q,mode:opts.mode,lv:opts.lv??0,
    aidMask:mask,ok:verdict===null?null:verdict?1:0,
    ...(opts.ms!==undefined?{ms:Math.max(0,Math.min(86400000,Math.round(opts.ms)))}:{}),
    ...(verdict===false?{raw:input.slice(0,24),...(opts.trap?{trap:opts.trap}:{})}:{}),
    ...(opts.tests?.length?{tests:opts.tests}:{})};
  const graded:DrillProgress=gradedSlots?recordExercise(state,input,gradedSlots.pass):numeric?(opts.advance?.(state,input)??submitDrill(state,input,opts.ladder)):
    {...state,open:true,shown:true,input:''};
  const next=updatePractice(ws,id,()=>graded,t);
  if(next===ws)return ws;
  let updated=addEvent(learn,graded.shown?{...ev,revealed:true}:ev);
  const pt=ws.study?.pack?.ptpack;
  const problem=pt?.items.find(row=>row.id===ev.itemId&&row.section===n);
  if(pt&&problem&&numeric&&verdict!==null){
    const raw=opts.raw??input;
    updated=recordResponse(updated,pt,problem,problem.kind==='multi'?raw.split('|'):[raw],verdict,{
      id:ev.id,timestamp:t,hintUsed:mask!==0,lectureOpen:!!opts.lectureOpen||!!(mask&AID.source),source:'练习'
    });
    const due=nodeView(updated.log,n,{exam:updated.exam}).due
    if(due)updated=enqueue(updated,pt.meta.id+'#'+n,dayKey(due),t)
  }
  if(graded.shown)updated.pending=updated.pending?.filter(x=>x.n!==n);
  const cleaned=graded.result==='passed'?clearLessonPage(next,n):next;
  // 旧版 mark 只表达原题。帮助后做对不向旧版伪报已过。
  if(mask && graded.result==='passed'&&cleaned.guide){
    return {...cleaned,learn:updated,guide:{...cleaned.guide,nodes:cleaned.guide.nodes.map(x=>x.id===n?
      {...x,mark:node.mark==='passed'?'passed':'seen',doneAt:t}:x)}};
  }
  return {...cleaned,learn:updated};
}
export function latestTry(learn:Learn|undefined,n:string,q:string){
  return learn?.log.slice().reverse().find((e):e is TryEvent=>e.k==='try'&&e.n===n&&e.q===q);
}
export function explainAttempt(ws:WorkspaceState,id:string,as:'slip'|'idea'|'cause'|'self-pass'|'self-miss',
  t=Date.now(),trap?:TrapKind,choice?:number):WorkspaceState{
  const learn=ws.learn;
  if(!learn?.log.some(e=>e.id===id&&e.k==='try'))return ws;
  return {...ws,learn:addEvent(learn,{k:'why',id:uid('why'),of:id,t,as,...(trap?{trap}:{}),...(choice!==undefined?{choice}:{})})};
}
export function rateAttempt(ws:WorkspaceState,id:string,result:'passed'|'shaky',t=Date.now()):WorkspaceState{
  const node=activeNode(ws);
  const turn=node&&lessonTurn(ws,node);
  if(!node||!turn?.drill?.shown||turn.id!==id||turn.drill.result||!ws.guide)return ws;
  const last=latestTry(ws.learn,node.id,questionKey(node.id,turn.drill.drill.stem));
  const next=updatePractice(ws,id,p=>({...p,result}),t);
  const cleaned=result==='passed'?clearLessonPage(next,node.id):next;
  const corrected={...cleaned,guide:{...ws.guide,nodes:ws.guide.nodes.map(x=>x!==node?x:
    {...x,mark:node.mark==='passed'?node.mark:result==='shaky'?'shaky' as const:'seen' as const,doneAt:t})}};
  return last?.mode==='self'?explainAttempt(corrected,last.id,result==='passed'?'self-pass':'self-miss',t):corrected;
}
export function practiceLabel(ws:WorkspaceState,n:string,progress:DrillProgress){
  const learn=ws.learn;
  const last=latestTry(learn,n,questionKey(n,progress.drill.stem));
  if(!learn||!last)return;
  if(nodeView(learn.log,n).advancePending&&last.ok===0)return '基础稳 · 进阶待练';
  if(last.mode==='self')return progress.result==='shaky'?'有出入 · 再练一遍':'看着会 · 下次合上步骤试试';
  if(last.ok===1)return last.aidMask?'看着会 · 下次独立试试':nodeView(learn.log,n,{swap:true}).word;
}
