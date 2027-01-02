import {LedgerTools} from './ExamTriageSheet'
import {hasHomeroomPilot} from '../lib/ptpack'
import {useXunye} from '../state/XunyeContext'
import {useState} from 'react'
import {getNotebookSnapshot,listNotebooks,getActiveNotebook,overwriteSite} from '../lib/db'
import {exportSite,parseSite,maxArchiveBytes,settingsSnapshot,replaceSettings} from '../lib/siteArchive'
import {downloadText} from '../lib/export'
import {noteRecoveryStorageKey} from '../lib/noteProvenance'
import {revKey} from '../lib/tabSync'
import {tabGuard} from './TabGate'

export function SiteArchive(){
  const {ws}=useXunye()
  const [busy,lock]=useState(false)
  const [message,tell]=useState('')
  const [preview,show]=useState<ReturnType<typeof parseSite>>()
  const [confirm,ask]=useState(false)
  async function download(){
    if(busy)return
    lock(true)
    try{
      if(tabGuard.busy()||!await tabGuard.flush())throw Error('busy')
      const books=await listNotebooks()
      const data=await Promise.all(books.map(b=>getNotebookSnapshot(b.id,true)))
      const raw=exportSite(data,(await getActiveNotebook()).id,localStorage)
      downloadText('ai-laoshi-site.json',raw,'application/json;charset=utf-8')
      tell('已生成整站存档，共 '+books.length+' 本。请妥善保管。')
    }catch{tell('未导出。请等待当前操作完成，检查浏览器存储空间和资料中的敏感内容。')}
    finally{lock(false)}
  }
  async function read(file:File){
    ask(false);show(undefined);tell('');lock(true)
    try{
      if(file.size>maxArchiveBytes)throw Error('size')
      show(parseSite(await file.text()))
    }catch{tell('无法校验这份存档。请选择完整的整站 JSON 文件（不超过 128 MB），本机数据未改动。')}
    finally{lock(false)}
  }
  async function restore(){
    if(!preview||busy||!confirm)return
    lock(true)
    try{
      if(tabGuard.busy()||!await tabGuard.flush())throw Error('busy')
      const old=await listNotebooks()
      const previous=settingsSnapshot(localStorage)
      let changed=false
      try{
        await overwriteSite(preview.books,preview.active,()=>{
          changed=true
          replaceSettings(localStorage,preview.settings)
        })
      }catch(error){
        if(changed)replaceSettings(localStorage,previous)
        throw error
      }
      for(const book of [...old,...preview.books.map(b=>b.notebook)]){
        try{localStorage.removeItem(noteRecoveryStorageKey(book.id));localStorage.removeItem(revKey(book.id))}catch{}
      }
      location.reload()
    }catch{lock(false);tell('恢复未完成，请检查可用空间，关闭其他学习标签页后重试。')}
  }
  return <div data-site-backup>
    <h3>整站存档</h3>
    <p>含所有学习本、笔记、题图、答题和复习记录、导学自述、课本选择及设置。存档是明文，不含模型密钥，请勿公开分享。</p>
    <p>Safari 连续 7 天未访问本站，可能会清理本机数据。建议定期导出。</p>
    <div className="vn-actions">
      <button type="button" className="btn btn-primary" data-site-download disabled={busy} onClick={download}>导出整站 JSON</button>
      <label className="btn file-pick">导入整站存档<input type="file" accept=".json,application/json" data-site-input disabled={busy}
        onChange={e=>{const f=e.target.files?.[0];if(f)void read(f);e.target.value=''}}/></label>
    </div>
    {preview&&<div className="vn-solution" data-restore-preview>
      <p>{new Date(preview.created).toLocaleDateString()} · {preview.books.length} 本 · 共 {preview.books.reduce((sum,b)=>sum+b.workspace.notes.length,0)} 篇笔记</p>
      <p>会覆盖这台设备上的全部学习本和设置，存档以外的进度会丢失。当前模型密钥保持不变。</p>
      {confirm&&<strong>确定用这份存档替换现有数据吗？操作无法撤销。</strong>}
      <div className="vn-actions">
        <button type="button" className="btn" disabled={busy} onClick={()=>{ask(false);show(undefined)}}>取消</button>
        {confirm?<button type="button" className="btn btn-primary" data-overwrite disabled={busy} onClick={restore}>确认覆盖并刷新</button>:
          <button type="button" className="btn" data-restore-review disabled={busy} onClick={()=>ask(true)}>覆盖恢复</button>}
      </div>
    </div>}
    {message&&<p role="status">{message}</p>}
    {hasHomeroomPilot(ws.study?.pack?.ptpack)&&<LedgerTools/>}
  </div>
}
