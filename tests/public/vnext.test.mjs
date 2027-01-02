import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {compileCatalog} from '../../scripts/catalog.mjs'
import katex from 'katex'
import {splitMathTextSegments} from '../../src/lib/mathText.ts'
import {shelves,preferences,packsFor} from '../../src/lib/catalog.ts'
import {recordClosed,firstLesson,diagnosis,passed,schedule,plans} from '../../src/lib/firstLesson.ts'
import {emptyProfile,recordResponse,validProfile,annotate,enqueue,hasMastery,mergeProfiles} from '../../src/lib/studyProfile.ts'
import {dayKey} from '../../src/lib/coach.ts'
import {daysFrom,readLearn,nodeView} from '../../src/lib/learn.ts'
import {mergeLearn} from '../../src/lib/tabSync.ts'
import {mistakeStats} from '../../src/lib/mistakeStats.ts'
import {createDefaultWorkspace} from '../../src/lib/types.ts'
import {prefKey,savePref,readPref} from '../../src/lib/preferences.ts'
import {exportSite,parseSite,replaceSettings} from '../../src/lib/siteArchive.ts'

const json=f=>JSON.parse(fs.readFileSync(f,'utf8'))
const packs=json('public/packs/index.json').packs
const source=json('catalog/books.json')
const books=packs.map(p=>json('public/packs/'+p.file))
const c=compileCatalog(source,books),linear=c.books.find(b=>b.id==='linear')
const pt=books.find(p=>p.id==='prob-ch01-events-probability').study.ptpack
const {entry,retry,closed}=firstLesson(pt)
const ref=pt.meta.id+'#'+entry.section
const now=Date.now()
function mockStorage(t){
  const values=new Map()
  const storage={get length(){return values.size},key:i=>[...values.keys()][i],getItem:k=>values.get(k)??null,
    setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)}
  const original=['window','localStorage'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)])
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage})
  globalThis.window={dispatchEvent(){}}
  t.after(()=>{for(const [k,d] of original)if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k]})
  return storage
}
function snapshot(){
  return {notebook:{id:'nb-default',isDefault:false,name:'练习本',createdAt:now,updatedAt:now,allowDemoSeed:false},
    workspace:createDefaultWorkspace(now),docs:[],chunks:[],cacheKeys:[]}
}
test('42 包合成 16 门，十六本目录所有节均可达且跨包同名节不串',()=>{
  assert.equal(packs.length,42)
  assert.deepEqual(packsFor(linear,packs).map(p=>p.id),[
    'linalg-matrix','linalg-ch12-perm-cramer','linalg-ch34-systems-vectors','linalg-ch05-eigen-quadratic',
  ])
  assert.equal(packsFor(c.books[2],packs)[0].id,'calc-limits')
  assert.equal(books.reduce((n,b)=>n+b.study.ptpack.items.length,0),1412)
  assert.equal(books.flatMap(b=>Object.values(b.study.ptpack.coach)).flatMap(c=>c.misconceptions).length,672)
  assert.equal(books.flatMap(b=>b.study.ptpack.items).flatMap(q=>q.traps).length,2619)
  assert.equal(c.books.length,16)
  const chapters=c.books.flatMap(b=>b.chapters)
  assert.equal(chapters.length,119)
  assert.equal(chapters.filter(ch=>ch.refs.length).length,111)
  assert.ok(chapters.every(ch=>!ch.extra))
  assert.deepEqual(c.books.slice(0,3).map(b=>b.chapters.length),[6,15,7])
  assert.deepEqual(linear.chapters.map(ch=>ch.refs.length),[3,4,3,3,6,0])
  const refs=c.books.flatMap(b=>b.chapters.flatMap(ch=>ch.refs))
  assert.equal(new Set(refs).size,235)
  assert.equal(refs.length,Object.keys(c.sections).length)
  assert.deepEqual(c.books.slice(0,3).map(b=>b.chapters.map((ch,i)=>ch.refs.length?i+1:0).filter(Boolean)),[[1,2,3,4,5],[1,2,3,4,5,6,7,8],[1,2,3,4,5,6,7]])
  assert.deepEqual(c.syllabi.find(s=>s.id==='focus').refs,c.books.flatMap(b=>b.chapters.filter(ch=>ch.core).flatMap(ch=>ch.refs)))
  for(const b of books){
    const pt=b.study.ptpack
    for(const [section,coach] of Object.entries(pt.coach)){
      for(const pre of coach.prereq){
        const i=refs.indexOf(b.id+'#'+pre)
        assert.ok(i>=0&&i<refs.indexOf(b.id+'#'+section),b.id+'#'+section+' missing prerequisite '+pre)
      }
    }
  }
  assert.equal(c.schools.length,0)
})
for(const ref of ['missing#sec-1-1','linalg-matrix#missing','sec-1-1'])test('构建拒绝错误引用 '+ref,()=>{
  const copy=structuredClone(source)
  copy.books[0].chapters[0].refs.push(ref)
  assert.throws(()=>compileCatalog(copy,books),/引用不存在/)
})
test('未核学校不进目录，个人选择优先于公开条目，恢复后按默认参照',()=>{
  const bad={...source,schools:[{refs:[],book:'linear'}]}
  assert.throws(()=>compileCatalog(bad,books))
  const example={...c,schools:[{name:'测试',book:linear.id,syllabus:'focus'}]}
  assert.equal(preferences(example,linear,{school:'测试'}).syllabus,'focus')
  assert.equal(preferences(example,linear,{school:'测试',syllabus:'final'}).syllabus,'final')
  assert.equal(preferences(c,linear,{}).book,'linear')
  assert.equal(preferences(c,c.books.at(-1),{}).book,'finance-corporate')
  assert.equal(preferences(c,{...c.books.at(-1),textbook:undefined},{}).book,'pack')
})
test('教材和考核等五项均只置顶，不过滤到空页',()=>{
  for(const filters of [{school:'不存在'},{textbook:'同济'},{assessment:'open'},{hours:'2'},{target_score:'60'}])
    assert.equal(shelves(c,packs,filters,'default').length,16)
  assert.equal(shelves(c,packs,{textbook:'浙大'},'default')[0].b.id,'probability')
})
test('所有课包可从错因单选进入同节异题及闭卷两问',()=>{
  for(const p of books){
    const pack=p.study.ptpack
    for(const sec of pack.lecture.sections){
      const {entry,retry,closed}=firstLesson(pack,sec.id)
      assert.equal(entry.kind,'single')
      const all=[entry,retry,...closed]
      assert.equal(new Set(all.map(q=>q.id)).size,4)
      assert.ok(all.every(q=>q.section===sec.id))
    }
  }
  assert.ok(diagnosis(pt,entry,'A'))
  assert.equal(diagnosis(pt,entry,'D'),undefined)
  assert.equal(passed(entry,['B']),true)
  const copy=structuredClone(pt)
  for(const q of copy.items)q.traps=[]
  assert.equal(firstLesson(copy).entry.id,entry.id)
})
test('闭卷须两问全对，只计一次独立做对，计划的四种间隔合并后仍生效',()=>{
  const answers=closed.map(q=>q.answers)
  const learn=recordClosed(undefined,closed,answers,now,'test')
  assert.equal(learn.log.length,1)
  for(const pace of plans){
    const saved=mergeLearn(learn,schedule(learn,'test',pace,now),false)
    const view=nodeView(saved.log,entry.section,{exam:saved.exam})
    assert.equal(view.word,'独立做对')
    assert.equal(view.due,daysFrom(now,pace.gap))
  }
  assert.equal(recordClosed(undefined,closed,[answers[0],['wrong']],now,'miss').log[0].ok,0)
})
const words='我以为这两件事都不能发生'
const first={id:'a',source:'导学',timestamp:now,hintUsed:false,lectureOpen:false}
const attempt=recordResponse(undefined,pt,entry,['A'],false,first)
const noted=annotate(attempt,'a',words)
test('档案 v1 的日志追加、合并去重，错因、原话和到期日回读',()=>{
  const a=enqueue(noted,ref,dayKey(now),now)
  const b=mergeLearn(attempt,readLearn(JSON.parse(JSON.stringify(a))))
  assert.equal(b.profile.attempts.length,1)
  const fact=b.profile.attempts[0]
  assert.equal(fact.reflection,words)
  assert.ok(fact.misconceptionId.startsWith(ref))
  assert.equal(fact.sectionRef,ref)
  assert.equal(b.profile.reviews[0].dueDate,dayKey(now))
  assert.ok(validProfile(b.profile))
  assert.equal(mergeProfiles(b.profile,b.profile).attempts.length,1)
  assert.equal(JSON.stringify(b.profile).includes('"mastered"'),false)
  const all={...emptyProfile(),attempts:Array.from({length:800},(_,i)=>({...fact,id:'item-'+i}))}
  assert.equal(readLearn({profile:all}).profile.attempts.length,800)
})
test('掌握按同节异题、独立、无提示、闭卷动态计算',()=>{
  const status=(q,patch={},ok=true)=>recordResponse(noted,pt,q,q.answers,ok,{...first,id:'b',source:'练习',...patch}).profile
  assert.equal(hasMastery(status(entry),ref,pt),false)
  assert.equal(hasMastery(status(retry,{hintUsed:true}),ref,pt),false)
  assert.equal(hasMastery(status(retry,{lectureOpen:true}),ref,pt),false)
  assert.equal(hasMastery(status(retry,{},false),ref,pt),false)
  assert.equal(hasMastery(status(retry),ref,pt),true)
  const copy=structuredClone(pt)
  copy.items.find(i=>i.id===retry.id).stem='从 8 件中取 3 件'
  copy.items.find(i=>i.id===entry.id).stem='从 5 件中取 2 件'
  assert.equal(hasMastery(status(retry),ref,copy),false)
  assert.equal(hasMastery(status(retry),'other#'+entry.section,pt),false)
})
test('统计默认绝无学生原话、原答，只有显式选择才附上安全想法',()=>{
  const safe=JSON.stringify(mistakeStats(pt,noted))
  assert.ok(!safe.includes(words))
  assert.doesNotMatch(safe,/reflection|"answer"/)
  assert.ok(JSON.stringify(mistakeStats(pt,noted,true)).includes(words))
  assert.ok(!JSON.stringify(mistakeStats(pt,noted,{include:true})).includes(words))
})
test('整站往返保留六项偏好、书目选择和档案，排除凭据，恢复不更改目标设备模型',t=>{
  const store=mockStorage(t)
  const prefs={filters:{school:'示例'},sort:'name',left:'source',toc:[1,2],split:{book:'a',tab:'n',previous:'q'},
    due:true,queue:['q1','q2'],choice:{book:'linear',syllabus:'final'},chapter:true}
  for(const [kind,value] of Object.entries(prefs))savePref(prefKey(kind,kind==='filters'?'':'a'),value)
  const key=crypto.randomUUID(),model='pagetrace:local-model:v1'
  store.setItem(model,JSON.stringify({provider:'deepseek',model:'m',credential:key}))
  store.setItem('unrelated',key)
  store.setItem('xunye-theme','dark')
  const book=snapshot()
  book.workspace.learn=noted
  book.workspace.qaDraft='text '+key
  book.workspace.apiKey=key
  const out=exportSite([book],book.notebook.id,store)
  assert.ok(!out.includes(key)&&!out.includes(model))
  const data=parseSite(out)
  assert.equal(data.books[0].workspace.learn.profile.attempts[0].reflection,words)
  const hazardous=annotate(attempt,'a',key)
  assert.ok(!JSON.stringify(mistakeStats(pt,hazardous,true)).includes(key))
  store.setItem(model,'local-only')
  store.setItem('xunye-theme','light')
  replaceSettings(store,data.settings)
  assert.equal(store.getItem(model),'local-only')
  assert.equal(store.getItem('xunye-theme'),'dark')
  for(const [kind,value] of Object.entries(prefs))assert.deepEqual(readPref(prefKey(kind,kind==='filters'?'':'a'),null),value)
})
test('整站拒绝错版、改写、重复本、越权键与缺失活动本',t=>{
  const store=mockStorage(t),book=snapshot()
  const raw=exportSite([book],book.notebook.id,store)
  for(const corrupt of [d=>d.version=2,d=>d.books[0].backup.payload.notebook.name='changed',
      d=>d.books.push(d.books[0]),d=>d.settings['pagetrace:local-model:v1']='oops',d=>d.active='other']){
    const data=JSON.parse(raw)
    corrupt(data)
    assert.throws(()=>parseSite(JSON.stringify(data)))
  }
})

