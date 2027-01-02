import {useCallback,useEffect,useRef,useState} from 'react'
import {useXunye} from '../state/XunyeContext'
import {readCatalog, type Book,type Catalog} from '../lib/catalog'
import {visibleCourses,fetchPack} from '../lib/packs'
import {openCourseDialog} from '../lib/coursePack'
import {LeftPanel} from './LeftPanel'
import {Lecture} from './SectionStudy'
import {markAid,practiceScope} from '../lib/practiceLog'
import {AID} from '../lib/learn'

export function ChapterPanel({close}:{close?:()=>void}){
  const {ws,mutateWs,qaPending,notebookSwitching,showToast}=useXunye()
  const menu=useRef<HTMLDetailsElement>(null)
  const fontPx=ws.readerFontPx??17
  const adjust=(delta:number)=>mutateWs(prev=>({...prev,
    readerFontPx:Math.max(14,Math.min(22,(prev.readerFontPx??17)+delta))}))
  const [catalog,set]=useState<Catalog>()
  const [busy,wait]=useState(false)
  const pt=ws.study!.pack!.ptpack!
  const section=pt.lecture.sections.find(s=>s.id===ws.guide?.at)
  const pack=pt.meta.id
  const active=pack+'#'+ws.guide?.at
  // Only the visible lecture counts as a lookup, not the chapter menu.
  const scope=practiceScope(ws)
  const noteLookup=useCallback(()=>{
    if(scope&&section&&!menu.current?.open)mutateWs(prev=>markAid(prev,AID.source,scope))
  },[scope,section,mutateWs])
  useEffect(noteLookup,[noteLookup])
  useEffect(()=>{let live=true
    readCatalog().then(data=>{if(live)set(data)},()=>{})
    return ()=>{live=false}
  },[])
  const book=catalog?.books.find(b=>b.chapters.some(ch=>ch.refs.includes(active)))
  const chapters:Book['chapters']=book?.chapters??[{
    title:pt.meta.title,core:true,extra:true,refs:pt.lecture.sections.map(section=>pack+'#'+section.id)
  }]
  const heading=(ref:string)=>{
    const [id,section]=ref.split('#')
    const name=id===pack?pt.lecture.sections.find(s=>s.id===section)?.title:catalog?.sections[ref]
    return name?.replace(/^\d+\.\d+\s*/,'')
  }
  async function go(ref:string){
    if(menu.current)menu.current.open=false
    if(ref===active){close?.();return}
    if(busy||qaPending||notebookSwitching)return
    const [id,section]=ref.split('#')
    wait(true)
    try{
      const item=id===pack?undefined:(await visibleCourses()).find(p=>p.id===id)
      if(id!==pack&&!item)throw Error()
      const file=item?await fetchPack(item):undefined
      close?.()
      window.dispatchEvent(new CustomEvent('open-chapter',{detail:{id,section,direct:true}}))
      if(file)openCourseDialog('import',file)
    }catch{showToast('这节暂时没能打开，请重试。')}
    finally{wait(false)}
  }
  return <div className="section-rail" data-chapter-panel key={active}>
    <details ref={menu} className="chapter-picker" onToggle={noteLookup}>
      <summary>章节目录</summary>
      <nav aria-label={book?.title??pt.meta.title}>
        {chapters.map((chapter,i)=>{
          const title=(chapter.extra?'':'第 '+(i+1)+' 章　')+chapter.title
          if(!chapter.refs.length)return <p key={i} className="t-meta">{title} · 未上线</p>
          return <details key={title} open={chapter.refs.includes(active)}>
            <summary>{title}</summary>
            {chapter.refs.map(ref=><button type="button" key={ref} data-jump={ref}
              aria-current={ref===active?'step':undefined} disabled={busy||!!qaPending||notebookSwitching}
              onClick={()=>go(ref)}>{heading(ref)}</button>)}
          </details>
        })}
      </nav>
    </details>
    <div className="lecture-scale" role="group" aria-label="讲义字号">
      <button type="button" className="icon-btn plain reader-font-btn" data-font-minus aria-label="缩小正文字号"
        onClick={()=>adjust(-1)} disabled={fontPx<=14}>A−</button>
      <button type="button" className="icon-btn plain reader-font-btn" data-font-plus aria-label="放大正文字号"
        onClick={()=>adjust(1)} disabled={fontPx>=22}>A+</button>
    </div>
    {section&&<article className="lecture-scroll" tabIndex={0} aria-label="本节讲义"
      style={{fontSize:'calc('+fontPx+'px + var(--text-delta, 0px))'}}>
      <h2>{section.title}</h2>
      <Lecture section={section} say={pt.coach[section.id].say}/>
    </article>}
  </div>
}

export function StudyPanel({close}:{close:()=>void}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const el=ref.current!
    el.showModal()
    return ()=>el.close()
  },[])
  return <dialog className="public-dialog study-notes" data-study-sources ref={ref} aria-label="提问资料" onCancel={close}>
    <header className="vn-row"><h2>提问资料</h2>
      <button className="btn drawer-close" onClick={close}>关闭</button></header>
    <LeftPanel embedded/>
  </dialog>
}
