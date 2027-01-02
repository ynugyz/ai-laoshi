import {readHomeroom,type HomeroomState} from './homeroom.ts'
import {validProfile,type StudyProfile} from './studyProfile.ts'
import {isSafeReflection} from './reflect.ts'
// 只记发生过的事。掌握、回流日期与错因状态都由同一份本地事实重新推导。
import { GUIDE_NODE_LIMIT } from './guideLimits.ts';
import { dayKey, dayStart } from './coach.ts';

export type Aim = 60 | 80 | 90;
export type Level = 0 | 1 | 2 | 3;
export type TrapKind = 'given' | 'half' | 'miss' | 'base' | 'sign' | 'power' | 'rule';
export const KIND_NAME: Record<TrapKind, string> = {
  given: '把已知量当答案', half: '只算了前半步', miss: '漏了一项', base: '分母或基数拿错',
  sign: '正负或方向弄反', power: '平方或系数漏处理', rule: '用错规则',
};
export const AID = { hint: 1, step: 2, example: 4, source: 8, ai: 16, cue: 32 } as const;
type Fact = { id: string; t: number };
export type TryEvent = Fact & {
  k: 'try'; n: string; q: string; itemId: string; ok: 0 | 1 | null; mode: 'num' | 'self';
  recheckDays?:number; lv: Level; aidMask: number; packTrap?:number; reflection?:string; ms?: number; raw?: string; v?: string; conf?: 1|2|3;
  trap?: TrapKind; tests?: TrapKind[]; revealed?:true;
};
type Why = Fact & { k:'why'; of:string; as:'idea'|'slip'|'cause'|'self-pass'|'self-miss'; trap?:TrapKind; choice?:number };
export type LearnEvent = TryEvent | Why | (Fact & { k:'drop'; trap:TrapKind; n?:string });
export interface Learn {
  profile?:StudyProfile;
  homeroom?:HomeroomState;
  v: 1;
  aim?: Aim;
  exam?: string;
  scope?: {off:string[];from:'hand'|'text'|'photo'};
  log: LearnEvent[];
  // 未交卷的帮助标记随学习本走，关闭页面再打开仍生效，不占作答基线。
  pending?: {n:string;q:string;mask:number}[];
}
export type Word = '没练'|'不稳'|'看着会'|'独立做对'|'隔天也会';
export type TrapWord = '犯过一次'|'常犯'|'在改'|'已改掉'|'又犯了';
const DAY=86400000, HALF_DAY=DAY/2, HALF_HOUR=1800000;
const str=(v:unknown,max=80):v is string=>typeof v==='string' && v.length>0 && v.length<=max && !/[\x00-\x1f]/.test(v);
const kind=(v:unknown):v is TrapKind=>str(v,8)&&Object.hasOwn(KIND_NAME,v);
const bits=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=63;
const validDay=(s:unknown):s is string=>str(s,10)&&/^\d{4}-\d\d-\d\d$/.test(s)&&dayKey(Date.parse(s+'T12:00'))===s;
export const byTime=(a:Fact,b:Fact)=>a.t-b.t || (a.id<b.id?-1:a.id===b.id?0:1);
const levelOf=(e:{lv?:Level;v?:string}):Level=>e.lv??Number(e.v?.match(/\.([123])/)?.[1]??0) as Level;

