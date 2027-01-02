import {tagNames} from './homeroom.ts'
import type {CanonicalErrorTag} from './ptpack.ts'
import {containsCredential} from './modelLocal.ts'

function fold(line:string){
  let count=0,out=''
  for(const c of line){
    const bytes=new TextEncoder().encode(c).length
    if(count+bytes>75){out+='\r\n ';count=1}
    count+=bytes;out+=c
  }
  return out
}
export function reviewCalendar(tag:CanonicalErrorTag,now=new Date()){
  const next=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1,20,0)
  const day=[next.getFullYear(),String(next.getMonth()+1).padStart(2,'0'),String(next.getDate()).padStart(2,'0')].join('')
  const stamp=now.toISOString().replace(/[-:]/g,'').slice(0,15)+'Z'
  const [label,hint]=tagNames[tag]
  const data=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Teacher Ai//Linear Algebra//ZH','CALSCALE:GREGORIAN',
    'BEGIN:VEVENT','UID:'+day+'-'+tag+'@ailaoshi.org','DTSTAMP:'+stamp,'DTSTART:'+day+'T200000','DTEND:'+day+'T201500',
    'SUMMARY:线代复查 · '+hint,'DESCRIPTION:遮住答案重做一题，检查'+label+'。','URL:https://ailaoshi.org/',
    'END:VEVENT','END:VCALENDAR',''].map(fold).join('\r\n')
  if(containsCredential(data))throw Error('请先移除敏感内容。')
  return data
}
