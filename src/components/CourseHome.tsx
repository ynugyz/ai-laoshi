import {usePreference} from '../lib/preferences'
import {Welcome} from './FirstLesson'
import {Feedback} from './Feedback'
import {PackList} from './PackList'
import {PrivacyLink} from './Privacy'
import {HOME_TITLE} from '../lib/coachCopy'

export function CourseHome({opened}:{opened?:()=>void}){
  const [seen,done]=usePreference('intro','',false)
  if(!seen)return <><Welcome finish={()=>done(true)}/><footer className="t-meta"><PrivacyLink/> <Feedback/></footer></>
  return <>
    <div className="course-intro">
      <p className="course-brand">艾老师</p>
      <h1>看懂了，一做就错？</h1>
      <p className="course-promise">合上讲义自己做一遍，答错了不急着看答案，先聊聊你是怎么想的。</p>
      <h2>{HOME_TITLE}</h2>
    </div>
    <PackList home grid opened={opened}/>
    <footer className="t-meta">学习记录保存在本机。<PrivacyLink/> <Feedback/></footer>
  </>
}
