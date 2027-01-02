import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useXunye } from '../state/XunyeContext';
import { buildCoursePack, courseCandidates, importKind, inspectCourse, readCoursePack, MAX_COURSE_BYTES,
  type CourseOptions, type CoursePreview, type Rights } from '../lib/coursePack';
import { courseBooks,idbWriteNotebookSnapshot } from '../lib/db';
import { downloadText } from '../lib/export';
import { askToKeep } from '../lib/keepData';
import {bankLoaded,prepareCourse} from '../lib/bank';
import { PackList } from './PackList';
import { canOpenListed,existingCourse,forListedCourse,newerListedCourse,uniqueCourseName } from '../lib/packs';
import { waitForLibrary } from '../lib/libraryEngine';
import { BOOK_NOTE_LIMIT } from '../lib/guide';
import { onboarding } from '../lib/onboarding';

const rightsLabels:Record<Rights,string>={original:'本人原创',open:'公开授权',restricted:'含他人资料'};
const errorText=(error:unknown)=>error instanceof Error?error.message:'无法处理课程包';
const toggle=(ids:string[],id:string)=>ids.includes(id)?ids.filter(x=>x!==id):[...ids,id];

function Frame({title,close,children,lock,browse}:{browse?:boolean;title:string;close:()=>void;children:ReactNode;lock?:boolean}){
  const ref=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const el=ref.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  return <dialog ref={ref} className={browse?'course-dialog browse-dialog':'course-dialog'} aria-label={title}
    onCancel={e=>{e.preventDefault();if(!lock)close()}}>
    {browse?<header className="vn-row"><h2 className="t-section">{title}</h2>
      <button type="button" className="btn" onClick={close}>关闭</button></header>:<h2 className="t-section">{title}</h2>}
    {children}
  </dialog>;
}

