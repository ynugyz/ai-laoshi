import {CatalogFilters} from './CatalogFilters';
import {matchesProfile,type Filters} from '../lib/catalogFilters';
import { useEffect, useRef, useState } from 'react';
import { useXunye } from '../state/XunyeContext';
import { openCourseDialog } from '../lib/coursePack';
import {fetchPack,visibleCourses,type PackEntry} from '../lib/packs';

/** 空本直接选课。课程目录不可用时保留本机导入。 */
export function PackList({ home, grid, onList, opened }: { home?: boolean; grid?:boolean; onList?:(ready:boolean)=>void; opened?: () => void }) {
  const { showToast, server } = useXunye();
  const [packs, setPacks] = useState<PackEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filters,change]=useState<Filters>({});
  const [busy, setBusy] = useState('');
  const [attempt, retry] = useState(0);
  const mounted=useRef(false);
  useEffect(() => {
    let live = true;
    mounted.current=true;
    setFailed(false);
    setPacks(null);
    visibleCourses(server.courseAccess,attempt>0).then(list => { if (live) {setPacks(list);onList?.(!!list.length)} }, () => { if (live) {setFailed(true);onList?.(false)} });
    return () => { live = false;mounted.current=false; };
  }, [attempt,onList,server.courseAccess]);
  async function open(entry: PackEntry) {
    if (busy) return;
    setBusy(entry.file);
    try { const file = await fetchPack(entry); if(!mounted.current)return; opened?.(); openCourseDialog('import', file); }
    catch (error) { showToast(error instanceof Error ? error.message : '没取到这门课'); }
    finally { setBusy(''); }
  }
  if (failed) return <p role="alert">课程列表没加载出来。<button type="button" className="btn-link" onClick={() => retry(n => n + 1)}>重试</button></p>;
  if (!packs) return <p>正在加载课程…</p>;
  if (!packs.length) return <p>暂时还没有内置课程。</p>;
  const shown=packs.filter(p=>matchesProfile(p.profile,filters))
  const controls=<CatalogFilters filters={filters} change={change} count={shown.length}/>
  if(grid)return <>{controls}<div className="home-courses" data-pack-list aria-label="现成课程">
    {shown.map((p,i)=><button type="button" key={p.file} data-pack={p.file} data-pack-rev={p.rev} disabled={!!busy}
      onClick={()=>void open(p)}>
      <span className="course-number" aria-hidden="true">{String(i+1).padStart(2,'0')}</span>
      <span className="course-card-name">{p.title}</span>
      <small>{busy===p.file?'正在打开…':p.sections?p.sections+' 节':p.docs+' 份资料'}</small>
    </button>)}
  </div></>;
  return <>{controls}<div className="pack-list" data-pack-list>
    {home && <h2>现成课程</h2>}
    {shown.map(p => <button type="button" key={p.file} data-pack={p.file} data-pack-rev={p.rev} disabled={!!busy} onClick={() => void open(p)}>
      <span>{p.title}{p.rev>=8&&<small> · 第 {p.rev} 版</small>}</span>
      <small>{busy === p.file ? '正在打开…' : `${p.author ? p.author + ' · ' : ''}${p.lessons ? `${p.lessons} 节讲解` : `${p.docs} 份资料`} · ${p.chars < 10000 ? p.chars + ' 字' : (p.chars / 10000).toFixed(1) + ' 万字'}`}</small>
    </button>)}
  </div></>;
}
