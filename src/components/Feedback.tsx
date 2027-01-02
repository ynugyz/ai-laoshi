import {containsCredential} from '../lib/modelLocal'
import type {PTPack,Problem} from '../lib/ptpack'

export function Feedback({pack,question,course,inline=false}:{pack?:PTPack;question?:Problem;course?:string;inline?:boolean}){
  const params=new URLSearchParams({template:question?'question-report.yml':'course-suggestion.yml'})
  const name=pack?.meta.title??course
  if(name&&!containsCredential(name))params.set('course',name)
  if(question&&pack&&!containsCredential(pack.meta.id+'#'+question.id))params.set('question',pack.meta.id+'#'+question.id)
  return <a className={inline?'btn-link issue-link':'btn issue-link'} data-issue={question?'question':'suggest'}
    href={'https://github.com/ynugyz/ai-laoshi/issues/new?'+params}
    target="_blank" rel="noopener noreferrer" title="去 GitHub 提交公开反馈，请勿填写个人信息">
    {question?'报错题':'提建议'}</a>
}
