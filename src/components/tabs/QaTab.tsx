import {openModelKey} from '../ModelKey';
import {CourseHome} from '../CourseHome';
import {PrivacyLink} from '../Privacy';
import {finalsSubject} from '../../lib/courseIds';
import {ContextChips} from '../ContextChips';
import {questionScope,canBackspace} from '../../lib/qaContext';
import {noteSource,noteEvidenceLabel} from '../../lib/noteSource';
import { openSettings, readSettings, SETTINGS_EVENT } from '../../lib/settings';
import { cardTurn, supported } from '../../lib/strictness';
import { createPortal } from 'react-dom';
import { lazy, Suspense, type ComponentProps, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { coachOn, isRecallRedoDue, leaveStep, nextStep, preLink, recallPrompt, stage as coachStageOf } from '../../lib/coach';
import type { CoachDeskController } from '../../lib/coachDesk';
import { courseFor } from '../../lib/coachRoutes';
import { HOME_TITLE } from '../../lib/coachCopy';
import { requestGuidedTourStart } from '../../lib/guidedTour';
import { readView, subscribeView } from '../../lib/view';
import { CoachBar } from '../CoachBar';
import { CoachRecall } from '../CoachRecall';
import { formatTime } from '../../lib/provenance';
import { buildZeroHitSuggestions } from '../../lib/retrieval';
import { buildLocalAnswer, hasUsableAnswer, turnHasConclusion, wantsDeduction, buildQaOverview, normalizeQaMode, QA_MODE_OPTIONS, qaModeLabel } from '../../lib/qaModes';
import type { Citation, QaScopeSummary, QaTurn } from '../../lib/types';
import { useXunye } from '../../state/XunyeContext';
import { account } from '../../lib/account';
import { isReviewPhoto } from '../../lib/photoQuestion';
import { streamBoardText } from '../../lib/board';
import { PackList } from '../PackList';
import { blankHome } from '../../lib/home';

import { HighlightOverlay } from '../HighlightOverlay';
import type { StudyPrefs } from '../../lib/studyPrefs';
import { DrillInkDrawer, DrillLesson } from '../DrillLesson';
import { lessonStart, revealLesson } from '../../lib/lessonPosition';
import { activeNode,lessonTurn,nodeChanged } from '../../lib/guide';
import { CitationChip } from '../CitationChip';
import { DataFigure } from '../DataFigure';
import { DeduceConclusion } from '../DeduceConclusion';
import { FrequencyDeduce } from '../FrequencyDeduce';
import { StepDiagram } from '../StepDiagram';
import { LocalVerificationMeta, VerifiedAnswer } from '../ClaimVerification';
import { GroundedAnswer, GroundedDetails } from '../GroundedAnswer';
import { MathText } from '../MathText';
import { hitLengthLimit, stripQuoteMarkers } from '../../lib/groundedAnswer';
import { makeAnswerTextFromTurn } from '../../lib/noteProvenance';
import { useDismiss } from '../../lib/useDismiss';
import { IconChevronDown, IconStop, IconPin } from '../Icons';
import { shouldSubmitOnEnter } from '../../lib/shortcuts';
import { revisionMatchesKnown, sourceRevisionOf } from '../../lib/sourceAnchor';
import { citationForHitWithVerification } from '../../lib/citation';
import { useTabScroll } from './useTabScroll';
import { useTabSelection } from './useTabSelection';

// 更新后的正文可能不再含选中的原句。摘录只读，展开时才显示，避免把旧数字混进新例题。
function SavedHighlights({node,marks}:{node:string;marks:NonNullable<StudyPrefs['highlights']>}) {
  const [open,setOpen]=useState(false);
  const source=marks[JSON.stringify([node,'source'])]??[];
  const lesson=marks[JSON.stringify([node,'lesson'])]??[];
  if(!source.length&&!lesson.length)return null;
  return <details className="guide-folded" data-saved-highlights onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>本节划线（{source.length+lesson.length}）</summary>
    {open&&<>
      <p className="t-meta">这里保留划线时的原句。讲义更新后，原句可能与当前例题不同。</p>
      {source.map(h=><p className="t-body" key={'source-'+h.id}>原文　<mark><MathText text={h.quote}/></mark></p>)}
      {lesson.map(h=><p className="t-body" key={'lesson-'+h.id}>讲解　<mark><MathText text={h.quote}/></mark></p>)}
    </>}
  </details>;
}

function RateLimitNotice({ turn }: { turn: QaTurn }) {
  const retryAt = turn.retryAt ?? turn.createdAt + (turn.retryAfterSec ?? 60) * 1000;
  const [now, setNow] = useState(Date.now);
  const remaining = Math.max(0, Math.ceil((retryAt - now) / 1000));
  useEffect(() => {
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => setNow(Date.now()), 1000);
    return () => window.clearTimeout(timer);
  }, [remaining, now]);
  return (
    <div className="notice notice-strong" data-rate-limited={turn.rateScope ?? 'unknown'}>
      {remaining > 0 ? (
        <>
          {turn.rateScope === 'source' ? '当前网络共用的每分钟请求次数已用完。' :
            turn.rateScope === 'session' ? '本会话已达到每分钟请求上限。' : ''}
          稍等 {remaining} 秒再问。你找到的原句还在。
        </>
      ) : '现在可以再问了。上次找到的原句还在。'}
    </div>
  );
}

function scopeWarningText(summary: QaScopeSummary): string {
  const details: string[] = [];
  if (summary.unreadCount > 0) details.push(`${summary.unreadCount} 份尚未读过`);
  if (summary.partialCount > 0) details.push(`${summary.partialCount} 份只读了部分`);
  const titles = [...summary.unreadTitles, ...summary.partialTitles].filter(Boolean);
  const titleText =
    titles.length > 0
      ? `（${titles
          .slice(0, 3)
          .map((title) => `《${title}》`)
          .join('、')}${titles.length > 3 ? ` 等 ${titles.length} 份` : ''}）`
      : '';
  return `发送时勾选的 ${summary.checkedCount} 份资料中，有 ${details.join('、')}${titleText}。这次回答只用了当时勾选的资料。`;
}

function hitFileLabel(hit: Citation): string {
  return `${hit.docTitle}${hit.docType ? `.${hit.docType}` : ''}`;
}

function outsideNeighbor(hit: Citation, key: 'prevSentence' | 'nextSentence'): string | null {
  const value = hit[key];
  if (!value) return null;
  return hit.text.includes(value) ? null : value;
}

// live_ai 依据段落行：右侧“在原文中查看”与 CitationChip 点击调用同一跳转函数
function LiveSourceRow({ turn, hit }: { turn: QaTurn; hit: Citation }) {
  const { openCitation } = useXunye();
  const displayCitation = citationForHitWithVerification(hit, turn.verification);
  const validIndices = turn.hits.map((_, i) => i + 1);
  const jumpToSource = () => {
    openCitation(displayCitation, { validIndices, returnToQa: true });
  };
  return (
    <li className="source-row">
      <span className="source-row-main">
        <CitationChip
          citation={displayCitation}
          validIndices={validIndices}
          onJump={jumpToSource}
        />
        <span className="t-meta source-row-title">
          《{hit.docTitle}》· {hit.heading}
        </span>
      </span>
      <button type="button" className="btn source-open-btn" onClick={jumpToSource}>
        在原文中查看
      </button>
    </li>
  );
}

