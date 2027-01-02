import {validatePack,type PTPack} from './ptpack.ts';
import type {Doc, QaTurn, QuizAnswer, QuizQuestion, WorkspaceState} from './types.ts';
import { sourceRevisionOf } from './sourceAnchor.ts';
import { uid } from './provenance.ts';
import { readDrill,restoreDrill,type Drill } from './drill.ts';
import { GUIDE_NODE_LIMIT } from './guideLimits.ts';
import { readLearn } from './learn.ts';
import { normalizeStudyPrefs } from './studyPrefs.ts';

export type Depth='brief'|'full';
export const BOOK_NOTE_LIMIT=1000;
export type GuideSpan={docId:string; revisionId:string; start:number; end:number};
export type GuideNode={
  mustKnow?:boolean;
  id:string; title:string; spans:GuideSpan[];
  mark?:'known'|'passed'|'shaky'|'seen'; doneAt?:number;
  later?:QuizQuestion; laterDoneAt?:number;
  lesson?:{text:string;ai:boolean;check?:QuizQuestion;drill?:Drill};
};
export type Goal='base'|'high'|'drill';
export type Plan={v:1;days:0|3|7|10|14;goal:Goal;docs?:string[];day:string;ids:string[]};
export type Guide={v:1;id:string;depth:Depth;nodes:GuideNode[];at:string;paused?:boolean;plan?:Plan};
export type Study={
  note?:string;
  tip?:string;
  pack?:{ptpack?:PTPack;id:string;rev:number;title:string;author?:string;note?:string;license?:string};
  exported?:{id:string;rev:number};
};
export type GuideTurn={guideId:string;nodeId:string;role:'teach'|'aside';fromPack?:true;custom?:true};
export type TurnCheck={question:QuizQuestion;tries:QuizAnswer[];hint?:string};

export const useBoard=(text:string)=>/\$[^$]+\$|[^\s=]\s*[=＝]\s*[^\s=]|例|步骤|计算|证明|推导/.test(text);
export function nodeChanged(node:GuideNode, docs:Doc[]) {
  return node.spans.some(span=>{
    const doc=docs.find(d=>d.id===span.docId);
    return !doc || sourceRevisionOf(doc).revisionId!==span.revisionId || span.end>doc.readerText.length;
  });
}
export function sectionText(node:GuideNode,docs:Doc[]) {
  return node.spans.map(s=>docs.find(d=>d.id===s.docId)?.readerText.slice(s.start,s.end)??'').join('\n');
}
export function lessonTurn(ws:WorkspaceState,node:GuideNode) {
  for(let i=ws.qaTurns.length-1;i>=0;i--){
    const turn=ws.qaTurns[i],tag=turn.guide;
    if(tag?.role==='teach' && tag.guideId===ws.guide?.id && tag.nodeId===node.id){
      if(tag.fromPack&&!tag.custom&&ws.study?.pack?.ptpack&&turn.drill&&node.lesson?.drill&&
        turn.drill.drill.example!==node.lesson.drill.example)continue;
      // 旧版纯概念讲解继续留在历史中，但不占用新版同节新增的主练习入口。
      if(tag.fromPack && !turn.drill && node.lesson?.drill && turn.check?.question.id!==node.lesson.check?.id)continue;
      return turn;
    }
  }
}
export function guideState(ws:WorkspaceState,node:GuideNode) {
  const turn=lessonTurn(ws,node);
  if(!turn || turn.aborted)return 'start';
  return turn.check && !node.doneAt && turn.check.tries.length<2?'check':'next';
}
export const activeNode=(ws:WorkspaceState)=>ws.guide?.nodes.find(n=>n.id===ws.guide?.at);
export const markLabel=(node:GuideNode)=>node.mark==='passed'?'已过':node.mark==='known'?'可能会':
  node.mark==='seen'?'看过':node.mark==='shaky'?(node.doneAt?'不稳':'多花点时间'):'未学';

