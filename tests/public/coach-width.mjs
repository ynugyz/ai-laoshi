import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

// Measure the visible card and content, not just the grid track. A fixed-width
// inner wrapper or a separately centered paragraph can both hide a regression.
export async function checkCoachWidth(page,out,phase){
  const size=page.viewportSize()
  const results=[]
  for(const width of [1440,1280,768,390]){
    await page.setViewportSize({width,height:width===390?844:900})
    const modes=[['open',[]]]
    if(width>=1100)modes.push(['left',['left']],['right',['left','right']],['both',['left']])
    for(const [name,toggle] of modes){
      for(const side of toggle)await page.locator('[data-coach-desk-toggle="'+side+'"]:visible').first().click()
      await page.waitForTimeout(350)
      const row=await page.evaluate(phase=>{
        const rect=el=>el.getBoundingClientRect()
        const content=document.querySelector('[data-coach="step"] .qa-wrap')
        const style=getComputedStyle(content)
        const card=content.querySelector(phase==='lecture'?'.topic-review':phase==='example'?'.topic-example':'[data-practice]')
        const edge=sel=>rect(card.querySelector(sel)).left
        const starts=phase==='lecture'?
          [edge('[data-knowledge-toggle]'),edge('.topic-key'),edge('.topic-brief h3'),edge('.topic-equations')]:
          phase==='example'?[edge('.coach-screen-title'),edge('[data-example-problem]'),edge('textarea'),edge('[data-example-submit]')]:
          [edge('.coach-screen-title'),edge('[data-drill-stem]'),edge('input'),edge('[data-drill-judge]')]
        const inputs=Array.from(card.querySelectorAll('input,textarea'),el=>rect(el).width)
        const box=rect(card)
        // Grid cells can be equal even when the flex button labels hug the left edge.
        const tools=Array.from(document.querySelectorAll('[data-coach] > [data-coach-step-tools] button'),button=>{
          const range=document.createRange()
          range.selectNodeContents(button)
          const label=rect(range)
          const cell=rect(button)
          return {width:cell.width,center:cell.left+cell.width/2,labelCenter:label.left+label.width/2}
        })
        const wide=Array.from(card.querySelectorAll('.math-display,.xy-table-wrap')).some(el=>rect(el).right>box.right+1)
        return {width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
          panel:rect(document.querySelector('.center-panel')).width,room:content.parentElement.clientWidth,
          wrapper:rect(content).width,card:box.width,cardX:box.left,starts,inputs,wide,tools,
          offset:box.left+box.width/2-rect(content).left-rect(content).width/2,
          padding:parseFloat(style.paddingLeft)+parseFloat(style.paddingRight),
          left:!!document.querySelector('[data-coach-rail=left]'),right:!!document.querySelector('[data-coach-rail=right]')}
      },phase)
      await page.screenshot({path:path.join(out,width+'-'+phase+'-'+name+'.png')})
      const detail=JSON.stringify(row)
      console.log(width,phase,name,detail)
      assert.equal(row.width,width)
      assert.equal(row.scrollWidth,width)
      if(width===768||width===390){
        assert.equal(row.tools.length,3,detail)
        const cell=row.panel/3
        for(const [i,tool] of row.tools.entries()){
          assert.ok(Math.abs(tool.width-cell)<=1,detail)
          assert.ok(Math.abs(tool.center-(width/2+(i-1)*cell))<=1,detail)
          assert.ok(Math.abs(tool.labelCenter-tool.center)<=2,detail)
        }
      }
      assert.equal(row.left,name==='left'||name==='both')
      assert.equal(row.right,name==='right'||name==='both')
      assert.ok(Math.abs(row.room-row.wrapper)<=1,detail)
      assert.ok(Math.abs(row.card-Math.min(960,row.room-row.padding))<=1,detail)
      assert.ok(Math.abs(row.offset)<=1&&!row.wide,detail)
      assert.ok(Math.max(...row.starts)-Math.min(...row.starts)<=2,detail)
      if(phase!=='lecture'){
        assert.equal(row.inputs.length,phase==='practice'?2:1)
        assert.ok(row.inputs.every(w=>w>0&&w<=480),detail)
      }
      results.push({name,...row})
    }
    if(width>=1100){
      for(const side of ['left','right'])await page.locator('[data-coach-rail="'+side+'"]').click()
      await page.waitForTimeout(240)
    }
  }
  await page.setViewportSize(size)
  await page.waitForTimeout(350)
  if(phase==='practice'){
    const lecture=JSON.parse(fs.readFileSync(path.join(out,'widths-lecture.json')))
    const examples=JSON.parse(fs.readFileSync(path.join(out,'widths-example.json')))
    for(const [i,row] of results.entries()){
      const starts=[...row.starts,...lecture[i].starts,...examples[i].starts]
      assert.ok(Math.max(...starts)-Math.min(...starts)<=2,JSON.stringify({row,starts}))
    }
  }
  fs.writeFileSync(path.join(out,'widths-'+phase+'.json'),JSON.stringify(results,null,2))
}
