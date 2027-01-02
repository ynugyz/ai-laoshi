import {buildCatalog} from './catalog.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {readPackIndex} from '../src/lib/packs.ts'
import {ptpack2} from './ptpack2.mjs'

const outputs=new Map(),packs=[]
for(const entry of fs.readdirSync('packs',{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name,'en'))){
  if(!entry.isFile()||!entry.name.endsWith('.json'))throw Error('packs/ 仅接受 v2 JSON 文件')
  const input=path.join('packs',entry.name)
  const book=ptpack2(JSON.parse(fs.readFileSync(input,'utf8')))
  const raw=JSON.stringify(book)+'\n',file=book.id+'.ai-laoshi.json'
  const {id,rev,title,license,rights,author}=book
  if(outputs.has(file))throw Error('课程 ID 重复')
  outputs.set(file,raw)
  const {course,audience}=book.study.ptpack.meta
  const profile={school:course.school??'',textbook:course.textbook??'',assessment:course.assessment,
    target_score:String(audience.target_score),hours:Number(audience.hours)}
  packs.push({id,rev,title,file,license,rights,author,profile,docs:book.sources.length,sections:book.route.length,
    drills:book.route.filter(n=>n.lesson?.drill).length,lessons:book.route.filter(n=>n.lesson).length,
    chars:book.sources.reduce((n,s)=>n+s.text.length,0),bytes:Buffer.byteLength(raw),sha256:createHash('sha256').update(raw).digest('hex')})
}
const books=buildCatalog(outputs)
const catalog={format:'ai-laoshi-pack-index',version:1,packs}
if(!packs.length||readPackIndex(catalog).length!==packs.length)throw Error('静态目录无效')
if(!process.argv.includes('--validate')){
  fs.writeFileSync('public/catalog.json',JSON.stringify(books,null,2)+'\n')
  const out='public/packs'
  fs.mkdirSync(out,{recursive:true})
  if(fs.realpathSync(out)!==path.resolve(out))throw Error('禁止写入链接')
  outputs.set('index.json',JSON.stringify(catalog,null,2)+'\n')
  for(const old of fs.readdirSync(out))if(!outputs.has(old))throw Error('静态目录仍有未登记文件，请检查 '+old)
  for(const [name,data] of outputs){
    const file=path.join(out,name)
    if(fs.existsSync(file)&&(!fs.lstatSync(file).isFile()||fs.statSync(file).nlink!==1))throw Error('构建目标必须是普通文件')
    fs.writeFileSync(file,data)
  }
}
console.log(packs.map(p=>p.id+' rev '+p.rev+' · '+p.sections+' 节 · 校验通过').join('\n'))