function readEvent(raw:unknown):LearnEvent|undefined {
  if(!raw||typeof raw!=='object')return;
  const e=raw as Record<string,unknown>;
  if(!str(e.id,80)||typeof e.t!=='number'||!Number.isSafeInteger(e.t)||e.t<=0||e.t>8.64e15-DAY*60)return;
  const base={id:e.id,t:e.t};
  if(e.k==='drop' && kind(e.trap))return {...base,k:'drop',trap:e.trap,...(str(e.n)?{n:e.n}:{})};
  if(e.k==='why'&&str(e.of,80)){
    const as=(['idea','slip','cause','self-pass','self-miss'] as const).find(v=>v===e.as);
    if(as)return {...base,k:'why',of:e.of,as,...(kind(e.trap)?{trap:e.trap}:{}),...(e.choice===0||e.choice===1?{choice:e.choice}:{})};
  }
  if(e.k!=='try'||!str(e.n)||!str(e.q,120))return;
  const mode=e.mode??'num';
  if((mode!=='num'&&mode!=='self') || (e.ok!==0&&e.ok!==1&&!(mode==='self'&&e.ok===null)))return;
  const mask=e.aidMask??([0,1,4,4] as const)[Number(e.aid)];
  if(!bits(mask))return;
  const v=str(e.v,120)?e.v:undefined;
  const lv=e.lv??levelOf({v});
  if(lv!==0&&lv!==1&&lv!==2&&lv!==3)return;
  const itemId=str(e.itemId,120)?e.itemId:e.q;
  const tests=Array.isArray(e.tests)?[...new Set(e.tests.slice(0,7).filter(kind))]:[];
  return {...base,k:'try',n:e.n,q:e.q,itemId,ok:e.ok,mode,aidMask:mode==='self'?mask|AID.example:mask,lv,
    ...(typeof e.recheckDays==='number'&&[1,2,3,5].includes(e.recheckDays)?{recheckDays:e.recheckDays}:{}),
    ...(v?{v}:{}),...(e.revealed===true?{revealed:true}:{}),...(tests.length?{tests}:{}),...(e.conf===1||e.conf===2||e.conf===3?{conf:e.conf}:{}),
    ...(e.ok===0&&isSafeReflection(e.reflection)?{reflection:e.reflection}:{}),
    ...(typeof e.packTrap==='number'&&Number.isInteger(e.packTrap)&&e.packTrap>=0&&e.packTrap<1000?{packTrap:e.packTrap}:{}),
    ...(typeof e.ms==='number'&&Number.isSafeInteger(e.ms)&&e.ms>=0?{ms:Math.min(e.ms,DAY)}:{}),
    ...(mode==='num'&&e.ok===0&&kind(e.trap)?{trap:e.trap}:{}),
    // 多格错答以竖线连接，24 字摘要可能恰好止于分隔符。仍只留数字和数值符号。
    ...(mode==='num'&&e.ok===0&&str(e.raw,90)&&/^[0-9%./+\s−-]+(?:\|[0-9%./+\s−-]+)*\|?$/.test(e.raw)
      ?{raw:e.raw.slice(0,24)}:{})};
}

