import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {readCatalog,preferences,packsFor,shelves,type Catalog,type Book,type Choice} from '../lib/catalog'
import type {PackEntry} from '../lib/packs'
import {type Filters} from '../lib/catalogFilters'
import {usePreference} from '../lib/preferences'
import {ExamTriageSheet} from './ExamTriageSheet'
import {Feedback} from './Feedback'
import {CatalogFilters} from './CatalogFilters'

type Open=(p:PackEntry,section?:string,direct?:boolean)=>void
function Directory({catalog:c,book:b,packs,close,open,busy,embedded}:{
  catalog:Catalog;book:Book;packs:PackEntry[];close:()=>void;open:Open;busy:string;embedded:boolean
}){
  const dialog=useRef<HTMLDialogElement>(null)
  const back=useRef<HTMLButtonElement>(null)
  useLayoutEffect(()=>{
    const d=dialog.current
    if(d){
      d.showModal()
      return ()=>d.close()
    }
    const pane=back.current?.closest('.course-scroll')
    if(pane)pane.scrollTop=0
    back.current?.focus({preventScroll:true})
  },[])
  const [choice,set]=usePreference<Choice>('choice',b.id,{})
  const [expanded,toggle]=usePreference<number[]>('toc',b.id,[])
  const options=preferences(c,b,choice)
  const group=packsFor(b,packs)
  const schools=c.schools.filter(s=>s.book===b.id)
  const focus=new Set(c.syllabi.find(s=>s.id===options.syllabus)?.refs)
  const rows=options.book==='pack'?group.map((p,i)=>({no:i+1,title:p.title.split(' · ').at(-1)!,core:false,
    refs:Object.keys(c.sections).filter(r=>r.startsWith(p.id+'#')),extra:true})):
    b.chapters.map((ch,i)=>({...ch,no:i+1}))
  if(options.syllabus==='focus')rows.sort((x,y)=>Number(y.core)-Number(x.core))
  const contents=<>
    <header className="vn-row"><h2>{b.title}</h2>{b.id==='linear'&&<ExamTriageSheet/>}<button type="button" ref={back} className="btn" data-back-books onClick={close}>返回全部课本</button></header>
    <div className="book-basis">
      <span data-book-basis>{b.textbook}</span>
      {b.source?.startsWith('https://')&&<a href={b.source} target="_blank" rel="noopener noreferrer">查看参考来源</a>}
    </div>
    <p className="t-meta">章号仅作对照，标题自拟，无授权关系。</p>
    <div className="book-options" data-choices>
      <label>课本<select className="input" data-textbook value={options.book} onChange={e=>set({...choice,book:e.target.value})}>
        {b.textbook&&<option value={b.id}>{b.textbook}</option>}<option value="pack">按课包顺序</option>
      </select></label>
      <label>学校<select className="input" value={options.school} onChange={e=>set({...choice,school:e.target.value})}>
        <option value="">通用高校</option>{schools.map(s=><option key={s.name} value={s.name}>{s.name} · {s.department} · {s.major} · {s.year}</option>)}
      </select></label>
      <label>考纲<select className="input" value={options.syllabus} onChange={e=>set({...choice,syllabus:e.target.value})}>
        {c.syllabi.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}
      </select></label>
    </div>
    <div className="vn-row"><button type="button" className="btn-link" data-reset-book onClick={()=>set({})}>恢复默认</button>
      <Feedback course={b.title}/></div>
    <p className="t-meta">选择只保存在本机。学校只列有公开依据的条目。</p>
    <div className="chapter-tree">
    {rows.map(ch=>{
      const number=options.book==='pack'?'课包 '+ch.no:ch.extra?'补充':'第 '+ch.no+' 章'
      const label=ch.refs.some(r=>focus.has(r))?'重点':options.book==='pack'?'':ch.core?'核心':'选学'
      const first=ch.refs[0],entry=first&&group.find(p=>p.id===first.split('#')[0])
      const heading=<><span className="t-meta">{number}</span> <strong>{ch.title}</strong></>
      return !entry?<div key={ch.no} className="chapter-future" aria-disabled="true">{heading}<small>{label} · 未上线</small></div>:
        <div key={ch.no} className="chapter-live">
          <div className="vn-row">
            <button type="button" data-expand={ch.no} aria-expanded={expanded.includes(ch.no)}
              onClick={()=>toggle(expanded.includes(ch.no)?expanded.filter(x=>x!==ch.no):[...expanded,ch.no])}>
              {heading} <span className="t-meta">{expanded.includes(ch.no)?'⌃':'⌄'}</span>
              <small className="t-meta">{label&&label+' · '}已上线 · {ch.refs.length} 节</small>
            </button>
            <button type="button" className="btn btn-primary" data-chapter={ch.no} disabled={!!busy}
              onClick={()=>open(entry,first.split('#')[1],ch.no!==1)}>开始学习</button>
          </div>
          {expanded.includes(ch.no)&&<div className="book-sections">
            {ch.refs.map(r=><button key={r} type="button" className="btn-link" data-section={r} disabled={!!busy}
              onClick={()=>open(group.find(p=>p.id===r.split('#')[0])!,r.split('#')[1],true)}>{options.book==='pack'?c.sections[r]:c.sections[r].replace(/^\d+\.\d+\s*/,'')}</button>)}
          </div>}
        </div>
    })}
      {options.book==='pack'&&b.chapters.map((ch,i)=>ch.refs.length?null:
        <div key={'future-'+i} className="chapter-future"><span className="t-meta">第 {i+1} 章</span><strong>{ch.title}</strong><small>未上线</small></div>)}
    </div>
  </>
  return embedded
    ? <section className="book-page" data-directory={b.id} aria-label={b.title}>{contents}</section>
    : <dialog className="public-dialog book-page" data-directory={b.id} ref={dialog} onCancel={close} aria-label={b.title}>{contents}</dialog>
}

