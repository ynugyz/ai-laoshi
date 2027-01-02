import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

export async function exerciseCenter({p,width,out,metrics,raw,loc,click,state}){
  const section=raw.lecture.sections[0]
  const expected=section.blocks.filter(b=>!['example','chapter_header','section_header'].includes(b.type))
  const read=async name=>{
    assert.equal(await loc('[data-chapter-panel], [data-coach-right], .drawer-layer').count(),0)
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
  await loc('[data-knowledge-body]').waitFor()
  if(width>=1100){
    for(const side of ['left','right'])await click('[data-coach-desk-toggle="'+side+'"]')
  }
  await read('knowledge')
  assert.deepEqual(await p.locator('[data-drill] [data-topic-block]').evaluateAll(nodes=>nodes.map(n=>n.dataset.topicBlock)),expected.map(b=>b.type))
  assert.equal(await p.locator('[data-example-solution]').count(),0)
  const formula=loc('[data-topic-block=formula]')
  await formula.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
  await read('formula')
  assert.equal(await p.locator('[data-drill] .topic-body .math-display').count(),expected.filter(b=>b.type==='formula').flatMap(b=>b.equations).length)
  await click('[data-try-example]')
  assert.equal(await review.getAttribute('aria-expanded'),'false')
  assert.ok(await loc('[data-example-submit]').isDisabled())
  await loc('[data-example-input]').fill('先从 A 中扣掉交集。第一问 0.4，第二问 0.2。')
  await read('example')
  assert.equal(await p.locator('[data-example-solution]').count(),0)
  await click('[data-example-submit]')
  assert.match((await read('solution')).text,/对照解析/)
  assert.equal(await loc('[data-result]').count(),0)
  await click('[data-drill-open]')
  await loc('[data-slot-form] input').waitFor()
  assert.equal(await review.getAttribute('aria-expanded'),'false')
  await read('practice')
  await submit(['0.12','0.01'])
  await loc('[data-reflect-input]').waitFor()
  await loc('[data-reflect-input]').scrollIntoViewIfNeeded()
  const miss=await read('feedback')
  assert.match(miss.text,/你刚才是怎么想的/)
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
  assert.deepEqual(attempts.map(a=>[a.correct,a.lectureOpen]),[[false,false],[true,false],[true,true]])
  assert.equal(attempts.at(-1).hintUsed,true)
  metrics.evidence=attempts.map(({itemId,lectureOpen,hintUsed,correct})=>({itemId,lectureOpen,hintUsed,correct}))
}