// 已命中受控计算结论时，AI 补充讲解与逐句核验收进默认折叠，首答结论与百格图保持聚焦
function LiveAnswerSupplement({ turn, marked }: { turn: QaTurn; marked: boolean }) {
  if (!turn.answer) return null;
  const body = (
    <>
      {!turn.problem && turn.strictness==='free' && (turn.guide
        ? (supported(turn).length ? <p className="t-meta">带角标的句子来自讲义</p> : null)
        : <p className="t-meta">{supported(turn).length?'只有带数字的句子来自你的资料':'这条回答没有用到你的资料'}</p>)}
      {!turn.problem && turn.strictness==='assist' && !supported(turn).length && <p className="t-meta">资料里没有直接说到</p>}
      {turn.verification?.engine === 'grounded-v2' ? (
        <GroundedAnswer board={turn.board?turn.answer:undefined} showUncited={marked} verification={turn.verification} hits={turn.hits} />
      ) : turn.verification ? (
        <VerifiedAnswer verification={turn.verification} hits={turn.hits} />
      ) : (
        <div className="qa-answer t-body">
          {(turn.answer ?? '').split(/\n+/).filter((p) => p.trim()).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
      )}
    </>
  );
  if (!turnHasConclusion(turn)) return body;
  return (
    <details className="qa-ai-supplement" data-qa-ai-supplement="true">
      <summary className="t-meta">查看 AI 补充讲解与逐句对照</summary>
      <div className="qa-ai-supplement-body">{body}</div>
    </details>
  );
}

function QaHitItem({ turn, hit }: { turn: QaTurn; hit: Citation }) {
  const { docs, openReader, openSourceAnchor, openCitation } = useXunye();
  const displayCitation = citationForHitWithVerification(hit, turn.verification);
  const prevOutside = outsideNeighbor(hit, 'prevSentence');
  const nextOutside = outsideNeighbor(hit, 'nextSentence');
  const liveDoc = docs.find((doc) => doc.id === hit.docId);
  const hitRevisionNo =
    typeof hit.revisionNo === 'number' ? hit.revisionNo : hit.snapshot?.revisionNo;
  const hitFromOldRevision = Boolean(
    hit.anchor &&
      liveDoc &&
      sourceRevisionOf(liveDoc) &&
      !revisionMatchesKnown(liveDoc, hit.anchor.revisionId, hitRevisionNo),
  );
  const hasSignals = Boolean(
    hit.tableHeader ||
      hit.signals?.definition ||
      hit.signals?.counterexample ||
      hit.signals?.negation,
  );
  return (
    <li className="hit-item">
      <div className="hit-head">
        <CitationChip
          citation={displayCitation}
          validIndices={turn.hits.map((_, i) => i + 1)}
        />
        <span className="hit-source t-meta">
          《{hit.docTitle}》· {hit.heading}
        </span>
      </div>
      <div className="hit-loc t-meta">
        <span>文件：{hitFileLabel(hit)}</span>
        {hit.locator && <span>{hit.locator}</span>}
        {hit.revisionNo && <span className="mono">v{hit.revisionNo}</span>}
        {hitFromOldRevision && (
          <span className="hit-stale-revision" data-hit-stale="true">
            这份资料更新过，这里是旧版原文
          </span>
        )}
      </div>
      {hasSignals && (
        <div className="hit-signals t-meta">
          {hit.tableHeader && <span>表头：<MathText text={hit.tableHeader} /></span>}
          {hit.signals?.definition && <span>含定义</span>}
          {hit.signals?.counterexample && <span>含反例</span>}
          {hit.signals?.negation && <span>含否定词</span>}
        </div>
      )}
      {(prevOutside || nextOutside) && (
        <div className="hit-neighbors t-meta">
          {prevOutside && <span>上文邻句：<MathText text={prevOutside} /></span>}
          {nextOutside && <span>下文邻句：<MathText text={nextOutside} /></span>}
        </div>
      )}
      <p className="t-body hit-text"><MathText text={turn.localAnswer?.format === 'excerpts' ? hit.snapshot?.quote ?? hit.text : hit.text} /></p>
      <button
        type="button"
        className="btn-link"
        onClick={() => {
          const displayAnchor = displayCitation.anchor;
          const displayRevisionNo =
            typeof displayCitation.revisionNo === 'number'
              ? displayCitation.revisionNo
              : displayCitation.snapshot?.revisionNo;
          const displayFromOldRevision = Boolean(
            displayAnchor &&
              liveDoc &&
              sourceRevisionOf(liveDoc) &&
              !revisionMatchesKnown(liveDoc, displayAnchor.revisionId, displayRevisionNo),
          );
          if (displayAnchor && displayFromOldRevision) {
            openSourceAnchor(
              displayAnchor,
              typeof displayRevisionNo === 'number'
                ? { revisionNo: displayRevisionNo }
                : undefined,
            );
          } else if (displayAnchor) {
            openCitation(displayCitation, {
              validIndices: turn.hits.map((_, i) => i + 1),
            });
          } else {
            openReader(hit.docId, hit.chunkId);
          }
        }}
      >
        在原文中查看
      </button>
    </li>
  );
}

function LocalAnswerCard({ turn }: { turn: QaTurn }) {
  const { revealThinkTurn, explainTurn, qaPending, openCitation, server } = useXunye();
  const connected = server.textAvailable ?? server.connected;
  const answer = turn.localAnswer;
  if (!answer || !turn.hits.length) return null;
  if (turn.qaMode === 'think' && !turn.revealed) {
    // 老版本曾把原句与切词直接写进 clues。重新从冻结章节产生提示。
    const clues = buildLocalAnswer('think', turn.question, turn.hits).clues;
    return (
      <div className="qa-local-answer" data-local-mode="think" data-think-revealed="false">
        <span className="t-meta qa-mode-tag" data-qa-mode="think">先让我想</span>
        <div className="qa-think-clues" data-think-clues="true">
          {clues?.map((clue, i) => <p key={i} className="t-body">{clue}</p>)}
        </div>
        <div className="qa-think-wait">
          <button type="button" className="btn btn-sm qa-think-reveal" onClick={() => revealThinkTurn(turn.id)}>
            看原句
          </button>
          <button type="button" className="btn btn-sm" disabled={!connected || Boolean(qaPending)}
            data-explain-turn={turn.id} onClick={() => explainTurn(turn.id)}>让 AI 讲</button>
          {!connected && <span className="t-meta">未配置 AI Key</span>}
        </div>
      </div>
    );
  }
  const lines = answer.mode === 'think' ? answer.revealLines ?? [] : answer.lines;
  if (!lines.length || turn.verification?.refusal) return null;
  return (
    <div className="qa-local-answer" data-local-mode={answer.mode} data-local-label={answer.label}
      data-think-revealed={answer.mode === 'think' ? 'true' : undefined}>
      <div className="qa-local-answer-head">
        <span className="qa-local-answer-title">资料里最相关的原句</span>
        <span className="t-meta qa-local-answer-note">这些原句不一定直接回答问题。</span>
      </div>
      <ol className={answer.mode === 'think' ? 'qa-local-steps qa-think-revealed' : 'qa-local-steps'} data-local-steps="true">
        {lines.slice(0, 3).map((line, i) => {
          const hit = turn.hits.find(h => h.index === line.refs[0]);
          return (
            <li key={i} className="qa-local-line">
              <span className="t-body qa-local-text" data-local-summary={i === 0 || undefined}><MathText text={line.text} /></span>
              <span className="qa-local-step-label">
                {hit && <CitationChip citation={hit} validIndices={turn.hits.map(h => h.index)}
                  onJump={c => openCitation(c, { validIndices: turn.hits.map(h => h.index), returnToQa: true })} />}
                <span data-tip={line.label}>{hit ? hit.docTitle : line.label}</span>
                {hit?.revisionNo != null && <span className="mono">v{hit.revisionNo}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function TurnEvidence({ turn }: { turn: QaTurn }) {
  const cited = new Set(supported(turn).flatMap(item=>item.refs));
  const counted = turn.mode==='live_ai' && turn.verification?.engine==='grounded-v2'
    ? turn.hits.filter(h=>cited.has(h.index)) : turn.hits;
  return (
    <details className="hit-more qa-hit-evidence" data-qa-hit-evidence="true" data-hit-more="true">
      <summary className="t-meta">{turn.guide?.fromPack && !counted.length ? '查看本节讲义' : noteEvidenceLabel(counted)}</summary>
      {turn.mode === 'live_ai' && turn.model && <p className="t-meta">回答来自 {turn.model}</p>}
      {turn.mode === 'live_ai' ? (
        <div className="qa-sources">
          <ul className="source-list">
            {turn.hits.map(hit => <LiveSourceRow key={hit.index} turn={turn} hit={hit} />)}
          </ul>
          {turn.verification?.engine === 'grounded-v2' && <GroundedDetails verification={turn.verification} />}
        </div>
      ) : (
        <>
          <ol className="hit-list">
            {turn.hits.map(hit => <QaHitItem key={hit.index} turn={turn} hit={hit} />)}
          </ol>
          {turn.verification && <LocalVerificationMeta verification={turn.verification} hits={turn.hits} />}
        </>
      )}
      <TurnScope turn={turn} />
    </details>
  );
}

function TurnScope({ turn }: { turn: QaTurn }) {
  return (
    <>
      <details className="qa-scope-details" data-qa-scope-details="true">
        <summary className="t-meta qa-scope-summary">
          提问时勾选了{' '}
          <span className="mono">
            {turn.scope?.docIds.length ?? turn.scopeSummary?.checkedCount ?? 0}
          </span>{' '}
          份
          {turn.qaMode && (
            <span
              className="tag tag-outline qa-mode-tag"
              data-qa-mode={turn.qaMode}
            >
              {qaModeLabel(turn.qaMode)}
            </span>
          )}
        </summary>
        <div className="qa-scope-body">
          <div className="qa-turn-meta t-meta">
            <span
              className="tag tag-outline"
              data-retrieval-mode={turn.retrievalMode ?? 'lexical'}
            >
              从原文查找
            </span>
            {turn.scope && (
              <span className="qa-scope-text">
                发送时范围：已勾选{' '}
                <span className="mono">{turn.scope.docIds.length}</span> 份，版本{' '}
                <span className="mono">
                  {turn.scope.revisions
                    .map((rev) => `v${rev.revisionNo}`)
                    .join(' / ') || '无'}
                </span>
                {turn.scopeSummary && (
                  <>
                    {' '}
                    ，已读{' '}
                    <span className="mono">{turn.scopeSummary.readCount}</span> 份
                  </>
                )}
              </span>
            )}
          </div>
          {turn.scopeSummary && turn.scopeSummary.incompleteCount > 0 && (
            <div className="notice scope-warning" data-scope-warning="true">
              {scopeWarningText(turn.scopeSummary)}
            </div>
          )}
        </div>
      </details>
      {turn.resolvedQuestion && turn.resolvedQuestion !== turn.question && (
        <div className="qa-rewrite t-meta" data-followup-resolved="true">
          结合上文，你问的是{turn.resolvedQuestion}
        </div>
      )}
    </>
  );
}

function AnswerActions({ turn, coach }: { turn: QaTurn; coach?: boolean }) {
  const { saveAnswerToNote, saveAnswerToExcerpt, saveAnswerToCard, showToast } = useXunye();
  const [open, setOpen] = useState(false);
  const [manualCopy, setManualCopy] = useState('');
  const group = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, group, close);
  const save = (action: (id: string) => boolean) => {
    const returnFocus = Boolean(open && group.current?.contains(document.activeElement));
    setOpen(false);
    if (returnFocus) trigger.current?.focus();
    action(turn.id);
  };
  const copy = async () => {
    const answer = makeAnswerTextFromTurn(turn, '按原数据算出');
    if (!answer) return showToast('这次没有可复制的回答');
    const text = (turn.mode === 'live_ai' ? 'AI 生成\n' : '') + answer;
    try {
      await navigator.clipboard.writeText(text);
      setManualCopy('');
      showToast('已复制回答');
    } catch {
      setManualCopy(text);
    }
  };
  return (
    <div className="qa-save-actions">
      <div ref={group} className="menu-wrap" onBlur={e => {
        if (e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}>
        {!coach && (
          <button type="button" className="btn btn-sm btn-ghost" data-note-quick onClick={() => save(saveAnswerToNote)}>
            <IconPin size={16} />{turn.guide?.role==='teach'?'记进笔记':'保存到笔记'}
          </button>
        )}
        <button type="button" ref={trigger} className={`btn btn-sm btn-ghost${coach ? ' qa-save-labeled' : ''}`} aria-label={coach ? '收藏或保存' : '更多保存方式'} data-qa-save={turn.id}
          aria-expanded={open} onClick={() => setOpen(!open)}>
          {coach ? <><IconPin size={15} /><span>收藏</span><IconChevronDown size={13} /></> : <IconChevronDown size={14} />}
        </button>
        {open && (
          <div className="popover menu save-menu" role="group" aria-label="保存到">
            <button type="button" className="menu-item" data-qa-save-note={turn.id}
              onClick={() => save(saveAnswerToNote)}>存笔记</button>
            <button type="button" className="menu-item" data-qa-save-excerpt={turn.id}
              onClick={() => save(saveAnswerToExcerpt)}>存摘录</button>
            {cardTurn(turn) && hasUsableAnswer(turn) && (
              <button type="button" className="menu-item" data-qa-save-card={turn.id}
                onClick={() => save(saveAnswerToCard)}>存闪卡</button>
            )}
          </div>
        )}
      </div>
      <button type="button" className="btn btn-sm btn-ghost" data-qa-copy={turn.id}
        aria-label="复制回答" data-tip="复制回答和出处" onClick={() => void copy()}>
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <rect x="6" y="6" width="11" height="11" rx="2"/><path d="M3 13V5a2 2 0 0 1 2-2h8"/>
        </svg>
      </button>
      {manualCopy && <label className="qa-copy-fallback t-small">浏览器无法直接复制，请复制下面的文字
        <textarea className="textarea" readOnly value={manualCopy} autoFocus onFocus={e => e.target.select()} />
        <button type="button" className="btn btn-sm" onClick={() => setManualCopy('')}>收起</button>
      </label>}
    </div>
  );
}

import { GuideBar, GuideStart, GuideWelcome } from '../GuideBar';
import { GuideCheck } from '../GuideCheck';
import { PhotoTurn } from '../PhotoTurn';

function TurnContent({ turn, onEdit, marked }: { turn: QaTurn; onEdit: () => void; marked: boolean }) {
  const { explainTurn, qaPending, server } = useXunye();
  const connected = server.textAvailable ?? server.connected;
  if(turn.problem) return <PhotoTurn turn={turn}><LiveAnswerSupplement turn={turn} marked={marked}/></PhotoTurn>;
  const askFree = turn.strictness!=='free' && turn.mode==='local_retrieval' &&
    <button type="button" className="btn btn-sm" disabled={!connected || Boolean(qaPending)}
      onClick={()=>explainTurn(turn.id,true)}>不靠资料，直接问 AI</button>;
  if (turn.weakMatch && turn.mode === 'local_retrieval') {
    return <div className="zero-hit" data-weak-match="true">
      <p>资料里没有直接写到</p>{askFree}
      {turn.strictness==='free' && <p className="t-meta">还没配置 AI Key，以下为本机搜到的讲义原句</p>}
      {turn.notice === 'send_cancelled' && <p data-send-cancelled="true">没有发送问题或资料。</p>}
      {turn.notice === 'not_connected' && <p className="t-meta" data-qa-offline="true">未配置 AI Key</p>}
      {turn.hits.length > 0 && <details className="hit-more">
        <summary>可能沾边的几句</summary>
        <ol className="hit-list">{turn.hits.map(hit => <QaHitItem key={hit.index} turn={turn} hit={hit} />)}</ol>
      </details>}
      <TurnScope turn={turn} />
      <button className="btn btn-sm" type="button" onClick={onEdit}>重新编辑问题</button>
    </div>;
  }
  if (turn.qaMode === 'think' && !turn.revealed && turn.hits.length) return <LocalAnswerCard turn={turn} />;
  const computed = turnHasConclusion(turn);
  return (
    <>
      {turn.notice === 'not_connected' && (
        <div className="t-meta" data-qa-offline="true">
          {turn.strictness==='free' ? '还没配置 AI Key，以下为本机搜到的讲义原句' : computed ? '还没配置 AI Key，下面是本机计算的结果。' : turn.hits.length ? '还没配置 AI Key，先给你找讲义里最相关的几句' : '还没配置 AI Key，本机也没找到相关原句。'}
        </div>
      )}
      {computed && <DeduceConclusion turn={turn} />}
      {turn.mode === 'live_ai' ? (
        <>
          <LiveAnswerSupplement turn={turn} marked={marked} />
          {hitLengthLimit(turn.finishReason) && (
            <p className="notice" data-stream-truncated="true">回答太长被截断了，可以缩小问题再问。</p>
          )}
          {turn.aborted && (
            <div
              className="notice qa-aborted-tail"
              data-stream-aborted="true"
              data-abort-reason={turn.abortReason ?? 'stopped'}
            >
              <div className="qa-aborted-tail-main">回答没写完，内容还没核对完</div>
              <div className="t-meta">
                {turn.abortReason === 'timeout'
                  ? '网络太慢，回答没写完。'
                  : turn.abortReason === 'interrupted'
                    ? '连接断了。'
                    : '你停止了回答。'}
                {turn.answer ? '已经写好的部分还在，可以再试一次。' : '还没收到内容，可以再试一次。'}
              </div>
            </div>
          )}
        </>
      ) : computed ? (
        <div>
          <button type="button" className="btn btn-sm" data-explain-turn={turn.id}
            disabled={!connected || Boolean(qaPending)} onClick={() => explainTurn(turn.id)}>让 AI 讲讲</button>
          {!connected && <span className="t-meta">未配置 AI Key</span>}
        </div>
      ) : turn.hits.length ? (
        <LocalAnswerCard turn={turn} />
      ) : (
        <div className="zero-hit" data-zero-hits="true">
          <div className="notice">
            资料里没有直接写到，没找到相关原句。试试换个说法。
          </div>
          {askFree}
          <ul className="zero-hit-tips t-meta">
            {buildZeroHitSuggestions(turn.scopeSummary).map((tip, i) => (
              <li key={i}>{tip}</li>
            ))}
          </ul>
          <button
            type="button"
            className="btn btn-sm zero-hit-retry"
            onClick={onEdit}
          >
            重新编辑问题
          </button>
        </div>
      )}
      {turn.showData && (computed || wantsDeduction(turn.question)) && (
        <>
          <FrequencyDeduce turn={turn} />
          {turn.freqDeduce?.status !== 'ready' && <DataFigure />}
        </>
      )}
      {turn.stepDiagram && <StepDiagram frozen={turn.stepDiagram} />}
      {turn.mode === 'local_retrieval' && (
        <>
          {turn.notice === 'error' && (
            <div className="notice notice-error" data-qa-error-notice="true">
              还没配置 AI Key。原句已保留，配好后可以点“重试一次”。
            </div>
          )}
          {turn.notice === 'send_cancelled' && (
            <div className="notice notice-strong" data-send-cancelled="true">
              没有发送问题或资料。以上内容来自本机。
            </div>
          )}
          {turn.notice === 'rate_limited' && <RateLimitNotice turn={turn} />}
          {(turn.notice === 'budget_exceeded' || turn.notice === 'session_budget_exceeded' || turn.notice === 'invite_budget_exceeded') && (
            <div className="notice notice-strong" data-quota-exhausted="true">
              {turn.notice === 'invite_budget_exceeded'
                ? '模型服务暂时不可用，课程和做题不受影响。'
                : `${turn.notice === 'session_budget_exceeded' ? '本会话' : '全站'}今日生成额度已用完。以上是本机找到的原句。`}
            </div>
          )}
          {turn.notice === 'timeout' && (
            <div className="notice notice-strong" data-stream-timeout="true">
              网络太慢，回答没写完。原句还在，可以重试。
            </div>
          )}
        </>
      )}
    </>
  );
}

type QaFocusMode = 'input' | 'selection';

// 仅在内存中记住切离问答时的焦点模式，页签切回时按原模式恢复光标或原文选区
const qaFocusMemory = new Map<string, QaFocusMode>();
function qaFocusKey(notebookId: string, tabId: string): string {
  return `${notebookId}::${tabId}`;
}

import { QaImageStrip, TurnPhotos, QaImageButton } from '../QaImageStrip';
import { splitImageFiles } from '../../lib/qaImages';

// 未打开课程时不需要排课面板。此分块也在公开离线资源清单内。
const PlanContent=lazy(()=>import('../CoachPlan')
  .then(m=>({default:m.CoachPlan}))
  .catch(()=>({default:()=><p role="alert" className="t-body">课程已经保留。排课面板暂时未能打开，请联网后刷新。</p>})));

function CoachPlan(props:ComponentProps<typeof import('../CoachPlan').CoachPlan>){
  return <Suspense fallback={<p className="t-meta" role="status">正在打开复习路线…</p>}>
    <PlanContent {...props}/>
  </Suspense>;
}

// 只有进入概念课才需要词条和快判视图。分块取不到时仍能读课包正文。
const ConceptLessonSlot=lazy(()=>import('../ConceptLessonView')
  .then(m=>({default:m.ConceptLessonSlot}))
  .catch(()=>({default:({children}:{children:ReactNode})=><>{children}</>})));

export function QaTab({ tabId, compact, coachDesk }: { tabId: string; compact?: boolean; coachDesk?: CoachDeskController }) {
  const {
    ws,
    docs,
    chunks,
    mutateWs,
    askQuestion, imageDraft, askPhoto,
    thinking, toggleThinking,
    directQa,
    retryTurn,
    stopAsk,
    qaPending,
    createDemoNotebook,
    notebooks,
    importing,
    server,
    activeNotebookId,
    activeNotebook,
    setTabState,
    setQaMode,
    pickFiles,
    clearQaHistory,
    setDrawer,
    viewport,
    leftView,
    backToList,
    openReader,
    teach,
    followSection,
  } = useXunye();
  const { ref: scrollRef, onScroll } = useTabScroll(tabId);
  const askScrollRef = useRef<HTMLDivElement>(null);
  const { onMouseUp } = useTabSelection(tabId);
  const [marked, setMarked] = useState(new Set<string>());
  const modeMenu = useRef<HTMLDetailsElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      const menu = modeMenu.current;
      if (!menu?.open) return;
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        menu.querySelector('summary')?.focus();
      } else if (e.target instanceof Node && menu.contains(e.target)) return;
      menu.open = false;
    };
    const events = new AbortController();
    for (const type of ['pointerdown','focusin','keydown']) document.addEventListener(type, close, { capture:true, signal:events.signal });
    return () => events.abort();
  }, []);
  // 放大或横屏时正文和输入区一起滚动，避免键盘与固定输入区占满页面。
  const currentSection=ws.guide && !ws.guide.paused ? activeNode(ws) : undefined;
  const practicing=!!currentSection && !!lessonTurn(ws,currentSection)?.drill;
  const stacked = viewport.width <= 600 && (viewport.height <= 540 || practicing);
  const prevCountRef = useRef(ws.qaTurns.length);
  const prevPendingRef = useRef<string | null>(null);
  const notebookIdAtMount = useRef(activeNotebookId);
  const focusKeyRef = useRef(qaFocusKey(activeNotebookId, tabId));
  const savedTabStateRef = useRef(ws.tabStates[tabId]);
  const caretRef = useRef<{ start: number; end: number } | null>(null);
  const lastSavedCaretRef = useRef<{ start?: number; end?: number }>({
    start: savedTabStateRef.current?.caretStart,
    end: savedTabStateRef.current?.caretEnd,
  });
  const caretTimerRef = useRef<number | null>(null);
  const lastModeRef = useRef<QaFocusMode>('selection');
  const composingRef = useRef(false);
  const [clearHistoryOpen, setClearHistoryOpen] = useState(false);
  const [setup,setSetup]=useState(false);
  const [replan,setReplan]=useState(false);
  const [askOpen,setAskOpen]=useState(false);
  const [recallPhase,setRecallPhase]=useState<0|1|2>(0);
  const [screenState,setScreenState]=useState<{turnId:string;label:string}|null>(null);
  const view = useSyncExternalStore(subscribeView, readView);
  useEffect(()=>{
    setSetup(false);
    setReplan(false);
    setAskOpen(false);
    setRecallPhase(0);
    setScreenState(null);
    const show=()=>setSetup(true);
    window.addEventListener('xunye:start-guide',show);
    return ()=>window.removeEventListener('xunye:start-guide',show);
  },[activeNotebookId]);
  useEffect(()=>{
    setAskOpen(false);
    setRecallPhase(0);
    if (askScrollRef.current) askScrollRef.current.scrollTop = 0;
  },[ws.guide?.at,ws.guide?.paused]);

  const [preferences,setPreferences] = useState(readSettings);
  useEffect(()=>{
    const refresh = () => setPreferences(readSettings());
    window.addEventListener(SETTINGS_EVENT,refresh);
    window.addEventListener('storage',refresh);
    return ()=>{window.removeEventListener(SETTINGS_EVENT,refresh);window.removeEventListener('storage',refresh)};
  },[]);
  const context = useMemo(()=>questionScope(ws,docs,activeNotebookId),[ws,docs,activeNotebookId]);
  const checkedDocs = context.scopeDocIds.length;
  const hasImages = imageDraft.images.length > 0;
  const canAsk = !context.blocked && !imageDraft.busy && (hasImages || !!context.problem || checkedDocs>0 || preferences.strictness==='free');
  const available = server.textAvailable ?? server.connected;
  const currentMode = normalizeQaMode(ws.qaMode);
  const modes = QA_MODE_OPTIONS;

  const overview = useMemo(
    () => buildQaOverview(context.docs, chunks, context.searchDocIds, ws.readRanges ?? []),
    [context, chunks, ws.readRanges],
  );

  useEffect(() => {
    setClearHistoryOpen(false);
  }, [activeNotebookId]);

  useEffect(() => {
    if (!clearHistoryOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setClearHistoryOpen(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [clearHistoryOpen]);

  useLayoutEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(132, Math.max(44, ta.scrollHeight))}px`;
  }, [ws.qaDraft, viewport.width, compact]);

  const saveCaret = (start: number, end: number) => {
    caretRef.current = { start, end };
    if (caretTimerRef.current) window.clearTimeout(caretTimerRef.current);
    caretTimerRef.current = window.setTimeout(() => {
      caretTimerRef.current = null;
      const caret = caretRef.current;
      if (!caret) return;
      const saved = lastSavedCaretRef.current;
      if (saved.start === caret.start && saved.end === caret.end) return;
      lastSavedCaretRef.current = caret;
      setTabState(
        tabId,
        { caretStart: caret.start, caretEnd: caret.end },
        notebookIdAtMount.current,
      );
    }, 160);
  };

  // 切回问答：恢复输入光标与焦点（若离开时停在输入框），否则交由选区钩子恢复原文范围选区
  useLayoutEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    const initial = savedTabStateRef.current;
    if (typeof initial?.caretStart === 'number' && typeof initial?.caretEnd === 'number') {
      const max = ta.value.length;
      const start = Math.min(Math.max(0, initial.caretStart), max);
      const end = Math.min(Math.max(start, initial.caretEnd), max);
      try {
        ta.setSelectionRange(start, end);
      } catch {
        // 忽略无法恢复的选区异常
      }
      caretRef.current = { start, end };
    }
    if (qaFocusMemory.get(focusKeyRef.current) === 'input') {
      lastModeRef.current = 'input';
      ta.focus({ preventScroll: true });
    }
  }, []);

  // 记录输入框光标与焦点模式；离开标签时落盘光标位置，不写入跨本数据
  useEffect(() => {
    const key = focusKeyRef.current;
    const onSelectionChange = () => {
      const ta = taRef.current;
      const root = taRef.current?.closest<HTMLElement>('.qa-layout');
      const sel = window.getSelection();
      if (
        sel &&
        !sel.isCollapsed &&
        sel.rangeCount > 0 &&
        root &&
        sel.anchorNode &&
        root.contains(sel.anchorNode)
      ) {
        const anchorEl =
          sel.anchorNode.nodeType === Node.ELEMENT_NODE
            ? (sel.anchorNode as Element)
            : sel.anchorNode.parentElement;
        if (!(anchorEl && anchorEl.closest('textarea, input, select'))) {
          lastModeRef.current = 'selection';
          qaFocusMemory.set(key, 'selection');
          return;
        }
      }
      if (ta && document.activeElement === ta) {
        const start = ta.selectionStart ?? 0;
        const end = ta.selectionEnd ?? 0;
        lastModeRef.current = 'input';
        qaFocusMemory.set(key, 'input');
        saveCaret(start, end);
      }
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', onSelectionChange);
      if (caretTimerRef.current) {
        window.clearTimeout(caretTimerRef.current);
        caretTimerRef.current = null;
      }
      const caret = caretRef.current;
      if (caret) {
        const saved = lastSavedCaretRef.current;
        if (saved.start !== caret.start || saved.end !== caret.end) {
          lastSavedCaretRef.current = caret;
          setTabState(
            tabId,
            { caretStart: caret.start, caretEnd: caret.end },
            notebookIdAtMount.current,
          );
        }
      }
      qaFocusMemory.set(key, lastModeRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId]);

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (!el) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ top: el.scrollHeight, behavior: reduced ? 'auto' : 'smooth' });
  };

  const scrollToTurnStart = () => {
    const el = scrollRef.current;
    if (!el) return;
    const turns = el.querySelectorAll('.qa-turn:not(.qa-turn-pending)');
    const last = turns[turns.length - 1] as HTMLElement | undefined;
    if (!last) {
      scrollToBottom();
      return;
    }
    if(last.dataset.teaching)return revealLesson(last.querySelector<HTMLElement>('[data-drill]')??last);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const elRect = el.getBoundingClientRect();
    const lastRect = last.getBoundingClientRect();
    const target = el.scrollTop + (lastRect.top - elRect.top) - 12;
    // 题图解答落下时图片也在恢复尺寸，直接定位，避免操作按钮继续滑走。
    const instant = reduced || !!last.querySelector('[data-problem]');
    el.scrollTo({ top: Math.max(0, target), behavior: instant ? 'instant' : 'smooth' });
  };

  const showSources = () => {
    if (leftView.mode !== 'list') backToList();
    if (coachDesk?.active) {
      coachDesk.selectSources();
    } else if (viewport.width < 870) {
      setDrawer('left');
    } else {
      mutateWs(prev => ({ ...prev, panels: { ...prev.panels, focus: false, left: true } }));
    }
    requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('.left-panel .checkbox-hit, .left-panel [data-import], .left-panel .doc-title')?.focus();
    });
  };

  const submit = (keyboard=false) => {
    const q = ws.qaDraft.trim();
    if (qaPending || imageDraft.busy) return;
    if (hasImages) {
      if (canAsk) void askPhoto(ws.qaDraft).finally(()=>{
        if (!keyboard) return;
        requestAnimationFrame(()=>{
          const input=taRef.current,active=document.activeElement;
          if (input?.isConnected && !document.querySelector('dialog[open]') &&
            (!active||active===document.body||active.closest('.qa-inputinner')))
            input.focus({preventScroll:true});
        });
      });
      return;
    }
    if (!q) return;
    if (!canAsk) {
      void askQuestion(q, currentMode);
      return;
    }
    mutateWs((prev) => ({ ...prev, qaDraft: '' }));
    void askQuestion(ws.qaDraft, currentMode);
  };

  const [showExamples, setShowExamples] = useState(() => !activeNotebook.isDefault && Boolean(ws.preset));
  const hasPersonalDocs = docs.some(doc => doc.source !== 'demo');
  const exampleOnly = !hasPersonalDocs && (!showExamples || !docs.length);
  const readyToAsk = checkedDocs > 0 && overview.suggestions.length > 0;

  function showSample() {
    if (docs.length === 0) {
      void createDemoNotebook(`示例学习本 ${notebooks.length + 1}`);
      return;
    }
    setShowExamples(true);
    requestAnimationFrame(() => {
      taRef.current?.closest<HTMLElement>('.qa-layout')?.querySelector<HTMLElement>('[data-qa-suggestion], [data-select-sources]')?.focus();
    });
  }

  function askSuggestion(text: string) {
    if (qaPending || !checkedDocs) return;
    // 复用手动提问的发送确认，保留输入框未写完的问题。
    const details = taRef.current?.closest<HTMLElement>('.qa-layout')?.querySelector<HTMLDetailsElement>('.qa-overview-details');
    if (details) details.open = false;
    void askQuestion(text, currentMode);
  }

  const remaining = Math.min(server.sessionBudgetRemaining ?? Infinity, server.budgetRemaining ?? Infinity);
  const serviceNote = !available ? '不填 AI Key 也能正常做题练手；在这里提问会先帮你搜讲义原文。'
    : remaining < 5 ? `今天还能问 AI ${Math.max(0, remaining)} 次` : null;

  const hasTurns = ws.qaTurns.length > 0;
  const showEmpty = !hasTurns && !qaPending;
  const hasDraft = hasImages || ws.qaDraft.trim().length > 0;
  const [hasCourses,setHasCourses]=useState(false);
  const cleanHome=showEmpty && !setup && blankHome(ws,docs);
  const coachActive = !setup && coachOn(view, ws.guide, hasTurns);
  const coachStage = ws.guide ? (replan ? 'route' : coachActive ? coachStageOf(ws.guide) : null) : null;
  const showCoachPlan = !setup && Boolean(ws.guide) && (coachStage === 'route' || coachStage === 'done');
  const coachStep = !setup && coachActive && coachStage === 'step';
  const coachAttr = showCoachPlan ? (coachStage ?? undefined) : coachStep ? 'step' : (view === 'coach' && cleanHome ? 'pick' : undefined);
  const courseMeta = courseFor(ws.study?.pack);
  const singleChallenge=ws.guide?.plan?.goal==='drill' && ws.guide.plan.ids.length===1;
  const stepBridge = coachStep && ws.guide && currentSection && !singleChallenge ? preLink(ws.guide, currentSection.id, courseMeta) : undefined;
  const teachTurn = useMemo(
    () => (coachStep && currentSection ? lessonTurn(ws, currentSection) : undefined),
    [coachStep, ws, currentSection],
  );
  const portalAsk = Boolean(coachStep && coachDesk?.askHost);
  const pendingInPortal = portalAsk && Boolean(teachTurn);
  const displayedTurns = useMemo(() => {
    if (!coachStep || !ws.guide || !currentSection) return ws.qaTurns;
    if (!teachTurn) return [];
    const startIdx = ws.qaTurns.indexOf(teachTurn);
    if (startIdx < 0) return [teachTurn];
    return ws.qaTurns.slice(startIdx).filter(
      (t) => t === teachTurn || (t.guide?.guideId === ws.guide?.id && t.guide?.nodeId === currentSection.id),
    );
  }, [coachStep, ws, currentSection, teachTurn]);
  const centerTurns = useMemo(
    () => (portalAsk ? displayedTurns.filter((t) => t === teachTurn) : displayedTurns),
    [portalAsk, displayedTurns, teachTurn],
  );
  const asideTurns = useMemo(
    () => (portalAsk ? displayedTurns.filter((t) => t !== teachTurn) : []),
    [portalAsk, displayedTurns, teachTurn],
  );
  const askStepNo = useMemo(() => {
    if (!ws.guide?.plan?.ids.length || !currentSection) return 1;
    const idx = ws.guide.plan.ids.indexOf(currentSection.id);
    return idx >= 0 ? idx + 1 : 1;
  }, [ws.guide?.plan?.ids, currentSection]);
  const screenLabel = teachTurn && screenState?.turnId === teachTurn.id ? screenState.label : '';
  const activeScreenLabel = recallPhase === 1 || recallPhase === 2 ? '合上，说一句' : screenLabel;
  const currentTeachId = teachTurn?.id;
  const handleScreenChange = useCallback(
    (label: string) => {
      if (!currentTeachId) return;
      setScreenState((prev) => (prev?.turnId === currentTeachId && prev.label === label ? prev : { turnId: currentTeachId, label }));
    },
    [currentTeachId],
  );
  const askContextLine = currentSection
    ? (activeScreenLabel && activeScreenLabel !== currentSection.title
        ? `在问：第 ${askStepNo} 步 · ${currentSection.title} · ${activeScreenLabel}`
        : `在问：第 ${askStepNo} 步 · ${currentSection.title}`)
    : '';

  useEffect(() => {
    if (portalAsk && askOpen) setAskOpen(false);
  }, [portalAsk, askOpen]);

  useEffect(() => {
    setAskOpen(false);
  }, [teachTurn?.id, teachTurn?.drill?.open]);

  useEffect(() => {
    if (!askOpen || portalAsk) return;
    const frame = requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [askOpen, portalAsk]);

  useEffect(() => {
    if (!coachStep) return;
    const onAddContext = () => {
      if (!portalAsk) {
        setAskOpen(true);
        requestAnimationFrame(() => taRef.current?.focus());
      } else {
        requestAnimationFrame(() => taRef.current?.focus());
      }
    };
    window.addEventListener('xunye:add-context', onAddContext);
    return () => window.removeEventListener('xunye:add-context', onAddContext);
  }, [coachStep, portalAsk]);

  useLayoutEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    const minH = portalAsk ? 22 : 44;
    const maxH = portalAsk ? 42 : 132;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(maxH, Math.max(minH, ta.scrollHeight))}px`;
  }, [portalAsk, askOpen, ws.qaDraft]);

  const scrollAskToBottom = useCallback((instant = false) => {
    const el = askScrollRef.current;
    if (!el) return;
    const reduced = instant || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ top: el.scrollHeight, behavior: reduced ? 'instant' : 'smooth' });
  }, []);

  useEffect(() => {
    if (ws.qaTurns.length > prevCountRef.current) {
      const latest = ws.qaTurns[ws.qaTurns.length - 1];
      if (portalAsk && latest && latest !== teachTurn) {
        scrollAskToBottom(false);
      } else {
        scrollToTurnStart();
      }
    }
    prevCountRef.current = ws.qaTurns.length;
  }, [ws.qaTurns.length, portalAsk, teachTurn, scrollAskToBottom]);

  useEffect(() => {
    const key = qaPending?.question ?? null;
    if (key && key !== prevPendingRef.current) {
      if (pendingInPortal) scrollAskToBottom(false);
      else scrollToBottom();
    }
    prevPendingRef.current = key;
  }, [qaPending?.question, pendingInPortal, scrollAskToBottom]);

  useEffect(() => {
    if (!pendingInPortal || !qaPending?.streamText) return;
    scrollAskToBottom(true);
  }, [pendingInPortal, qaPending?.streamText, scrollAskToBottom]);
  const openStepSource = () => {
    if(ws.study?.pack?.ptpack&&coachDesk?.active){
      setAskOpen(false);
      coachDesk.openLeftTab('source');
      return;
    }
    const span = currentSection?.spans[0];
    if (!span) return;
    const chunk = chunks.find((c) => c.docId === span.docId && c.end > span.start);
    openReader(span.docId, chunk?.id);
  };
  const finishRecall = (mark: 'seen' | 'shaky') => {
    const guide = ws.guide;
    if (!guide?.plan || !currentSection) return;
    const now = Date.now();
    const updated = {
      ...guide,
      nodes: guide.nodes.map((n) => {
        if (n.id !== currentSection.id) return n;
        const nextMark: 'shaky' | 'passed' | 'seen' = mark === 'shaky' ? 'shaky' : n.mark === 'passed' ? 'passed' : 'seen';
        return { ...n, mark: nextMark, doneAt: now };
      }),
    };
    const targetId = nextStep(updated, now);
    setRecallPhase(0);
    if (targetId) {
      const moved = { ...updated, at: targetId, paused: false };
      mutateWs((prev) => ({ ...prev, guide: moved }));
      const target = moved.nodes.find((n) => n.id === targetId);
      if (target && !lessonTurn({ ...ws, guide: moved }, target)) void teach(moved);
      else if (target) {
        followSection(target);
        requestAnimationFrame(() => {
          const current = document.querySelector<HTMLElement>('[data-guide-current]');
          if (current) revealLesson(lessonStart(current));
        });
      }
    } else {
      mutateWs((prev) => ({ ...prev, guide: { ...updated, paused: true } }));
    }
  };
  const showInputBar = !cleanHome && !showCoachPlan && (!coachStep || askOpen);

  const askFirst=<button key="ask" className="btn-link" type="button" onClick={()=>taRef.current?.focus()}>自己问</button>;
  const guideFirst=<button key="guide" className="btn" type="button" data-guide-open onClick={()=>setSetup(true)}>带我学</button>;
  const guideChoices=<div className="lesson-actions guide-welcome">
    {preferences.guideFirst ? [guideFirst,askFirst] : [askFirst,guideFirst]}
  </div>;

  const renderSuggestions = () => (
    <div className="qa-suggestions" data-qa-suggestions="true">
      {overview.suggestions.length > 0 ? (
        <div className="qa-suggestion-list">
          {overview.suggestions.map((text, i) => (
            <div
              className={`qa-suggestion-unit${overview.suggestionNotes?.[i] ? ' has-note' : ''}`}
              key={`${i}-${text}`}
            >
              <button
                type="button"
                className="qa-suggestion"
                data-qa-suggestion={i + 1}
                disabled={Boolean(qaPending)}
                onClick={() => askSuggestion(text)}
              >
                <span className="qa-suggestion-text">{text}</span>
              </button>
              {overview.suggestionNotes?.[i] && (
                <span className="t-meta qa-suggestion-note">
                  {overview.suggestionNotes[i]}
                </span>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="t-meta qa-suggestions-empty">
          先选一份资料，就能看到建议问题。
        </div>
      )}
    </div>
  );

  const renderOverview = (withSuggestions: boolean) => (
    <section className="qa-overview" data-qa-overview="true" aria-label="资料概览与历史">
      <details className="qa-overview-details" data-qa-overview-details="true">
        <summary className="qa-overview-line t-meta">
          收起提问记录
        </summary>
        <div className="qa-overview-body">
          <div className="qa-overview-head">
            <h2 className="qa-overview-title">资料概览</h2>
            <span
              className="t-meta qa-history-count"
              data-qa-history-count={ws.qaTurns.length}
            >
              已保存 <span className="mono">{ws.qaTurns.length}</span> 条问答
            </span>
            {hasTurns && (
              <button
                type="button"
                className="btn btn-sm qa-clear-history"
                data-qa-clear-history="true"
                disabled={Boolean(qaPending)}
                onClick={() => setClearHistoryOpen(true)}
              >
                清空问答历史
              </button>
            )}
          </div>
          <p className="t-body qa-overview-summary" data-qa-overview-summary="true">
            {overview.summaryText}
            {Boolean(overview.incompleteCount) && <span> 尚有 {overview.incompleteCount} 份未读完</span>}
          </p>
          {withSuggestions && renderSuggestions()}
        </div>
      </details>
    </section>
  );

  const renderTurnCard = (turn: QaTurn) => (
    <article className="qa-turn" key={turn.id} data-qa-turn-id={turn.id} data-teaching={turn.guide?.role==='teach'||undefined}
      data-local-first={turnHasConclusion(turn) || (turn.qaMode === 'think' && !turn.revealed) || undefined}>
      <div className="qa-q">
        <h2 className="qa-q-text">{turn.question}</h2>
        {!!turn.context?.length&&<button type="button" className="t-meta" data-use-context
          onClick={()=>mutateWs(prev=>({...prev,qaContext:turn.context}))}>
          {turn.context.map(i=>i.kind==='quote'?'引用 1 段':i.label).join(' · ')}</button>}
        {turn.problem && <TurnPhotos book={activeNotebookId} turn={turn.id} count={turn.problem.images}/>}
        <span className="t-meta qa-time mono">{formatTime(turn.createdAt)}</span>
      </div>
      <div className="qa-a">
        {(() => {
          const isCurrentTeach = coachStep && turn.guide?.role === 'teach' && currentSection && lessonTurn(ws, currentSection) === turn;
          const recall = isCurrentTeach && !turn.drill ? recallPrompt(currentSection, turn.check?.question) : undefined;
          const recallRedoDue = Boolean(isCurrentTeach && !turn.drill && ws.guide?.plan?.ids.length && isRecallRedoDue(currentSection));
          if (isCurrentTeach && recall && (recallPhase === 1 || recallPhase === 2)) {
            const hasNext = Boolean(ws.guide?.plan && nextStep(leaveStep(ws.guide), Date.now()));
            return (
              <CoachRecall
                prompt={recall}
                phase={recallPhase}
                hasNext={hasNext}
                disabled={Boolean(qaPending)}
                onReveal={() => setRecallPhase(2)}
                onSkip={() => finishRecall(recallRedoDue ? 'shaky' : 'seen')}
                onDone={finishRecall}
              />
            );
          }
          const fallback=turn.guide?.role==='teach'&&turn.check&&turn.revealed===false?
            <details className="guide-folded"><summary>展开讲解</summary>
              <TurnContent marked={marked.has(turn.id)} turn={turn} onEdit={()=>taRef.current?.focus()}/>
            </details>:<TurnContent marked={marked.has(turn.id)} turn={turn} onEdit={()=>taRef.current?.focus()}/>;
          const section=turn.guide?.role==='teach'?ws.guide?.nodes.find(n=>n.id===turn.guide?.nodeId):undefined;
          const edition=ws.study?.pack?.id;
          const concept=false;
          function askTerm(term:string){
            const prompt='《'+section?.title+'》里“'+term+'”是什么意思？举个例子。';
            mutateWs(prev=>({...prev,qaDraft:prev.qaDraft.trim()?
              (prev.qaDraft.includes(prompt)?prev.qaDraft:prev.qaDraft+'\n'+prompt):prompt}));
            if(!portalAsk)setAskOpen(true);
            requestAnimationFrame(()=>taRef.current?.focus({preventScroll:portalAsk}));
          }
          return (
            <>
              {recallRedoDue && <p className="coach-redo-banner" data-coach-recall-redo="true">昨天还不稳，再过一遍</p>}
              {turn.drill ? <DrillLesson turn={turn} coach={coachStep} onScreenChange={isCurrentTeach ? handleScreenChange : undefined}/> :
                section ? concept?<Suspense fallback={fallback}><ConceptLessonSlot ink={section.id===ws.guide?.at?DrillInkDrawer:undefined} node={section} packId={edition} onAskTerm={askTerm}
                  courseAccess={server.courseAccess} notice={null} drillOnly={ws.guide?.plan?.goal==='drill'}
                  onMiss={()=>mutateWs(prev=>{
                    const g=prev.guide;
                    if(!g||g.at!==section.id||g.id!==turn.guide?.guideId)return prev;
                    return {...prev,guide:{...g,nodes:g.nodes.map(n=>n.id===section.id?{...n,mark:'shaky' as const}:n)}};
                  })}
                  onPass={()=>mutateWs(prev=>{
                    const g=prev.guide;
                    if(!g||g.at!==section.id||g.id!==turn.guide?.guideId)return prev;
                    const doneAt=Date.now();
                    return {...prev,guide:{...g,nodes:g.nodes.map(n=>n.id!==section.id?n:{...n,doneAt,mark:'passed' as const})}};
                  })}>{fallback}</ConceptLessonSlot></Suspense>:
                  <HighlightOverlay packId={edition??activeNotebookId} nodeId={section.id} surface="lesson">
                    {fallback}
                  </HighlightOverlay>:fallback}
              {!setup && turn.guide?.role==='teach' && <GuideCheck turn={turn} coach={coachStep} embeddedCheck={concept} onRecall={recall ? () => setRecallPhase(1) : undefined}/>}
              {section && turn.guide?.fromPack && !turn.guide.custom && (ws.study?.pack?.rev??0)>=8 && ws.studyPrefs?.highlights &&
                ws.sourceArchive?.some(a=>a.reason==='课包更新'&&section.spans.some(s=>s.docId===a.sourceId)) &&
                <SavedHighlights key={section.id} node={section.id} marks={ws.studyPrefs.highlights}/>}
            </>
          );
        })()}
        {!turn.weakMatch && !(turn.qaMode === 'think' && !turn.revealed) && (
          <div className="answer-footer">
            <AnswerActions turn={turn} coach={coachStep} />
            {turn.hits.length > 0 ? <TurnEvidence turn={turn} /> : <TurnScope turn={turn} />}
            {!turn.drill && turn.verification?.engine === 'grounded-v2' && (() => {
              const count = turn.verification.items.filter(item => item.statusLabel === '未标出处').length;
              return count > 0 && <button className="btn-link uncited-toggle" type="button"
                data-qa-uncited={count} aria-pressed={marked.has(turn.id)} onClick={() => setMarked(old => {
                  const next = new Set(old);
                  if (next.has(turn.id)) next.delete(turn.id); else next.add(turn.id);
                  return next;
                })}>{count} 句未标出处</button>;
            })()}
            {turn.mode === 'live_ai' && <span className="ai-flag t-meta" data-ai-generated="true"
              data-tip="点数字查看所引用的原句">{turn.guide?.fromPack?'课程包讲解':'AI 生成'}</span>}
          </div>
        )}

        {!turn.problem && turn.guide?.role!=='teach' && ((turn.mode === 'live_ai' && turn.aborted) ||
          (turn.mode === 'local_retrieval' &&
            (turn.notice === 'error' ||
              turn.notice === 'timeout' ||
              turn.notice === 'rate_limited' ||
              turn.notice === 'session_budget_exceeded' ||
              turn.notice === 'invite_budget_exceeded' ||
              turn.notice === 'budget_exceeded'))) &&
          !turn.retryOf && (
            <div className="qa-turn-actions" data-qa-retry-actions={turn.id}>
              {turn.retryUsed ? (
                <span className="t-meta" data-qa-retry-used="true">
                  本条回答已使用过一次重试
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-sm qa-retry-btn"
                    data-qa-retry={turn.id}
                    disabled={Boolean(qaPending)}
                    onClick={() => void retryTurn(turn.id)}
                  >
                    重试一次
                  </button>
                  <span className="t-meta qa-switch-label">换问法重问：</span>
                  {modes.filter(
                    (option) => option.id !== (turn.qaMode ?? currentMode),
                  ).map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      className="btn btn-sm qa-switch-mode"
                      data-qa-switch-mode={option.id}
                      disabled={Boolean(qaPending)}
                      onClick={() => void retryTurn(turn.id, option.id)}
                    >
                      {option.label}
                    </button>
                  ))}
                </>
              )}
            </div>
          )}

      </div>
    </article>
  );

  const renderPendingCard = () => qaPending && (
    <article className="qa-turn qa-turn-pending" aria-live="polite">
      <div className="qa-q">
        <h2 className="qa-q-text">{qaPending.question}</h2>
      </div>
      <div className="qa-a">
        {qaPending.phase === 'generate' && qaPending.streamText ? (
          <div className="qa-stream-live" data-qa-stream-live="true" aria-live="polite">
            <div className="ai-flag">
              <span className="tag tag-accent">AI 生成中</span>
              <span className="tag tag-sunken" data-stream-pending-verify="true">
                核对中
              </span>
              <span className="t-meta">
                AI 已写好{' '}
                <span className="mono">{qaPending.streamText.length}</span> 字。点“停止”可以保留这些内容。
              </span>
            </div>
            <div className="qa-answer t-body" data-qa-stream-text="true">
              {streamBoardText(stripQuoteMarkers(qaPending.streamText))
                .split(/\n+/)
                .filter((p) => p.trim())
                .map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
            </div>
          </div>
        ) : (
          <div className="stage-line t-meta">
            {qaPending.phase === 'retrieve'
              ? '正在勾选的资料里找原句…'
              : qaPending.phase === 'consent'
                ? '等你确认后再发给 AI。'
                : qaPending.showStage
                  ? '已找到原句，AI 正在整理回答…'
                  : '正在准备回答…'}
          </div>
        )}
      </div>
    </article>
  );

  const renderInputBar = (inPortal = false) => {
    const modeDropdown = (
      <details className="qa-modes" ref={modeMenu}>
        <summary data-mode-trigger data-mode={currentMode} aria-label={'换问法，当前' + qaModeLabel(currentMode)}>{qaModeLabel(currentMode)}</summary>
        <div className="qa-mode-row popover" role="group" aria-label="换问法">
        {modes.map((option) => (
          <button
            key={option.id}
            type="button"
            className={`btn btn-sm qa-mode-btn${currentMode === option.id ? ' is-active' : ''}`}
            data-qa-mode-option={option.id}
            aria-pressed={currentMode === option.id}
            aria-description={option.hint}
            onClick={() => {
              setQaMode(option.id);
              if (modeMenu.current) modeMenu.current.open = false;
              taRef.current?.focus();
            }}
          >
            {option.label}<span className="t-meta">{!available && option.id==='explain' ? '离线时仅按原句分步梳理' : option.hint}</span>
          </button>
        ))}
        </div>
      </details>
    );
    const textareaNode = (
      <textarea
        onPaste={event=>{
          const data=event.clipboardData;
          if (data.getData('text/plain')) return;
          const {images}=splitImageFiles(Array.from(data.files));
          if (images.length) {
            event.preventDefault();
            if (!qaPending) void imageDraft.add(images);
          }
        }}
        ref={taRef}
        className="textarea qa-textarea"
        rows={1}
        value={ws.qaDraft}
        placeholder={hasImages?'可补充问题':ws.qaContext?.length?'针对选中的内容提问':inPortal?'针对这一步随时问…':'问问你的资料'}
        aria-label="提问输入框" data-tip={hasImages||ws.qaContext?.length?undefined:'Enter 提问，Shift+Enter 换行'} aria-description="Enter 发送，Shift+Enter 换行"
        enterKeyHint="send"
        onChange={(e) => mutateWs((prev) => ({ ...prev, qaDraft: e.target.value }))}
        onFocus={(e) => {
          lastModeRef.current = 'input';
          qaFocusMemory.set(focusKeyRef.current, 'input');
          const ta = e.currentTarget;
          saveCaret(ta.selectionStart ?? 0, ta.selectionEnd ?? 0);
        }}
        onBlur={(e) => {
          const ta = e.currentTarget;
          composingRef.current = false;
          saveCaret(ta.selectionStart ?? 0, ta.selectionEnd ?? 0);
          const related = e.relatedTarget as HTMLElement | null;
          if (related && related.closest('.tabbar-row, .restore-btn')) {
            lastModeRef.current = 'input';
            qaFocusMemory.set(focusKeyRef.current, 'input');
          } else {
            lastModeRef.current = 'selection';
            qaFocusMemory.set(focusKeyRef.current, 'selection');
          }
        }}
        onSelect={(e) => {
          const ta = e.currentTarget;
          saveCaret(ta.selectionStart ?? 0, ta.selectionEnd ?? 0);
        }}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={() => {
          composingRef.current = false;
        }}
        onKeyDown={(e) => {
          if(e.key==='Backspace'&&ws.qaContext?.length&&canBackspace(e.currentTarget.value,
            composingRef.current||e.nativeEvent.isComposing,e.nativeEvent.keyCode)){
            e.preventDefault();mutateWs(prev=>({...prev,qaContext:prev.qaContext?.slice(0,-1)}));return;
          }
          if (
            shouldSubmitOnEnter({
              key: e.key,
              shiftKey: e.shiftKey,
              isComposing: e.nativeEvent.isComposing,
              keyCode: e.nativeEvent.keyCode,
              composing: composingRef.current,
            })
          ) {
            e.preventDefault();
            submit(true);
          }
        }}
      />
    );
    const sendButton = qaPending ? (
      <button type="button" className="btn qa-send" aria-label="停止生成" onClick={stopAsk}>
        <IconStop size={15} />
      </button>
    ) : (
      <button
        type="submit" aria-label="提问"
        className={`btn qa-send${hasDraft ? ' btn-primary' : ''}`}
        disabled={!hasDraft || !canAsk}
        data-tip={!canAsk ? '请先勾选资料，再提问' : '按 Enter 提问'}
      >
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M10 18V2M3 9l7-7 7 7"/></svg>
      </button>
    );
    const scopeButton = (
      <div className="qa-inputfoot t-meta">
        <button type="button" className="qa-scope-button" data-qa-scope={checkedDocs} aria-label={`依据 ${context.label}，点击选择`}
          data-tip={checkedDocs ? '选择提问时用到的资料' : '请选择资料后提问'} onClick={showSources}>
          {inPortal ? `${checkedDocs} 份资料` : context.label}
        </button>
      </div>
    );
    return (
      <div className="qa-inputbar">
        {!inPortal && coachStep && askOpen && (
          <div className="coach-ask-head">
            <span className="t-meta">{askContextLine || '针对这一步提问'}</span>
            <button type="button" className="btn-link" data-coach-ask-close onClick={() => setAskOpen(false)}>
              回到这一步
            </button>
          </div>
        )}
        {!inPortal && server.thinking?.available === true && (
          <button type="button" className="qa-thinking" role="switch" aria-checked={thinking}
            disabled={!!qaPending} onClick={toggleThinking} data-thinking={server.thinking.remaining}>
            <span aria-hidden="true" />深度思考 · 剩 {server.thinking.remaining} 次
          </button>
        )}
        {!inPortal && serviceNote && (
          <p className="qa-service t-meta" data-qa-service={available ? 'low' : 'offline'} role="status">
            <span>{serviceNote}</span>
            {!available && coachStep && <button type="button" data-connect-ai className="btn-link" onClick={openModelKey}>连接 AI</button>}
            {!available && coachStep && (
              <button
                type="button"
                className="btn-link qa-service-source"
                data-coach-offline-source
                onClick={openStepSource}
              >
                查原文
              </button>
            )}
          </p>
        )}
        <form
          className="qa-inputinner"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <QaImageStrip images={imageDraft.images} remove={imageDraft.remove} count={checkedDocs}/>
          {imageDraft.busy && <span role="status" className="t-meta">处理图片中…</span>}
          <ContextChips/>
          {inPortal ? (
            <>
              {textareaNode}
              <div className="coach-ask-toolbar">
                <div className="coach-ask-tools-left">
                  <QaImageButton draft={imageDraft} disabled={!!qaPending}/>
                  {modeDropdown}
                  {server.thinking?.available === true && (
                    <button
                      type="button"
                      className="qa-thinking"
                      role="switch"
                      aria-checked={thinking}
                      aria-label={`深度思考，剩 ${server.thinking.remaining} 次`}
                      disabled={!!qaPending}
                      onClick={toggleThinking}
                      data-thinking={server.thinking.remaining}
                      data-tip={`深度思考 · 剩 ${server.thinking.remaining} 次`}
                    >
                      <span aria-hidden="true" />深度·{server.thinking.remaining}
                    </button>
                  )}
                </div>
                <div className="coach-ask-tools-right">
                  {scopeButton}
                  {sendButton}
                </div>
              </div>
            </>
          ) : (
            <>
              {modeDropdown}
              <div className="qa-field">
                <QaImageButton draft={imageDraft} disabled={!!qaPending}/>
                {textareaNode}
                {sendButton}
              </div>
              {scopeButton}
            </>
          )}
        </form>
        <div className="qa-disclaimer">
          <PrivacyLink/> · {' '}
          {preferences.strictness==='strict'?'回答可能出错，请对照原文':<button type="button" onClick={()=>openSettings('AI 回答')}>
            {preferences.strictness==='assist'?'资料为主 · ':preferences.strictness==='free'?'自由模式 · ':''}回答可能出错，请对照原文
          </button>}
          {directQa && <span className="qa-direct" data-qa-direct="true"> · <button type="button" onClick={()=>openSettings('发送确认')}>直接发送</button>
          </span>}
        </div>
      </div>
    );
  };

  const mobileStep = coachDesk?.band === 'one';
  const stepTools = coachStep && (!askOpen || portalAsk) && (
    <div className="coach-step-tools" data-coach-step-tools>
      <button type="button" className="btn-link" data-coach-source onClick={openStepSource}>
        {mobileStep?'原文':'看原文'}
      </button>
      {coachDesk?.active && coachDesk.band === 'one' && (
        <button type="button" className="btn-link" data-coach-notes onClick={()=>coachDesk.openLeftTab('notes')}>
          笔记
        </button>
      )}
      {!coachDesk?.askHost && (
        <button
          type="button"
          className="btn-link"
          data-coach-ask
          onClick={() => {
            setAskOpen(true);
            requestAnimationFrame(() => taRef.current?.focus());
          }}
        >
          问一句
        </button>
      )}
    </div>
  );

  return (
    <div className={stacked ? 'qa-layout qa-stack tab-scroll qa-scroll' : 'qa-layout'} data-practicing={practicing||undefined} data-clean-home={cleanHome||undefined} data-coach={coachAttr} data-ask-open={coachStep && askOpen && !portalAsk ? 'true' : undefined}
      ref={stacked ? scrollRef : undefined} onScroll={stacked ? onScroll : undefined}
      onPointerDownCapture={event=>{
        // 回答刚结束时还在自动滚动。如果按下操作按钮，立即停在当前行。
        const el=scrollRef.current;
        if(el && event.target instanceof Element && event.target.closest('.qa-turn button'))
          el.scrollTo({top:el.scrollTop,behavior:'instant'});
      }}>
      {coachStep ? <CoachBar coachDesk={coachDesk}/> : (!setup&&!showCoachPlan&&<GuideBar restart={()=>setSetup(true)} onCoach={()=>setReplan(true)}/>)}
      <div
        className={stacked ? 'qa-paper' : 'tab-scroll qa-scroll'}
        ref={stacked ? undefined : scrollRef}
        onScroll={stacked ? undefined : onScroll}
        onMouseUp={onMouseUp}
      >
        <div className="qa-wrap">
          {renderOverview(!showEmpty)}
          {setup&&<GuideStart key={activeNotebookId} close={()=>setSetup(false)} sources={showSources}/>}
          {showCoachPlan && (coachStage === 'route' || coachStage === 'done') ? (
            <CoachPlan mode={coachStage} onStart={() => setReplan(false)} onClose={replan ? () => setReplan(false) : undefined} />
          ) : <>
          {showEmpty && !setup && ws.guide && !coachStep && <GuideWelcome ask={()=>document.querySelector<HTMLElement>('.qa-textarea')?.focus()}/>}
          {showEmpty && !setup && !ws.guide ? (
            <>
              <div className="qa-empty" data-welcome={exampleOnly ? 'import' : 'ask'}>
                {!cleanHome && <span className="welcome-brand">艾老师</span>}
                {cleanHome?<CourseHome/>:<h1 className="t-title qa-empty-title">
                  {exampleOnly ? (viewport.width <= 600 ? '导入讲义或笔记' : '把讲义或笔记拖进来') : '对照资料，问一个问题'}
                </h1>}
                {!cleanHome&&<p className="t-body qa-empty-desc">
                  {cleanHome&&hasCourses?(viewport.width <= 600 ? '没有你的课？导入讲义或笔记' : '没有你的课？把讲义或笔记拖进来'):exampleOnly
                    ? '支持 PDF、DOCX、PPTX、MD、TXT 和 CSV。'
                    : readyToAsk ? '只在你勾选的资料里找依据。能算的直接算，也可以点出处看原文。'
                      : '先选出你想问的资料。'}
                </p>}
                {!exampleOnly && guideChoices}
                {cleanHome?null:exampleOnly ? (
                  <div className="qa-welcome-actions">
                    <button type="button" className={`btn qa-file${hasDraft && checkedDocs ? '' : ' btn-primary'}`}
                      data-home-import="true" disabled={importing} onClick={pickFiles}>
                      {importing ? '正在导入…' : '选择文件'}
                    </button>
                    {(!cleanHome||!hasCourses)&&<button type="button" className="btn qa-empty-sample" data-qa-empty-sample="true"
                      onClick={showSample} data-tip={docs.length ? undefined : '在独立示例本中查看'} aria-expanded={docs.length ? showExamples : undefined}>
                      先看示例
                    </button>}
                  </div>
                ) : readyToAsk ? renderSuggestions() : (
                  <button type="button" className="btn btn-primary" data-select-sources="true" onClick={showSources}>
                    选择资料
                  </button>
                )}
                {exampleOnly && !cleanHome && <PackList home/>}
              </div>
            </>
          ) : (
            <div className="qa-turns" data-coach-slot={coachStep ? 'main' : undefined}>
              {coachStep && stepBridge && <p className="coach-bridge" data-coach-bridge>{stepBridge}</p>}
              {coachStep && !displayedTurns.length && !qaPending && ws.guide && (
                <div className="coach-step-launch">
                  <button type="button" className="btn btn-primary" data-coach-start-step onClick={() => void teach(ws.guide!)}>
                    开始这一步
                  </button>
                </div>
              )}
              {!ws.guide && hasTurns && !setup && !qaPending &&
                <button className="btn-link" type="button" data-guide-open onClick={()=>setSetup(true)}>带我学</button>}
              {centerTurns.map(renderTurnCard)}

              {!pendingInPortal && renderPendingCard()}
              {!mobileStep && stepTools}
            </div>
          )}
          </>}
        </div>
      </div>

      {mobileStep && stepTools}
      {!portalAsk && showInputBar && renderInputBar(false)}

      {portalAsk && coachDesk?.askHost && createPortal(
        <div className="coach-ask-pane" data-coach-ask-pane>
          {askContextLine && (
            <div className="coach-ask-context t-meta" data-coach-ask-context>
              {askContextLine}
            </div>
          )}
          <div className="coach-ask-scroll tab-scroll" ref={askScrollRef} onMouseUp={onMouseUp}>
            {serviceNote&&(!server.accessRequired||server.courseAccess)&&
              <p className="qa-service t-meta" data-qa-service={available?'low':'offline'} role="status">
                <span>{serviceNote}</span>
                {!available&&<button type="button" data-connect-ai className="btn-link" onClick={openModelKey}>连接 AI</button>}
                {!available&&<button type="button" className="btn-link qa-service-source"
                  data-coach-offline-source onClick={openStepSource}>{ws.study?.pack?.ptpack?'看知识点':'查原文'}</button>}
              </p>}
            {asideTurns.length === 0 && !(pendingInPortal && qaPending) ? (
              <p className="coach-ask-empty t-meta" data-coach-ask-empty>
                {available?'针对这一步随时追问，AI 会带着当前题干与步骤来答。':'输入一个概念或问题，看看讲义里怎么说。'}
              </p>
            ) : (
              <div className="coach-ask-turns">
                {asideTurns.map(renderTurnCard)}
                {pendingInPortal && renderPendingCard()}
              </div>
            )}
          </div>
          {renderInputBar(true)}
        </div>,
        coachDesk.askHost,
      )}

      {clearHistoryOpen && (
        <div
          className="nb-confirm-layer qa-clear-layer"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setClearHistoryOpen(false);
          }}
        >
          <div
            className="nb-confirm popover"
            role="dialog"
            aria-modal="true"
            aria-label="清空问答历史确认"
          >
            <h2 className="t-section">清空《{activeNotebook.name}》的问答历史？</h2>
            <p className="t-body">
              将删除当前学习本内的 <span className="mono">{ws.qaTurns.length-ws.qaTurns.filter(isReviewPhoto).length}</span>{' '}
              条问答记录和当时保存的原文。清空后无法恢复，其他学习本不受影响。{ws.qaTurns.some(isReviewPhoto)&&'已收进错题的图片题会保留。'}
            </p>
            <div className="nb-confirm-actions">
              <button
                type="button"
                className="btn qa-clear-cancel"
                autoFocus
                onClick={() => setClearHistoryOpen(false)}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-weak qa-clear-confirm"
                onClick={() => {
                  clearQaHistory();
                  setClearHistoryOpen(false);
                }}
              >
                确认清空
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
