import assert from 'node:assert/strict'
import fs from 'node:fs'

// Reach the mixed chapters by their fully qualified section refs. In particular,
// sec-1-1 belongs to both the original linear algebra pack and the new gap pack.
const cases=[
  ['linear',5,'linalg-ch05-eigen-quadratic','sec-5-1','linalg-ch05'],
  ['linear',1,'linalg-ch12-perm-cramer','sec-1-1','linalg-ch12'],
  ['linear',3,'linalg-ch34-systems-vectors','sec-2-1','linalg-ch34'],
  ['probability',3,'prob-ch03-multivar','sec-3-1','prob-ch03'],
  ['calculus',2,'calc-ch02-derivatives','sec-2-1','calc-ch02'],
]

export async function visitPacks({p,loc,click,state,metrics}){
  metrics.graded=[]
  for(const [book,chapter,id,section,name] of cases){
    const pt=JSON.parse(fs.readFileSync('packs/'+id+'.ptpack.json'))
    const question=pt.items.find(q=>q.section===section&&q.level===0)
    const ref=id+'#'+section
    console.log('Opening',ref)
    await click('[data-book="'+book+'"]')
    const button='[data-expand="'+chapter+'"]'
    if(await loc(button).getAttribute('aria-expanded')!=='true')await click(button)
    await click('[data-section="'+ref+'"]')
    await loc('[data-skip-tour]').waitFor()
    assert.ok((await loc('[data-tutor-step]').innerText()).includes(pt.meta.title))
    await click('[data-skip-tour]')
    await loc('[data-coach-skip-to-drill]').waitFor()
    const heading=pt.lecture.sections.find(s=>s.id===section).title
    assert.ok((await loc('[data-coach-progress]').innerText()).includes(heading))
    await state(name+'-lesson')
    await click('[data-coach-skip-to-drill]')
    const input=p.locator('[data-slot-form] input:visible, [data-drill-input]:visible')
    await input.first().waitFor()
    assert.equal(await input.count(),question.answers.length)
    const report=new URL(await loc('.drill [data-issue=question]').getAttribute('href'))
    assert.equal(report.searchParams.get('question'),id+'#'+question.id)
    const stem=await loc('[data-drill-stem] .coach-stem-body').evaluate(el=>{
      const copy=el.cloneNode(true)
      for(const math of copy.querySelectorAll('[data-math-source]'))math.replaceWith(math.dataset.mathSource)
      return copy.textContent.trim()
    })
    assert.equal(stem,question.stem.trim())
    await state(name+'-drill')
    const fill=async values=>{
      for(const [i,value] of values.entries())await input.nth(i).fill(String(value))
      await click('[data-drill-judge]')
    }
    const trap=question.traps[0]
    const wrong=question.answers.slice()
    wrong[(trap.slot??1)-1]=trap.value
    await fill(wrong)
    await loc('[data-reflect-input]').waitFor()
    assert.equal(await loc('[data-result=passed]').count(),0)
    await state(name+'-wrong')
    await fill(question.answers)
    await loc('[data-result=passed]').waitFor()
    await state(name+'-passed')
    metrics.graded.push({ref,item:question.id,slots:question.answers.length,wrongRejected:true,passed:true})
    await click('.topbar .brand')
    await loc('[data-book="'+book+'"]').waitFor()
  }
  assert.equal(metrics.graded.length,cases.length)
}
