import {BookShelf} from './BookShelf';
import { useEffect, useRef, useState } from 'react';
import { useXunye } from '../state/XunyeContext';
import { openCourseDialog } from '../lib/coursePack';
import {fetchPack,visibleCourses,type PackEntry} from '../lib/packs';

export function PackList({embedded=false,opened}:{embedded?:boolean;opened?:()=>void}) {
  const { showToast, server } = useXunye();
  const [packs, setPacks] = useState<PackEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState('');
  const [attempt, retry] = useState(0);
  const mounted=useRef(false);
  useEffect(() => {
    let live = true;
    mounted.current=true;
    setFailed(false);
    setPacks(null);
    visibleCourses(server.courseAccess,attempt>0).then(
      list => { if (live) setPacks(list); },
      () => { if (live) setFailed(true); },
    );
    return () => { live = false;mounted.current=false; };
  }, [attempt,server.courseAccess]);
  async function open(entry: PackEntry, section?:string,direct?:boolean) {
    if (busy) return;
    setBusy(entry.file);
    try {
      const file = await fetchPack(entry);
      if(!mounted.current)return;
      if(section){
        const detail={id:entry.id,section,direct:embedded||direct,fromBrowse:embedded};
        window.dispatchEvent(new CustomEvent('open-chapter',{detail}));
      }
      opened?.();
      openCourseDialog('import', file);
    } catch (error) { showToast(error instanceof Error ? error.message : '没取到这门课'); }
    finally { setBusy(''); }
  }
  if (failed) return <p role="alert">课程列表没加载出来。<button type="button" className="btn-link" onClick={() => retry(n => n + 1)}>重试</button></p>;
  if (!packs) return <p>正在加载课程…</p>;
  if (!packs.length) return <p>暂时还没有内置课程。</p>;
  return <BookShelf packs={packs} open={open} busy={busy} embedded={embedded}/>
}
