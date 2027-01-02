import {useLayoutEffect,useRef,useState,type RefObject} from 'react'
import {MathText} from './MathText'
import {hasHomeroomPilot,type PTPack,type StepCheckpoint} from '../lib/ptpack'
import {Probe,Recall,SafariNote} from './HomeroomInline'
import {DraftCamera} from './StepBranchAssist'
import {revealLesson} from '../lib/lessonPosition'

type Section=PTPack['lecture']['sections'][number]
type Block=Section['blocks'][number]
type Term={term:string;symbol?:string;gloss:string}
type Step={step:number;action:string;math_latex?:string;reason:string}
const math=(value:string)=><MathText text={'$$'+value+'$$'}/>

function KnowledgeBlock({block:b}:{block:Block}){
  switch(b.type){
    case 'key_point':
      return <p className="topic-key"><MathText text={b.text}/></p>
    case 'definition':
      return <>
        <dl>{b.terms.map((t:Term,i:number)=><div key={i}>
          <dt><MathText text={t.term}/>{t.symbol&&<span className="topic-symbol"><MathText text={t.symbol}/></span>}</dt>
          <dd><MathText text={t.gloss}/></dd>
        </div>)}</dl>
        {b.note&&<p className="topic-note"><MathText text={b.note}/></p>}
      </>
    case 'formula':
      return <><h3><MathText text={b.name}/></h3>
        {b.equations.map((e:{latex:string},i:number)=><div key={i}>{math(e.latex)}</div>)}
        <p><MathText text={b.meaning}/></p></>
    case 'table':
      return <div className="xy-table-wrap" tabIndex={0} role="region" aria-label={b.caption||'对照表'}>
        <table className="xy-table"><caption><MathText text={b.caption||'对照表'}/></caption>
          <thead><tr>{b.headers.map((h:string,i:number)=><th key={i} scope="col"><MathText text={String(h)}/></th>)}</tr></thead>
          <tbody>{b.rows.map((row:(number|string)[],i:number)=><tr key={i}>{row.map((cell,j)=>
            <td key={j}><MathText text={String(cell)}/></td>)}</tr>)}</tbody>
        </table>
      </div>
    case 'diagram':
      return <figure><figcaption><MathText text={b.caption}/></figcaption>
        {b.svg_alt!==b.caption&&<p><MathText text={b.svg_alt}/></p>}</figure>
    default:return null
  }
}

export function Lecture({section,say}:{section:Section;say:string}){
  return <div className="topic-body" data-lecture-body>
    {section.blocks.filter(b=>!['chapter_header','section_header','example'].includes(b.type)).map(b=>
      <div key={b.id} data-topic-block={b.type}><KnowledgeBlock block={b}/></div>)}
    {say&&<div className="topic-reminder"><h3>怎么用</h3><p data-pack-coach><MathText text={say}/></p></div>}
  </div>
}

// PT v2 stores the one-line takeaway and equations as blocks in reading order.
export function TopicReview({section,initiallyOpen=false,onConsult}:{section:Section;initiallyOpen?:boolean;onConsult?:()=>void}){
  const [expanded,set]=useState(initiallyOpen)
  const point=section.blocks.find(b=>b.type==='key_point')
  const formulas=section.blocks.filter(b=>b.type==='formula'&&b.equations.length)
  return <section className="topic-review" data-knowledge>
    <h2><button type="button" data-knowledge-toggle aria-expanded={expanded} onClick={()=>{
      if(!expanded)onConsult?.()
      set(!expanded)
    }}>本节公式与要点<strong>{expanded?'收起':'展开'}</strong></button></h2>
    {expanded&&<div className="topic-brief" data-knowledge-body>
      <p className="topic-key" data-topic-block="key_point"><MathText text={point?.text||section.title}/></p>
      {formulas.map(b=><div key={b.id} data-topic-block="formula">
        <h3><MathText text={b.name}/></h3>
        <div className="topic-equations">{b.equations.map((e:{latex:string},i:number)=>
          <div key={i}>{math(e.latex)}</div>)}</div>
      </div>)}
    </div>}
  </section>
}

