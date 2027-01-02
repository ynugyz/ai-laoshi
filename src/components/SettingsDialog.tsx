import {SiteArchive} from './SiteArchive'
import {Welcome} from './FirstLesson';
import {prefKey,savePref} from '../lib/preferences';
import {Privacy,MistakeExport} from './Privacy';
import {tools, useTools, setTool, type Tool} from '../lib/optionalTools';
import { account, accountKey } from '../lib/account';
import {readGrants} from '../lib/sendGrants';
import { useEffect, useRef, useState } from 'react';
import { useXunye } from '../state/XunyeContext';
import { BOOK_NOTE_LIMIT } from '../lib/guide';
import { SETTINGS_EVENT, readSettings, updateSettings, openSettings, type Settings } from '../lib/settings';
import { shortcutList } from '../lib/shortcuts';

const groups = ['AI 回答','发送确认','外观与排版','划词与快捷键','自测与备份','讲解习惯','可选工具','隐私','导出我的错题统计','新手导学'];
// 输入设备偏好只保留在本机。
const penKey = accountKey('xunye:ink-pen-only');
function readPenOnly() {
  try { return localStorage.getItem(penKey) === '1'; } catch { return false; }
}
export function usePenOnly() {
  const [penOnly, setPenOnly] = useState(readPenOnly);
  useEffect(() => {
    const sync = (e: Event) => setPenOnly(e instanceof CustomEvent ? e.detail : readPenOnly());
    window.addEventListener(penKey, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(penKey, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  function change(next: boolean,automatic=false) {
    if(automatic){
      try{if(localStorage.getItem(penKey)==='0')return}catch{return}
    }
    try { localStorage.setItem(penKey, next ? '1' : '0'); } catch { /* 仍允许本次切换 */ }
    window.dispatchEvent(new CustomEvent(penKey, { detail: next }));
  }
  return [penOnly, change] as const;
}
const examples = {
  strict: '只用勾选的资料作答。没有依据时，会告诉你没找到。',
  assist: '先用资料回答。资料没写的另起一段补充，并标明不在资料里。',
  free: '优先参考资料，也可能用到资料以外的内容。只有带编号的句子可以回看依据。',
};

function Segments({ label, options, value, change, appearance }: {
  label: string; options: [string | number,string][]; value: string | number;
  change: (v: string | number) => void; appearance?: boolean;
}) {
  return <div className="setting-segments" role="group" aria-label={label}>
    {options.map(([key, text]) => <button type="button" key={key}
      data-appearance={appearance ? key : undefined} aria-pressed={value === key}
      onClick={() => change(key)}>{text}</button>)}
  </div>;
}

export function SettingsDialog() {
  const { ws, mutateWs, themePreference, setAppearance, ensureTab, viewport, quiz, setDrawer } = useXunye();
  const enabled=useTools();
  const phone = viewport.width <= 600;
  const bookNote=(note:string)=>mutateWs(prev=>({...prev,study:{...prev.study,note:note.slice(0,BOOK_NOTE_LIMIT)}}));
  const ref = useRef<HTMLDialogElement>(null);
  const [settings, setSettings] = useState(readSettings);
  const [penOnly, setPenOnly] = usePenOnly();
  const [page, setPage] = useState<number | null>(null);
  const pushed = useRef(false);
  const opened = page !== null;
  const index = page == null ? 0 : Math.max(page,0);
  const choose = (next: number) => {
    if (phone && !pushed.current) {
      history.pushState(history.state, '', location.href);
      pushed.current = true;
    }
    setPage(next);
  };
  const close = (all = false) => {
    if (pushed.current) { pushed.current = false; history.back(); }
    setPage(!all && phone && page !== -1 ? -1 : null);
  };
  useEffect(() => {
    const sync = () => setSettings(readSettings());
    const pop = () => {
      if (pushed.current) { pushed.current = false; setPage(-1); }
    };
    const open = (event: Event) => {
      if (quiz || document.querySelector('dialog[open]')) return;
      const target = groups.indexOf((event as CustomEvent).detail);
      setDrawer(null);
      if (target >= 0) choose(target);
      else setPage(phone ? -1 : 0);
    };
    const keys = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === ',' && !e.isComposing && !quiz) {
        e.preventDefault(); openSettings();
      }
    };
    const storage = (e: StorageEvent) => {
      sync();
      if (e.key === 'xunye-theme' || e.key === null) {
        const theme = e.newValue;
        setAppearance(theme === 'light' || theme === 'dark' ? theme : null);
      }
    };
    window.addEventListener('popstate',pop);
    window.addEventListener('storage',storage);
    window.addEventListener(SETTINGS_EVENT,sync);
    window.addEventListener('xunye:settings-open',open);
    window.addEventListener('keydown',keys);
    return () => {
      window.removeEventListener('popstate',pop);
      window.removeEventListener('storage',storage);
      window.removeEventListener(SETTINGS_EVENT,sync);
      window.removeEventListener('xunye:settings-open',open);
      window.removeEventListener('keydown',keys);
    };
  }, [phone,quiz,setDrawer,setAppearance]);
  useEffect(() => {
    document.documentElement.style.setProperty('--text-delta',settings.textDelta+'px');
  }, [settings.textDelta]);
  useEffect(() => {
    const node = ref.current;
    if (!node || !opened) return;
    node.showModal();
    return () => node.close();
  }, [opened]);
  if (!opened) return null;
  const allowedBooks = new Set(readGrants().books.flatMap(raw=>{
    try { const [id] = JSON.parse(raw); return id ? [id] : []; } catch {return []}
  }));
  function segment(field: keyof Settings,label: string, options: [string | number,string][]) {
    return <Segments label={label} value={settings[field] as string | number}
      options={options} change={value => updateSettings({ [field]: value })} />;
  }
  return <dialog className="public-dialog settings" ref={ref} aria-label="设置"
    onCancel={e=>{ e.preventDefault(); close(); }}>
    <nav hidden={phone && page !== -1}>
      <h2>设置</h2>
      {groups.map((label,i)=><button key={label} data-setting={i}
        aria-current={index === i && !phone ? 'page' : undefined} onClick={()=>choose(i)}>{label}</button>)}
    </nav>
    <section key={index} hidden={phone && page === -1}>
      {phone && <button className="btn btn-ghost" onClick={()=>close()}>‹ 返回</button>}
      <h2>{groups[index]}</h2>
      {index===9&&<>
        <Welcome finish={()=>{savePref(prefKey('intro'),true);close(true)}}/>
        {ws.study?.pack?.ptpack&&<button type="button" className="btn" data-tour-again onClick={()=>{
          close(true)
          const detail={id:ws.study!.pack!.id,section:ws.guide?.at,replay:true}
          requestAnimationFrame(()=>window.dispatchEvent(new CustomEvent('open-chapter',{detail})))
        }}>重看本课导学</button>}
      </>}
      {index===7&&<Privacy/>}
      {index===8&&<MistakeExport/>}
      {index===6&&<>
        <p className="t-meta">导师带练默认开启。其他工具按需启用，选择仅保存在本机。</p>
        {(Object.keys(tools) as Tool[]).map(k=><div className="setting-key" key={k}>
          <label><input type="checkbox" data-opt={k} checked={enabled.has(k)} onChange={e=>{
            setTool(k,e.currentTarget.checked)
            if(!e.currentTarget.checked)ensureTab('qa')
          }}/> {tools[k]}</label>
          {enabled.has(k)&&<button type="button" className="btn-link" onClick={()=>{close(true);ensureTab(k)}}>打开</button>}
        </div>)}
      </>}
      {index===0 && <>
        {segment('strictness',groups[0],[['strict','仅限资料'],['assist','资料为主'],['free','自由模式']])}
        <p>{examples[settings.strictness]}</p>
        <div className="setting-example">
          二手房本身不计入 GDP <span className="t-meta">①</span>
          {settings.strictness==='strict' ? <p>资料没有说明中介费怎么计算。</p> :
            <div><small>{settings.strictness==='assist'?'AI 补充 · 不在你的资料里':'只有带数字的句子来自你的资料'}</small>
            <br/>新房计入当年投资，二手房交易中的中介服务另计。</div>}
        </div>
        <p className="t-meta">没连上 AI 时，三档都只列资料原句。自由模式也不会上网查。</p>
      </>}
      {index===1 && <>
        {segment('sendMode',groups[1],[['always','每次确认'],['book','每个学习本问一次'],['direct','直接发送']])}
        <p>联网会发送问题与相关原句。换模型、发送整份资料、每本首次带笔记或发图、开始带学时仍需确认。</p>
        <p>已允许 {allowedBooks.size} 个学习本 · <button className="btn-link" data-revoke-grants
          onClick={()=>updateSettings({sendMode:'always'})}>改回每次确认</button></p>
      </>}
      {index===2 && <>
        <h3>外观</h3>
        <Segments label="外观" appearance value={themePreference ?? 'system'} options={[['light','浅色'],['dark','深色'],['system','跟随系统']]}
          change={v=>setAppearance(v==='light'||v==='dark'?v:null)} />
        <h3>正文字号</h3>
        {segment('textDelta','正文字号',[[-1,'小'],[0,'标准'],[2,'大'],[4,'特大']])}
        <p style={{fontSize:'calc(16px + var(--text-delta))'}}>回答、笔记和原文会一起调整。</p>
        <h3>手写草稿</h3>
        <label><input type="checkbox" data-ink-default checked={penOnly}
          onChange={e=>setPenOnly(e.target.checked)} /> 默认仅电容笔书写</label>
        <p className="t-meta">开启后手指可滑动和缩放，鼠标仍能写。若电容笔被识别为手指，可在画布上关闭。</p>
      </>}
      {index===3 && <>
        <label><input type="checkbox" checked={settings.selection} onChange={e=>updateSettings({selection:e.target.checked})}/> 选中文字后显示浮条</label>
        <h3>快捷键</h3>
        {shortcutList.map(([keys,action])=><div className="setting-key" key={keys}>{action}<kbd>{keys}</kbd></div>)}
      </>}
      {index===4 && <>
        <SiteArchive/>
        <h3>默认题数</h3>{segment('count','默认题数',[3,5,8,10].map(n=>[n,n+' 题']))}
        <h3>默认难度</h3>{segment('difficulty','默认难度',[['easy','简单'],['medium','中等'],['hard','困难']])}
        <h3>资料仅存在当前浏览器</h3>
        <button className="btn" onClick={()=>{close(true);ensureTab('backup');}}>备份与恢复</button>
      </>}
      {index===5 && <div className="study-settings">
        <h3>新学习本先怎么开始</h3>
        <Segments label="新学习本先怎么开始" value={settings.guideFirst?'guide':'ask'}
          options={[['ask','自己问'],['guide','带我学']]} change={v=>updateSettings({guideFirst:v==='guide'?true:undefined})}/>
        <label>对 AI 的长期要求<textarea className="textarea" rows={3} value={settings.studyNote??''}
          placeholder="比如，先举个日常例子，再列算式" maxLength={300} onChange={e=>updateSettings({studyNote:e.target.value||undefined})}/></label>
        <label><span>这一本的要求 <span className="t-meta mono" data-book-count>{ws.study?.note?.length??0}/{BOOK_NOTE_LIMIT}</span></span>
          <textarea className="textarea" rows={5} value={ws.study?.note??''} maxLength={BOOK_NOTE_LIMIT}
          placeholder="这一本需要怎样讲？" onChange={e=>bookNote(e.target.value)}/></label>
        <label className="lesson-quiz-setting"><input type="checkbox" data-lesson-quiz checked={settings.lessonQuiz==='on'}
          onChange={e=>updateSettings({lessonQuiz:e.target.checked?'on':'off'})}/>每节讲完出一道小题</label>
        {ws.study?.pack && <p>来自《{ws.study.pack.title}》课程包
          <button className="btn-link" onClick={()=>bookNote('')}>清空</button>
          <button className="btn-link" onClick={()=>bookNote(ws.study?.pack?.note??'')}>恢复课程默认讲法</button></p>}
        <p className="t-meta">长期要求最多 300 字，这一本最多 1000 字。两段要求冲突时优先用这一本的要求。发送前可以在「看内容」里核对。</p>
      </div>}
    </section>
    <button className="icon-btn" aria-label="关闭设置" data-settings-close onClick={()=>close(true)}>×</button>
  </dialog>;
}