// 已知段落、标题和 PDF 页边界优先。单段过长时均分，避免在末尾留下孤零零的几十个字。
function splitDoc(doc:Doc, remaining:number) {
  const text=doc.readerText, pdf=doc.type==='pdf';
  if (!text.trim())return [];
  if (text.length>900*remaining)throw Error('内容太多，先勾选一章');
  const revisionId=sourceRevisionOf(doc).revisionId;
  const boundaries:{start:number;title:string;page?:number;primary:boolean}[]=[];
  let page:number|undefined, title=doc.title;
  for(const block of doc.blocks){
    const next=block.loc?.pageNo;
    const primary=pdf ? !!next && page!==next : block.type==='h';
    if (!pdf && primary)title=block.text.trim()||title;
    if(next)page=next;
    boundaries.push({start:block.start,title,page,primary});
  }
  const nodes:GuideNode[]=[];
  let start=0;
  while(start<text.length){
    if(nodes.length>=remaining)throw Error('内容太多，先勾选一章');
    const rest=text.length-start;
    let end=text.length;
    const within=boundaries.filter(b=>b.start-start>=300 && b.start-start<=900 && text.length-b.start>=300);
    const major=within.find(b=>b.primary);
    if(major) end=major.start;
    else if(rest>900) {
      const ideal=start+Math.ceil(rest/Math.ceil(rest/900));
      end=within.reduce((best,b)=>!best||Math.abs(b.start-ideal)<Math.abs(best-ideal)?b.start:best,0)||ideal;
      if(/[\uDC00-\uDFFF]/.test(text[end]??''))end--;
    }
    const first=boundaries.filter(b=>b.start<=start).at(-1)??boundaries[0];
    const last=boundaries.filter(b=>b.start<end).at(-1);
    const name=pdf && first?.page?'第 '+first.page+(last?.page && last.page!==first.page?'–'+last.page:'')+' 页'
      : (first?.title||doc.title).slice(0,80);
    nodes.push({id:uid('section'),title:name,spans:[{docId:doc.id,revisionId,start,end}]});
    start=end;
  }
  return nodes;
}
export function makeGuide(docs:Doc[],depth:Depth):Guide {
  const nodes:GuideNode[]=[];
  for(const d of docs)nodes.push(...splitDoc(d,GUIDE_NODE_LIMIT-nodes.length));
  if(!nodes.length)throw Error('请先勾选有文字的资料');
  return {v:1,id:uid('guide'),depth,nodes,at:nodes[0].id};
}

