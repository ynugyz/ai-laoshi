import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import katex from 'katex'
import {CANONICAL_ERROR_TAGS,validatePack,hasHomeroomPilot} from '../../src/lib/ptpack.ts'
import {splitMathTextSegments} from '../../src/lib/mathText.ts'
import {DAY,linearIds,newHomeroomId,mergeHomeroom,initialAssist,advanceAssist,nudge,dueRecall,relatedPair,pilotMetrics} from '../../src/lib/homeroom.ts'
import {parseLedger,mergeLedger,toLedger,LIMIT,CACHE_KEY} from '../../src/lib/homeroomLedger.ts'
import {examTriage} from '../../src/lib/examTriage.ts'
import {reviewCalendar} from '../../src/lib/icsExport.ts'
import {readLearn} from '../../src/lib/learn.ts'
import {mergeLearn} from '../../src/lib/tabSync.ts'
import {createDefaultWorkspace} from '../../src/lib/types.ts'
import {exportSite,parseSite} from '../../src/lib/siteArchive.ts'
import {allowedSetting} from '../../src/lib/preferences.ts'
import {DB_VERSION} from '../../src/lib/db.ts'
const packs=linearIds.map(id=>validatePack(JSON.parse(fs.readFileSync('packs/'+id+'.ptpack.json'))))
const first=packs[0],tag='row-op-sign',ref=first.meta.id+'#sec-1-1'
const now=new Date(2027,0,2,12).getTime()
const miss={id:'hr_a',ts:now,tag,sectionRef:ref,itemId:'sec-1-1-m0',causeType:'slip',stepId:'s2',outcome:'miss',crutchUsed:false}
const second={...miss,id:'hr_b',ts:now+1000,sectionRef:linearIds[2]+'#sec-2-1',itemId:'sec-2-1-m0'}
const borrowed={...miss,id:'hr_c',ts:now+500,crutchUsed:true,outcome:'crutch-pass'}
const state=(...records)=>mergeHomeroom({records})
test('仅线代四包进入样板，十九节、七十条错因、九十四道多步题逐项验证',()=>{
  assert.equal(DB_VERSION,3)
  assert.equal(allowedSetting(CACHE_KEY),false)
  let chapters=0,mis=0,items=0,primary=0,brief=0
  const seen=new Set()
  function typeset(v){
    if(typeof v==='string')for(const part of splitMathTextSegments(v)){
      if(part.kind==='math')katex.renderToString(part.tex,{throwOnError:true,trust:false})
    }else if(v&&typeof v==='object')Object.values(v).forEach(typeset)
  }
  for(const p of packs){
    assert.ok(hasHomeroomPilot(p))
    for(const c of Object.values(p.coach)){
      assert.ok(c.exam.must_formulas.length)
      chapters++;typeset(c.exam)
      for(const m of c.misconceptions){seen.add(m.tag);assert.ok(m.cause_type);mis++}
    }
    for(const q of p.items){
      if(q.solution.length===1){brief++;assert.equal(q.checkpoints,undefined);continue}
      items++;if(!q.level)primary++
      assert.equal(q.checkpoints.length,q.solution.length)
      typeset(q.checkpoints);typeset(q.breakthrough)
      assert.equal(new Set(q.breakthrough.options).size,3)
      for(const cp of q.checkpoints)assert.doesNotMatch(cp.label,/[=＝]\s*[-+]?\d/)
    }
  }
  assert.deepEqual([chapters,mis,items,primary,brief],[19,70,94,19,22])
  assert.deepEqual(seen,new Set(CANONICAL_ERROR_TAGS))
  assert.equal(pilotMetrics(state(),packs).coverage,94/116)
  for(const f of fs.readdirSync('packs').filter(n=>!n.startsWith('linalg-')))
    assert.equal(hasHomeroomPilot(validatePack(JSON.parse(fs.readFileSync('packs/'+f)))),false)
})
test('拒绝非法权重、标签、步骤、选项、脚本与隐私字段',()=>{
  for(const alter of [p=>p.coach['sec-1-1'].exam.weight=0,p=>p.coach['sec-1-1'].misconceptions[0].tag='made-up',
    p=>p.items[0].checkpoints.length=1,p=>p.items[0].checkpoints[0].label='太短',
    p=>p.items[0].checkpoints[0].nudge='<script>',p=>p.items[0].checkpoints[0].token='secret',
    p=>p.items[0].breakthrough.answer=3,p=>p.items[0].breakthrough.options.pop()]){
    const p=structuredClone(first);alter(p);assert.throws(()=>validatePack(p))
  }
})
test('三路分流最多两轮，直接逃生也必须先遮解',()=>{
  const cp=first.items[0].checkpoints
  for(const c of cp){
    const picking=advanceAssist(initialAssist,'pick')
    const one=advanceAssist(picking,c)
    assert.equal(nudge(c),c.cause_type==='stuck'?c.scaffold:c.nudge)
    assert.equal(one.phase,'round-1')
    const two=advanceAssist(one,'second')
    assert.equal(two.rounds,2)
    assert.equal(advanceAssist(two,c).phase,'revealed')
    const escape=advanceAssist(one,'escape')
    assert.equal(advanceAssist(escape,'correct').phase,'revealed')
    assert.equal(advanceAssist(advanceAssist(escape,'cover'),'correct').phase,'crutch-sealed')
  }
  assert.deepEqual(new Set(cp.map(c=>c.cause_type)),new Set(['concept','slip','stuck']))
})
test('同号节隔离，跨章复发、次日重验、跨天两次独立通过销账',()=>{
  const h=state(miss,borrowed,second)
  assert.equal(h.schedules[tag].status,'chronic')
  assert.equal(state(borrowed).schedules[tag].dueAt,borrowed.ts+DAY)
  assert.equal(dueRecall(h,second.ts+DAY-1),undefined)
  assert.equal(dueRecall(h,second.ts+DAY).tag,tag)
  const pair=relatedPair(packs,tag)
  assert.equal(pair.length,2);assert.notEqual(pair[0].pt.meta.id,pair[1].pt.meta.id)
  const clean={...second,id:'hr_d',ts:second.ts+DAY,outcome:'clean-pass'}
  const next=state(...h.records,clean,{...clean,id:'hr_e',ts:clean.ts+300})
  assert.equal(next.schedules[tag].consecutiveClean,1)
  assert.equal(next.schedules[tag].dueAt,clean.ts+3*DAY)
  assert.equal(state(...next.records,{...clean,id:'hr_f',ts:clean.ts+3*DAY}).schedules[tag].status,'cleared')
  assert.equal(mergeLearn({v:1,log:[],homeroom:h},{v:1,log:[],homeroom:h}).homeroom.records.length,3)
})
test('随机编号碰到手机号形状时重新取号，保留跨章复发且不放宽外部账本校验',t=>{
  const collision='abcdabcd-abcd-4bcd-8abc-a13900000000'
  const fresh='abcdabcd-abcd-4bcd-8abc-a0000000000b'
  t.mock.method(crypto,'randomUUID',()=>fresh).mock.mockImplementationOnce(()=>collision)
  assert.throws(()=>toLedger([{records:[{...second,id:collision}]}]))
  const id=newHomeroomId()
  assert.equal(id,fresh)
  const ledger=toLedger([{records:[miss,{...second,id}]}])
  assert.equal(parseLedger(JSON.stringify(ledger)).tags[0].status,'chronic')
})
test('账本超量裁剪、拒收未知字段、同号不覆写、调度由事实重算',()=>{
  const many=Array.from({length:350},(_,i)=>({...miss,id:'hr_'+i,ts:now+i}))
  const compact=toLedger([{records:[...many,borrowed,second]}])
  const raw=JSON.stringify(compact)
  assert.ok(Buffer.byteLength(raw)<=LIMIT)
  assert.ok(compact.events.some(e=>e.id===borrowed.id))
  const imported=parseLedger(raw)
  assert.deepEqual(mergeLedger(imported,imported),imported)
  const forged=structuredClone(imported)
  forged.events[0].causeType='concept'
  forged.tags[0].status='cleared'
  assert.deepEqual(mergeLedger(imported,forged),imported)
  assert.equal(parseLedger(JSON.stringify(forged)).tags[0].status,'chronic')
  for(const key of ['raw','reflection','photos','ink','notes','apiKey']){
    const bad=structuredClone(imported);bad.events[0][key]='hidden'
    assert.throws(()=>parseLedger(JSON.stringify(bad)))
  }
  assert.throws(()=>parseLedger(' '.repeat(LIMIT+1)))
  assert.throws(()=>toLedger([{records:[{...miss,id:'sk-'+crypto.randomUUID()}]}]))
  assert.equal(readLearn({homeroom:{...state(miss),notes:'hidden'}}).homeroom,undefined)
})
test('五天保底给三项可弃和两项低权重，三天只留核心与反复失分点，日历按本地时间',()=>{
  const l=toLedger([state()])
  const sheet=examTriage(5,75,packs,l)
  assert.equal(sheet.core.length,9);assert.equal(sheet.coreWeight,65);assert.equal(sheet.totalWeight,109)
  assert.equal(sheet.waived.length,5)
  assert.equal(sheet.waived.filter(s=>s.exam.tier==='droppable').length,3)
  assert.equal(examTriage(3,75,packs,l).waived.length,10)
  assert.equal(sheet.questions.length,3);assert.equal(sheet.formulas.length,9)
  const ics=reviewCalendar(tag,new Date(now))
  assert.ok(ics.includes('BEGIN:VCALENDAR\r\n')&&ics.includes('DTSTART:20270103T200000')&&ics.includes('DTEND:20270103T201500')&&ics.includes('SUMMARY:'))
  assert.ok(ics.split('\r\n').every(line=>Buffer.byteLength(line)<=75))
})
test('整站存档保留有效病历，不带派生缓存和模型密钥',()=>{
  const workspace=createDefaultWorkspace(now)
  workspace.learn={v:1,log:[],homeroom:state(miss,second)}
  const key=crypto.randomUUID(),storage={length:2,key:i=>[CACHE_KEY,'pagetrace:local-model:v1'][i],getItem:()=>key}
  const raw=exportSite([{notebook:{id:'nb-default',name:'课本',isDefault:true,createdAt:now,updatedAt:now,allowDemoSeed:false},
    workspace,docs:[],chunks:[],cacheKeys:[]}],'nb-default',storage)
  assert.ok(!raw.includes(key)&&!raw.includes(CACHE_KEY)&&!raw.includes('local-model'))
  assert.deepEqual(parseSite(raw).books[0].workspace.learn.homeroom,workspace.learn.homeroom)
})

