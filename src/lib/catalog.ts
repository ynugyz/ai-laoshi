import type {PackEntry} from './packs.ts'
import {matchesProfile,type Filters} from './catalogFilters.ts'
export type Chapter={title:string;refs:string[];core:boolean;extra?:boolean}
export type Book={id:string;title:string;textbook?:string;source?:string;chapters:Chapter[]}
export type Choice={book?:string;school?:string;syllabus?:string}
export type Catalog={books:Book[];sections:Record<string,string>;
  schools:{name:string;department:string;major:string;year:string;source:string;book:string;syllabus:string;refs:string[]}[]
  syllabi:{id:string;title:string;refs:string[]}[]}
export function preferences(c:Catalog,b:Book,choice:Choice){
  const school=c.schools.find(s=>s.name===choice.school&&s.book===b.id)
  return {school:school?.name??'',book:choice.book??school?.book??(b.textbook?b.id:'pack'),
    syllabus:choice.syllabus??school?.syllabus??'final'}
}
export function packsFor(b:Book,packs:PackEntry[]){
  const ids=new Set(b.chapters.flatMap(ch=>ch.refs.map(r=>r.split('#')[0])))
  // The file index is alphabetical. Keep the first occurrence in teaching order.
  const entries=new Map(packs.map(p=>[p.id,p]))
  return [...ids].flatMap(id=>entries.get(id)??[])
}
export function shelves(c:Catalog,packs:PackEntry[],filters:Filters,sort:string){
  return c.books.map(b=>{
    const group=packsFor(b,packs)
    const grade=Math.max(0,...group.map(p=>Object.entries(filters).filter(([key,value])=>
      value&&matchesProfile({...p.profile!,textbook:[b.textbook,p.profile?.textbook].join(' '),
        school:[p.profile?.school,...c.schools.filter(s=>s.book===b.id).map(s=>s.name)].join(' ')},{[key]:value})).length))
    return {b,grade,count:group.reduce((n,p)=>n+p.sections,0)}
  }).filter(row=>row.count).sort((a,b)=>b.grade-a.grade||(sort==='name'?a.b.title.localeCompare(b.b.title,'zh'):
    sort==='length'?a.count-b.count:0))
}
let pending:Promise<Catalog>|undefined
export function readCatalog(){
  return pending??=fetch(import.meta.env.BASE_URL+'catalog.json',{credentials:'omit'}).then(async r=>{
    if(!r.ok)throw Error('未能读取章节目录')
    return await r.json() as Catalog
  }).catch(e=>{pending=undefined;throw e})
}
