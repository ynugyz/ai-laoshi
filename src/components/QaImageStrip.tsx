import { useCallback, useEffect, useRef, useState } from 'react';
import { imageHint, NO_VISION, prepareImage, type PhotoMemory } from '../lib/qaImages';
import { account } from '../lib/account';
import { KeptPhotos, loadPhotos } from '../lib/photoStore';
import type { ServerStatus } from '../lib/api';

export function useQaImages(book: string, server: ServerStatus, notify: (msg:string)=>void, open: (kind:'qa')=>void) {
  const [images,setImages] = useState<string[]>([]);
  const [busy,setBusy] = useState(false);
  const current = useRef(book);
  current.current = book;
  const told = useRef(notify);
  told.current = notify;
  const cache = useRef<PhotoMemory | null>(null);
  cache.current ??= new KeptPhotos(() => current.current, () => told.current('这张题图没能存到本机，刷新后会看不到'));
  const version = useRef(0);
  const queue = useRef<File[]>([]);
  const pending = useRef(false);
  const values = useRef<string[]>([]);
  const available = !!server.connected && server.text?.images === true && !server.text.cropOnly;
  const replace = useCallback((urls:string[]) => {
    values.current = urls;
    setImages(urls);
  },[]);
  const clear = useCallback(() => {
    version.current++;
    queue.current=[];
    replace([]);
    pending.current = false;
    setBusy(false);
  }, [replace]);
  useEffect(() => {
    clear();
    cache.current!.clear();
    return () => { version.current++; cache.current!.clear(); };
  },[book,clear]);
  const add = useCallback(async (files: File[]) => {
    if (!available) return notify(NO_VISION);
    const free=Math.max(0,2-values.current.length-queue.current.length);
    if (files.length>free) notify('一次最多 2 张图');
    queue.current.push(...files.slice(0,free));
    if (pending.current || !queue.current.length) return;
    pending.current = true;
    setBusy(true);
    const token = version.current;
    open('qa');
    try {
      while (queue.current.length && token===version.current) {
        const file=queue.current[0];
        try {
          const url = await prepareImage(file);
          if (token !== version.current) return;
          replace([...values.current,url]);
        } catch (err) {
          if (token !== version.current) return;
          notify(err instanceof Error && !(err instanceof DOMException) ? err.message : '这张图打不开，请截图后再贴');
        }
        queue.current.shift();
      }
    } finally {
      if (token === version.current) {
        pending.current = false;
        setBusy(false);
        requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>('.qa-textarea')?.focus({preventScroll:true}));
      }
    }
  },[available,open,notify,replace]);
  const remove = useCallback((index:number)=>replace(values.current.filter((_,i)=>i!==index)),[replace]);
  return { images, busy, available, add, remove, clear, cache:cache.current, stored:loadPhotos as ((book:string,turn:string)=>Promise<string[]>) | undefined };
}
export type ImageDraft = ReturnType<typeof useQaImages>;

export function QaImageStrip({images,remove,count,consent=false}:{
  images: string[]; remove: (index:number)=>void; count: number; consent?:boolean;
}) {
  const zoom=useRef<HTMLDialogElement>(null);
  const [index,show]=useState(0);
  if (!images.length) return null;
  return <div className="qa-image-strip">
    {images.map((url,i)=><div className="qa-image" key={i}>
      <button type="button" data-image-zoom aria-label={'查看第 '+(i+1)+' 张大图'}
        onClick={()=>{show(i);zoom.current?.showModal()}}>
        <img alt={'题目图片 '+(i+1)} src={url} width="56" height="56"/>
      </button>
      <button type="button" data-image-remove aria-label={'移除第 '+(i+1)+' 张图'} onClick={()=>remove(i)}>×</button>
    </div>)}
    <dialog className="qa-photo-zoom" aria-label="题图预览" ref={zoom}
      onCancel={event=>{event.stopPropagation();event.preventDefault();zoom.current?.close()}}>
      <button type="button" onClick={()=>zoom.current?.close()} aria-label="关闭题图预览">
        <img alt="即将发送的题目图片" src={images[index]??images[0]}/>
        <span>点击图片关闭</span>
      </button>
    </dialog>
    <span className="t-meta" aria-live="polite">{consent ? '含 '+images.length+' 张图片' : imageHint(count)}</span>
  </div>;
}

export function QaImageButton({draft,disabled}:{draft: ImageDraft;disabled:boolean}) {
  const input=useRef<HTMLInputElement>(null);
  if (!draft.available) return null;
  return <>
    <input ref={input} hidden type="file" accept="image/*" multiple onChange={event=>{
      const files=Array.from(event.target.files??[]);
      event.target.value='';
      if(files.length)void draft.add(files);
    }}/>
    <button type="button" className="qa-image-add" aria-label="添加题目图片" data-tip="选图或粘贴题目" disabled={disabled||draft.busy}
      onClick={()=>input.current?.click()}>
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="9" cy="9" r="1.5"/><path d="m4 18 5-5 3 3 4-5 5 6"/>
      </svg>
    </button>
  </>;
}

export function TurnPhotos({book,turn,count}:{book:string;turn:string;count:number}) {
  const [urls,setUrls]=useState<string[]>([]);
  const holder=useRef<HTMLSpanElement>(null);
  const [index,show]=useState(0);
  const zoom=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    let live=true;
    const load=()=>void loadPhotos(book,turn).then(v=>{if(live)setUrls(v)},()=>{});
    const saved=(e:Event)=>{if((e as CustomEvent).detail===turn)load()};
    let observer:IntersectionObserver|undefined;
    if(account && holder.current && typeof IntersectionObserver!=='undefined'){
      observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){observer?.disconnect();load()}});
      observer.observe(holder.current);
    }else load();
    window.addEventListener('xunye:photo-saved',saved);
    const retry=()=>{const rect=holder.current?.getBoundingClientRect();if(rect&&rect.bottom>0&&rect.top<innerHeight)load()};
    window.addEventListener('online',retry);
    return ()=>{live=false;observer?.disconnect();window.removeEventListener('xunye:photo-saved',saved);window.removeEventListener('online',retry)};
  },[book,turn]);
  if(!urls.length)return <span ref={holder} className="t-meta">含 {count} 张图</span>;
  return <span className="turn-photos">
    {urls.map((url,i)=><button type="button" key={i} aria-label={'查看题图 '+(i+1)} onClick={()=>{show(i);zoom.current?.showModal()}}>
      <img alt="" src={url} width="56" height="56"/></button>)}
    <dialog className="qa-photo-zoom" aria-label="题图" ref={zoom} onCancel={e=>{e.stopPropagation();e.preventDefault();zoom.current?.close()}}>
      <button type="button" onClick={()=>zoom.current?.close()} aria-label="关闭题图"><img alt="这道题的原图" src={urls[index]??urls[0]}/><span>点击图片关闭</span></button>
    </dialog>
  </span>;
}
