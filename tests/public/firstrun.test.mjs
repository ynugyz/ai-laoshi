import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {readCoursePack} from '../../src/lib/coursePack.ts'
import {validatePack} from '../../src/lib/ptpack.ts'
import {packQuiz} from '../../src/lib/packQuiz.ts'
import {coachScreensFor,exampleFormulaFor} from '../../src/lib/coachCopy.ts'
import {cardFor} from '../../src/lib/bank.ts'
import {recordExercise} from '../../src/lib/exerciseV27.ts'
import {cleanLessonText} from '../../src/lib/lessonText.ts'
import {splitMathTextSegments} from '../../src/lib/mathText.ts'

const pt=validatePack(JSON.parse(fs.readFileSync('packs/prob-ch01-events-probability.ptpack.json')))
const one=pt.lecture.sections[0].id

test('导师讲稿清理引用不改题目溯源，空讲稿仍拒绝',()=>{
  const data=structuredClone(pt)
  const tag='（依据讲义 sec-1-1-key 与 sec-1-1-def）[sec-1-1-f1]'
  data.coach[one].say='先看事件'+tag
  const loaded=validatePack(data)
  assert.equal(loaded.coach[one].say,'先看事件')
  assert.equal(cleanLessonText(data.coach[one].say),'先看事件')
  assert.equal(loaded.items[0].source_quote,pt.items[0].source_quote)
  data.coach[one].say=tag
  assert.throws(()=>validatePack(data))
})
test('行内与显式公式不重叠，原文定位保留原始偏移',()=>{
  const text='比较 overline(AB)、C_n^k、A_15^4 和 $A_n^k$。'
  const spans=splitMathTextSegments(text).filter(s=>s.kind==='math')
  assert.deepEqual(spans.map(s=>text.slice(s.start,s.end)),['overline(AB)','C_n^k','A_15^4','$A_n^k$'])
})
test('无错因节直接从步骤转到总结或练习，不允许悬空错因',()=>{
  const data=structuredClone(pt)
  data.coach[one].misconceptions=[]
  assert.throws(()=>validatePack(data))
  for(const item of data.items)if(item.section===one)item.traps=[]
  validatePack(data)
  for(const hasCard of [false,true]){
    const pages=coachScreensFor({hasCard,hasWidget:false,hasPitfalls:false})
    assert.equal(pages.length,hasCard?3:2)
    assert.doesNotMatch(JSON.stringify(pages),/易错|避坑/)
    assert.equal(pages[1].primaryLabel,hasCard?'收成一张卡':'换我做一道')
  }
})
test('各节总结独立可读，骨架不展示阅卷判据，显示公式或题目提示',()=>{
  for(const item of pt.items.filter(i=>i.level===0)){
    const card=cardFor(pt.meta.id,item.section,item.stem,pt)
    assert.doesNotMatch([card.say,card.core.rule,...card.steps].join(''),/第\s*[(（]?\d+[)）]?\s*空|sec-\d/)
    assert.ok(card.hint.frame&&card.hint.known[0].quote)
    assert.doesNotMatch(JSON.stringify(card.hint),/答卷|sec-\d/)
  }
})
test('即使看过第一步也有三次机会，未用尽时可改对',()=>{
  const once=recordExercise({tries:[],first:true},'1',false)
  const twice=recordExercise(once,'2',false)
  assert.equal(twice.result,undefined)
  assert.equal(recordExercise(twice,'3',false).result,'shaky')
  assert.equal(recordExercise(twice,'4',true).result,'passed')
})
test('闭卷取课包五道不同节的真题，有讲义依据，不足时不凑数',()=>{
  const {workspace:ws,docs,chunks}=readCoursePack(pt)
  const quiz=packQuiz(pt,ws,docs,chunks,'local')
  assert.equal(quiz.length,5)
  assert.equal(new Set(quiz.map(q=>q.citation.docId)).size,5)
  for(const q of quiz){
    const item=pt.items.find(i=>i.stem===q.stem)
    assert.equal(q.answerText,item.answers[0])
    assert.ok(docs.find(d=>d.id===q.citation.docId).readerText.includes(q.sourceQuote))
    if(item.kind==='cloze')assert.deepEqual(q.acceptedAnswers,item.answers)
    else assert.equal(q.options[q.answer],item.answers[0])
  }
  assert.deepEqual(packQuiz(pt,ws,[],[],'local'),[])
  assert.equal(packQuiz({...pt,items:pt.items.filter(i=>i.kind==='cloze')},ws,docs,chunks,'local').length,2)
})
test('例题前两屏给出本节公式入口，作答、避坑、总结和重做首屏都不给',()=>{
  const item=pt.items.find(i=>i.section==='sec-1-5'&&i.level===0)
  const card=cardFor(pt.meta.id,item.section,item.stem,pt)
  assert.ok(card.core.tex.length)
  const full=coachScreensFor({hasCard:true,hasWidget:false})
  assert.deepEqual(full.map(s=>exampleFormulaFor(card,s)?.tex),[card.core.tex,card.core.tex,undefined,undefined])
  assert.equal(exampleFormulaFor(card,full[0]).where,card.core.where)
  const short=coachScreensFor({hasCard:true,hasWidget:false,hasPitfalls:false})
  assert.deepEqual(short.map(s=>Boolean(exampleFormulaFor(card,s))),[true,true,false])
  const redo=coachScreensFor({hasCard:true,hasWidget:false,redoDue:true})
  assert.deepEqual(redo.map(s=>Boolean(exampleFormulaFor(card,s,true))),[false,true,false])
  assert.equal(exampleFormulaFor(undefined,full[0]),undefined)
  assert.equal(exampleFormulaFor({...card,core:{rule:'先核对条件'}},full[0]),undefined)
  assert.equal(exampleFormulaFor({...card,core:{tex:[],where:'无'}},full[1]),undefined)
})
