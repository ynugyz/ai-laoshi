import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {ptpack2} from '../../scripts/ptpack2.mjs'
import {readCoursePack,importKind} from '../../src/lib/coursePack.ts'
import {validatePack,drillFor,verifyNumber} from '../../src/lib/ptpack.ts'
import {courseFor} from '../../src/lib/coachRoutes.ts'
import {officialCourse} from '../../src/lib/courseIds.ts'
import {resolveExercise,itemsFor,trapsFor,legacyTables} from '../../src/lib/bank.ts'
import {exerciseResult} from '../../src/lib/exerciseV27.ts'
import {normalizeStudy} from '../../src/lib/guide.ts'
import {ranked} from '../../src/lib/coach.ts'
import {filterNodesByTier} from '../../src/lib/scoreTier.ts'

const raw=JSON.parse(fs.readFileSync('packs/prob-ch01-events-probability.ptpack.json'))
const sample=JSON.parse(fs.readFileSync('tests/public/fixtures/gallery-cost.ptpack.json'))
const pack=validatePack(raw)
test('小型合成教案按依赖排序，核心节和先修完全来自包',()=>{
 const ws=normalizeStudy(readCoursePack(ptpack2(sample)).workspace)
 const route=courseFor(ws.study.pack)
 assert.deepEqual(route.pre.mix,['unit'])
 assert.deepEqual(route.first,['unit'])
 assert.deepEqual(ranked(ws.guide,{goal:'base'},route).map(n=>n.id),['unit'])
 assert.deepEqual(filterNodesByTier(ws.guide.nodes,ws.study.pack.id,'pass').map(n=>n.id),['unit'])
 assert.equal(officialCourse(sample.meta.id),false)
})
test('v2 导入与转换后读取结果一致，导师讲稿不会混进左栏',()=>{
 const out=ptpack2(pack)
 assert.equal(importKind(JSON.stringify(pack)),'course')
 assert.equal(out.sources.length,5)
 for(const section of out.route){
   const say=pack.coach[section.id].say
   assert.ok(say===section.lesson.text)
   assert.ok(!out.sources.some(s=>s.text.includes(say)))
 }
 assert.deepEqual(readCoursePack(pack).workspace.study.pack.ptpack,readCoursePack(out).workspace.study.pack.ptpack)
})
test('全部金标题按数据层回读，逐空核对，错一格不能通过',async()=>{
 let objective=0,slots=0
 for(const q of pack.items){
   const drill=drillFor(pack,q)
   const menu=await resolveExercise(pack.meta.id,q.section,drill,drill,pack)
   if(q.kind==='open'){assert.equal(menu,undefined);continue}
   objective++
   const answers=q.kind==='cloze'?q.answers.slice(0,1):q.answers
   assert.equal(menu.current.spec.slots.length,answers.length)
   assert.ok(exerciseResult(menu.current,answers.join('|')).pass,q.id)
   if(q.kind==='single'){
     const pos=q.options.indexOf(q.answers[0])
     for(let i=0;i<q.options.length;i++)assert.equal(exerciseResult(menu.current,String.fromCharCode(65+i)).pass,i===pos)
   }
   for(let i=0;i<answers.length;i++){
     slots++
     assert.equal(exerciseResult(menu.current,answers.with(i,'987654').join('|')).pass,false,q.id)
   }
 }
 assert.equal(objective,29)
 assert.ok(slots>30)
})
test('旧接口只在缺失包数据且题面和题解匹配时回退',()=>{
 const id=pack.meta.id,n=pack.items[0].section,d=drillFor(pack,pack.items[0])
 const key=JSON.stringify([id,n])
 legacyTables.set(key,{...d,variants:[{id:'local-only'}],traps:[{value:'local-only'}]})
 try{
   assert.equal(itemsFor(id,n,d,pack)[0].id,pack.items[1].id)
   assert.equal(trapsFor(id,n,d,pack)[0].value,pack.items[0].traps[0].value)
   assert.equal(itemsFor(id,n,d)[0].id,'local-only')
   assert.equal(trapsFor(id,n,d)[0].value,'local-only')
   assert.deepEqual(trapsFor(id,n,{...d,answer:'999'}),[])
 }finally{legacyTables.clear()}
})
for(const [caseName,change] of [
  ['漏大纲',p=>p.lecture.sections[0].syllabus_ref='missing'],
  ['先修循环',p=>p.coach['sec-1-1'].prereq=['sec-1-2']],
  ['未知字段',p=>p.items[0].extra=true],
  ['选项字母前缀',p=>p.items.find(q=>q.kind==='single').options[0]='A. 旧选项'],
  ['标准答案只写字母',p=>p.items.find(q=>q.kind==='single').answers[0]='B'],
  ['题干内嵌选项',p=>p.items.find(q=>q.kind==='single').stem+=' A. 选项'],
  ['缺单选选项',p=>delete p.items.find(q=>q.kind==='single').options],
  ['少一个数值答案',p=>p.items[0].answers.pop()],
  ['错答案',p=>p.items[0].answers[0]='999'],
  ['任意代码',p=>p.items[0].verify='import os'],
  ['限制性许可',p=>p.meta.license=['CC','BY','NC'].join('-')],
  ['无效讲义引用',p=>p.items[0].source_quote='[unknown] 无此来源'],
  ['无授权内容',p=>p.meta.syllabus.source='付费题库'],
  ['过宽授权',p=>p.coach['sec-1-1'].pass_criteria.no_hint=false],
  ['同一作用空位重复陷阱值',p=>p.items[0].traps.push({...p.items[0].traps[0]})],
  ['指定槽位重复陷阱值',p=>{const q=p.items.find(x=>x.id==='sec-1-1-m0');q.traps[0].slot=1;q.traps.push({...q.traps[0],why:q.traps[0].why+'（另一条）'})}],
  ['填空答案首尾空白后重复',p=>{const q=p.items.find(x=>x.kind==='cloze');q.answers=[q.answers[0],' '+q.answers[0]+' ']}],
  ['母题缺少错因陷阱',p=>p.items.find(q=>q.level===0&&q.kind!=='open').traps=[]],
])test('拦截 '+caseName,()=>{
 const copy=structuredClone(raw);change(copy)
 assert.throws(()=>ptpack2(copy))
})
test('不同槽位的同值陷阱不拦截，叠加缺省槽位同值陷阱则拦截',()=>{
 const copy=structuredClone(raw),q=copy.items.find(x=>x.id==='sec-1-1-m0');
 q.traps[0].slot=1;q.traps[1].slot=2;q.traps[1].value=q.traps[0].value;
 assert.doesNotThrow(()=>validatePack(copy));
 q.traps.push({value:q.traps[0].value,wrong_idea:q.traps[0].wrong_idea,why:q.traps[0].why});
 assert.throws(()=>ptpack2(copy),/同一作用空位存在重复的错因陷阱值/);
})
test('错因陷阱 value 的数值等价与全角空白等价也算重复',()=>{
 const a=structuredClone(raw),qa=a.items.find(x=>x.id==='sec-1-1-m0');
 qa.traps[0].slot=1;qa.traps[1].slot=1;qa.traps[0].value='0.12';qa.traps[1].value='3/25';
 assert.throws(()=>ptpack2(a),/同一作用空位存在重复的错因陷阱值/);
 const b=structuredClone(raw),qb=b.items.find(x=>x.id==='sec-1-1-m0');
 qb.traps[0].slot=1;qb.traps[1].slot=1;qb.traps[0].value='条件写反';qb.traps[1].value=' 条件写反　';
 assert.throws(()=>ptpack2(b),/同一作用空位存在重复的错因陷阱值/);
})
test('level 0 母题错因陷阱要求豁免 open 题，两个示例课包不受影响',()=>{
 const okCopy=structuredClone(sample),okQ=okCopy.items.find(x=>x.id==='unit-0');
 okQ.kind='open';okQ.rubric=['能说明计算理由'];okQ.traps=[];
 assert.doesNotThrow(()=>validatePack(okCopy));
 const badCopy=structuredClone(sample);
 badCopy.items.find(x=>x.id==='unit-0').traps=[];
 assert.throws(()=>ptpack2(badCopy),/母题至少需要一条错因陷阱/);
 assert.doesNotThrow(()=>ptpack2(structuredClone(sample)));
})
test('本节 misconceptions 为空数组时允许 level 0 母题不带 traps',()=>{
 const copy=structuredClone(sample),sec=copy.items[0].section;
 copy.coach[sec].misconceptions=[];
 for(const q of copy.items)if(q.section===sec)q.traps=[];
 assert.doesNotThrow(()=>validatePack(copy));
})
test('文字陷阱仅内部空格不同不算重复，如 SELECT a b 与 SELECT ab',()=>{
 const copy=structuredClone(raw),q=copy.items.find(x=>x.id==='sec-1-1-m0');
 const base=q.traps[0];
 q.traps.push({...base,value:'SELECT a b'},{...base,value:'SELECT ab'});
 assert.doesNotThrow(()=>validatePack(copy));
})
test('数值验算拒绝非白名单表达式',()=>{
 assert.equal(verifyNumber('2+3*4',{},'14'),true)
 assert.equal(verifyNumber('Math.random()',{},'0'),false)
 assert.equal(verifyNumber('1/0',{},'0'),false)
})

