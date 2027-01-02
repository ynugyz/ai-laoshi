import {useScoreTier} from './ScoreTierSwitch';
import {filterNodesByTier} from '../lib/scoreTier';
import {slugFor} from '../lib/courseIds';
import {useRef,useState} from 'react';
import {AID,type TryEvent} from '../lib/learn';
import {markAid,explainAttempt} from '../lib/practiceLog';
import { GUIDE_NODE_LIMIT } from '../lib/guideLimits';
import {insertPre} from '../lib/coach';
import {sectionText,nodeChanged} from '../lib/guide';
import type {Trap} from '../lib/traps';
import {MathText} from './MathText';
import {mathSpans} from '../lib/mathText';
import {stripQuoteMarkers} from '../lib/groundedAnswer';
import {useXunye} from '../state/XunyeContext';

// 引文中也可能含方括号，截取补课段落时不能切开公式。
function excerpt(text:string){
  const body=stripQuoteMarkers(text);
  const crossing=mathSpans(body).find(m=>m.start<800&&m.end>800);
  return body.slice(0,crossing?.end??800);
}

// 自主选择的题眼小检。先答错才记提示位，不把猜测写成错数。
export function TrapFeedback({hit,last,lead,hideWhy}:{hit?:Trap;last?:TryEvent;lead:string;hideWhy?:boolean}){
  const visibleHit=hideWhy?undefined:hit;
  const {ws,mutateWs,docs}=useXunye();
  const [preOpen,setPreOpen]=useState(false);
  const ref=useRef<HTMLDivElement>(null);
  const packId=ws.study?.pack?.id;
  const tier=useScoreTier(packId);
  const all=ws.guide?.nodes??[];
  const prereq=(slugFor(packId)?filterNodesByTier(all,packId,tier):all).find(n=>n.id===visibleHit?.prereqNode && n.id!==ws.guide?.at);
  const pre=prereq&&!nodeChanged(prereq,docs)?prereq:undefined;
  const history=ws.learn?.log.filter(e=>e.k==='why'&&e.of===last?.id);
  const selected=history?.find(e=>e.k==='why'&&e.as==='cause');
  const slipped=history?.some(e=>e.k==='why'&&e.as==='slip');
  const answer=selected?.k==='why'?selected.choice:undefined;
  function open(){
    if(!pre)return;
    mutateWs(prev=>{
      const next=markAid(prev,AID.source);
      const g=next.guide;
      if(!g?.plan||next.learn?.scope?.off.includes(pre.id))return next;
      const ids=insertPre(g,{first:[],pre:{[g.at]:[pre!.id]}});
      if(ids===g.plan.ids||ids.length>GUIDE_NODE_LIMIT)return next;
      return {...next,guide:{...g,plan:{...g.plan,ids}}};
    });
    setPreOpen(true);
    requestAnimationFrame(()=>ref.current?.querySelector<HTMLElement>('[data-repair]')?.focus());
  }
  function back(){
    if(pre)mutateWs(prev=>!prev.guide?prev:{...prev,guide:{...prev.guide,
      nodes:prev.guide.nodes.map(n=>n.id===pre.id&&!n.doneAt?{...n,mark:'seen',doneAt:Date.now()}:n)}});
    setPreOpen(false);
    requestAnimationFrame(()=>ref.current?.closest('.drill-practice')?.querySelector<HTMLInputElement>('[data-drill-input]')?.focus());
  }
  return <div className="trap-feedback" ref={ref} data-trap-hit={visibleHit?.kind??'check'}>
    <p role="status" className="drill-ladder-status">{lead}</p>
    {slipped?<p>这次记作笔误，不算没弄懂。</p>:visibleHit?<div>
      {visibleHit.why.length===1?<p><span className="trap-guess">可能的原因</span><MathText text={visibleHit.why[0]}/></p>:<>
        <p>两种情况都会得到这个数，哪一种更像你的过程？</p>
        {visibleHit.why.map((why,i)=><button type="button" className="btn" data-trap-choice={i}
          key={why} aria-pressed={answer===i} onClick={()=>last&&mutateWs(prev=>
            explainAttempt(prev,last.id,'cause',Date.now(),visibleHit.kinds?.[i]??visibleHit.kind,i))}><MathText text={why}/></button>)}
      </>}
      {last&&<button type="button" className="btn-link" data-slip onClick={()=>mutateWs(prev=>explainAttempt(prev,last.id,'slip'))}>只是算错</button>}
      {pre&&!preOpen&&<button type="button" className="btn-link" data-repair-open onClick={open}>补一下《{pre.title}》再回来</button>}
    </div>:<p>检查要求的量、分母和单位。还卡住的话，可以选一个提示。</p>}
    {pre&&preOpen&&<div data-repair tabIndex={-1}>
      <strong>{pre.title}</strong>
      <p><MathText text={excerpt(pre.lesson?.text || sectionText(pre,docs))}/></p>
      <button className="btn" type="button" data-repair-back onClick={back}>补完了，回到刚才这道题</button>
    </div>}
  </div>;
}
