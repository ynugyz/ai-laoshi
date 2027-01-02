import { studyNotice } from '../lib/studyCopy';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { formatRatio } from '../lib/calc';
import {
  DEFAULT_QUIZ_CONFIG,
  QUIZ_ALL_TYPES,
  QUIZ_DIFFICULTY_LABELS,
  QUIZ_TYPE_LABELS,
  isQuizAnswerAnswered,
  isQuizAnswerCorrect,
  isQuizTextQuestion,
} from '../lib/quiz';
import {
  nextFocusTrapIndex,
  pauseAllQuizAudio,
  resolveQuizOverlayKey,
} from '../lib/quizIsolation';
import type { QuizConfig, QuizDifficulty, QuizQuestionType } from '../lib/types';
import { findWrongRecordForQuestion } from '../lib/wrongReview';
import { buildSecondWrongHint } from '../lib/variantReview';
import { useXunye } from '../state/XunyeContext';
import { CitationChip } from './CitationChip';
import { QuizQuestionCard } from './QuizQuestionCard';
import { MathText } from './MathText';

const QUIZ_COUNT_OPTIONS = [3, 5, 8, 10];

export function QuizOverlay() {
  const {
    quiz,
    quizWeakSegments,
    wrongAnswerIndex,
    docs,
    ws,
    closeQuiz,
    inspectQuizSource,
    startQuiz,
    setQuizAnswer,
    submitQuiz,
    retryQuiz,
    citationOf,
    openReader,
    openSourceAnchor,
    openVariantQuiz,
    checkConceptVariant,
    reviewRechecks,
  } = useXunye();
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(0);
  const [reviewPosition, setReviewPosition] = useState<number | null>(quiz?.resumeIndex??null);
  const firstWrong = quiz?.submitted
    ? quiz.questions.findIndex((q, i) => !isQuizAnswerCorrect(q, quiz.answers[i]))
    : -1;
  const index = quiz?.submitted ? reviewPosition ?? Math.max(0, firstWrong) : position;
  const [scope, setScope] = useState<QuizConfig['scope'] | 'wrong'>(quiz?.config?.scope ?? 'current');
  const [count, setCount] = useState<number>(quiz?.config?.count ?? DEFAULT_QUIZ_CONFIG.count);
  const [difficulty, setDifficulty] = useState<QuizDifficulty>(
    quiz?.config?.difficulty ?? DEFAULT_QUIZ_CONFIG.difficulty,
  );
  const [types, setTypes] = useState<QuizQuestionType[]>(
    quiz?.config?.types ?? [...DEFAULT_QUIZ_CONFIG.types],
  );
  const [selectedWeak, setSelectedWeak] = useState<string[]>(() => {
    if (quiz?.config?.weakSegmentIds && quiz.config.weakSegmentIds.length > 0) {
      return quiz.config.weakSegmentIds;
    }
    return quizWeakSegments.filter((segment) => segment.valid).map((segment) => segment.id);
  });

  const goTo = (page: number) => {
    if (!quiz || page < 0 || page >= quiz.questions.length) return;
    if (quiz.submitted) setReviewPosition(page);
    else setPosition(page);
  };

  const focusFirstWrong = () => {
    if (firstWrong < 0) return;
    setReviewPosition(firstWrong);
    requestAnimationFrame(() => {
      const card = bodyRef.current?.querySelector<HTMLElement>('.quiz-q.is-wrong');
      card?.focus({ preventScroll: true });
      card?.scrollIntoView({ block: 'nearest' });
    });
  };

  useLayoutEffect(() => {
    if (quiz?.stage === 'setup') {
      closeBtnRef.current?.focus();
      return;
    }
    const body = bodyRef.current;
    if (!body) return;
    body.scrollTop = 0;
    const target = quiz?.submitted ? body.querySelector<HTMLElement>('.quiz-q')
      : body.querySelector<HTMLElement>('.quiz-option.is-selected') ??
        body.querySelector<HTMLElement>('.quiz-input, .quiz-option');
    target?.focus({ preventScroll: true });
  }, [index, quiz?.stage, quiz?.submitted]);

  // 闭卷隔离：Tab 焦点陷阱、焦点绕出拉回、数字键只选选项、拦截搜索/面板/媒体键
  useEffect(() => {
    if (!quiz) return;
    const getRoot = () => document.querySelector<HTMLElement>('.quiz-curtain');
    const getFocusables = (root: HTMLElement) =>
      Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), summary, [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null || el.getClientRects().length > 0);
    const focusElement = (el: HTMLElement | null | undefined, preventScroll: boolean) => {
      if (!el) return;
      try {
        el.focus({ preventScroll });
      } catch {
        el.focus();
      }
    };
    const focusFirst = (root: HTMLElement) => {
      const focusables = getFocusables(root);
      focusElement(focusables[0] ?? root, true);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const root = getRoot();
      if (!root) return;
      const target = e.target as HTMLElement | null;
      const editable = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable),
      );
      const decision = resolveQuizOverlayKey({
        key: e.key,
        code: e.code,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        shiftKey: e.shiftKey,
        isComposing: e.isComposing,
        keyCode: e.keyCode,
        editable,
        stage: quiz.stage === 'setup' ? 'setup' : 'taking',
        submitted: quiz.submitted,
      });
      if (decision.action === 'block') {
        e.preventDefault();
        e.stopPropagation();
        if (decision.pauseAudio) pauseAllQuizAudio();
        return;
      }
      if (decision.action === 'close') {
        e.preventDefault();
        e.stopPropagation();
        closeQuiz();
        return;
      }
      if (decision.action === 'trap-tab') {
        e.preventDefault();
        e.stopPropagation();
        const focusables = getFocusables(root);
        if (focusables.length === 0) {
          focusElement(root, true);
          return;
        }
        const active = document.activeElement as HTMLElement | null;
        const currentIndex = active ? focusables.indexOf(active) : -1;
        const nextIndex = nextFocusTrapIndex(
          currentIndex,
          focusables.length,
          Boolean(decision.shiftKey),
        );
        if (nextIndex >= 0) {
          focusElement(focusables[nextIndex], true);
          focusables[nextIndex]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
        return;
      }
      if (decision.action === 'select-digit' && decision.digit !== undefined) {
        if (quiz.stage !== 'taking' || quiz.submitted) return;
        e.preventDefault();
        e.stopPropagation();
        const question = quiz.questions[index];
        if (
          !question ||
          isQuizTextQuestion(question) ||
          decision.digit > question.options.length
        ) {
          return;
        }
        setQuizAnswer(index, decision.digit - 1);
        const optionEl = root.querySelectorAll<HTMLElement>(
          '.quiz-option',
        )[decision.digit - 1];
        focusElement(optionEl, false);
      }
    };
    const onFocusIn = (e: FocusEvent) => {
      const root = getRoot();
      if (!root) return;
      const target = e.target as Node | null;
      if (target && root.contains(target)) return;
      focusFirst(root);
    };
    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('focusin', onFocusIn, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('focusin', onFocusIn, true);
    };
  }, [quiz, index, closeQuiz, setQuizAnswer]);

  if (!quiz) return null;

  const checkedCount = ws.checkedDocIds.filter((id) => docs.some((doc) => doc.id === id)).length;
  const isSetup = quiz.stage === 'setup';

  if (isSetup) {
    const pendingCount = quiz.pendingReview?.length ?? 0;
    const blockedCount = quiz.blocked?.length ?? 0;
    const mistakes = quizWeakSegments.filter(segment => segment.origin === 'wrong_answer');
    const practice = scope === 'wrong' ? mistakes : quizWeakSegments;
    const chosen = practice.filter(segment => segment.valid && selectedWeak.includes(segment.id));
    const selectedTypeList = QUIZ_ALL_TYPES.filter((type) => types.includes(type));
    let disabledReason = '';
    if (selectedTypeList.length === 0) disabledReason = '至少勾选一种题型。';
    else if (scope === 'current' && checkedCount === 0) disabledReason = '请先在资料中勾选一份讲义或笔记。';
    else if (scope !== 'current' && chosen.length === 0) disabledReason = '请至少选一处能找到原句的内容。';
    const packCount = quiz.questions.length;
    const startDisabled = quiz.fromPack ? packCount===0 : disabledReason.length > 0;

    return (
      <div className="quiz-curtain" role="dialog" aria-modal="true" aria-label="闭卷自测" tabIndex={-1}>
        <div className="quiz-top">
          <span className="t-panel">闭卷自测</span>
          <button ref={closeBtnRef} type="button" className="btn btn-ghost" onClick={closeQuiz} aria-keyshortcuts="Escape">退出</button>
        </div>
        <div className="quiz-body quiz-intro">
          <div className="quiz-setup">
            <h1 className="t-title">合上资料，考考自己</h1>
            {quiz.fromPack ? <p className="t-body">{packCount
              ? `从本课挑了 ${packCount} 道题，交卷后统一看答案和对应讲义，不用填 AI Key。`
              : '这门课暂时没有可用于闭卷自测的题目。'}</p> : <>
            <p className="t-body">
              {scope === 'current' ? `依据 ${checkedCount} 份资料` : `已选 ${chosen.length} 处内容`}，提交后看答案和原句。
            </p>
            <details data-quiz-settings="true">
              <summary>调整<span className="t-meta">范围、难度和题型</span></summary>
              <section className="quiz-setup-section" aria-label="出题范围">
                <h3 className="quiz-setup-legend">出题范围</h3>
                <div className="quiz-field-row" role="radiogroup" aria-label="出题范围">
                  <label className="quiz-check-row">
                    <input
                      type="radio"
                      name="quiz-scope"
                      checked={scope === 'current'}
                      onChange={() => setScope('current')}
                    />
                    勾选的资料（已选 {checkedCount} 份）
                  </label>
                  <label className="quiz-check-row">
                    <input
                      type="radio"
                      name="quiz-scope"
                      checked={scope === 'wrong'}
                      disabled={!mistakes.some(segment => segment.valid)}
                      onChange={() => setScope('wrong')}
                    />
                    只考错过的
                  </label>
                  {quizWeakSegments.some(segment => segment.origin === 'weak_record') && (
                    <label className="quiz-check-row">
                      <input type="radio" name="quiz-scope" checked={scope === 'weak'}
                        onChange={() => setScope('weak')} />
                      自选问答和错题
                    </label>
                  )}
                </div>
                {scope === 'current' && checkedCount === 0 && (
                  <p className="quiz-setup-summary">
                    先从“资料”中选择至少一份讲义或笔记。
                  </p>
                )}
                {scope !== 'current' &&
                  (practice.length === 0 ? (
                    <p className="quiz-setup-summary">
                      还没做错过题，先用勾选的资料练习吧。
                    </p>
                  ) : (
                    <>
                      <p className="quiz-setup-summary">
                        选出想再练的内容。找不到原句的题会暂时跳过。
                      </p>
                      <div className="quiz-scope-list">
                        {practice.map((segment) => (
                          <label key={segment.id} className="quiz-scope-item">
                            <input
                              type="checkbox"
                              disabled={!segment.valid}
                              checked={segment.valid && selectedWeak.includes(segment.id)}
                              onChange={() =>
                                setSelectedWeak((prev) =>
                                  prev.includes(segment.id)
                                    ? prev.filter((id) => id !== segment.id)
                                    : [...prev, segment.id],
                                )
                              }
                            />
                            <span className="quiz-scope-text">
                              <span>
                                {studyNotice(segment.label)} · {segment.docTitle}
                                {segment.heading ? ` · ${segment.heading}` : ''}{' '}
                                {!segment.valid && <span className="tag tag-weak">来源失效 · 待复核</span>}
                              </span>

                            </span>
                          </label>
                        ))}
                      </div>
                    </>
                  ))}
              </section>

              <section className="quiz-setup-section" aria-label="题量与难度">
                <h3 className="quiz-setup-legend">题量与难度</h3>
                <div className="quiz-field-row">
                  <label>
                    题量{' '}
                    <select
                      className="quiz-select focus-inset"
                      aria-label="题量"
                      value={count}
                      onChange={(e) => setCount(Number(e.target.value))}
                    >
                      {!QUIZ_COUNT_OPTIONS.includes(count) && <option value={count}>{count} 题</option>}
                      {QUIZ_COUNT_OPTIONS.map((n) => (
                        <option key={n} value={n}>
                          {n} 题
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    难度{' '}
                    <select
                      className="quiz-select focus-inset"
                      aria-label="难度"
                      value={difficulty}
                      onChange={(e) => setDifficulty(e.target.value as QuizDifficulty)}
                    >
                      {(['easy', 'medium', 'hard'] as QuizDifficulty[]).map((level) => (
                        <option key={level} value={level}>
                          {QUIZ_DIFFICULTY_LABELS[level]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </section>

              <section className="quiz-setup-section" aria-label="题型">
                <h3 className="quiz-setup-legend">题型</h3>
                <div className="quiz-check-grid">
                  {QUIZ_ALL_TYPES.map((type) => (
                    <label key={type} className="quiz-check-row">
                      <input
                        type="checkbox"
                        checked={types.includes(type)}
                        onChange={() =>
                          setTypes((prev) =>
                            prev.includes(type)
                              ? prev.filter((item) => item !== type)
                              : [...prev, type],
                          )
                        }
                      />
                      {QUIZ_TYPE_LABELS[type]}
                    </label>
                  ))}
                </div>
              </section>

            </details>
            {(pendingCount > 0 || blockedCount > 0 || quiz.message) && (
              <div className="quiz-notice">
                {quiz.message && <div>{studyNotice(quiz.message)}</div>}
                {pendingCount > 0 && (
                  <div>有 {pendingCount} 道题意思不清或找不到出处，已跳过，不计入错题。</div>
                )}
                {blockedCount > 0 && (
                  <div>有 {blockedCount} 道题条件不全、计算不符或选项重复，已跳过。</div>
                )}
              </div>
            )}
            </>}
          </div>
          <div className="quiz-setup-actions">
            <button
              type="button"
              className="btn btn-primary"
              data-quiz-start="true"
              disabled={startDisabled}
              onClick={() =>
                startQuiz({
                  scope: scope === 'current' ? 'current' : 'weak',
                  weakSegmentIds: scope === 'current' ? [] : chosen.map(segment => segment.id),
                  count,
                  difficulty,
                  types: selectedTypeList,
                })
              }
            >
              {quiz.fromPack && !packCount?'暂不可用':`开始 ${quiz.fromPack?packCount:count} 题`}
            </button>
          </div>
          {!quiz.fromPack && startDisabled && <p className="quiz-setup-summary" role="status">{disabledReason}</p>}
        </div>
      </div>
    );
  }

  const total = quiz.questions.length;
  const q = quiz.questions[index];
  const quizTitle=quiz.reviewing?'自测回顾':quiz.given==='review'?'带学抽查':quiz.given?'带学自测':'闭卷自测';
  const answered = quiz.questions.filter((question, i) => isQuizAnswerAnswered(question, quiz.answers[i])).length;
  const allAnswered = total > 0 && answered === total;
  const correctCount = quiz.submitted ? quiz.questions.filter((question, i) =>
    isQuizAnswerCorrect(question, quiz.answers[i]),
  ).length : 0;
  const wrong = total - correctCount;
  const pendingCount = quiz.pendingReview?.length ?? 0;
  const blockedCount = quiz.blocked?.length ?? 0;
  const wrongRecord = quiz.submitted && q
    ? findWrongRecordForQuestion(wrongAnswerIndex, quiz.attemptId, q.id)
    : null;
  const secondWrongHint = wrongRecord && (q.variant || wrongRecord.consecutiveWrong >= 2)
    ? buildSecondWrongHint({ record: wrongRecord, docs })
    : null;

  return (
    <div className="quiz-curtain" role="dialog" aria-modal="true" aria-label={quizTitle} tabIndex={-1}>
      <div className="quiz-top">
        <span className="t-panel">{quizTitle}</span>
        {quiz.given&&q&&<span className="t-meta">{q.id.startsWith('local-guide-')?'本机出题':'AI 出题'} · 本机判分</span>}
        <button ref={closeBtnRef} type="button" className="btn btn-ghost" aria-keyshortcuts="Escape" onClick={closeQuiz}>退出</button>
      </div>
      <div className="quiz-progress" role="progressbar" aria-label="当前题目"
        aria-valuemin={1} aria-valuenow={index + 1} aria-valuemax={total}>
        <div style={{ width: `${((index + 1) / Math.max(1, total)) * 100}%` }} />
      </div>

      <div className="quiz-body" ref={bodyRef}>
        {!quiz.reviewing && quiz.config && total < quiz.config.count && (
          <div className="quiz-notice" role="status">这份资料只够出 {total} 道可靠的题。</div>
        )}
        {quiz.reviewing && (
          <div className="notice">这是上次的自测记录，点数字可以查看原文。</div>
        )}

        {(pendingCount > 0 || blockedCount > 0) && (
          <div className="quiz-notice">
            {pendingCount > 0 && (
              <div>
                有 {pendingCount} 道题意思不清或找不到出处，已跳过，不计入错题。
              </div>
            )}
            {blockedCount > 0 && (
              <div>另有 {blockedCount} 道题条件不全、计算不符或选项重复，已跳过。</div>
            )}
          </div>
        )}

        {quiz.submitted && (
          <div className="quiz-result" role="status">
            <div className="quiz-score mono" aria-label={`得分 ${correctCount} / ${total}`}>
              {correctCount}
              <span className="quiz-score-sep"> / </span>
              {total}
            </div>
            <div className="quiz-result-info">
              <div className="t-panel">
                {wrong ? `有 ${wrong} 道题答错了` : '全部答对了'}，正确率 <span className="mono">{formatRatio(total > 0 ? correctCount / total : null)}</span>
              </div>
              <p className="t-small">
                {wrong === 0
                  ? '可以回看原句，也可以再测一次。'
                  : wrongRecord && checkConceptVariant(wrongRecord).enabled
                    ? '错题已放进待复习。看完原句，可以换一道再试。'
                    : '错题已放进待复习。先看错因和原句。'}
              </p>
              {quiz.submitted &&
                (() => {
                  const correctVariant = quiz.questions.find(
                    (q, i) =>
                      Boolean(q.variant) &&
                      isQuizAnswerCorrect(q, quiz.answers[i] ?? (isQuizTextQuestion(q) ? '' : -1)),
                  );
                  if (!correctVariant) return null;
                  const recheckGenerated = Boolean(
                    quiz.attemptId &&
                      (reviewRechecks ?? []).some(
                        (task) =>
                          task.sourceAttemptId === quiz.attemptId ||
                          task.sourceVariantQuestionId === correctVariant.id,
                      ),
                  );
                  return (
                    <p
                      className="t-small quiz-variant-resolved"
                      data-variant-resolved={recheckGenerated ? 'full' : 'short'}
                    >
                      {recheckGenerated
                        ? '这道错题已经过关，明天再回来巩固一次。'
                        : '这道错题已经过关。'}
                    </p>
                  );
                })()}
              {!quiz.reviewing && (
                <div className="quiz-result-actions">
                  {wrong > 0 && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      data-result-action="first-wrong"
                      onClick={focusFirstWrong}
                    >
                      先看第一处错因
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={retryQuiz}
                  >
                    再测一次
                  </button>
                  <button type="button" className="btn btn-sm" onClick={closeQuiz}>
                    关闭
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        <ol className="quiz-list" start={index + 1} aria-live="polite">
          {q && (
            <QuizQuestionCard
              key={q.id}
              renderText={text => <MathText text={text} />}
              question={q}
              index={index}
              total={total}
              answer={quiz.answers[index] ?? (isQuizTextQuestion(q) ? '' : -1)}
              submitted={quiz.submitted}
              citation={
                quiz.submitted ? citationOf(q.citation.chunkId, q.citation.index) ?? q.citation : undefined
              }
              wrongRecord={wrongRecord}
              variantCheck={wrongRecord ? checkConceptVariant(wrongRecord) : undefined}
              secondWrongHint={secondWrongHint}
              onOpenOriginal={(record) => {
                if (!record.valid || !record.anchor) return;
                inspectQuizSource(index,()=>{ if(record.anchor)openSourceAnchor(record.anchor) });
              }}
              onStartVariant={(record) => openVariantQuiz(record)}
              onSelectOption={(optionIndex) => setQuizAnswer(index, optionIndex)}
              onTextChange={(value) => setQuizAnswer(index, value)}
              renderSource={(cite) => (
                <CitationChip
                  citation={cite}
                  onJump={(target) => {
                    inspectQuizSource(index,()=>openReader(target.docId, target.chunkId));
                  }}
                />
              )}
            />
          )}
        </ol>
      </div>
      <div className="quiz-actions" aria-label="题目导航">
        {index > 0 && <button type="button" className="btn btn-ghost" data-quiz-prev="true"
          onClick={() => goTo(index - 1)}>上一题</button>}
        <span className="t-meta" aria-live="polite">
          {quiz.submitted ? '回顾' : '已作答'} {quiz.submitted ? index + 1 : answered} / {total}
        </span>
        {index + 1 < total ? (
          <button type="button" className="btn btn-primary" data-quiz-next="true"
            disabled={!quiz.submitted && !isQuizAnswerAnswered(q, quiz.answers[index])}
            onClick={() => goTo(index + 1)}>下一题</button>
        ) : quiz.submitted ? (
          <button type="button" className="btn btn-primary" onClick={closeQuiz}>完成</button>
        ) : (
          <button type="button" className="btn btn-primary" data-quiz-submit="true"
            disabled={!allAnswered} onClick={submitQuiz}>提交答案</button>
        )}
      </div>
    </div>
  );
}