test('对照表转换为表头、四行和可定位的单元格，不注入竖线',()=>{
  const rawBook=ptpack2(raw)
  const view=readCoursePack(rawBook)
  const doc=view.docs[0]
  const block=doc.blocks.find(b=>b.table)
  assert.deepEqual(block.table.headers.map(c=>c.text),['条件说法','集合写法'])
  assert.equal(block.table.rows.length,4)
  for(const cell of [...block.table.headers,...block.table.rows.flat()]){
    assert.equal(doc.readerText.slice(cell.start,cell.end),cell.text)
    assert.doesNotMatch(cell.text,/[|｜]/)
  }
})
test('课程目录五个筛选条件可以组合和清除',async()=>{
  const {matchesProfile}=await import('../../src/lib/catalogFilters.ts')
  const profile={school:'示范校',textbook:'样例教材',assessment:'closed',target_score:'85-95',hours:6}
  const ok={school:'示范',textbook:'教材',assessment:'closed',target_score:'90',hours:'6'}
  assert.ok(matchesProfile(profile,ok))
  for(const [k,v] of Object.entries({school:'另一校',textbook:'另一书',assessment:'open',target_score:'98',hours:'4'}))assert.ok(!matchesProfile(profile,{...ok,[k]:v}))
  assert.ok(matchesProfile(profile,{}))
})