export function prune(events:readonly LearnEvent[]):LearnEvent[]{
  const unique=new Map<string,LearnEvent>();
  for(const e of events){
    const prior=unique.get(e.id);
    if(!prior)unique.set(e.id,e);
    else if(prior.k==='try'&&e.k==='try'&&e.recheckDays&&!prior.recheckDays&&prior.q===e.q&&prior.t===e.t&&prior.ok===e.ok)
      unique.set(e.id,{...prior,recheckDays:e.recheckDays});
    // A later reflection enriches the same immutable attempt. Never replace its verdict.
    else if(prior.k==='try'&&e.k==='try'&&prior.ok===0&&e.ok===0&&prior.t===e.t&&
      prior.itemId===e.itemId&&prior.n===e.n&&prior.q===e.q&&prior.packTrap===e.packTrap&&
      !prior.reflection&&isSafeReflection(e.reflection))unique.set(e.id,{...prior,reflection:e.reflection});
  }
  const ordered=[...unique.values()].sort(byTime);
  const perNode=new Map<string,string[]>(), drops=new Map<string,string>(), reasons=new Map<string,Why>();
  for(const e of ordered){
    if(e.k==='try'){
      const ids=perNode.get(e.n)??[];
      ids.push(e.id);perNode.delete(e.n);perNode.set(e.n,ids);
    }else if(e.k==='why')reasons.set(e.of+':'+(e.as==='cause'?'cause':'rating'),e);
    else drops.set(e.trap==='rule'?e.n??'rule':e.trap,e.id);
  }
  const keep=new Set([...perNode.values()].slice(-GUIDE_NODE_LIMIT).flatMap(ids=>[...ids.slice(0,2),...ids.slice(-22)]));
  for(const e of reasons.values())if(keep.has(e.of))keep.add(e.id);
  for(const id of [...drops.values()].slice(-47))keep.add(id);
  return ordered.filter(e=>keep.has(e.id));
}
export function readLearn(raw:unknown):Learn {
  const r=(raw&&typeof raw==='object'?raw:{}) as Partial<Learn>;
  const scope=r.scope;
  const homeroom=readHomeroom(r.homeroom);
  const pending=Array.isArray(r.pending)?r.pending.filter(x=>x&&str(x.n)&&str(x.q,120)&&bits(x.mask))
    .slice(-GUIDE_NODE_LIMIT).map(({n,q,mask})=>({n,q,mask})):[];
  return {v:1,...(homeroom?{homeroom}:{}),...(r.profile&&validProfile(r.profile)?{profile:r.profile}:{}),log:prune(Array.isArray(r.log)?r.log.map(readEvent).filter(e=>!!e):[]),
    ...(r.aim===60||r.aim===80||r.aim===90?{aim:r.aim}:{}),
    ...(validDay(r.exam)?{exam:r.exam}:{}),
    ...(pending.length?{pending}:{}),
    ...(scope&&Array.isArray(scope.off)&&['hand','text','photo'].includes(scope.from)?
      {scope:{off:[...new Set(scope.off.filter(id=>str(id)))].slice(0,GUIDE_NODE_LIMIT),from:scope.from}}:{})};
}
export const mergeLogs=(a:LearnEvent[],b:LearnEvent[])=>prune([...a,...b]);
export const addEvent=(learn:Learn,e:LearnEvent):Learn=>({...learn,log:prune([...learn.log,e])});
export const independent=(e:TryEvent)=>e.mode!=='self' && (e.aidMask??(e as TryEvent&{aid?:number}).aid)===0 && e.ok===1;
export const daysFrom=(t:number,count:number)=>dayStart(dayStart(t)+count*DAY+HALF_DAY);
const daysLeft=(t:number,exam:string)=>Math.round((dayStart(Date.parse(exam+'T12:00'))-dayStart(t))/DAY);
function nextDate(t:number,step:number,exam?:string){
  const gap=[1,3,7][step];
  if(!validDay(exam))return daysFrom(t,gap);
  const left=daysLeft(t,exam);
  if(left>=0&&left<=2)return t+HALF_HOUR;
  return daysFrom(t,left<0?gap:Math.min(gap,Math.max(2,Math.floor(0.35*left))));
}
export interface NodeView {word:Word;due?:number;tier?:1|2|3;advancePending?:boolean}
export function nodeView(log:readonly LearnEvent[],node:string,{exam,swap=false}:{exam?:string;swap?:boolean}={}):NodeView{
  let word:Word='没练',due:number|undefined,step=0,previous:TryEvent|undefined,tier=0,failedTier=0;
  for(const e of log){
    if(e.k!=='try'||e.n!==node)continue;
    const lv=levelOf(e);
    const held=word==='独立做对'||word==='隔天也会';
    if(e.mode==='self'||e.ok===null){
      if(!held){word='看着会';due=nextDate(e.t,0,exam)}
    }else if(!e.ok){
      if(held&&lv>=2){
        failedTier=Math.max(lv,failedTier);
        due=Math.min(due??Infinity,nextDate(e.t,0,exam));
      }else{
        word='不稳';previous=undefined;step=tier=failedTier=0;due=e.recheckDays?daysFrom(e.t,e.recheckDays):nextDate(e.t,0,exam);
      }
    }else if(independent(e)){
      tier=Math.max(lv,tier);
      if(lv>=failedTier)failedTier=0;
      if(previous){
        if(dayKey(previous.t)===dayKey(e.t)||e.t-previous.t<HALF_DAY||(swap&&previous.q===e.q))continue;
        word='隔天也会';step=Math.min(2,step+1);
      }else word='独立做对';
      previous=e;due=e.recheckDays?daysFrom(e.t,e.recheckDays):nextDate(e.t,step,exam);
    }else if(!held){word='看着会';due=nextDate(e.t,0,exam)}
  }
  return {word,...(due?{due}:{}),...(tier?{tier:tier as 1|2|3}:{}),...(failedTier?{advancePending:true}:{})};
}