test('42 包原有 15,882 条公式和线代考前新增 20 条均可排版',()=>{
  const files=fs.readdirSync('packs').filter(f=>f.endsWith('.ptpack.json')).sort()
  assert.deepEqual(files,packs.map(p=>p.id+'.ptpack.json').sort())
  const withoutMath=[]
  let total=0,examMath=0
  for(const file of files){
    let count=0
    function check(value,key,inExam=false){
      if(typeof value==='string'){
        const segments=['math_latex','latex'].includes(key)?[{kind:'math',tex:value}]:splitMathTextSegments(value)
        for(const part of segments)if(part.kind==='math'){
          count++
          if(inExam)examMath++
          katex.renderToString(part.tex,{throwOnError:true,strict:'ignore',trust:false,maxExpand:1000,maxSize:20})
        }
      }else if(value&&typeof value==='object'){
        for(const [name,v] of Object.entries(value))if(!['verify','mathml'].includes(name))check(v,name,inExam||name==='must_formulas')
      }
    }
    check(json('packs/'+file))
    if(!count)withoutMath.push(file)
    total+=count
  }
  assert.deepEqual(withoutMath,['fin-cn-ch08-15-macro-open.ptpack.json','py-ch05-08-containers-oop.ptpack.json'])
  assert.equal(total-examMath,15882)
  assert.equal(examMath,20)
  assert.equal(total,15902)
})
