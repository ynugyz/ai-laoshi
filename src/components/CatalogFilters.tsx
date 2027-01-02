import {assessmentText,type Filters} from '../lib/catalogFilters'
export function CatalogFilters({filters,change,count,sort,order}:{sort?:string;order?:(s:string)=>void;filters:Filters;change:(v:Filters)=>void;count:number}){
  const set=(k:keyof Filters,v:string)=>change({...filters,[k]:v})
  const active=Object.values(filters).some(Boolean)
  return <details className="catalog-filters">
    <summary className="btn-link">筛选课程{active?' · '+count+' 门':''}</summary>
    <div className="catalog-fields">
      <label>学校<input className="input" type="search" value={filters.school??''} onChange={e=>set('school',e.target.value)} placeholder="学校名称"/></label>
      <label>教材<input className="input" type="search" value={filters.textbook??''} onChange={e=>set('textbook',e.target.value)} placeholder="教材名称"/></label>
      <label>考核方式<select className="input" value={filters.assessment??''} onChange={e=>set('assessment',e.target.value)}>
        <option value="">不限</option>
        {Object.entries(assessmentText).map(([v,label])=><option key={v} value={v}>{label}</option>)}
      </select></label>
      <label>目标分数<input className="input" type="number" min="0" max="100" inputMode="numeric" placeholder="分" value={filters.target_score??''} onChange={e=>set('target_score',e.target.value)}/></label>
      <label>可用时间<input className="input" type="number" min="0" step="0.5" inputMode="decimal" placeholder="小时" value={filters.hours??''} onChange={e=>set('hours',e.target.value)}/></label>
      {order&&<label>排序<select className="input" value={sort} onChange={e=>order(e.target.value)}>
        <option value="default">默认顺序</option><option value="name">按名称</option><option value="length">节数从少到多</option>
      </select></label>}
      <button type="button" className="btn-link" onClick={()=>{change({});order?.('default')}}>清空筛选</button>
    </div>
    <p className="t-meta" role="status">{order?'符合条件的课程排在前面，全部 '+count+' 门均可查看。':count?'符合条件的课程共 '+count+' 门':'没找到符合条件的课程，试试清空几个条件。（目前 13 门均为通用基础章节，暂未按具体学校拆分）'}</p>
  </details>
}