export function SectionStudy({pt,section,practice,question,disabled,start,consult,review,reviewRef,onPhase,variant}:{
  pt:PTPack;section:Section;practice:boolean;question:string;disabled:boolean;start:()=>void
  variant:(cp:StepCheckpoint)=>void;consult:()=>void;review:()=>void;reviewRef:RefObject<HTMLDetailsElement>;onPhase?:(s:string)=>void
}){
  const [guided,guide]=useState(false)
  const pilot=hasHomeroomPilot(pt)
  const mother=pilot&&pt.items.find(q=>q.section===section.id&&q.level===0)
  const [draft,write]=useState('')
  const [submitted,submit]=useState(false)
  const root=useRef<HTMLDivElement>(null)
  const {misconceptions}=pt.coach[section.id]
  const sample=section.blocks.find(b=>b.type==='example')!
  const phase=practice?'换你做':submitted?'例题解析':'试做例题'
  useLayoutEffect(()=>{
    onPhase?.(phase)
    if(!practice&&root.current)revealLesson(root.current)
  },[phase,practice,onPhase])

  const example=<section className="topic-example coach-example" data-example>
    <h2 className="coach-screen-title"><MathText text={sample.title||'试做例题'}/></h2>
    <p data-example-problem><MathText text={sample.problem}/></p>
    {submitted?<div data-example-solution>
      {!guided&&<p className="topic-note">你的作答　{draft}</p>}
      <h3>对照解析</h3>
      <ol>{sample.steps.map((step:Step,i:number)=><li key={i} className={guided&&i===0?"hr-hit":undefined}>
        <b><MathText text={step.action}/></b>
        {step.math_latex&&math(step.math_latex)}
        <p><MathText text={step.reason}/></p>
      </li>)}</ol>
      <p><strong><MathText text={sample.result}/></strong></p>
      {!!misconceptions.length&&<div className="common-errors" data-common-errors>
        <h3>做题前先问自己</h3>
        {misconceptions.map((m,i)=><div key={i}><p><MathText text={m.ask}/></p></div>)}
      </div>}
    </div>:<form onSubmit={e=>{
      e.preventDefault()
      if(!draft.trim()||disabled)return
      submit(true)
      if(practice)review()
    }}>
      <label>先写下你的答案或第一步
        <textarea className="textarea" rows={2} data-example-input autoComplete="off" maxLength={1200}
          value={draft} onChange={e=>write(e.target.value)}/>
      </label>
      <p className="t-meta">例题供自己对照，不计分。接下来的练习会判分。</p>
      <div className="vn-actions">
        <button className="btn btn-primary" data-example-submit disabled={disabled||!draft.trim()}>提交后看解析</button>
        {!practice&&<button className="btn-link" type="button" data-coach-skip-to-drill disabled={disabled} onClick={start}>直接做练习</button>}
      </div>
    </form>}
    {!practice&&submitted&&<button type="button" className="btn btn-primary" data-drill-open disabled={disabled} onClick={start}>换我做一道</button>}
  </section>
  return <div className="section-study" ref={root} data-phase={phase}>
    {pilot&&<Recall/>}
    <TopicReview key={practice?question:'example'} section={section} initiallyOpen={!practice}
      onConsult={practice?consult:undefined}/>
    {!practice&&mother&&<Probe pt={pt} section={section.id} start={start} variant={variant}
      camera={choose=><DraftCamera probe q={mother} locate={choose}/>}
      blank={()=>{
        guide(true);submit(true)
        requestAnimationFrame(()=>{
          const el=root.current?.querySelector<HTMLElement>('[data-example]')
          if(el)revealLesson(el)
        })
      }}/>}
    {practice?<details className="drill-example topic-revisit" ref={reviewRef} onToggle={e=>{if(e.currentTarget.open)review()}}>
      <summary>回看例题</summary>{example}</details>:example}
    {pilot&&<SafariNote/>}
  </div>
}
