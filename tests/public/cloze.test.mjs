import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {convert,drillFor,validatePack} from '../../src/lib/ptpack.ts'
import {readCoursePack,inspectCourse} from '../../src/lib/coursePack.ts'
import {normalizeStudy} from '../../src/lib/guide.ts'
import {checkSpec,scoreTry} from '../../src/lib/guideCheck.ts'
import {matchesCloze,normalizeCloze} from '../../src/lib/cloze.ts'
import {resolveExercise} from '../../src/lib/bank.ts'
import {exerciseResult} from '../../src/lib/exerciseV27.ts'
import {isQuizAnswerCorrect} from '../../src/lib/quiz.ts'

const bundle=JSON.parse(fs.readFileSync('packs/prob-ch01-events-probability.ptpack.json'))
const accepted=['分子分母公因数','公因子','公因数']
const file=convert(bundle)
function readAnswer(input){
  const preview=readCoursePack(input)
  assert.deepEqual(preview.warnings,[])
  const ws=normalizeStudy(JSON.parse(JSON.stringify(preview.workspace)))
  const node=ws.guide.nodes.find(n=>n.id==='sec-1-2')
  return {pt:ws.study.pack.ptpack,node,check:node.lesson.check}
}
for(const [label,input] of [['v2',bundle],['v1+教案',file]])test(label+' 读取与存档恢复保留 1.2 节的所有等价写法',async()=>{
  const {check,pt,node}=readAnswer(input)
  assert.deepEqual(check.acceptedAnswers,accepted)
  const question=pt.items.find(q=>q.id==='sec-1-2-c2')
  const menu=await resolveExercise(pt.meta.id,node.id,node.lesson.drill,drillFor(pt,question),pt)
  assert.equal(menu.current.spec.slots.length,1)
  for(const raw of [...accepted,' 公 因 子 。','分子分母公因数；']){
    assert.equal(scoreTry(check,[],raw).correct,true)
    assert.equal(exerciseResult(menu.current,raw).pass,true)
  }
  for(const raw of ['公因','公因子之一','公倍数','公分母','分子分母']){
    assert.equal(isQuizAnswerCorrect(check,raw),false)
    assert.equal(exerciseResult(menu.current,raw).pass,false)
  }
})
test('兼容无别名的旧题，NFKC、空白、句末标点和英文大小写',()=>{
  assert.equal(matchesCloze(' ＦＯＯ　bAr！ ',['foobar']),true)
  assert.equal(matchesCloze('foo.bar',['foobar']),false)
  assert.equal(matchesCloze('...', ['...']),false)
  assert.equal(isQuizAnswerCorrect({type:'cloze',options:[],answer:-1,answerText:'公因数'},'公因子'),false)
})
test('数值写法等价，别名里的分数也受理',()=>{
  const targets=['0.5','1/2','50%']
  for(const target of targets)for(const raw of targets){
    assert.ok(isQuizAnswerCorrect({type:'cloze',options:[],answer:-1,answerText:'一半',acceptedAnswers:[target]},raw))
  }
  assert.equal(matchesCloze('50',targets),false)
  assert.equal(matchesCloze('1/0',targets),false)
})
test('普通 v1 的 CheckSpec 可声明别名，坏别名不接受',()=>{
  const q={type:'cloze',stem:'约分先找____。',answer:'公因数',acceptedAnswers:['公因子'],quote:'约分先找到公因数。'}
  const hits=[{text:q.quote}]
  assert.deepEqual(checkSpec(q,hits).acceptedAnswers,['公因子'])
  assert.equal(checkSpec({...q,acceptedAnswers:[null]},hits),undefined)
  assert.deepEqual(inspectCourse(file),[])
})
test('课包填空答案按判分归一化拒绝重复，保留不同等价别名',()=>{
  assert.equal(new Set(accepted.map(normalizeCloze)).size,accepted.length)
  assert.doesNotThrow(()=>validatePack(structuredClone(bundle)))
  for(const dup of ['公因数 ',' 公因数。','公　因　数']){
    const copy=structuredClone(bundle)
    copy.items.find(q=>q.id==='sec-1-2-c2').answers=['公因数','公因子',dup]
    assert.throws(()=>validatePack(copy),/填空答案归一化后重复/)
  }
  const fullWidth=structuredClone(bundle)
  fullWidth.items.find(q=>q.id==='sec-1-2-c2').answers=['ＦＯＯ','foo']
  assert.throws(()=>validatePack(fullWidth),/填空答案归一化后重复/)
})
