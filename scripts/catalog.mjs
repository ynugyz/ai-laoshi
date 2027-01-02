import fs from 'node:fs'

export function compileCatalog(data, packs) {
  const sections = new Map()
  for (const {id, route} of packs) for (const section of route) {
    sections.set(id+'#'+section.id,section.title)
  }
  const check = refs => {
    if (!Array.isArray(refs)) throw Error('目录缺少章节引用')
    for (const ref of refs) if (!sections.has(ref)) throw Error('目录引用不存在 '+ref)
  }
  const seen = new Set(), ids = new Set()
  const books = structuredClone(data.books)
  for (const b of books) {
    if (!b.id || ids.has(b.id) || !b.chapters.length || !b.textbook || !b.source.startsWith('https://')) throw Error('教材登记无效 '+b.id)
    ids.add(b.id)
    for (const c of b.chapters) {
      check(c.refs)
      for (const r of c.refs) {
        if (seen.has(r)) throw Error('教材章节重复 '+r)
        seen.add(r)
      }
    }
  }
  for (const s of data.syllabi) check(s.refs)
  for (const s of data.schools) {
    check(s.refs)
    if (![s.name,s.department,s.major,s.year].every(Boolean) || !s.source?.startsWith('https://') ||
      !ids.has(s.book) || !data.syllabi.some(a=>a.id===s.syllabus)) throw Error('学校缺少明确的选用依据')
  }
  // Unmapped sections stay reachable, even when a pack is only partially mapped.
  for (const p of packs) {
    const refs=p.route.map(n=>p.id+'#'+n.id).filter(r=>!seen.has(r))
    if (!refs.length) continue
    const parent=books.find(b=>b.chapters.some(c=>c.refs.some(r=>r.startsWith(p.id+'#'))))
    const chapter={title:p.title.split(' · ').at(-1),core:true,refs,extra:true}
    if (parent) parent.chapters.push(chapter)
    else books.push({id:p.id,title:p.title.split(' · ')[0],chapters:[chapter]})
  }
  return {...data,books,sections:Object.fromEntries(sections)}
}
export function buildCatalog(outputs) {
  const source = JSON.parse(fs.readFileSync('catalog/books.json','utf8'))
  return compileCatalog(source,Array.from(outputs.values(),v=>JSON.parse(v)))
}
