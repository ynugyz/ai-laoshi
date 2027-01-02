import {chromium} from 'playwright-core'
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import path from 'node:path'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {parseLedger} from '../../src/lib/homeroomLedger.ts'
import {AID} from '../../src/lib/learn.ts'
const host=createServer((req,res)=>{
  const root=path.resolve('dist')
  const file=path.resolve(root,new URL(req.url,'http://localhost').pathname.slice(1)||'index.html')
  if(!file.startsWith(root+path.sep))return res.writeHead(404).end()
  const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2'}
  try{const data=readFileSync(file);res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});res.end(data)}
  catch{res.writeHead(404).end()}
})
host.listen(0,'127.0.0.1')
await once(host,'listening')
const base=process.argv.includes('--preview')?'http://127.0.0.1:4188/':'http://127.0.0.1:'+host.address().port+'/'
const out=path.resolve('.tmp/homeroom')
mkdirSync(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome',args:['--disable-background-networking','--disable-sync']})
const packs=Object.fromEntries(['linalg-matrix','linalg-ch34-systems-vectors'].map(id=>[id,JSON.parse(readFileSync('packs/'+id+'.ptpack.json'))]))
const stats=[]
try{
for(const width of [1440,1280,768,390]){
 const height=width===390?844:900,mobile=width===390
 const ctx=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,locale:'zh-CN',
    ...(mobile?{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'}:{})})
 const p=await ctx.newPage()
 const row={width,errors:[],states:[],calls:0}
 stats.push(row)
 p.setDefaultTimeout(5600)
 p.on('pageerror',e=>row.errors.push(e.message.slice(0,100)))
 p.on('console',e=>{if(e.type()==='error')row.errors.push(e.text().slice(0,120))})
 p.on('response',r=>{if(r.status()>=400)row.errors.push(r.status())})
 const fake=crypto.randomUUID()
 await ctx.route('**/*',async route=>{
   const req=route.request()
   if(req.url().startsWith(base))return route.continue()
   if(req.url()!=='https://api.openai.com/v1/chat/completions'){row.errors.push('unexpected remote');return route.abort()}
   const headers={'Access-Control-Allow-Origin':new URL(base).origin,'Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'POST,OPTIONS'}
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers})
   row.calls++
   const body=req.postDataJSON(),raw=JSON.stringify(body)
   if(raw.includes(fake)||req.url().includes(fake))row.errors.push('credential exposure')
   row.auth=row.auth!==false&&await req.headerValue('authorization')==='Bearer '+fake&&!raw.includes(fake)
   if(row.calls===1)row.blind=raw.includes('image_url')&&raw.includes('data:image/jpeg')&&!raw.includes('验算')
   if(row.calls===2)row.compared=raw.includes('a+b')&&!raw.includes('image_url')&&raw.includes('row-op-sign')
   const reply=row.calls===1?{lines:[{no:1,text:'a-b',uncertain:[{token:'-',choices:['-','+']}]}]}:
     {line:1,tag:'row-op-sign',stepId:'s2',cause_type:'slip'}
   return route.fulfill({headers,json:{choices:[{message:{content:JSON.stringify(reply)}}]}})
 })
 const find=s=>p.locator(s).filter({visible:true}).first()
 const click=async s=>{await find(s).click();await p.waitForTimeout(180)}
 const shot=async(name,sel)=>{
   if(sel)await find(sel).evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
   await p.mouse.move(2,2)
   await p.waitForTimeout(360)
   await p.evaluate(()=>document.fonts.ready)
   await p.waitForFunction(()=>!document.querySelector('.katex-error,[data-math-state=source]'))
   const snap=await p.evaluate(()=>({w:innerWidth,s:document.documentElement.scrollWidth,probe:document.querySelector('[data-homeroom-probe]')?.getBoundingClientRect().height}))
   row.states.push({name,...snap})
   console.log(width,name,snap)
   assert.ok(await p.evaluate(()=>[...document.querySelectorAll('dialog[open]')].every(el=>!el.clientWidth||el.scrollWidth<=el.clientWidth+1)))
   await p.screenshot({path:path.join(out,width+'-'+name+'.png')})
   assert.equal(snap.w,snap.s)
   assert.deepEqual(row.errors,[])
 }
 try{
   assert.equal((await p.goto(base)).status(),200)
   await click('[data-welcome-skip]')
   await click('[data-book=linear]')
   assert.equal(await p.locator('.chapter-tree>div').count(),6)
   await click('[data-chapter="1"]')
   await click('[data-skip-tour]')
   await click('[data-coach-step-launch="sec-1-1"]')
   await find('[data-homeroom-probe]').waitFor()
   if(mobile)await find('[data-homeroom-probe]').evaluate(el=>{
     const scroll=el.closest('.qa-scroll')
     scroll.scrollBy({top:el.getBoundingClientRect().top-120,behavior:'instant'})
   })
   await shot(mobile?'probe-ios':'probe')
   assert.ok(row.states[0].probe<=120)
   assert.equal(await p.locator('[data-draft-camera],[data-homeroom-camera]').count(),0)
   if(mobile){
     await find('[data-ios-hint]').waitFor()
     await click('[data-ios-hint] button')
   }
   await click('[data-probe-blank]')
   await find('[data-example-solution] .hr-hit').waitFor()
   await shot('blank')
   await click('[data-drill-open]')
   await click('[data-homeroom-stuck]')
   await click('[data-hr-step="s2"]')
   await find('[data-hr-cause=slip]').waitFor()
   await shot('slip','[data-hr-cause=slip]')
   await click('[data-second-nudge]')
   await find('[data-hr-solution] .hr-hit').waitFor()
   if(width>=1280)await find('[data-practice]').evaluate(el=>{
     const pane=el.closest('.qa-scroll')
     pane.scrollBy({top:el.getBoundingClientRect().top-125,behavior:'instant'})
   })
   await shot('branch-escape',width>=1280?undefined:'[data-hr-solution]')
   await click('[data-cover-solution]')
   await shot('gate','[data-breakthrough]')
   await click('[data-break-choice="0"]')
   assert.equal(await p.locator('[data-crutch-sealed]').count(),0)
   assert.equal(await p.locator('[data-hr-solution]').count(),0)
   await click('[data-break-choice="'+packs['linalg-matrix'].items[0].breakthrough.answer+'"]')
   await find('[data-crutch-sealed]').waitFor()
   await shot('sealed','[data-crutch-sealed]')
   await p.waitForTimeout(750)
   const saved=await p.evaluate(async()=>{
     const db=await new Promise((resolve,reject)=>{
       const r=indexedDB.open('pagetrace-public-v2')
       r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)
     })
     const rows=await new Promise((resolve,reject)=>{
       const r=db.transaction('nb_workspaces').objectStore('nb_workspaces').getAll()
       r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)
     })
     const book=rows.find(r=>r.workspace.study?.pack?.id==='linalg-matrix')
     db.close()
     const h=book.workspace.learn.homeroom
     const e=h.records.find(e=>e.outcome==='crutch-pass')
     return {stamp:e.crutchUsed,delay:h.schedules[e.tag].dueAt-e.ts,mask:book.workspace.learn.pending[0].mask,version:db.version}
   })
   row.sealed=saved
   assert.equal(saved.version,3)
   assert.equal(saved.stamp,true)
   assert.equal(saved.delay,86400000)
   assert.equal(saved.mask&(AID.hint|AID.step),AID.hint|AID.step)
   await click('.topbar .brand')
   await click('[data-book=linear]')
   await click('[data-expand="3"]')
   await click('[data-section="linalg-ch34-systems-vectors#sec-2-1"]')
   await click('[data-skip-tour]')
   if(await find('[data-coach-step-launch="sec-2-1"]').count())await click('[data-coach-step-launch="sec-2-1"]')
   await find('[data-coach-skip-to-drill]').waitFor()
   assert.match(await find('[data-coach-progress]').innerText(),/高斯消元/)
   await click('[data-coach-skip-to-drill]')
   await click('[data-homeroom-stuck]')
   await click('[data-hr-step="s2"]')
   await find('[data-homeroom-chronic]').waitFor()
   await shot('chronic','[data-homeroom-chronic]')
   assert.equal(await p.locator('[data-related]').count(),2)
   const file=p.waitForEvent('download')
   await click('[data-ics]')
   const ics=readFileSync(await (await file).path(),'utf8')
   assert.match(ics,/BEGIN:VCALENDAR[\s\S]*DTSTART:[0-9]{8}T200000/)
   await click('[data-model-entry]')
   await find('[data-provider]').selectOption('openai')
   await find('[data-model-secret]').fill(fake)
   await click('dialog[open] form .btn-primary')
   await find('[data-homeroom-camera]').waitFor()
   const image=await p.evaluate(()=>{
     const c=document.createElement('canvas');c.width=500;c.height=350
     const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,500,350);g.fillStyle='black';g.font='26px sans-serif';g.fillText('a - b',150,160)
     return c.toDataURL().split(',')[1]
   })
   await p.locator('[data-ocr-file]').first().setInputFiles({name:'draft.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')})
   await p.waitForTimeout(420)
   const c=find('[data-ocr-canvas]')
   await c.scrollIntoViewIfNeeded()
   const r=await c.boundingBox()
   await p.mouse.move(r.x+r.width*.13,r.y+r.height*.27)
   await p.mouse.down()
   await p.mouse.move(r.x+r.width*.77,r.y+r.height*.72,{steps:9});await p.mouse.up()
   assert.equal(row.calls,0)
   await click('[data-ocr-send]')
   await click('.qa-consent-confirm')
   await find('[data-ocr-lines] button').waitFor()
   assert.equal(row.calls,1)
   await click('[data-ocr-lines] button')
   await shot('ocr','[data-ocr-lines]')
   assert.equal(row.calls,1)
   await click('[data-ocr-confirm]')
   assert.equal(row.calls,1)
   await click('.qa-consent-confirm')
   await p.waitForTimeout(450)
   console.log(row.calls,row.auth,row.blind,row.compared)
   assert.ok(row.calls===2&&row.auth&&row.blind&&row.compared)
   await p.waitForTimeout(600)
   await p.addInitScript(()=>{const start=Date.now.bind(Date);Date.now=()=>start()+90000000})
   await p.reload()
   await p.waitForTimeout(900)
   if(await find('[data-coach-step-launch]').count())await click('[data-coach-step-launch]')
   await find('[data-homeroom-recall]').waitFor()
   await shot('chronic-recall','[data-homeroom-recall]')
   assert.equal(await p.locator('[data-homeroom-recall] [data-related]').count(),2)
   const retry=find('[data-homeroom-recall] [data-entry-question]')
   const coldId=await retry.getAttribute('data-entry-question')
   const cold=packs['linalg-ch34-systems-vectors'].items.find(q=>q.id===coldId)
   for(const [i,value] of cold.answers.entries())await retry.locator('input').nth(i).fill(value)
   await click('[data-homeroom-recall] [data-cold-grade]')
   await p.locator('[data-homeroom-recall]').waitFor({state:'hidden'})
   assert.equal(await p.locator('[data-ios-hint]').count(),0)
   await click('.topbar .brand')
   await click('[data-book=linear]')
   const scope='[data-directory=linear] '
   await click(scope+'[data-homeroom-triage-toggle]')
   await find(scope+'[data-days-left]').fill('5')
   await find(scope+'[data-target-score]').fill('75')
   await find(scope+'[data-homeroom-triage-sheet]').waitFor()
   assert.equal(await p.locator('.chapter-tree>div').count(),6)
   assert.equal(await p.locator('.chapter-future:visible').count(),0)
   assert.equal(await p.locator('[data-plan-task]').count(),3)
   assert.equal(await p.locator('[data-drop]').count(),5)
   assert.equal(await p.locator('[data-triage-question]').count(),3)
   await find(scope+'[data-target-score]').blur()
   assert.ok(await find(scope+'[data-triage-print]').isEnabled())
   await shot('triage-sheet',scope+'[data-homeroom-triage-sheet]')
   await click(scope+'[data-triage-seal]')
   await find(scope+'[data-triage-seal]:disabled').waitFor()
   const getLedger=async()=>{
     const file=p.waitForEvent('download')
     await click(scope+'[data-ledger-export]')
     const download=await file
     assert.equal(download.suggestedFilename(),'ai-laoshi-ledger-v1.json')
     const raw=readFileSync(await download.path(),'utf8')
     assert.ok(!raw.includes(fake)&&!/(reflection|notes|photos|base64|local-model|raw|image_url)/.test(raw))
     row.bytes=Buffer.byteLength(raw)
     assert.ok(row.bytes<=20480)
     assert.equal(parseLedger(raw).triage.targetScore,75)
     return raw
   }
   const ledger=await getLedger()
   await p.locator(scope+'[data-ledger-input]').setInputFiles({name:'ledger.json',mimeType:'application/json',buffer:Buffer.from(ledger)})
   await p.getByText(/已按事件编号合并/).first().waitFor()
   const again=await getLedger()
   assert.deepEqual(parseLedger(again).events,parseLedger(ledger).events)
   assert.deepEqual(parseLedger(again).tags,parseLedger(ledger).tags)
   const print=p.waitForEvent('frameattached')
   await click(scope+'[data-triage-print]')
   const frame=await print
   const html=await frame.content()
   assert.match(html,/考前保分作战单/)
   assert.match(html,/<math/)
   assert.doesNotMatch(html,/<script|<img|<link|sec-\d|data:image/)
   assert.ok(!html.includes(fake))
   await p.waitForFunction(()=>!document.querySelector('iframe[srcdoc]'))
   await p.emulateMedia({media:'print'})
   await shot('triage-print')
   assert.equal(await p.locator('.topbar:visible,.coach-left:visible,.coach-right:visible,button:visible').count(),0)
   const pdf=await p.pdf({preferCSSPageSize:true,printBackground:true})
   row.pages=pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length
   assert.equal(row.pages,1)
   if(width===1440)writeFileSync(path.join(out,'A4.pdf'),pdf)
   await p.emulateMedia({media:'screen'})
   assert.equal(row.calls,2)
   assert.equal(await p.evaluate(k=>localStorage.getItem('ai-laoshi:v2:homeroom-cache')?.includes(k),fake),false)
   assert.deepEqual(row.errors,[])
 }catch(e){
   row.fail=e.message.slice(0,340)
   console.log(width,'FAIL',row.fail,row.errors)
   await p.screenshot({path:path.join(out,width+'-fail.png')})
 }finally{await ctx.close()}
}
}finally{await browser.close();host.closeAllConnections();host.close();writeFileSync(path.join(out,'checks.json'),JSON.stringify(stats,null,2))}
assert.ok(stats.every(r=>!r.errors.length&&!r.fail))
