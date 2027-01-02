import {exerciseCenter} from './center-flow.mjs'
import {checkCoachWidth} from "./coach-width.mjs"
import {chromium} from 'playwright-core'
import {createServer} from 'node:http'
import {once} from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

const raw=JSON.parse(fs.readFileSync('packs/prob-ch01-events-probability.ptpack.json'))
const root=path.resolve('dist')
const probability='[data-pack="prob-ch01-events-probability.ai-laoshi.json"]'
const center=process.argv.includes('--center')
const out=path.resolve(center?'.tmp/center':'.tmp/firstrun')
fs.mkdirSync(out,{recursive:true})
const base='/ai-laoshi/'
const host=createServer((req,res)=>{
  const name=new URL(req.url,'http://localhost').pathname
  const file=path.resolve(root,name.slice(base.length)||'index.html')
  if(!name.startsWith(base)||!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())
    return res.writeHead(404).end()
  const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.woff2':'font/woff2','.woff':'font/woff'}
  res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'})
  fs.createReadStream(file).pipe(res)
})
host.listen(0,'127.0.0.1')
await once(host,'listening')
const origin='http://127.0.0.1:'+host.address().port
const b=await chromium.launch({channel:'chrome',args:['--disable-background-networking','--disable-sync','--disable-component-update']})
const results=[]
try{
const sizes=center?[[1440,900],[1280,900],[768,900],[390,844]]:[[1440,900],[390,844]]
for(const [width,height] of sizes){
  const mobile=width===390
  const ctx=await b.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,locale:'zh-CN',serviceWorkers:'block'})
  const metrics={width,height,errors:[],stages:[]}
  results.push(metrics)
  const p=await ctx.newPage()
  p.setDefaultTimeout(5200)
  p.on('console',m=>{if(m.type()==='error')metrics.errors.push(m.text().slice(0,90))})
  p.on('pageerror',e=>metrics.errors.push(e.message.slice(0,100)))
  p.on('response',r=>{if(r.status()>=400)metrics.errors.push(String(r.status()))})
  await ctx.route('**/*',route=>{
    if(route.request().url().startsWith(origin+base))return route.continue()
    metrics.errors.push('unexpected request');return route.abort()
  })
  const loc=s=>p.locator(s).filter({visible:true}).first()
  const click=async s=>{await loc(s).click();await p.waitForTimeout(200)}
  const reachable=async selector=>{
    const result=await loc(selector).evaluate(el=>{
      const r=el.getBoundingClientRect()
      return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,
        hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}
    })
    assert.ok(result.hit&&result.top>=0&&result.bottom<=height&&result.left>=0&&result.right<=width,
      selector+' '+JSON.stringify(result))
    return result
  }
  const state=async(name,strict=true)=>{
    await p.waitForTimeout(280)
    await p.evaluate(()=>document.fonts.ready)
    const row=await p.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,math:document.querySelectorAll('.math-unit[data-math-state=rendered]').length,
      text:document.body.innerText.replace(/\s+/g,' ')}))
    await p.screenshot({path:path.join(out,width+'-'+name+'.png')})
    if(strict){
      assert.equal(await p.locator('.katex-error,[data-math-state=source]').count(),0,'unrendered formula on '+name)
      assert.equal(row.width,width)
      assert.equal(row.scroll,width)
      assert.doesNotMatch(row.text,/sec-\d+-\d+-|\boverline\(|[AC]_(?:n|\d+)\^/)
      assert.deepEqual(metrics.errors,[])
    }
    metrics.stages.push({name,...row})
    console.log(width,name,row.width,row.scroll,row.math)
    return row
  }
  try{
    await p.goto(origin+base)
    await click('[data-welcome-skip]')
    await click(probability)
    await click('[data-chapter="1"]')
    await click('[data-skip-tour]')
    await click('[data-coach-step-launch="sec-1-1"]')
    await loc('[data-knowledge-body]').waitFor()
    if(center){
      await exerciseCenter({p,width,out,metrics,raw,loc,click,state})
      continue
    }
    const first=await state('lecture')
    if(!mobile)await checkCoachWidth(p,out,"lecture")
    assert.ok(first.math>0)
    assert.doesNotMatch(first.text,/第 2 \/ 2 本|工作台|回到导师|AI 会带着/)
    assert.equal(await loc('.nb-trigger').count(),0)
    assert.ok(await loc('[data-coach-progress] svg').count())
    assert.match(await loc('[data-coach-progress]').innerText(),/切换章节/)
    assert.equal(await loc('[data-knowledge-body]').count(),1)
    assert.doesNotMatch(await loc('[data-knowledge-body]').innerText(),/样本空间与样本点/)
    await reachable('.topbar .brand')
    if(mobile){
      metrics.tools={}
      for(const tool of ['source','notes','ask'])metrics.tools[tool]=await reachable('[data-coach-'+tool+']')
      await click('[data-coach-source]')
    }else assert.match(await loc('.topbar .nb-current-name').innerText(),/概率论/)
    await loc('[data-chapter-panel]').waitFor()
    const fontSize=()=>loc('[data-lecture-body]').evaluate(el=>parseFloat(getComputedStyle(el).fontSize))
    const normal=await fontSize()
    await click('[data-font-plus]')
    assert.equal(await fontSize(),normal+1)
    await click('[data-font-minus]')
    assert.equal(await fontSize(),normal)
    assert.match(await loc('[data-lecture-body]').innerText(),/样本空间与样本点/)
    await click('.chapter-picker > summary')
    assert.match(await loc('[data-chapter-panel] [aria-current]').innerText(),/样本空间与事件运算/)
    await click('.chapter-picker > summary')
    await click('[data-coach-left-tab=notes]')
    await loc('[data-coach-notes-empty]').waitFor()
    await state('empty-notes')
    assert.equal(await loc('[data-notes-export-pdf]').count(),0)
    if(mobile)await click('[data-coach-left] .drawer-close')
    else await click('[data-coach-left-tab=source]')
    if(mobile)await click('[data-coach-ask]')
    const offline=await state('no-key')
    assert.match(offline.text,/不填 AI Key 也能正常做题练手/)
    assert.doesNotMatch(offline.text,/AI 会带着/)
    await click('[data-connect-ai]')
    assert.ok(await loc('[data-model-secret]').isEditable())
    await click('dialog[open] footer button[type=button]')
    if(!mobile)assert.match(offline.text,/5 份资料/)
    if(!mobile){
      await click('[data-qa-scope]')
      await loc('[data-study-sources]').waitFor()
      assert.ok(await loc('[data-study-sources] .doc-title').count())
      await click('[data-study-sources] .drawer-close')
    }
    if(mobile)await click('[data-coach-ask-close]')
    if(mobile)await click('[data-coach-source]')
    const tbl=loc('[data-lecture-body] .xy-table')
    await tbl.waitFor()
    await p.waitForTimeout(750)
    await tbl.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
    await state('table')
    assert.equal(await loc('[data-coach-back-notes]').count(),0)
    assert.ok(await tbl.locator('.math-unit[data-math-state=rendered]').count()>0)
    if(mobile)await click('[data-coach-left] .drawer-close')
    await loc('[data-example-problem]').waitFor()
    await state('example')
    assert.equal(await p.locator('[data-example-solution]').count(),0)
    assert.equal(await loc('[data-knowledge-toggle]').getAttribute('aria-expanded'),'true')
    assert.ok(await loc('[data-example-submit]').isDisabled())
    if(!mobile)await checkCoachWidth(p,out,'example')
    await loc('[data-example-input]').fill('我先扣掉交集，第一问是 0.4，第二问是 0.2')
    await click('[data-example-submit]')
    assert.equal(await p.locator('[data-example-solution] li').count(),raw.lecture.sections[0].blocks.find(b=>b.type==='example').steps.length)
    await state('steps')
    await loc('[data-common-errors]').scrollIntoViewIfNeeded()
    const pitfalls=await state('pitfalls')
    assert.match(pitfalls.text,/做题前先问自己/)
    const expectedErrors=raw.coach['sec-1-1'].misconceptions.length
    assert.ok(expectedErrors>=2)
    assert.equal(await p.locator('[data-common-errors] div').count(),expectedErrors)
    assert.equal(await p.locator('[data-common-errors] div p').count(),expectedErrors)
    assert.doesNotMatch(await loc('[data-example-problem]').innerText(),/第\s*[(（]?\d+[)）]?\s*空/)
    assert.equal(await p.locator('[data-drill-points]').count(),0)
    await click('[data-drill-open]')
    await loc('[data-slot-form] input').waitFor()
    await state('practice')
    if(!mobile)await checkCoachWidth(p,out,"practice")
    assert.equal(await p.locator('[data-slot-form] input:visible[placeholder]').count(),2)
    await click('[data-drill-ink-toggle]')
    const paper=loc('[data-ink-wet]')
    await paper.scrollIntoViewIfNeeded()
    await p.waitForTimeout(300)
    const guard=loc('.ink-guard')
    assert.equal(await guard.getAttribute('aria-checked'),'false')
    await state('board')
    const area=await paper.boundingBox()
    const left=Math.round(area.x+50),top=Math.round(Math.max(150,area.y+120))
    const session=await ctx.newCDPSession(p)
    const draw=async pointer=>{
      for(let i=0;i<=12;i++){
        const x=left+i*9,y=top+i*4
        if(pointer==='touch'){
          await session.send('Input.dispatchTouchEvent',{type:i===0?'touchStart':i===12?'touchEnd':'touchMove',touchPoints:i===12?[]:[{x,y}]})
        }else{
          await session.send('Input.dispatchMouseEvent',{type:i===0?'mousePressed':i===12?'mouseReleased':'mouseMoved',pointerType:pointer,x,y:y+(pointer==='pen'?55:0),button:'left',buttons:i===12?0:1,clickCount:1,force:0.55})
        }
      }
      await p.waitForTimeout(450)
    }
    await draw(mobile?'touch':'mouse')
    await state('stroke')
    assert.match(await loc('[data-ink-static]').getAttribute('aria-label'),/1 笔/)
    await draw('pen')
    await state('stylus')
    assert.equal(await guard.getAttribute('aria-checked'),'true')
    assert.match(await loc('[data-ink-static]').getAttribute('aria-label'),/2 笔/)
    await click('[data-drill-ink-toggle]')
    await click('[data-coach-progress]')
    await click('[data-coach-step-launch="sec-1-2"]')
    await state('combinations')
    if(mobile)await click('[data-coach-source]')
    assert.ok(await loc('[data-pack-coach]').locator('.math-unit[data-math-state=rendered]').count()>=2)
    if(mobile)await click('[data-coach-left] .drawer-close')
    await click('.topbar .brand')
    await loc(probability).waitFor()
    assert.match((await state('home-return')).text,/挑一门课，直接开练/)
    await click(probability)
    await click('[data-chapter="1"]')
    await loc('[data-coach-progress]').waitFor()
    await state('resume')
    await click('[data-coach-progress]')
    await click('[data-coach-step-launch="sec-1-1"]')
    await click(mobile?'[data-coach-notes]':'[data-coach-left-tab=notes]')
    assert.equal(await loc('[data-coach-notes-empty]').count(),0)
    if(mobile)await click('[data-coach-left] .drawer-close')
    else await click('[data-coach-left-tab=source]')
    if(!await loc('[data-slot-form] input').count())await click('[data-coach-skip-to-drill]')
    if(!await loc('[data-drill-ladder-btn="1"]').count())await click('[data-drill-hint]')
    await click('[data-drill-ladder-btn="1"]')
    await state('skeleton')
    assert.match(await loc('[data-coach-progress]').innerText(),/1\.1 样本空间与事件运算/)
    assert.match(await loc('[data-knowledge-toggle]').innerText(),/本节公式与要点/)
    const skeleton=await loc('[data-drill-ladder="1"]').innerText()
    assert.match(skeleton,/已知什么/)
    assert.match(skeleton,/代入哪个公式/)
    assert.doesNotMatch(skeleton,/答卷/)
    assert.ok(await loc('[data-drill-frame] .math-unit[data-math-state=rendered]').count())
    for(let n=1;n<=3;n++){
      const fields=p.locator('[data-slot-form] input:visible')
      await fields.nth(0).fill('0.3'+n)
      await fields.nth(1).fill('0.01')
      await click('[data-drill-judge]')
      await loc('[data-reflect-input]').waitFor()
      await loc('[data-attempts-left]').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
      await state('wrong-'+n)
      assert.match(await loc('[data-reflect-ask]').innerText(),/哪个数/)
      const attemptsText=await loc('[data-attempts-left]').innerText()
      assert.ok(n<3?attemptsText.includes((3-n)+' 次'):attemptsText.includes('3 次都试过了'))
    }
    assert.match(await loc('[data-retry-variant]').innerText(),/换个数/)
    await loc('[data-reflect-input]').fill('我先看了第二个条件')
    await click('[data-reflect-submit]')
    await loc('[data-mastery-standard]').waitFor()
    await loc('[data-verify-variant]').waitFor()
    await state('standard')
    await click('[data-retry-variant]')
    await state('another')
    assert.equal(await loc('[data-attempts-left]').count(),0)
    await click('[data-pack-practice] summary')
    await click('[data-pack-question="sec-1-1-c1"]')
    assert.match(await loc('[data-practice-kind]').innerText(),/单选/)
    await state('mcq')
    await click('[data-choice="A"]')
    await click('[data-drill-judge]')
    await loc('[data-reflect-input]').waitFor()
    await state('choice-wrong')
    await click('[data-model-entry]')
    await state('model-key')
    assert.ok(await loc('[data-model-secret]').isEditable())
    await p.keyboard.press('Escape')
    await click('[data-settings]')
    await state('settings')
    await reachable('[data-setting="8"]')
    await click('[data-setting="8"]')
    await state('export-entry')
    const issue=loc('dialog[open] a')
    assert.equal(await issue.getAttribute('href'),'https://github.com/ynugyz/ai-laoshi/issues/new')
    const download=p.waitForEvent('download')
    await click('[data-stats-download]')
    const file=path.join(out,width+'-stats.json')
    await (await download).saveAs(file)
    const body=fs.readFileSync(file,'utf8')
    assert.equal(body,await loc('[data-stats-text]').inputValue())
    const payload=JSON.parse(body)
    assert.equal(payload.questions.length,2)
    assert.ok(payload.questions.every(q=>q.attempts.length&&q.sectionTitle===raw.lecture.sections[0].title))
    assert.doesNotMatch(body,/reflection|我先看了第二个条件/)
    assert.equal(payload.questions[0].attempts[2].misconception,null)
    await state('exported')
    await reachable('[data-stats-copy]')
    await reachable('[data-settings-close]')
    await click('[data-settings-close]')
    await click('[data-coach-switch=bench]')
    if(mobile)await click('[data-panel=right]')
    const switched=await state('switch')
    assert.doesNotMatch(switched.text,/依据 0 处原文|工作台|回到导师/)
    await click('[data-tool=quiz]')
    await state('quiz-start')
    assert.match(await loc('[data-quiz-start]').innerText(),/开始 5 题/)
    await click('[data-quiz-start]')
    const seen=new Set()
    for(let i=1;i<=5;i++){
      await loc('.quiz-stem').waitFor()
      await state('quiz-'+i)
      const seenStem=await loc(".quiz-stem").innerText()
      const question=raw.items.find(q=>q.stem===seenStem)
      assert.ok(question && !seen.has(question.id))
      seen.add(question.id)
      if(question.kind==='cloze')await loc('.quiz-input').fill(question.answers[0])
      else await p.locator('.quiz-option').nth(question.options.indexOf(question.answers[0])).click()
      await click(i===5?'[data-quiz-submit]':'[data-quiz-next]')
    }
    await loc('.quiz-score').waitFor()
    assert.equal(await loc('.quiz-score').getAttribute('aria-label'),'得分 5 / 5')
    metrics.quizItems=[...seen]
    await state('quiz-graded')
    await p.getByText('再测一次',{exact:true}).click()
    await loc('[data-quiz-next]').waitFor()
    assert.equal(await loc('.quiz-score').count(),0)
    await state('quiz-again')
  }catch(e){metrics.failure=e.message.slice(0,700);console.log('FAIL',width,metrics.failure);await state('failed',false)}
  finally{await ctx.close()}
}
}finally{
  await b.close();host.closeAllConnections();host.close()
  fs.writeFileSync(path.join(out,'metrics.json'),JSON.stringify(results,null,2)+'\n')
}
assert.equal(results.length,center?4:2)
assert.ok(results.every(r=>!r.errors.length&&!r.failure))
