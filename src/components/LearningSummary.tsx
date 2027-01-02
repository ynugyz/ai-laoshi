import {useEffect,useState} from 'react';
import {readProfile,profileKey} from '../lib/learnerProfile';
import {filterNodesByTier} from '../lib/scoreTier';
import {slugFor} from '../lib/courseIds';
import {useScoreTier} from './ScoreTierSwitch';
import {addEvent,KIND_NAME,nodeView,reviewInScope,type TrapKind} from '../lib/learn';
import {uid} from '../lib/provenance';
import {useXunye} from '../state/XunyeContext';

export function LearningSummary({compact=false}:{compact?:boolean}){
  const {ws,mutateWs}=useXunye();
  const [profile,update]=useState(readProfile);
  useEffect(()=>{
    const sync=()=>update(readProfile());
    window.addEventListener(profileKey,sync);
    window.addEventListener('storage',sync);
    return ()=>{window.removeEventListener(profileKey,sync);window.removeEventListener('storage',sync)};
  },[]);
  const {learn,guide}=ws;
  const packId=ws.study?.pack?.id;
  const tier=useScoreTier(packId);
  const all=guide?.nodes??[];
  const nodes=(slugFor(packId)?filterNodesByTier(all,packId,tier):all).filter(n=>!learn?.scope?.off.includes(n.id));
  const due=reviewInScope(learn,nodes,Date.now())?.due??[];
  const kinds=(Object.keys(KIND_NAME) as TrapKind[]).filter((k):k is Exclude<TrapKind,'rule'>=>k!=='rule'&&!!profile.kinds[k]);
  if(!kinds.length&&!learn?.log.length)return null;
  const mastered=nodes.filter(n=>nodeView(learn?.log??[],n.id,{swap:true}).word==='隔天也会').length;
  return <details className="learn-summary" data-learning-summary>
    <summary>{compact?'跨课错因':nodes.length?'拿下 '+mastered+' / '+nodes.length+' 节':'我的学习记录'}
      {due.length>0?' · 今天复练 '+due.length+' 节':kinds.length?' · '+kinds.length+' 类错因':''}</summary>
    {!compact&&nodes.length>0&&<p>隔天合上提示再做对，才算拿下。</p>}
    {due.length>0&&<p>回到路线先练{nodes.filter(n=>due.includes(n.id)).map(n=>'《'+n.title+'》').join('、')}</p>}
    {kinds.length>0&&<p>这里汇总了所有课程的常错点，觉得判得不准可以点「这条不对」去掉。</p>}
    {kinds.map(k=>{
      const row=profile.kinds[k]!;
      return <div className="learn-kind" key={k} data-learn-kind={k}>
        <span>{KIND_NAME[k]} · {row.word}（{row.times} 次）</span>
        <button type="button" className="btn-link" onClick={()=>mutateWs(prev=>({...prev,learn:addEvent(prev.learn??{v:1,log:[]},{k:'drop',id:uid('drop'),t:Date.now(),trap:k})}))}>这条不对</button>
      </div>
    })}
  </details>;
}