function CourseExport({close}:{close:()=>void}){
  const {docs,chunks,ws,activeNotebook,mutateWs,showToast}=useXunye();
  const input={docs,chunks,workspace:ws};
  const candidates=useMemo(()=>courseCandidates({workspace:ws,docs,chunks}),[docs,chunks,ws]);
  const [options,setOptions]=useState<CourseOptions>(()=>({
    title:activeNotebook.name.slice(0,60),rights:'restricted',docIds:candidates.docIds.slice(0,50),lessonIds:candidates.lessonIds,
  }));
  const change=(values:Partial<CourseOptions>)=>setOptions(prev=>({...prev,...values}));
  const [review,setReview]=useState(false);
  const selection=useDeferredValue(options);
  const lessons=candidates.lessons.filter(l=>ws.guide?.nodes.find(n=>n.id===l.id)?.spans.every(p=>options.docIds.includes(p.docId)));
  const selectedLessons=lessons.filter(l=>options.lessonIds.includes(l.id)).length;
  const checked=useMemo(()=>{
    try{
      const pack=buildCoursePack({docs,chunks,workspace:ws},selection);
      return {pack,notices:inspectCourse(pack)};
    }catch(e){return {error:errorText(e),notices:[]}}
  },[docs,chunks,ws,selection]);
  const ready=selection===options&&checked.pack&&(!checked.notices.length||review);
  useEffect(()=>setReview(false),[options]);
  function readable(message:string) {
    return message.replace(/课程包\.sources\[(\d+)\]/g,(_,n)=>{
      const doc=docs.filter(d=>options.docIds.includes(d.id))[Number(n)-1];
      return doc?'《'+doc.title+'》':'第 '+n+' 份资料';
    }).replace(/课程包\.route\[(\d+)\]/g,'第 $1 节').replace('课程包.study.note','课程默认讲法').replace('课程包.study.tip','学习建议')
      .replace('课程包.author','昵称').replace('课程包.title','标题').replace('.lesson.text','讲解').replace('.text','正文');
  }
  function save(){
    const {pack}=checked;
    if(!ready||!pack)return;
    const filename=pack.title.replace(/[\\/:*?"<>|]/g,'_')+'.ai-laoshi.json';
    downloadText(filename,JSON.stringify(pack),'application/json;charset=utf-8');
    mutateWs(prev=>({...prev,study:{...prev.study,exported:{id:pack.id,rev:pack.rev}}}));
    close();
    showToast('课程包已开始下载');
  }
  return <Frame title="导出课程包" close={close}>
    <div className="course-scroll">
      <p>包里是可对照的文字版，不含原 PDF 和图片</p>
      <div className="course-grid">
        <div>
          <h3>选择资料 · {options.docIds.length}/50</h3>
          <div className="course-list">
            {!docs.length && <p>请先导入课程资料。</p>}
            {docs.map(d=><label key={d.id}><input type="checkbox" checked={options.docIds.includes(d.id)} disabled={d.source==='note'||!!d.derivedFromNoteId}
              onChange={()=>change({docIds:toggle(options.docIds,d.id)})}/>{d.title}
              {d.source==='note'||d.derivedFromNoteId?<small>来自笔记，不随课程分享</small>:d.source==='demo'?<small>示例资料</small>:null}
            </label>)}
          </div>
          {!!lessons.length && <>
            <label className="course-all"><input type="checkbox" checked={selectedLessons>0}
              onChange={e=>change({lessonIds:e.target.checked?lessons.map(l=>l.id):[]})}/>
              带上讲好的 {selectedLessons} 节</label>
            {lessons.map(l=><div className="course-section" key={l.id}>
              <label><input type="checkbox" checked={options.lessonIds.includes(l.id)}
                onChange={()=>change({lessonIds:toggle(options.lessonIds,l.id)})}/>
                {l.title}{l.custom&&<small>用过个人要求或错答，请逐字核对</small>}</label>
              <details><summary>看讲解全文</summary><p>{l.text}</p></details>
            </div>)}
          </>}
        </div>
        <div className="course-fields">
          <label>标题<input data-course-title className="input" maxLength={60} value={options.title}
            onChange={e=>change({title:e.target.value})}/></label>
          <label>昵称（选填）<input className="input" maxLength={30} value={options.author??''}
            onChange={e=>change({author:e.target.value})}/></label>
          <label>内容授权<select className="input" value={options.rights} onChange={e=>change({rights:e.target.value as Rights})}>
            {Object.entries(rightsLabels).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
          {options.rights==='restricted' && <p className="t-meta">请先取得资料作者同意</p>}
          {options.rights==='open' && <>
            <label>来源网址<input className="input" value={options.sourceUrl??''} onChange={e=>change({sourceUrl:e.target.value})}/></label>
            <label>许可说明（选填）<input className="input" value={options.license??''} onChange={e=>change({license:e.target.value})}/></label>
          </>}
          <label>课程默认讲法（给 AI，最多 1000 字）<textarea className="textarea" rows={3} maxLength={BOOK_NOTE_LIMIT} value={options.note??''}
            placeholder="单独填写，不会自动复制学法设置" onChange={e=>change({note:e.target.value})}/></label>
          <label>学习建议（给学生看）<textarea className="textarea" rows={2} maxLength={BOOK_NOTE_LIMIT} value={options.tip??''}
            placeholder="比如先看哪些章节，哪些题要动笔" onChange={e=>change({tip:e.target.value})}/></label>
        </div>
      </div>
      <p className="t-meta">请检查所选资料、题目和讲解中的个人信息。对话、笔记、错题记录和学习进度不会随包导出。</p>
      {checked.error&&<p role="alert">{readable(checked.error)}</p>}
      {!!checked.notices.length && <div role="alert">{checked.notices.map((n,i)=><p key={i}>{readable(n)}</p>)}
        <label><input type="checkbox" checked={review} onChange={e=>setReview(e.target.checked)}/>我已逐处核对，同意按原文导出</label></div>}
    </div>
    <footer><button className="btn" onClick={close}>取消</button>
      <button className="btn btn-primary" disabled={!ready} data-course-save onClick={save}>导出课程包</button></footer>
  </Frame>;
}

async function storeCourse({notebook,docs,chunks,workspace}:CoursePreview) {
  // 站内直达与外部预览确认共用唯一写入点。新本写入成功前不切换原本。
  await idbWriteNotebookSnapshot({notebook,docs,chunks,workspace,cacheKeys:[]},{activate:false});
  onboarding.record('material');
  void askToKeep();
}
function Preview({preview,close}:{preview:CoursePreview;close:()=>void}){
  const {switchNotebook,notebookSwitching,notebooks}=useXunye();
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const lock=useRef(false);
  const {notebook,docs,workspace,rights,sourceUrl,license,warnings}=preview;
  const author=workspace.study?.pack?.author,nodes=workspace.guide?.nodes??[];
  async function submit(){
    if(lock.current||notebookSwitching)return;
    lock.current=true;
    setBusy(true);
    try{
      await storeCourse(preview);
      close();
      await switchNotebook(notebook.id,{announce:false});
    }catch{
      lock.current=false;setBusy(false);setError('未能写入学习本，请检查本机存储空间');
    }
  }
  return <Frame title="课程包预览" close={close} lock={busy}>
    <div className="course-scroll course-preview">
      <h3>{notebook.name}</h3>
      <p>{author||'作者未署名'}　·　{rightsLabels[rights]}{license?' · '+license:''}</p>
      {sourceUrl&&<p>{sourceUrl}</p>}
      {rights==='restricted'&&<p className="notice">含他人资料，请勿再转发</p>}
      <h3>{docs.length} 份资料 · {nodes.length} 节 · 已讲好 {nodes.filter(n=>n.lesson).length} 节</h3>
      <ol>{docs.map(d=><li key={d.id}><span>{d.title}</span><small>{d.type.toUpperCase()} · {d.charCount} 字</small></li>)}</ol>
      <h3>学习建议</h3><p>{workspace.study?.tip||workspace.study?.note||'没有附加建议'}</p>
      <p className="t-meta">包里是可对照的文字版，不含原 PDF 和图片。导入后不会自动发送内容。</p>
      {notebooks.some(n=>n.name===notebook.name)&&<p className="notice">你已有一本同名学习本，这次会另建一本。</p>}
      {warnings.map((w,i)=><p key={i} className="notice">{w}</p>)}
      {error && <p role="alert">{error}</p>}
    </div>
    <footer><button className="btn" disabled={busy} onClick={close}>取消</button>
      <button data-course-confirm className="btn btn-primary" disabled={busy||notebookSwitching}
        onClick={()=>void submit()}>导入为新学习本</button></footer>
  </Frame>;
}

export function CoursePackDialog(){
  const {ensureTab,activeNotebookId,showToast,setDrawer,setBackupDrop,switchNotebook,notebookSwitching,notebooks,
    ready,ws,server,importing,quiz,qaPending}=useXunye();
  const input=useRef<HTMLInputElement>(null);
  const [screen,set]=useState<CoursePreview|'export'|'browse'>();
  const serial=useRef(0);
  const writing=useRef(false);
  const latest=useRef({notebooks,notebookSwitching});
  latest.current={notebooks,notebookSwitching};
  const packId=ws.study?.pack?.id,rev=ws.study?.pack?.rev;
  const checked=useRef('');
  const bankReady=bankLoaded();
  useEffect(()=>{
    if(ready&&server.courseAccess===true&&bankReady&&packId&&rev&&rev>=7)void prepareCourse(packId);
  },[ready,server.courseAccess,bankReady,packId,rev]);
  useEffect(()=>{
    if(!ready||server.courseAccess!==true||!packId||!rev||notebookSwitching||importing||quiz||qaPending)return;
    let live=true;
    const key=JSON.stringify([activeNotebookId,packId,rev]);
    async function check(refresh=false){
      if(!refresh && checked.current===key)return;
      await waitForLibrary();
      if(!live || writing.current)return;
      try{
        const course=await newerListedCourse({id:packId!,rev:rev!},refresh);
        if(!live || writing.current)return;
        checked.current=key;
        if(course)await switchNotebook(activeNotebookId,{announce:false,course});
      }catch{ /* 离线和目录暂不可用时仍能继续做旧题。 */ }
    }
    const online=()=>void check(true);
    void check();
    window.addEventListener('online',online);
    return ()=>{live=false;window.removeEventListener('online',online)};
  },[ready,server.courseAccess,activeNotebookId,packId,rev,notebookSwitching,importing,quiz,qaPending,switchNotebook]);
  async function receive(file:File) {
    if(writing.current || latest.current.notebookSwitching)return;
    const token=++serial.current;
    try{
      if(file.size>MAX_COURSE_BYTES){
        const head=await file.slice(0,4096).text();
        if(!/"format"\s*:\s*"(?:xunye|ai-laoshi)-notebook-backup"/.test(head))throw Error('课程包不能超过 10 MB');
      }
      const raw=await file.text();
      if(serial.current!==token)return;
      const kind=importKind(raw);
      if(kind==='backup'){
        setDrawer(null);
        setBackupDrop({book:activeNotebookId,raw});
        ensureTab('backup');
      } else if(kind==='course') {
        if(file.size>MAX_COURSE_BYTES)throw Error('课程包不能超过 10 MB');
        const source=readCoursePack(raw);
        if(!canOpenListed(file,source,[])||latest.current.notebookSwitching){set(source);return}
        writing.current=true;
        try{
          await waitForLibrary();
          const books=await courseBooks();
          if(serial.current!==token||latest.current.notebookSwitching)return;
          const info=source.workspace.study!.pack!;
          const saved=existingCourse(books,info.id,activeNotebookId);
          const preview=forListedCourse(source);
          if(saved){
            setDrawer(null);
            const course=(saved.rev??0)<info.rev ? preview : undefined;
            if(course || saved.id!==activeNotebookId)await switchNotebook(saved.id,{announce:false,course});
            if(saved.id===activeNotebookId)ensureTab('qa');
            return;
          }
          preview.notebook.name=uniqueCourseName(preview.notebook.name,books,'课程');
          await storeCourse(preview);
          if(serial.current===token){
            setDrawer(null);
            await switchNotebook(preview.notebook.id,{announce:false});
          }
        }catch{showToast('这门课没能存到本机，请检查存储空间后重试。')}
        finally{writing.current=false}
      } else showToast('无法识别这个文件，请选择课程包或个人备份');
    }catch(e){showToast(errorText(e))}
  }
  useEffect(()=>{
    function open(event:Event){
      const {mode,file}=(event as CustomEvent).detail;
      if(mode==='export'||mode==='browse')set(mode);
      else if(file instanceof File)void receive(file);
      else input.current?.click();
    }
    window.addEventListener('xunye:course',open);
    return ()=>{serial.current++;window.removeEventListener('xunye:course',open)};
  },[ensureTab,activeNotebookId,packId,showToast,setDrawer,setBackupDrop,switchNotebook]);
  return <>
    <input type="file" hidden data-course-file ref={input} accept=".ai-laoshi.json,.xunye.json,.json,application/json"
      onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)void receive(file)}}/>
    {screen==='export'?<CourseExport close={()=>set(undefined)}/>:screen==='browse'?<Frame browse title="现成课程" close={()=>set(undefined)}>
      <div className="course-scroll"><PackList embedded opened={()=>set(undefined)}/></div>
    </Frame>:screen?<Preview preview={screen} close={()=>set(undefined)}/>:null}
  </>;
}