test('仅白名单视觉接口接收一张 JPEG，文字与跨帧密钥回显均拦截',async t=>{
  const {saveConnection,clearConnection,modelSelection,sendToModel}=await import('../../src/lib/modelLocal.ts')
  const {fetchServerStatus}=await import('../../src/lib/api.ts')
  const old=Object.fromEntries(['localStorage','fetch','window'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]))
  t.after(()=>{for(const [k,d] of Object.entries(old))if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k]})
  const values=new Map(),calls=[],key=crypto.randomUUID()
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)}})
  globalThis.window={isSecureContext:true,dispatchEvent(){}}
  globalThis.fetch=async(url,options)=>{
    calls.push({url,options})
    const frame=text=>'data: '+JSON.stringify({type:'delta',text})+'\n\n'
    return new Response(new ReadableStream({start(c){
      for(const block of [key.slice(0,6),key.slice(6)])c.enqueue(new TextEncoder().encode(frame(block)))
      c.close()
    }}),{headers:{'content-type':'text/event-stream'}})
  }
  const pic={type:'image_url',image_url:{url:'data:image/jpeg;base64,/9j/2Q=='}}
  const seen=[]
  const send=(...parts)=>sendToModel([{role:'user',content:parts}],modelSelection()?.recipient,new AbortController(),t=>seen.push(t))
  saveConnection('deepseek','sample',key)
  assert.equal((await fetchServerStatus()).text.images,false)
  await assert.rejects(send(pic))
  saveConnection('openai','sample',key)
  assert.equal((await fetchServerStatus()).text.images,true)
  await assert.rejects(send(pic,pic))
  await assert.rejects(send({...pic,image_url:{url:'https://example.org'}}))
  await assert.rejects(send({type:'text',text:key},pic))
  assert.equal((await send({type:'text',text:'抄写'},pic)).status,502)
  assert.deepEqual(seen,[])
  const [{url,options}]=calls
  assert.equal(url,'https://api.openai.com/v1/chat/completions')
  assert.equal(options.headers.Authorization,'Bearer '+key)
  assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit')
  assert.ok(!options.body.includes(key))
  clearConnection();await assert.rejects(send(pic));assert.equal(calls.length,1)
})
test('盲抄核字只收白名单结构，断层必须对应课包原有行、标签和分流',async()=>{
  const {readLines,fragments,locateStep}=await import('../../src/lib/draftVerify.ts')
  const data={lines:[{no:1,text:'a-b',uncertain:[{token:'-',choices:['-','+']}]}]}
  const rows=readLines(JSON.stringify(data))
  assert.deepEqual(fragments(rows[0]).map(p=>p.text),['a','-','b'])
  assert.throws(()=>readLines(JSON.stringify({...data,token:'bad'})))
  assert.throws(()=>readLines('{"lines":[{"no":1,"text":"<script>"}]}'))
  const hit={line:1,tag:'row-op-sign',cause_type:'slip',stepId:'s2'}
  assert.equal(locateStep(JSON.stringify(hit),first.items[0],['a+b']).step.id,'s2')
  assert.throws(()=>locateStep(JSON.stringify({...hit,tag:'forged'}),first.items[0],['a+b']))
})
