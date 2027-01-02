import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

// Check the rendered learning surface as well as the outer grid track. A
// centered, fixed-width wrapper can pass a grid-only check at every width.
export async function checkCoachWidth(page,out,phase){
  const size=page.viewportSize()
  const results=[]
  for(const width of [1440,1280]){
    await page.setViewportSize({width,height:900})
    let full
    for(const [name,toggle] of [['open',[]],['left',['left']],['right',['left','right']],['both',['left']]]){
      for(const side of toggle)await page.locator('[data-coach-desk-toggle="'+side+'"]:visible').first().click()
      await page.waitForTimeout(300)
      const row=await page.evaluate(()=>{
        const find=s=>document.querySelector(s)
        const content=find('[data-coach="step"] .qa-wrap')
        const scroll=content.parentElement
        const rect=content.getBoundingClientRect()
        const lesson=content.querySelector('.drill')
        const style=getComputedStyle(content)
        return {
          width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
          panel:find('.center-panel').getBoundingClientRect().width,
          room:scroll.clientWidth,wrapper:rect.width,card:lesson.getBoundingClientRect().width,
          padding:parseFloat(style.paddingLeft)+parseFloat(style.paddingRight),
          left:!!find('[data-coach-rail=left]'),right:!!find('[data-coach-rail=right]')
        }
      })
      await page.screenshot({path:path.join(out,width+'-'+phase+'-'+name+'.png')})
      assert.equal(row.width,width)
      assert.equal(row.scrollWidth,width)
      assert.equal(row.left,name==='left'||name==='both')
      assert.equal(row.right,name==='right'||name==='both')
      assert.ok(Math.abs(row.room-row.wrapper)<=1,JSON.stringify(row))
      assert.ok(Math.abs(row.room-row.card-row.padding)<=1,JSON.stringify(row))
      if(name==='open')full=row
      else {
        assert.ok(row.panel>full.panel)
        assert.ok(Math.abs((row.card-full.card)-(row.panel-full.panel))<=2,JSON.stringify(row))
      }
      results.push({name,...row})
    }
    for(const side of ['left','right'])await page.locator('[data-coach-rail="'+side+'"]').click()
    await page.waitForTimeout(240)
  }
  await page.setViewportSize(size)
  fs.writeFileSync(path.join(out,'widths-'+phase+'.json'),JSON.stringify(results,null,2))
}
