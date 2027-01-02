import { useXunye } from '../state/XunyeContext';
import { isReviewPhoto } from '../lib/photoQuestion';
import { streamBoardText } from '../lib/board';
import { stripQuoteMarkers } from '../lib/groundedAnswer';
import { MathText } from './MathText';
import { TurnPhotos } from './QaImageStrip';
import { mastered, mastery, redoPhoto, wrongReason } from '../lib/mistakes';
import type { QaTurn } from '../lib/types';

export function PhotoReview(){
  const {ws,activeNotebookId,mutateWs}=useXunye();
  const turns=ws.qaTurns.filter(isReviewPhoto).reverse();
  const active=turns.filter(t=>!mastered(t)), archived=turns.filter(mastered);
  function change(id:string,delta:1|-1) {
    const now=Date.now();
    mutateWs(prev=>({...prev,qaTurns:prev.qaTurns.map(t=>t.id===id?redoPhoto(t,delta,now):t)}));
  }
  if(!turns.length)return null;
  function card(turn:typeof turns[number]){
    const done=mastered(turn);
    return <details key={turn.id} data-photo-card={mastery(turn)}>
      <summary>{turn.question}</summary>
      <div className="practice-actions">
        {done ? <strong>已掌握</strong> :
          <button type="button" className="btn btn-sm" data-photo-correct onClick={()=>change(turn.id,1)}>
            我已独立做对（{mastery(turn)}/2）
          </button>}
        {mastery(turn)>0 && <button type="button" className="btn-link" data-photo-undo onClick={()=>change(turn.id,-1)}>
          撤销
        </button>}
      </div>
      <TurnPhotos book={activeNotebookId} turn={turn.id} count={turn.problem.images}/>
      <p><strong>题面　</strong><MathText text={turn.problem.text}/></p>
      {turn.problem.work && <p><strong>作答　</strong><MathText text={turn.problem.work}/></p>}
      {turn.answer && turn.mode==='live_ai' && <span className="t-meta">AI 生成，请对照题面核对</span>}
      <p><strong>解答　</strong><MathText text={turn.answer?streamBoardText(stripQuoteMarkers(turn.answer)):'这道题还没有解答。'}/></p>
      <button type="button" className="btn-link" onClick={()=>mutateWs(prev=>({...prev,qaTurns:prev.qaTurns.map(t=>t.id===turn.id?
        {...t,reviewPhoto:undefined,masteredCount:undefined,masteredAt:undefined,mistakeAt:undefined}:t)}))}>移出错题</button>
    </details>;
  }
  return <section className="right-section" aria-label="图片错题" data-photo-review>
    <h3 className="right-h">图片错题 · {active.length}</h3>
    {active.map(card)}
    {archived.length>0 && <details data-photo-mastered>
      <summary>已掌握 · {archived.length}</summary>{archived.map(card)}
    </details>}
  </section>;
}

export function GuideRedo(){
  const {ws,startGivenQuiz,qaPending}=useXunye();
  const turns=ws.qaTurns.filter((t):t is QaTurn & {check:NonNullable<QaTurn['check']>} =>
    !!t.check && !!wrongReason(t) && t.guide?.role==='teach' && !t.aborted).reverse();
  if(!turns.length)return null;
  const active=turns.filter(t=>!mastered(t)),finished=turns.length-active.length;
  return <section className="right-section" aria-label="带学错题" data-guide-redo>
    <h3 className="right-h">带学错题 · {active.length}</h3>
    {active.map(t=><div key={t.id} className="practice-actions">
      <span><MathText text={t.check.question.stem}/></span>
      <button type="button" className="btn btn-sm" disabled={!!qaPending} onClick={()=>startGivenQuiz([t.check.question],'finish')}>
        独立复做（{mastery(t)}/2）
      </button>
    </div>)}
    {finished>0 && <details><summary>已掌握 · {finished}</summary>
      {turns.filter(mastered).map(t=><p key={t.id}><MathText text={t.check.question.stem}/></p>)}
    </details>}
  </section>;
}
