import {mergeHomeroom} from './homeroom.ts'
import {mergeProfiles} from './studyProfile.ts';
import { GUIDE_NODE_LIMIT } from './guideLimits.ts';
import type {WorkspaceState} from './types.ts';
import {mergeLogs,readLearn,type Learn} from './learn.ts';
import {accountKey} from './account.ts';

export const revKey=(book:string)=>accountKey('xunye:ws-rev:'+book);
export function readBrowserRev(key:string){
  try{
    const value=localStorage.getItem(key);
    const rev=Number(value);
    return value!==null&&Number.isSafeInteger(rev)&&rev>=0&&rev<8.64e15?rev:-1;
  }catch{return -1}
}
export function writeBrowserRev(key:string,ts:number){
  try{if(readBrowserRev(key)<ts)localStorage.setItem(key,String(ts))}catch{/* IDB 事务内的版本才是依据。 */}
}
export class WorkspaceConflict extends Error {
  constructor(){super('另一个标签页也改了同一条笔记。已保护先保存的版本，请备份当前修改后再重新打开。')}
}
const equal=(a:unknown,b:unknown)=>a===b||JSON.stringify(a)===JSON.stringify(b);
type Entry={id:string};
// 三方比较保留双方独立添加的记录。删除与编辑同一笔记发生冲突时，拒绝覆盖。
function mergeEntries(base:Entry[],disk:Entry[],local:Entry[],strict:boolean){
  const map=(rows:Entry[])=>new Map(rows.map(row=>[row.id,row]));
  const a=map(base),b=map(disk),c=map(local);
  const out:Entry[]=[];
  for(const id of new Set([...b.keys(),...c.keys()])){
    const old=a.get(id),remote=b.get(id),mine=c.get(id);
    if(equal(old,mine)){if(remote)out.push(remote);continue}
    if(equal(old,remote)||equal(remote,mine)){if(mine)out.push(mine);continue}
    if(strict)throw new WorkspaceConflict();
    if(mine||remote)out.push((mine??remote)!);
  }
  return out;
}
export function mergeLearn(disk?:Learn,local?:Learn,concurrent=true):Learn|undefined {
  if(!disk&&!local)return;
  const a=readLearn(disk),b=readLearn(local);
  const log=mergeLogs(a.log,b.log);
  const pending=new Map<string,{n:string;q:string;mask:number}>();
  for(const p of [...(concurrent?a.pending??[]:[]),...(b.pending??[])]){
    const key=p.n+'\0'+p.q;
    pending.set(key,{...p,mask:p.mask|(pending.get(key)?.mask??0)});
  }
  const next:Learn={...a,...b,log};
  if(a.homeroom||b.homeroom)next.homeroom=mergeHomeroom(a.homeroom,b.homeroom);
  if(a.profile||b.profile)next.profile=mergeProfiles(a.profile,b.profile);
  if(local&&!local.exam)delete next.exam;
  if(local&&!local.scope)delete next.scope;
  delete next.pending;
  if(pending.size)next.pending=[...pending.values()].slice(-GUIDE_NODE_LIMIT);
  return next;
}

export function reconcileWorkspace(base:WorkspaceState|undefined,disk:WorkspaceState|undefined,local:WorkspaceState,stale:boolean):WorkspaceState {
  if(!disk)return local;
  const next={...local};
  if(stale&&base){
    for(const k of new Set([...Object.keys(disk),...Object.keys(base)]) as Set<keyof WorkspaceState>){
      if(k==='learn')continue;
      if(equal(base[k],local[k])){
        if(k in disk)Object.assign(next,{[k]:disk[k]});else delete next[k];
      }else if(['notes','qaTurns','quizAttempts','excerpts','cards'].includes(k)&&!equal(base[k],disk[k])){
        const arrays=[base[k],disk[k],local[k]];
        if(arrays.every(x=>Array.isArray(x)&&x.every(y=>y&&typeof y==='object'&&'id' in y&&typeof y.id==='string'))){
          const [prior,d,m]=arrays as Entry[][];
          Object.assign(next,{[k]:mergeEntries(prior,d,m,k==='notes')});
        }
      }
    }
  }
  const saved=disk.study?.pack, current=local.study?.pack;
  if(saved && current && saved.id===current.id && saved.rev>current.rev && disk.guide){
    // 旧页面可以补记刚做完的进度，但不能把旧课包目录或引用重新写回新本。
    next.study={...next.study,pack:saved,tip:disk.study?.tip};
    const mine=new Map(local.guide?.nodes.map(n=>[n.id,n]));
    const prior=new Map(base?.guide?.nodes.map(n=>[n.id,n]));
    const nodes=disk.guide.nodes.map(n=>{
      const a=prior.get(n.id),b=mine.get(n.id);
      if(!a||!b)return n;
      const merged={...n};
      for(const field of ['mark','doneAt','laterDoneAt'] as const){
        if(b[field]!==a[field] && n[field]===a[field])Object.assign(merged,{[field]:b[field]});
      }
      return merged;
    });
    next.guide={...disk.guide,nodes};
    next.sourceTree=disk.sourceTree;
    next.sourceArchive=disk.sourceArchive;
  }
  const learn=mergeLearn(disk.learn,local.learn,stale);
  if(learn){
    if(stale&&base){
      for(const key of ['scope','exam','aim'] as const){
        if(equal(base.learn?.[key],local.learn?.[key])){
          if(disk.learn?.[key]===undefined)delete learn[key];else Object.assign(learn,{[key]:disk.learn[key]});
        }
      }
    }
    next.learn=learn;
  }
  return next;
}
