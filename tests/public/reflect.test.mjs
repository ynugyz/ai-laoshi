import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {validatePack} from '../../src/lib/ptpack.ts'
import {mistakeStats,matchedTrap} from '../../src/lib/mistakeStats.ts'
import {reflectionFor,identifiedMistake,attachReflection,followUpRequest,guidedFollowUp} from '../../src/lib/reflect.ts'
import {readLearn,nodeView} from '../../src/lib/learn.ts'
const pt=validatePack(JSON.parse(fs.readFileSync('packs/prob-ch01-events-probability.ptpack.json')))
const q=pt.items.find(q=>q.id==='sec-1-1-m0')
const event={id:'test-1',t:1000,k:'try',n:q.section,q:'first',itemId:q.id,mode:'num',ok:0,lv:0,aidMask:0,
  packTrap:matchedTrap(pt,q.id,'0.12|0.01')}
const value='我用 0.84 减了 0.72'
const learn={v:1,log:[event]}
test('按题号和错因表关联，不命中、已答对、无对应记录时不归因',()=>{
  for(const [i,t] of q.traps.entries()){
    const hit=identifiedMistake(pt,{...event,packTrap:i})
    assert.equal(hit.mistake.wrong_idea,t.wrong_idea)
    assert.equal(hit.number,i+1)
  }
  for(const extra of [{ok:1},{packTrap:60},{packTrap:undefined},{n:'else'},{itemId:'other'}])
    assert.equal(identifiedMistake(pt,{...event,...extra}),undefined)
})
test('自述原文随错误尝试回读，不改对错、次数、帮助位、掌握状态和耗时',()=>{
  const next=readLearn(JSON.parse(JSON.stringify(attachReflection(learn,pt,event.id,value))))
  assert.deepEqual(nodeView(next.log,q.section),nodeView(learn.log,q.section))
  assert.deepEqual(next.log,[{...event,reflection:value}])
  const a=mistakeStats(pt,next).questions.find(r=>r.itemId===q.id).attempts
  assert.deepEqual(a,[{correct:false,elapsedMs:null,trap:1,misconception:1}])
  assert.equal(attachReflection(next,pt,event.id,'再次提交'),next)
  assert.equal(attachReflection(learn,pt,'not-found',value),learn)
})
test('敏感文本、空白和过长内容不落盘，不从导入记录透传',()=>{
  for(const text of ['  ','a'.repeat(401),'test'+'@'+'example.org',['sk','a'.repeat(26)].join('-'),'192.0.2.21']){
    assert.equal(attachReflection(learn,pt,event.id,text),learn)
    assert.ok(!JSON.stringify(mistakeStats(pt,{v:1,log:[{...event,reflection:text}]})).includes(text))
  }
})
test('只使用命中条目的上下文，未知模型响应回退至课包原问',()=>{
  const m=identifiedMistake(pt,event).mistake
  const messages=followUpRequest(m,value)
  assert.deepEqual(JSON.parse(messages[1].content),{wrong_idea:m.wrong_idea,mastered_when:m.mastered_when,ask:m.ask,reflection:value})
  assert.equal(guidedFollowUp(m,'unrecognized'),m.ask)
  assert.ok(guidedFollowUp(m,'EDGE').endsWith('？'))
})

test('按原事件号保存的本机记录能合并新自述，不会在刷新时丢失',async()=>{
  const {mergeLearn}=await import('../../src/lib/tabSync.ts')
  const newer=attachReflection(learn,pt,event.id,value)
  for(const merged of [mergeLearn(learn,newer,false),mergeLearn(newer,learn,true)]){
    assert.equal(merged.log.length,1)
    assert.equal(merged.log[0].reflection,value)
    assert.equal(merged.log[0].ok,0)
  }
})

test('非预设错误可反思，导出不含原话，错因留空，答对和外来题不追问',()=>{
  const unknown={...event,packTrap:undefined}
  const result=reflectionFor(pt,unknown)
  assert.equal(result.number,null)
  assert.equal(result.mistake.wrong_idea,'')
  assert.ok(result.mistake.ask && result.mistake.mastered_when)
  for(const extra of [{ok:1},{n:'other'},{itemId:'other'}])
    assert.equal(reflectionFor(pt,{...unknown,...extra}),undefined)
  const revised=attachReflection({v:1,log:[unknown]},pt,unknown.id,value)
  const [attempt]=mistakeStats(pt,revised).questions[0].attempts
  assert.deepEqual(attempt,{correct:false,elapsedMs:null,trap:null,misconception:null})
})