const record=(x:unknown):x is Record<string,unknown>=>!!x && typeof x==='object'&&!Array.isArray(x);
const str=(x:unknown,max=160):x is string=>typeof x==='string'&&x.length>0&&x.length<=max;
const stamp=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0;
function validQuestion(q:unknown):q is QuizQuestion {
  return record(q) && (q.acceptedAnswers===undefined||Array.isArray(q.acceptedAnswers)&&q.acceptedAnswers.length<=64&&q.acceptedAnswers.every(a=>str(a,1000))) && str(q.id) && str(q.stem,4000) && Array.isArray(q.options) && q.options.every(o=>str(o,2000)) &&
    (q.options.length===0 ? str(q.answerText,1000) :
      Number.isInteger(q.answer) && Number(q.answer)>=0 && Number(q.answer)<q.options.length) &&
    record(q.citation) && str(q.citation.docId) && str(q.citation.chunkId) && str(q.citation.text,10000);
}
export function parsedPlan(raw:unknown,nodeIds:Set<string>):Plan|undefined {
  if(!record(raw)||raw.v!==1)return undefined;
  if(raw.days!==0&&raw.days!==3&&raw.days!==7&&raw.days!==10&&raw.days!==14)return undefined;
  if(raw.goal!=='base'&&raw.goal!=='high'&&raw.goal!=='drill')return undefined;
  if(typeof raw.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(raw.day))return undefined;
  if(!Array.isArray(raw.ids)||raw.ids.some(id=>!str(id)))return undefined;
  const ids=[...new Set((raw.ids as string[]).filter(id=>nodeIds.has(id)))].slice(0,GUIDE_NODE_LIMIT);
  let docs:string[]|undefined;
  if(raw.docs!==undefined){
    if(!Array.isArray(raw.docs)||raw.docs.some(d=>!str(d)))return undefined;
    const clean=[...new Set(raw.docs as string[])].slice(0,50);
    if(clean.length)docs=clean;
  }
  return {v:1,days:raw.days,goal:raw.goal,...(docs?{docs}:{}),day:raw.day,ids};
}
function parsedGuide(value:unknown):Guide|null {
  if (!record(value) || value.v!==1 || !str(value.id) || !str(value.at) ||
    !['brief','full'].includes(String(value.depth)) || !Array.isArray(value.nodes) ||
    !value.nodes.length || value.nodes.length>GUIDE_NODE_LIMIT) return null;
  const ids=new Set<string>(),nodes:GuideNode[]=[];
  for(const raw of value.nodes) {
    if(!record(raw)||!str(raw.id)||ids.has(raw.id)||!str(raw.title)||!Array.isArray(raw.spans)||
        !raw.spans.length||raw.spans.length>50)return null;
    ids.add(raw.id);
    const spans:GuideSpan[]=[];
    for(const span of raw.spans){
      if(!record(span)||!str(span.docId)||!str(span.revisionId)||typeof span.start!=='number'||
        !Number.isSafeInteger(span.start)||span.start<0||!stamp(span.end)||span.end<=span.start)return null;
      spans.push({docId:span.docId,revisionId:span.revisionId,start:span.start,end:span.end});
    }
    const node:GuideNode={id:raw.id,title:raw.title,spans,...(typeof raw.mustKnow==="boolean"?{mustKnow:raw.mustKnow}:{})};
    if(raw.mark==='known'||raw.mark==='passed'||raw.mark==='seen'||raw.mark==='shaky')node.mark=raw.mark;
    if(stamp(raw.doneAt))node.doneAt=raw.doneAt;
    if(stamp(raw.laterDoneAt))node.laterDoneAt=raw.laterDoneAt;
    if(validQuestion(raw.later))node.later=raw.later;
    if(record(raw.lesson)&&str(raw.lesson.text,20000)&&typeof raw.lesson.ai==='boolean'){
      node.lesson={text:raw.lesson.text,ai:raw.lesson.ai};
      if(validQuestion(raw.lesson.check))node.lesson.check=raw.lesson.check;
      const drill=readDrill(raw.lesson.drill);
      if(drill)node.lesson.drill=drill;
    }
    nodes.push(node);
  }
  if(!ids.has(value.at))return null;
  const plan=value.plan===undefined?undefined:parsedPlan(value.plan,ids);
  return {v:1,id:value.id,depth:value.depth as Depth,nodes,at:value.at,...(value.paused===true?{paused:true}:{}),...(plan?{plan}:{})};
}
function cleanTurn(turn:QaTurn) {
  const {board,problem,guide,check,drill,masteredCount,masteredAt,mistakeAt,mistakeReason,lastPracticeId,...next}=turn;
  const out:QaTurn=next;
  if(board===1)out.board=1;
  if(problem&&str(problem.text,2000)&&[1,2].includes(problem.images))out.problem={
    text:problem.text,images:problem.images,...(str(problem.work,6000)?{work:problem.work}:{}),...(problem.edited===true?{edited:true}:{})};
  if(guide&&str(guide.guideId)&&str(guide.nodeId)&&(guide.role==='teach'||guide.role==='aside')){
    out.guide={guideId:guide.guideId,nodeId:guide.nodeId,role:guide.role,
      ...(guide.custom===true?{custom:true}:{}),...(guide.fromPack===true?{fromPack:true}:{})};
    if(guide.role==='teach' && drill){
      const progress=restoreDrill(drill,guide.fromPack===true);
      if(progress)out.drill=progress;
    }
    if(guide.role==='teach' && check && validQuestion(check.question)&&Array.isArray(check.tries)){
      out.check={question:check.question,tries:check.tries.filter(t=>typeof t==='string'||Number.isInteger(t)).slice(0,2),
        ...(str(check.hint,500)?{hint:check.hint}:{})};
    }
  }
  if ((out.reviewPhoto && out.problem) || out.check) {
    if(masteredCount===2 && stamp(masteredAt)) {out.masteredCount=2;out.masteredAt=masteredAt}
    else if(masteredCount!==undefined) out.masteredCount=masteredCount===1?1:0;
    if(stamp(mistakeAt))out.mistakeAt=mistakeAt;
    if(out.check && str(mistakeReason,80))out.mistakeReason=mistakeReason;
    if(out.check && str(lastPracticeId))out.lastPracticeId=lastPracticeId;
  }
  return out;
}
export function normalizeStudy(ws:WorkspaceState):WorkspaceState {
  const next={...ws};
  const prefs=normalizeStudyPrefs(ws.studyPrefs);
  if(prefs)next.studyPrefs=prefs;
  else delete next.studyPrefs;
  if(ws.learn!==undefined)next.learn=readLearn(ws.learn);
  if (ws.guide!==undefined)next.guide=parsedGuide(ws.guide);
  if (Array.isArray(ws.qaTurns))next.qaTurns=ws.qaTurns.map(t=>t&&(t.guide||t.check||t.board||t.problem)?cleanTurn(t):t);
  if(ws.study!==undefined) {
    const data=ws.study, pack=data?.pack, exported=data?.exported;
    const study:Study={};
    if(typeof data?.note==='string')study.note=data.note.slice(0,BOOK_NOTE_LIMIT);
    if(str(data?.tip,BOOK_NOTE_LIMIT))study.tip=data.tip;
    if(pack&&str(pack.id)&&stamp(pack.rev)&&str(pack.title,60))study.pack={id:pack.id,rev:pack.rev,title:pack.title,
      ...(str(pack.license,1000)?{license:pack.license}:{}),
      ...(str(pack.author,30)?{author:pack.author}:{}),...(str(pack.note,BOOK_NOTE_LIMIT)?{note:pack.note}:{})};
    if(study.pack&&pack?.ptpack){
      try{
        const pt=validatePack(pack.ptpack)
        if(pt.meta.id===pack.id&&pt.meta.version===pack.rev)study.pack.ptpack=pt
      }catch{ /* A malformed extension cannot grant grading authority. */ }
    }
    if(exported&&str(exported.id)&&stamp(exported.rev))study.exported={id:exported.id,rev:exported.rev};
    next.study=study;
  }
  return next;
}

