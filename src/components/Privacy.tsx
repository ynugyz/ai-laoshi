import {useState,useRef} from 'react'
import {useXunye} from '../state/XunyeContext'
import {clearConnection,modelSelection} from '../lib/modelLocal'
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
    <p>我们不收集你的姓名、邮箱、学校、位置。</p>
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
  const [message,notify]=useState('')
  const field=useRef<HTMLTextAreaElement>(null)
  const course=ws.study?.pack?.ptpack
  function exportData(){
    if(!course)return
    try{
      const body=JSON.stringify(mistakeStats(course,ws.learn),null,2)
      setText(body)
      downloadBlob('ai-laoshi-stats.json',new Blob([body],{type:'application/json'}))
      notify('已生成本地文件，未自动提交。')
      requestAnimationFrame(()=>field.current?.nextElementSibling?.scrollIntoView({block:'nearest'}))
    }catch{notify('统计生成失败，请核对课程包编号和浏览器下载权限。')}
  }
  async function copy(){
    try{await navigator.clipboard.writeText(text);notify('统计已复制。')}
    catch{field.current?.select();notify('已选中，请使用系统复制快捷键。')}
  }
  return <>
    <p>只导出这门课里你做过的题（包含章节、题号、对错、用时和命中的错因），以及你写下的解题想法原文。不会带出你填过的具体答案、个人笔记和 AI Key。导出后请先看一遍再决定要不要分享。</p>
    {!course&&<p>请先打开一门课程，再导出统计。</p>}
    <button className="btn btn-primary" type="button" data-stats-download disabled={!course} onClick={exportData}>导出我的错题统计</button>
    <p>如果你想帮我们把错因改准，可以先核对文件内容，再<a href="https://github.com/ynugyz/ai-laoshi/issues/new" target="_blank" rel="noopener noreferrer">到 GitHub 发一条公开反馈（Issue）</a>粘贴上去。注意公开帖子所有人都能看到，完全自愿。</p>
    {message&&<p role="status">{message}</p>}
    {text&&<>
      <textarea className="textarea" ref={field} readOnly aria-label="可复制的错题统计" data-stats-text rows={8} value={text}/>
      <button type="button" className="btn" data-stats-copy onClick={copy}>复制统计</button>
    </>}
  </>
}