export function BookShelf({packs,open,busy,embedded}:{packs:PackEntry[];open:Open;busy:string;embedded:boolean}){
  const [catalog,loaded]=useState<Catalog>()
  const [failed,fail]=useState(false)
  const [book,select]=useState<Book>()
  const shelf=useRef<HTMLDivElement>(null)
  const lastBook=useRef<string>()
  useLayoutEffect(()=>{
    if(!book&&lastBook.current){
      shelf.current?.querySelector<HTMLButtonElement>('[data-book="'+CSS.escape(lastBook.current)+'"]')?.focus()
      lastBook.current=undefined
    }
  },[book])
  const [filters,change]=usePreference<Filters>('filters','',{})
  const [sort,order]=usePreference<string>('sort','','default')
  useEffect(()=>{readCatalog().then(loaded,()=>fail(true))},[])
  if(failed)return <p role="alert">目录加载失败，请刷新后重试。</p>
  if(!catalog)return <p>正在打开课程目录…</p>
  const books=shelves(catalog,packs,filters,sort)
  const directory=book&&<Directory catalog={catalog} book={book} packs={packs} close={()=>select(undefined)}
    embedded={embedded} open={(p,id,direct)=>{if(!embedded)select(undefined);open(p,id,direct)}} busy={busy}/>
  if(embedded&&book)return directory
  return <>
    <CatalogFilters filters={filters} change={change} count={books.length} sort={sort} order={order}/>
    <div ref={shelf} className="home-courses" data-pack-list aria-label="现成课程">
      {books.map(({b,count},i)=>{
        const group=packsFor(b,packs)
        const live=b.chapters.filter(ch=>ch.refs.length>0).length
        return <button type="button" key={b.id} data-pack={group[0].file} data-book={b.id} disabled={!!busy}
          onClick={()=>{if(embedded)lastBook.current=b.id;select(b)}}>
          <span className="course-number" aria-hidden="true">{String(i+1).padStart(2,'0')}</span>
          <span className="course-card-name">{b.title}</span>
          <span className="course-card-basis" title={b.textbook}>{b.textbook}</span>
          <small>已上线 {live}/{b.chapters.length} 章 · {count} 节可学</small>
        </button>
      })}
    </div>
    {directory}
  </>
}
