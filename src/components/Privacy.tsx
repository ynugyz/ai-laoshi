import {useState,useRef} from 'react'
import {useXunye} from '../state/XunyeContext'
import {clearConnection,modelSelection,containsCredential} from '../lib/modelLocal'
import {mistakeStats} from '../lib/mistakeStats'
import {downloadBlob} from '../lib/export'
import {openSettings} from '../lib/settings'

export function PrivacyLink(){
  return <button className="btn-link" type="button" data-privacy onClick={()=>openSettings('隐私')}>隐私</button>
}

export function Privacy(){
  const [message,notify]=useState('')
  const model=modelSelection()
  function clear(){
    try{clearConnection();notify('已清除本机模型密钥。')}
    catch{notify('无法清除，请检查浏览器存储权限。')}
  }
  return <>
    <p>你的笔记、答题记录、进度都存在你自己的浏览器里。</p>
    <p>你的模型 key 只存在你自己的设备上，只发给你选的服务商，我们看不到。</p>
    <p>网站纯静态运行，不主动采集个人数据。点击「提建议」或「报错题」会跳转到 GitHub，主动提交的 Issue 公开可见。请勿填写姓名、学号、联系方式或密钥。</p>
    <h3>模型密钥</h3>
    <p>Key 只存在当前浏览器里，请勿在公用电脑上保存（浏览器扩展或同域名下的页面有可能读到它）。</p>
    <p>你主动向 AI 提问时，浏览器会把问题和选中的讲义片段直接发给对应的 AI 平台（按你的账号计费）。我们没有后台服务器，只有网页托管平台会收到正常的页面加载请求。</p>
    <p>{model?.recipient??'未保存密钥'}</p>
    <button className="btn" type="button" data-clear-model disabled={!model} onClick={clear}>清除模型密钥</button>
    {message&&<p role="status">{message}</p>}
    <h3>我的错题统计</h3>
    <MistakeExport/>
  </>
}

export function MistakeExport(){
  const {ws}=useXunye()
  const [text,setText]=useState('')
  const [include,setInclude]=useState(false)
  const [pending,confirm]=useState(false)
  const [message,notify]=useState('')
  const field=useRef<HTMLTextAreaElement>(null)
  const course=ws.study?.pack?.ptpack
  function download(body:string){
    if(containsCredential(body)){notify('内容中有密钥，已停止导出。');setText('');return}
    downloadBlob('ai-laoshi-stats.json',new Blob([body],{type:'application/json'}))
    notify('已生成本地文件，未自动提交。')
    confirm(false)
  }
  function exportData(){
    if(!course)return
    try{
      const body=JSON.stringify(mistakeStats(course,ws.learn,include),null,2)
      setText(body)
      if(include){
        confirm(true)
        notify('请核对下方文件全文。贴到公开 Issue 后所有人可见，别写姓名、学号、联系方式。')
      }else download(body)
      requestAnimationFrame(()=>field.current?.nextElementSibling?.scrollIntoView({block:'nearest'}))
    }catch{notify('统计生成失败，请核对课程包编号和浏览器下载权限。')}
  }
  async function copy(){
    if(containsCredential(text)||pending)return
    try{await navigator.clipboard.writeText(text);notify('统计已复制。')}
    catch{field.current?.select();notify('已选中，请使用系统复制快捷键。')}
  }
  return <>
    <p>只导出这门课里你做过的题（包含章节、题号、对错、用时和命中的错因）。默认不含解题想法原文。主动勾选后需先预览再确认，答题格原值、笔记和模型密钥不会导出。</p>
    <label><input type="checkbox" data-include-thoughts checked={include} onChange={e=>{
      setInclude(e.target.checked);setText('');confirm(false);notify('')
    }}/>附上我写的想法</label>
    {!course&&<p>请先打开一门课程，再导出统计。</p>}
    <button className="btn btn-primary" type="button" data-stats-download disabled={!course} onClick={exportData}>{include?'预览文件全文':'导出我的错题统计'}</button>
    <p>如果你想帮我们把错因改准，可以先核对文件内容，再<a href="https://github.com/ynugyz/ai-laoshi/issues/new" target="_blank" rel="noopener noreferrer">到 GitHub 发一条公开反馈（Issue）</a>粘贴上去。注意公开帖子所有人都能看到，完全自愿。</p>
    {message&&<p role="status">{message}</p>}
    {text&&<>
      <textarea className="textarea" ref={field} readOnly aria-label="可复制的错题统计" data-stats-text rows={8} value={text}/>
      {pending?<button type="button" className="btn btn-primary" data-stats-confirm onClick={()=>download(text)}>确认附上想法并下载</button>:
        <button type="button" className="btn" data-stats-copy onClick={copy}>复制统计</button>}
    </>}
  </>
}
