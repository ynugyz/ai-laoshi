import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const {books,sections}=JSON.parse(readFileSync('dist/catalog.json','utf8'))
const cards=books.map(b=>({
  id:b.id,title:b.title,basis:b.textbook,tooltip:b.textbook,
  progress:'已上线 '+b.chapters.filter(c=>c.refs.length).length+'/'+b.chapters.length+' 章 · '+b.chapters.flatMap(c=>c.refs).length+' 节可学'
}))

export async function visitBrowse({p,loc,click,state,mobile}){
  const modal=p.locator('dialog[open]')
  async function shelf(scope){
    const items=scope.locator('[data-book]')
    await items.first().waitFor()
    assert.equal(await items.count(),16)
    assert.equal(await scope.locator('[data-book]:visible').count(),16)
    assert.equal(await scope.locator('[data-pack]').count(),16)
    assert.deepEqual(await items.evaluateAll(nodes=>nodes.map(el=>{
      const basis=el.querySelector('.course-card-basis')
      if(!basis?.innerText.trim()||!basis.checkVisibility()||basis.clientWidth<basis.scrollWidth)
        throw Error('教材依据不可见或越界 '+el.dataset.book)
      return {id:el.dataset.book,title:el.querySelector('.course-card-name').innerText,
        basis:basis.innerText,tooltip:basis.title,progress:el.querySelector('small').innerText}
    })),cards)
  }
  async function directory(id){
    const b=books.find(row=>row.id===id)
    const toc=modal.locator('[data-directory="'+id+'"]')
    await toc.waitFor()
    assert.equal(await modal.count(),1)
    assert.equal(await toc.locator('[data-book-basis]').innerText(),b.textbook)
    assert.match(await toc.innerText(),/章号仅作对照，标题自拟，无授权关系/)
    const source=toc.getByRole('link',{name:'查看参考来源'})
    assert.ok(await source.isVisible())
    assert.equal(await source.getAttribute('href'),b.source)
    assert.equal(new URL(b.source).protocol,'https:')
    assert.equal(await source.getAttribute('target'),'_blank')
    assert.equal(await source.getAttribute('rel'),'noopener noreferrer')
    assert.equal(await toc.locator('.chapter-tree>div').count(),b.chapters.length)
  }
  async function browse(menu){
    if(menu){
      await click('[data-top-more]')
      await click('[data-course-browse]')
    }else{
      await click('.nb-trigger')
      await click('[data-nb-courses]')
    }
    await shelf(modal)
    assert.equal(await modal.count(),1)
    assert.ok(await modal.locator('.course-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth))
    if(!mobile)assert.ok((await modal.boundingBox()).width>=900)
  }

  await shelf(p)
  await state('home-books-with-basis')
  // A single course plus the empty default book deliberately hides the switcher.
  for(const id of ['probability','calculus']){
    await click('[data-book="'+id+'"]')
    await click('[data-chapter="1"]')
    await click('[data-skip-tour]')
    await loc('[data-coach-step-launch]').waitFor()
    if(id==='probability')await click('.topbar .brand')
  }
  const saved=await p.evaluate(async()=>{
    const db=await new Promise((resolve,reject)=>{
      const req=indexedDB.open('pagetrace-public-v2')
      req.onsuccess=()=>resolve(req.result)
      req.onerror=()=>reject(req.error)
    })
    const rows=await new Promise((resolve,reject)=>{
      const req=db.transaction('nb_workspaces').objectStore('nb_workspaces').getAll()
      req.onsuccess=()=>resolve(req.result)
      req.onerror=()=>reject(req.error)
    })
    db.close()
    return rows.map(row=>row.workspace.study?.pack?.id).filter(Boolean)
  })
  assert.deepEqual(saved.sort(),['calc-limits','prob-ch01-events-probability'])
  await p.reload()
  await loc('[data-coach-step-launch]').waitFor()
  await browse(mobile)
  await state('returning-browse-modal')
  const same=await modal.elementHandle()
  await click('dialog[open] [data-book=finance-cn]')
  await directory('finance-cn')
  assert.ok(await same.evaluate(el=>el===document.querySelector('dialog[open]')))
  await state('returning-browse-book-toc')
  assert.equal(await loc('[data-back-books]').innerText(),'返回全部课本')
  await click('[data-back-books]')
  await shelf(modal)
  assert.ok(await same.evaluate(el=>el===document.querySelector('dialog[open]')))
  assert.equal(await p.evaluate(()=>document.activeElement.dataset.book),'finance-cn')
  await click('dialog[open] .catalog-filters summary')
  const field=modal.getByLabel('教材',{exact:true})
  await field.fill('孔庆林')
  assert.equal(await modal.locator('[data-book]').count(),16)
  assert.equal(await modal.locator('[data-book]').first().getAttribute('data-book'),'accounting-intro')
  await field.fill('不存在的教材')
  await shelf(modal)
  await modal.getByText('清空筛选',{exact:true}).click()
  await click('dialog[open] .catalog-filters summary')
  await click('dialog[open] [data-book=accounting-intro]')
  await directory('accounting-intro')
  await click('dialog[open] [data-chapter="4"]')
  await loc('[data-coach-progress]').waitFor()
  const ref=books.find(b=>b.id==='accounting-intro').chapters[3].refs[0]
  assert.equal(await modal.count(),0)
  assert.ok((await loc('[data-coach-progress]').innerText()).includes(sections[ref]))
  assert.equal(await p.locator('[data-homeroom-probe],[data-homeroom-triage-toggle],[data-homeroom-camera]').count(),0)
  assert.match(sections[ref],/^4\.1 /)
  await state('returning-accounting-four')
  await browse(true)
  await state('returning-menu-browse')
  await click('dialog[open] [data-book=linear]')
  await directory('linear')
  await click('dialog[open] [data-homeroom-triage-toggle]')
  await loc('dialog[open] [data-homeroom-triage-sheet]').waitFor()
  assert.ok(await modal.locator('.course-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth))
  await state('returning-linear-triage')
  await p.keyboard.press('Escape')
  await modal.waitFor({state:'detached'})
  assert.ok((await loc('[data-coach-progress]').innerText()).includes(sections[ref]))
  await state('returning-escape')

  // Reopening the same pack must navigate even when no notebook switch is needed.
  await browse(true)
  await click('dialog[open] [data-book=accounting-intro]')
  await click('dialog[open] [data-chapter="5"]')
  const next=books.find(b=>b.id==='accounting-intro').chapters[4].refs[0]
  await p.locator('[data-coach-progress]').filter({hasText:sections[next]}).first().waitFor()
  assert.equal(await modal.count(),0)
  await state('returning-accounting-five')
}
