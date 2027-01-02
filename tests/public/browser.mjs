import {chromium} from 'playwright-core'
import {createServer} from 'node:http'
import {once} from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
const root=path.resolve('dist')
const probability='[data-pack="prob-ch01-events-probability.ai-laoshi.json"]'
const reflect=process.argv.includes('--reflect')
const brand=process.argv.includes('--before')?'before':process.argv.includes('--after')?'after':''
const eq=process.argv.includes('--equivalence')
const base=process.argv.includes('--sub')?'/pagetrace/':'/'
const out=path.resolve(brand?'.tmp/brand-'+brand:reflect?'.tmp/reflect':eq?'.tmp/equivalence':base==='/'?'.tmp/gold':'.tmp/subpath')
fs.mkdirSync(out,{recursive:true})
const server=createServer((req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname
 if(!pathname.startsWith(base)||!['GET','HEAD'].includes(req.method))return res.writeHead(404).end()
 const file=path.resolve(root,pathname===base?'index.html':pathname.slice(base.length))
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return res.writeHead(404).end()
 const type={'.mjs':'text/javascript','.js':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.woff':'font/woff','.svg':'image/svg+xml'}[path.extname(file)]||'application/octet-stream'
 res.writeHead(200,{'Content-Type':type,'Content-Length':fs.statSync(file).size,'Cache-Control':'no-store'})
 fs.createReadStream(file).pipe(res)
})
server.listen(0,'127.0.0.1');await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
const b=await chromium.launch({channel:'chrome',args:['--disable-background-networking','--disable-sync','--disable-component-update']})
const notes={base,version:b.version(),results:[],hits:{innerText:0,title:0,accessible:0,exports:0}}
try{
for(const [width,height] of [[1440,900],[390,844]])for(const [label,answer] of eq?[['alias','公因子'],['standard','分子分母公因数'],['factor','公因数']]:[['','']]){
 const mobile=width<600
 const ctx=await b.newContext({viewport:{width,height},locale:'zh-CN',isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1})
 const row={width,height,label,errors:[],calls:0,views:[],responses:[]}
 notes.results.push(row)
 const fake='integration-'+crypto.randomUUID()
 await ctx.route('**/*',async r=>{
   const req=r.request(),url=req.url()
   if(url.includes(fake)){row.errors.push('credential in URL');return r.abort()}
   if(url.startsWith(origin+base)){
     if(await req.headerValue('authorization')){row.errors.push('forbidden site credential');return r.abort()}
     return r.continue()
   }
   if(url==='https://api.deepseek.com/chat/completions'){
     const opts={headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'POST,OPTIONS'}}
     if(req.method()==='OPTIONS')return r.fulfill({...opts,status:204})
     row.calls++
     const data=req.postDataJSON()
     row.authOk=(await req.headerValue('authorization'))==='Bearer '+fake&&!JSON.stringify(data).includes(fake)
     if(reflect){
       const context=JSON.parse(data.messages[1].content)
       const lesson=JSON.parse(fs.readFileSync('packs/prob-ch01-events-probability.ptpack.json'))
       const m=lesson.coach['sec-1-1'].misconceptions.find(m=>m.wrong_idea===lesson.items.find(i=>i.id==='sec-1-1-v2').traps[0].wrong_idea)
       row.scoped=context.ask===m.ask&&context.wrong_idea===m.wrong_idea&&context.mastered_when===m.mastered_when&&context.reflection==='我用 0.84 减了 0.72'
       return r.fulfill({...opts,json:{choices:[{message:{content:'EDGE'}}]}})
     }
     row.model=data.model
     row.streaming=data.stream===true
     row.hasPrompt=data.messages?.some(m=>m.content.includes('事件'))
     if(base!=='/'){
       const frames=['本地测试','回执。不都发生与都不发生有什么区别？'].map(content=>
         'data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n')
       return r.fulfill({...opts,contentType:'text/event-stream',body:frames.join('')+'data: [DONE]\n\n'})
     }
     return r.fulfill({...opts,json:{choices:[{message:{role:'assistant',content:'本地测试回执。不都发生与都不发生有什么区别？'},finish_reason:'stop'}]}})
   }
   row.errors.push('external request blocked');return r.abort()
 })
 const p=await ctx.newPage();p.setDefaultTimeout(4500)
 p.on('pageerror',e=>row.errors.push(e.message.slice(0,150)))
 p.on('response',r=>{if(r.status()>=400)row.errors.push('HTTP '+r.status()+' '+new URL(r.url()).pathname);if(r.url().startsWith(origin+base+'packs/'))row.responses.push(new URL(r.url()).pathname)})
 p.on('console',e=>{if(e.text().includes(fake))row.errors.push('exposed credential');else if(e.type()==='error')row.errors.push(e.text().replaceAll(origin,'').slice(0,130))})
 const wait=ms=>p.waitForTimeout(ms)
 const loc=s=>p.locator(s).filter({visible:true}).first()
 // KaTeX exposes two text layers. Compare the original phrase after verifying
 // that each formula was actually typeset.
 const readPhrase=selector=>loc(selector).evaluate(node=>{
   const copy=node.cloneNode(true)
   for(const math of copy.querySelectorAll('[data-math-source]')){
     if(math.dataset.mathState!=='rendered'||!math.querySelector('.katex'))throw Error('公式未渲染')
     math.replaceWith(math.dataset.mathSource)
   }
   return copy.textContent.trim()
 })
 const click=async s=>{await loc(s).click();await wait(180)}
 async function shot(name){
  await p.evaluate(()=>document.fonts.ready);await wait(350)
  assert.equal(await p.locator('.katex-error,[data-math-state=source]').count(),0,'unrendered formula on '+name)
  const metrics=await p.evaluate(()=>({
   width:window.innerWidth,height:window.innerHeight,scroll:document.documentElement.scrollWidth,
   body:document.body.innerText.replace(/\s+/g,' ').slice(0,680),
   active:[...document.querySelectorAll('button,input,textarea')].filter(el=>el.getClientRects().length>0).map(e=>e.innerText||e.getAttribute('aria-label')||e.dataset?.slot).slice(-36)
  }))
  if(brand){
    const snapshot=await p.evaluate(()=>({innerText:document.body.innerText,title:document.title,
      accessible:[...document.querySelectorAll('[aria-label],[data-tip],[title],[placeholder]')].filter(e=>e.getClientRects().length).map(e=>['aria-label','title','placeholder','data-tip'].map(k=>e.getAttribute(k)).filter(Boolean).join(' ')).join('\n'),
      exports:document.querySelector('[data-stats-text]')?.value??''}))
    metrics.snapshot=snapshot
    metrics.hits={}
    for(const [k,v] of Object.entries(snapshot)){
      assert.ok(!v.includes(fake))
      metrics.hits[k]=v.match(/循页|xunye|pagetrace|my own tutor|eduskill/gi)??[]
      notes.hits[k]+=metrics.hits[k].length
    }
  }
  for(const value of [metrics.body,...metrics.active])if(value?.includes(fake))throw Error('unexpected credential display')
  console.log(width,name,metrics.width,metrics.scroll)
  assert.ok(metrics.width===width&&metrics.height===height&&metrics.scroll<=width)

  const png=await p.screenshot({path:path.join(out,width+'-'+(label?label+'-':'')+name+'.png')})
  assert.equal(png.readUInt32BE(16),width)
  assert.equal(png.readUInt32BE(20),height)
  row.views.push({name,...metrics})
 }
 try{
   await p.goto(origin+base)
    await click('[data-welcome-skip]')
   await loc(probability).waitFor()
   if(reflect){
     const raw=JSON.parse(fs.readFileSync('packs/prob-ch01-events-probability.ptpack.json'))
     const m=raw.coach['sec-1-1'].misconceptions[0]
     const text='我用 0.84 减了 0.72'
     await click(probability)
    await click('[data-chapter="1"]')
    await click('[data-skip-tour]')
     await click('[data-coach-step-launch="sec-1-1"]')
     await click('[data-coach-skip-to-drill]')
     const slots=p.locator('[data-slot-form] input:visible')
     await slots.nth(0).fill('0.12')
     await slots.nth(1).fill('0.01')
     await click('[data-drill-judge]')
     await shot('ask')
     assert.equal(await loc('[data-reflect-ask]').innerText(),m.ask)
     assert.ok(!(await loc('[data-slot-form]').innerText()).includes(m.ask))
     assert.ok(!await loc('[data-mastery-standard]').count())
     await loc('[data-reflect-input]').fill(text)
     await shot('own-words')
     await click('[data-reflect-submit]')
     await shot('standard')
     assert.equal(await readPhrase('[data-mastery-standard]'),m.mastered_when)
     assert.equal(await loc('[data-result=passed]').count(),0)
     assert.equal(row.calls,0)
     await p.reload()
     await loc('[data-mastery-standard]').waitFor()
     await shot('restored')
     assert.equal(await p.locator('[data-coach-reflect]:visible').count(),1)
     await click('[data-settings]');await click('[data-setting="7"]')
     const saved=p.waitForEvent('download')
     await click('[data-stats-download]')
     const filename=path.join(out,width+'-stats.json')
     await (await saved).saveAs(filename)
     const body=fs.readFileSync(filename,'utf8')
     assert.equal(body,await loc('[data-stats-text]').inputValue())
     const attempts=JSON.parse(body).questions.find(q=>q.itemId==='sec-1-1-m0').attempts
     assert.equal(attempts.length,1)
     assert.ok(!body.includes(text)&&!Object.hasOwn(attempts[0],"reflection")&&attempts[0].misconception===1&&attempts[0].correct===false)
     assert.ok((await p.locator('dialog[open]').innerText()).includes('解题想法原文'))
     row.exported=true
     await click('[data-settings-close]')
     assert.equal(row.calls,0)
     await click('[data-verify-variant]')
     await shot('variant')
     assert.equal(await readPhrase('[data-drill-stem] .coach-stem-body'),raw.items[1].stem)
     assert.equal(await loc('[data-coach-reflect]').count(),0)
     await slots.nth(0).fill('0.35');await slots.nth(1).fill('0.1')
     await click('[data-drill-judge]')
     await loc('[data-result=passed]').waitFor()
     await shot('verified')
     row.offline=true
     assert.equal(row.calls,0)
     await click('[data-model-entry]')
     await loc('[data-model-secret]').fill(fake)
     await click('dialog[open] form .btn-primary')
     await click('[data-pack-practice] summary')
     await click('[data-pack-question="sec-1-1-v2"]')
     const item=raw.items.find(i=>i.id==='sec-1-1-v2')
     await loc('[data-drill-input]').fill(item.traps[0].value)
     await click('[data-drill-judge]')
     await loc('[data-reflect-input]').fill(text);await click('[data-reflect-submit]')
     assert.equal(row.calls,0)
     await click('[data-reflect-ai]')
     await loc('[data-followup]').waitFor()
     await shot('model')
     assert.ok(row.calls===1&&row.authOk&&row.scoped)
   }else if(eq){
   await click(probability)
    await click('[data-chapter="1"]')
    await click('[data-skip-tour]')
   await click('[data-coach-step-launch="sec-1-2"]')
   await click('[data-coach-skip-to-drill]')
   await click('[data-pack-practice] summary')
   await click('[data-pack-question="sec-1-2-c2"]')
   const target=loc('[data-slot-form] input')
   await target.fill('公倍数')
   await click('[data-drill-judge]')
   assert.equal(await loc('[data-result=passed]').count(),0)
   await target.fill(answer)
   await shot('input')
   await click('[data-drill-judge]')
   await shot('passed')
   assert.ok(await loc('[data-result=passed]').count())
   assert.ok(row.views.every(v=>v.scroll===width&&v.width===width&&v.height===height))
   await p.reload()
   await loc('[data-result=passed]').waitFor()
   await shot('reload')
   }else{
   await shot('home')
   await p.getByRole('heading',{name:'挑一门课，直接开练'}).waitFor()
   await click('.catalog-filters summary')
   for(const [name,good,bad] of [['学校','通用高校','不存在的学校'],['教材','自编','不存在的教材'],['目标分数','90','60'],['可用时间','6','1']]){
     const field=p.getByLabel(name,{exact:true})
     await field.fill(bad);assert.equal(await p.locator('[data-book]').count(),12)
     if(brand&&name==='学校')await shot('empty-results')
     await field.fill(good);await loc(probability).waitFor()
   }
   const select=p.locator('.catalog-filters select').first()
   await select.selectOption('open')
   assert.equal(await p.locator('[data-book]').count(),12)
   await select.selectOption('calculator_banned')
   await loc(probability).waitFor()
   await shot('filters')
   await p.getByText('清空筛选',{exact:true}).click()
   await click('.catalog-filters summary')
   const catalog=JSON.parse(fs.readFileSync(path.join(root,'catalog.json')))
   assert.equal(await p.locator('[data-pack]').count(),catalog.books.length)
   await click('[data-privacy]')
   await loc('[data-clear-model]').waitFor()
   await click('[data-settings-close]')
   await click(probability)
    await click('[data-chapter="1"]')
    await click('[data-skip-tour]')
   await wait(500)
   await shot('plan')
   if(brand){
     if(!mobile && await loc('.nb-trigger').count()){
       await click('.nb-trigger')
       await shot('notebooks')
       await p.keyboard.press('Escape');await wait(180)
     }
     await click('[data-top-more]')
     await shot('more')
     await click('[data-course-browse]')
     await shot('course-dialog')
     await p.keyboard.press('Escape');await wait(220)
   }
   await click('[data-coach-step-launch="sec-1-1"]')
   await shot('study')
   await wait(300)
   assert.ok(await loc('[data-knowledge-body]').count())
   assert.equal(await loc('[data-knowledge-body] .xy-table').count(),0)
   if(mobile)await click('[data-coach-source]')
   await loc('[data-lecture-body]').waitFor()
   await shot('lecture')
   const table=loc('[data-lecture-body] .xy-table-wrap .xy-table')
   await table.waitFor()
   await wait(750)
   const scrollTable=()=>table.evaluate(el=>{
     const parent=el.closest('.lecture-scroll')
     if(parent)parent.scrollTo({top:parent.scrollTop+el.getBoundingClientRect().top-parent.getBoundingClientRect().top-80,behavior:'instant'})
   })
   await scrollTable()
   await wait(400)
   await scrollTable()
   await shot('table')
   assert.deepEqual(await table.locator('thead th').allTextContents(),['条件说法','集合写法'])
   assert.equal(await table.locator('tbody tr').count(),4)
   assert.doesNotMatch(await table.innerText(),/[|｜]/)
   row.table=await table.evaluate(el=>{
     const box=el.closest('.xy-table-wrap')
     const {clientWidth,scrollWidth}=box
     const r=box.getBoundingClientRect()
     box.scrollLeft=scrollWidth
     const delta=box.scrollLeft
     box.scrollLeft=0
     const before=box.style.width
     box.style.width='140px'
     box.scrollLeft=box.scrollWidth
     const narrowDelta=box.scrollLeft
     const documentWidth=document.documentElement.scrollWidth
     box.scrollLeft=0;box.style.width=before
     return {clientWidth,scrollWidth,right:r.right,overflow:getComputedStyle(box).overflowX,delta,narrowDelta,documentWidth}
   })
   assert.ok(row.table.narrowDelta>0&&row.table.documentWidth<=width)
   assert.ok(row.table.right<=width&&row.table.overflow==='auto'&&(row.table.clientWidth===row.table.scrollWidth||row.table.delta>0))
   if(mobile)await click('[data-coach-left] .drawer-close')
   const start=async()=>{
     for(let i=0;i<6&&!await loc('[data-slot-form] input').count();i++){
       if(await loc('[data-coach-skip-to-drill]').count())await click('[data-coach-skip-to-drill]')
       else if(await loc('[data-drill-open]').count())await click('[data-drill-open]')
       else await click('[data-coach-next-page]')
     }
   }
   await start()
   const slots=p.locator('[data-slot-form] input:visible')
   await shot('practice')
   assert.equal(await slots.count(),2)
   await slots.nth(0).fill('0.12');await slots.nth(1).fill('0.01')
   await click('[data-drill-judge]');await shot('miss')
   assert.match(await loc('[data-coach-reflect]').innerText(),/你刚才是怎么想的/)
   assert.equal(await loc('[data-result=passed]').count(),0)
   await slots.nth(0).fill('27%');await slots.nth(1).fill('1/100')
   await click('[data-drill-judge]');await shot('graded')
   assert.ok(await loc('[data-result=passed]').count())
   await click('[data-next-variant]');await shot('variant')
   await slots.nth(0).fill('0.35');await slots.nth(1).fill('0.1')
   await click('[data-drill-judge]');await shot('variant-pass')
   assert.ok(await loc('[data-result=passed]').count())
   if(!mobile){
     await click('[data-pack-practice] summary')
     await click('[data-pack-question="sec-1-1-c1"]')
     assert.equal(await loc('[data-practice-kind]').innerText(),'单选')
     assert.match(await loc('[data-guide-next]').innerText(),/下一步/)
     await shot('mcq-after-pass')
     await click('[data-choice="B"]')
     await click('[data-drill-judge]')
     await loc('[data-result=passed]').waitFor()
     await shot('single-pass')
   }
   const ask=async question=>{
     if(!await loc('.qa-textarea').count())await click('[data-coach-ask]')
     await loc('.qa-textarea').fill(question)
     await click('button[aria-label=提问]')
     await wait(700)
   }
   await ask('样本空间与样本点是什么意思？')
   await shot('offline')
   const text=await p.locator('body').innerText()
   assert.ok(text.includes('还没配置 AI Key')&&text.includes('一次随机试验全部可能结果组成的集合叫样本空间'))
   assert.ok(await loc('[data-privacy]').count()>0)
   row.retrieval=await p.locator('body').innerText().then(t=>t.slice(-430))
   if(!mobile)await click('[data-coach-left-tab=notes]')
   await click('.cite:not([data-cite-invalid])')
   await loc('[data-coach-left-source] .reader-hit').waitFor()
   await click('[data-coach-back-notes]')
   await loc('[data-coach-left-view=notes]').waitFor()
   if(mobile)await click('[data-coach-left] .drawer-close')
   assert.equal(row.calls,0)
   if(mobile&&await loc('[data-coach-ask-close]').count())await click('[data-coach-ask-close]')
   await click('[data-model-entry]')
   await shot('key')
   assert.ok(!await loc('[data-model-secret]').inputValue())
   await loc('[data-model-secret]').fill(fake)
   await click('dialog[open] form .btn-primary')
   await ask('为什么要从事件 A 里扣掉交集？')
   await shot('consent')
   if(brand&&await loc('[data-consent-details] summary').count()){
     await click('[data-consent-details] summary')
     await shot('consent-detail')
   }
   if(await loc('.qa-consent-confirm').count())await click('.qa-consent-confirm')
   await wait(800)
   await shot('reply')
   assert.ok((await p.locator('body').innerText()).includes('本地测试回执'))
   row.stored=await p.evaluate(key=>[localStorage,sessionStorage].some(store=>Object.values(store).some(v=>String(v).includes(key))),fake)
   assert.ok(row.stored&&row.calls===1&&row.authOk&&row.hasPrompt&&row.streaming,'provider test')
   await p.reload()
   await loc('[data-model-entry]').waitFor()
   await wait(700)
   await shot('reload')
   assert.equal(await loc('[data-model-entry]').innerText(),'AI 设置')
   assert.equal(row.calls,1)
   await click('[data-settings]')
   if(brand)await shot('settings')
   await click('[data-setting="7"]')
   await shot('privacy')
   const saved=p.waitForEvent('download')
   await click('[data-stats-download]')
   const download=await saved
   const filename=path.join(out,width+'-stats.json')
   await download.saveAs(filename)
   const body=fs.readFileSync(filename,'utf8')
   assert.equal(body,await loc('[data-stats-text]').inputValue())
   assert.ok(!body.includes(fake))
   const summary=JSON.parse(body)
   const first=summary.questions.find(q=>q.itemId==='sec-1-1-m0').attempts
   row.graded=first
   assert.ok(first.some(e=>e.correct===false&&e.trap===1&&e.misconception===1&&typeof e.elapsedMs==='number'))
   assert.ok(first.some(e=>e.correct===true&&e.trap===null))
   assert.ok(summary.questions.find(q=>q.itemId==='sec-1-1-v1').attempts.some(e=>e.correct))
   await ctx.grantPermissions(['clipboard-write','clipboard-read'])
   await click('[data-stats-copy]')
   assert.equal(await p.evaluate(()=>navigator.clipboard.readText()),body)
   await shot('statistics')
   await click('[data-clear-model]')
   assert.equal(row.calls,1)
   assert.equal(await p.evaluate(key=>[localStorage,sessionStorage].some(store=>Object.values(store).some(v=>String(v).includes(key))),fake),false)
   await click('[data-settings-close]')
   await p.reload()
   await loc('[data-model-entry]').waitFor()
   await wait(500)
   assert.equal(await loc('[data-model-entry]').innerText(),'连接 AI（可选）')
   await click('[data-settings]')
   await click('[data-setting="6"]')
   await shot('tools')
   assert.equal(await p.locator('input[data-opt]').count(),11)
   assert.equal(await p.locator('input[data-opt]:checked').count(),0)
   assert.ok(row.views.every(v=>v.scroll===width&&v.width===width&&v.height===height))

   }
 }catch(e){console.log('fail',width,e.message.slice(0,220));row.failure=e.message.slice(0,220);await shot('end')}
 console.log(row.errors)
 await ctx.close()
}
}finally{
 await b.close();server.close();server.closeAllConnections()
 fs.writeFileSync(path.join(out,'measurements.json'),JSON.stringify(notes,null,2)+'\n')
 if(brand)console.log('Brand check',brand,notes.hits)
 if(brand==='after'&&Object.values(notes.hits).some(n=>n>0))process.exitCode=1
 if(notes.results.length!==(eq?6:2)||notes.results.some(r=>r.failure||r.errors.length))process.exitCode=1
}