// 重学已更新资料时只替换受影响的节。新节使用新编号，旧讲解仍可在对话中回看。
export function refreshSections(guide:Guide,current:GuideNode,docs:Doc[]):Guide {
  const stale=new Set(current.spans.filter(p=>nodeChanged({...current,spans:[p]},docs)).map(p=>p.docId));
  if(!stale.size)return guide;
  if([...stale].some(id=>!docs.some(d=>d.id===id)))throw Error('原资料已移除，请重新选择范围');
  const replaced=new Set<string>(),nodes:GuideNode[]=[];
  let at='';
  for(const node of guide.nodes){
    const affected=node.spans.filter(p=>stale.has(p.docId));
    if(!affected.length){nodes.push(node);continue}
    const rest=node.spans.filter(p=>!stale.has(p.docId));
    if(rest.length)nodes.push({id:uid('section'),title:node.title,spans:rest});
    for(const span of affected){
      if(replaced.has(span.docId))continue;
      replaced.add(span.docId);
      const fresh=splitDoc(docs.find(d=>d.id===span.docId)!,GUIDE_NODE_LIMIT-nodes.length);
      if(!at && fresh.length)at=fresh[0].id;
      nodes.push(...fresh);
    }
  }
  if(!at)throw Error('更新后的资料没有可学的正文');
  if(nodes.length>GUIDE_NODE_LIMIT)throw Error('内容太多，先勾选一章');
  return {...guide,at,nodes};
}
