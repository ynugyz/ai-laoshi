import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {convert} from '../../src/lib/ptpack.ts'

// The published catalog currently has equations in every section. Serve a valid
// in-memory pack and matching index only to this browser context.
async function withoutFormulas(p){
  const pack=JSON.parse(fs.readFileSync('packs/linalg-ch12-perm-cramer.ptpack.json'))
  const topic=pack.lecture.sections[0]
  topic.blocks=topic.blocks.filter(b=>b.type!=='formula')
  const body=JSON.stringify(convert(pack))
  const index=JSON.parse(fs.readFileSync('dist/packs/index.json'))
  const entry=index.packs.find(e=>e.id===pack.meta.id)
  entry.bytes=Buffer.byteLength(body)
  entry.sha256=createHash('sha256').update(body).digest('hex')
  await p.route('**/packs/index.json',route=>route.fulfill({json:index}))
  await p.route('**/packs/'+entry.file,route=>route.fulfill({body,contentType:'application/json'}))
  return {topic,ref:entry.id+'#'+topic.id}
}

export async function exerciseCenter({p,width,out,metrics,raw,loc,click,state}){
  const desktop=width>=1100
  const showSource=async()=>{
    if(width!==390)return click(desktop?'[data-coach-rail=left]':'[data-coach-source]')
    // A locator click auto-scrolls the sticky toolbar before pointerdown.
    // Tap its actual on-screen position so the example stays in view on return.
    const bar=await loc('[data-coach-source]').boundingBox()
    await p.touchscreen.tap(bar.x+bar.width/2,bar.y+bar.height/2)
    await loc('[data-lecture-body]').waitFor()
  }
  const hideSource=()=>click(desktop?'[data-coach-desk-toggle=left]':'[data-coach-left] .drawer-close')
  const section=raw.lecture.sections[0]
  const expected=section.blocks.filter(b=>!['example','chapter_header','section_header'].includes(b.type))
  const read=async name=>{
    assert.equal(await loc('[data-coach-left], [data-coach-right], .drawer-layer').count(),0)
    if(width>=1100)assert.equal(await p.locator('[data-coach-rail]:visible').count(),2)
    return state('center-'+name)
  }
  const review=loc('[data-knowledge-toggle]')
  const submit=async values=>{
    const fields=p.locator('[data-slot-form] input:visible')
    assert.equal(await fields.count(),2)
    for(const [i,v] of values.entries())await fields.nth(i).fill(v)
    await click('[data-drill-judge]')
  }
  const checkBrief=async topic=>{
    assert.equal(await review.getAttribute('aria-expanded'),'true')
    const brief=loc('[data-drill] [data-knowledge-body]')
    const formulas=topic.blocks.filter(b=>b.type==='formula')
    assert.deepEqual(await brief.locator('[data-topic-block]').evaluateAll(nodes=>nodes.map(n=>n.dataset.topicBlock)),
      ['key_point',...formulas.map(b=>b.type)])
    assert.equal(await brief.locator('.topic-key').textContent(),topic.blocks.find(b=>b.type==='key_point').text)
    assert.deepEqual(await brief.locator('.topic-equations .math-display').evaluateAll(nodes=>nodes.map(n=>n.dataset.mathSource)),
      formulas.flatMap(b=>b.equations.map(e=>'$$'+e.latex+'$$')))
    assert.equal(await brief.locator('[data-pack-coach],.topic-note,dl,table,figure').count(),0)
    const box=await brief.boundingBox()
    const problem=await loc('[data-example-problem]').boundingBox()
    assert.ok(box.y>=0&&box.y+box.height<=problem.y&&problem.y<p.viewportSize().height-50,topic.title)
  }
  await state('open-example')
  await checkBrief(section)
  if(!desktop)await showSource()
  const lecture=loc('[data-lecture-body]')
  assert.deepEqual(await lecture.locator('[data-topic-block]').evaluateAll(nodes=>nodes.map(n=>n.dataset.topicBlock)),expected.map(b=>b.type))
  assert.ok(await lecture.locator('[data-pack-coach]').count())
  await state('full-lecture')
  await hideSource()
  if(desktop){
    await click('[data-coach-desk-toggle=right]')
    await p.mouse.move(1,1)
  }
  await read('knowledge')
  await checkBrief(section)
  assert.equal(await p.locator('[data-example-solution]').count(),0)
  await click('[data-knowledge-toggle]')
  assert.equal(await review.getAttribute('aria-expanded'),'false')
  await click('[data-knowledge-toggle]')
  await read('formula')
  await checkBrief(section)
  assert.ok(await loc('[data-example-submit]').isDisabled())
  await loc('[data-example-input]').fill('先从 A 中扣掉交集。第一问 0.4，第二问 0.2。')
  await read('example')
  assert.equal(await p.locator('[data-example-solution]').count(),0)
  await click('[data-example-submit]')
  assert.match((await read('solution')).text,/对照解析/)
  await checkBrief(section)
  assert.equal(await loc('[data-result]').count(),0)
  await click('[data-drill-open]')
  await loc('[data-slot-form] input').waitFor()
  assert.equal(await review.getAttribute('aria-expanded'),'false')
  await read('practice')
  if(!desktop){
    const judge=await loc('[data-drill-judge]').boundingBox()
    const bar=await loc('[data-coach-step-tools]').boundingBox()
    assert.ok(judge.y+judge.height<=bar.y,JSON.stringify({judge,bar}))
  }
  await submit(['0.12','0.01'])
  await loc('[data-reflect-input]').waitFor()
  await loc('[data-reflect-input]').scrollIntoViewIfNeeded()
  const miss=await read('feedback')
  assert.match(miss.text,/你刚才是怎么想的/)
  assert.equal(await p.locator('.drill-answers [data-coach-reflect]:visible').count(),1)
  const field=await loc('[data-reflect-input]').boundingBox()
  const button=await loc('[data-reflect-submit]').boundingBox()
  const gap=button.x-(field.x+field.width)
  metrics.reflection={field,button,gap}
  const detail=JSON.stringify(metrics.reflection)
  assert.ok(gap>=8&&gap<=12,detail)
  assert.ok(Math.abs(field.y+field.height/2-button.y-button.height/2)<=2,detail)
  assert.ok(field.width>=160&&field.width<=480&&button.x+button.width<=width,detail)
  await submit(['0.27','0.01'])
  await loc('[data-result=passed]').waitFor()
  await read('correct')
  await click('[data-guide-next]')
  await loc('[data-knowledge-body]').waitFor()
  assert.match((await read('next')).text,/古典概型与组合计数/)

  // A lookup remains an aid after refolding or reloading, but merely reading
  // the section before starting a question must not taint that question.
  await click('[data-coach-skip-to-drill]')
  await click('[data-knowledge-toggle]')
  await read('lookup')
  await click('[data-knowledge-toggle]')
  await p.waitForTimeout(500)
  await p.reload()
  await loc('[data-slot-form] input').waitFor()
  const next=raw.items.find(q=>q.section==='sec-1-2'&&q.level===0)
  await submit(next.answers)
  await loc('[data-result=passed]').waitFor()
  await read('assisted')

  // Jump via the left directory, compare the complete Bayes equations with
  // the pack, then reopen the source during practice and close it before grading.
  await showSource()
  await click('.chapter-picker > summary')
  await click('[data-jump="'+raw.meta.id+'#sec-1-5"]')
  await loc('[data-example-input]').waitFor()
  if(desktop){
    await click('[data-coach-rail=right]')
    await p.mouse.move(1,1)
  }
  const bayes=raw.lecture.sections.find(s=>s.id==='sec-1-5')
  await state('bayes-example')
  await checkBrief(bayes)
  assert.match(await loc('[data-knowledge-body]').innerText(),/全概率公式与贝叶斯公式/)
  if(desktop)await hideSource()
  await loc('[data-example-input]').fill('先用全概率求分母。')
  await click('[data-example-submit]')
  await state('bayes-steps')
  await checkBrief(bayes)
  await click('[data-drill-open]')
  assert.equal(await review.getAttribute('aria-expanded'),'false')
  await showSource()
  await lecture.waitFor()
  await state('bayes-source')
  await hideSource()
  await p.waitForTimeout(500)
  await p.reload()
  await loc('[data-slot-form] input').waitFor()
  assert.equal(await lecture.count(),0)
  await submit(raw.items.find(q=>q.section===bayes.id&&q.level===0).answers)
  await loc('[data-result=passed]').waitFor()
  await state('bayes-graded')
  await click('[data-settings]')
  await click('[data-setting="4"]')
  const download=p.waitForEvent('download')
  await click('[data-site-download]')
  const file=path.join(out,width+'-inspection.json')
  await (await download).saveAs(file)
  const data=JSON.parse(fs.readFileSync(file,'utf8'))
  fs.unlinkSync(file)
  const ws=data.books.find(b=>b.backup.payload.notebook.id===data.active).backup.payload.workspace
  const attempts=ws.learn.profile.attempts.filter(a=>a.source==='练习')
  assert.deepEqual(attempts.map(a=>[a.correct,a.lectureOpen]),[[false,false],[true,false],[true,true],[true,true]])
  assert.ok(attempts.slice(-2).every(a=>a.hintUsed))
  metrics.evidence=attempts.map(({itemId,lectureOpen,hintUsed,correct})=>({itemId,lectureOpen,hintUsed,correct}))

  await click('[data-settings-close]')
  const fixture=await withoutFormulas(p)
  await p.reload()
  await click('.topbar .brand')
  await click('[data-book=linear]')
  if(await loc('[data-expand="1"]').getAttribute('aria-expanded')!=='true')await click('[data-expand="1"]')
  await click('[data-section="'+fixture.ref+'"]')
  await click('[data-skip-tour]')
  await loc('[data-example-input]').waitFor()
  await state('no-formula')
  await checkBrief(fixture.topic)
  assert.equal(await p.locator('[data-knowledge-body] .topic-equations').count(),0)
}
