import {useEffect,useRef,useState} from 'react'
import {useXunye} from '../state/XunyeContext'
import {readCatalog, type Book,type Catalog} from '../lib/catalog'
import {visibleCourses,fetchPack} from '../lib/packs'
import {openCourseDialog} from '../lib/coursePack'
import {LeftPanel} from './LeftPanel'
import {NotesTab} from './tabs/NotesTab'
import {flushAllNoteDrafts} from '../lib/noteDraft'

export function ChapterPanel({close,collapse}:{close?:()=>void;collapse?:()=>void}){
  const {ws,qaPending,notebookSwitching,showToast}=useXunye()
  const [catalog,set]=useState<Catalog>()
  const [busy,wait]=useState(false)
  const pt=ws.study!.pack!.ptpack!
  const pack=pt.meta.id
  const active=pack+'#'+ws.guide?.at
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
  return <aside className="panel left-panel coach-left section-rail" data-coach-left data-chapter-panel aria-label="章节目录">
    <header className="panel-head coach-pane-head">
      <h2 className="t-panel">章节目录</h2>
      {collapse?<button className="panel-toggle coach-pane-toggle" type="button" data-coach-desk-toggle="left"
        aria-label="收起章节目录" data-tip="收起目录（Alt+1）" aria-expanded="true" onClick={collapse}>
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <rect x="2" y="3" width="16" height="14" rx="3"/><path d="M8 3v14"/>
        </svg>
      </button>:<button className="btn drawer-close" onClick={close}>关闭</button>}
    </header>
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
  </aside>
}

export function StudyPanel({close,notes}:{close:()=>void;notes:boolean}){
  const title=notes?'笔记':'提问资料'
  const {activeNotebookId,createNote,ws}=useXunye()
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const el=ref.current!
    el.showModal()
    return ()=>{flushAllNoteDrafts('switch-panel');el.close()}
  },[])
  return <dialog className="public-dialog study-notes" data-study-notes={notes||undefined} data-study-sources={!notes||undefined} ref={ref} aria-label={title} onCancel={close}>
    <header className="vn-row"><h2>{title}</h2>
      <button className="btn drawer-close" onClick={close}>关闭</button></header>
    {!notes?<LeftPanel embedded/>:!ws.notes.length?<div data-coach-notes-empty><p>还没有笔记。</p>
      <button type="button" className="btn" data-coach-new-note onClick={createNote}>新建笔记</button></div>:
      <NotesTab key={activeNotebookId} tabId="tab-notes" beside coachLeft/>}
  </dialog>
}