export function trapView(log:readonly LearnEvent[],target:TrapKind,has:(q:string)=>boolean,node?:string){
  const why=new Map<string,Why>(),cause=new Map<string,Why>();
  for(const e of log)if(e.k==='why')(e.as==='cause'?cause:why).set(e.of,e);
  let word:TrapWord|undefined,times=0,last=0,fast=0;
  const where=new Set<string>(),clean=new Set<string>();
  for(const e of log){
    if(e.k==='drop'&&e.trap===target&&(!e.n||node===e.n)){
      word=undefined;times=fast=last=0;where.clear();clean.clear();
    }
    if(e.k!=='try'||e.mode==='self'||(node&&e.n!==node))continue;
    if((cause.get(e.id)?.trap??e.trap)===target&&!e.ok&&why.get(e.id)?.as!=='slip'){
      times++;last=e.t;where.add(e.q);clean.clear();
      if(e.ms!==undefined&&e.ms<5000)fast++;
      word=word==='已改掉'||word==='又犯了'?'又犯了':where.size>1||why.get(e.id)?.as==='idea'?'常犯':'犯过一次';
    }else if(word && independent(e) && (e.tests?.includes(target)||has(e.q))){
      clean.add(dayKey(e.t));word=clean.size>1?'已改掉':'在改';
    }
  }
  return word?{word,times,last,fast}:undefined;
}

export interface Due { n:string;at:number;overExam:boolean }
// 排期不依赖打开页面的次数。先占当天已经复练的名额，再分散同日到期的科目。
// 赶考时不足半小时或中间没做过三个别的章节，只能安排次日回流。
export function dueSchedule(learn:Learn,now=Date.now(),swap:(n:string)=>boolean=()=>false):Due[]{
  const tries=learn.log.filter((e):e is TryEvent=>e.k==='try'&&e.t<=now);
  const ids=[...new Set(tries.map(e=>e.n))].filter(n=>!learn.scope?.off.includes(n));
  const slots=new Map<string,number>(),list:Due[]=[];
  const today=dayStart(now);
  for(const n of ids){
    const items=tries.filter(e=>e.n===n);
    const last=items.at(-1)!;
    const {due}=nodeView(items,n,{exam:learn.exam,swap:swap(n)});
    if(!due)continue;
    const reviewed=last.t>=today&&items.some(e=>e.t<today || (last.t-e.t>=HALF_HOUR &&
      new Set(tries.filter(x=>x.n!==n&&x.t>e.t&&x.t<last.t).map(x=>x.n)).size>=3));
    if(reviewed)slots.set(dayKey(today),(slots.get(dayKey(today))??0)+1);
    let at=Math.max(today,due);
    if(last.t>=today&&(reviewed||new Set(tries.filter(e=>e.t>last.t&&e.n!==n).map(e=>e.n)).size<3))
      at=Math.max(at,daysFrom(now,1));
    list.push({n,at,overExam:false});
  }
  list.sort((a,b)=>a.at-b.at||a.n.localeCompare(b.n));
  for(const row of list){
    while((slots.get(dayKey(row.at))??0)>=5)row.at=daysFrom(row.at,1);
    slots.set(dayKey(row.at),(slots.get(dayKey(row.at))??0)+1);
    row.overExam=!!learn.exam&&dayKey(row.at)>=learn.exam&&dayKey(row.at)>dayKey(now);
  }
  return list;
}
export const readyForReview=(learn:Learn,now=Date.now(),swap?:(n:string)=>boolean)=>
  dueSchedule(learn,now,swap).filter(d=>d.at<=now&&!d.overExam).map(d=>d.n);

export function reviewOrder(learn:Learn|undefined,now:number,swap?:(n:string)=>boolean){
  if(!learn)return undefined;
  return {
    due:readyForReview(learn,now,swap),
    tracked:[...new Set(learn.log.flatMap(e=>e.k==='try'?[e.n]:[]))],
    off:learn.scope?.off??[],
  };
}

/** 在分配每日到期名额前限定本次视图，不删除或改写任何日志。 */
export function reviewInScope(learn:Learn|undefined,nodes:readonly {id:string}[]|undefined,now:number,swap?:(n:string)=>boolean){
  if(!nodes||!learn)return reviewOrder(learn,now,swap);
  const ids=new Set(nodes.map(n=>n.id));
  return reviewOrder({...learn,log:learn.log.filter(e=>e.k!=='try'||ids.has(e.n))},now,swap);
}
