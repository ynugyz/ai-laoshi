import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useXunye } from '../state/XunyeContext';
import { COACH_LEFT_FLASH_EVENT, type CoachLeftTab } from '../lib/coachDesk';
import { flushAllNoteDrafts } from '../lib/noteDraft';
import { NotesTab, type NoteEditRestore, type NotePositionBridge } from './tabs/NotesTab';
import { ChapterPanel } from './ChapterPanel';
import { LeftPanel } from './LeftPanel';
import { IconPlus } from './Icons';

interface NotesPositionSnapshot {
  readScroll: number;
  areaScroll: number;
  selStart: number;
  selEnd: number;
  wasEditing: boolean;
  wasLive: boolean;
}

const EMPTY_SNAP: NotesPositionSnapshot = {
  readScroll: 0,
  areaScroll: 0,
  selStart: 0,
  selEnd: 0,
  wasEditing: false,
  wasLive: false,
};

export interface CoachLeftProps {
  tab: CoachLeftTab;
  fromCitation?: boolean;
  onTabChange: (tab: CoachLeftTab) => void;
  onCollapse?: () => void;
  inDrawer?: boolean;
  onCloseDrawer?: () => void;
}

export function CoachLeft({
  tab,
  fromCitation = false,
  onTabChange,
  onCollapse,
  inDrawer = false,
  onCloseDrawer,
}: CoachLeftProps) {
  const { ws, createNote, activeNotebookId, leftView, followSection } = useXunye();
  const notesBoxRef = useRef<HTMLDivElement>(null);
  const notesTabBtnRef = useRef<HTMLButtonElement>(null);
  const sourceTabBtnRef = useRef<HTMLButtonElement>(null);
  const snapRef = useRef<NotesPositionSnapshot>({ ...EMPTY_SNAP });
  const positionRef = useRef<NotePositionBridge | null>(null);
  const [notesTabFlash, setNotesTabFlash] = useState(false);
  const [restoreEdit, setRestoreEdit] = useState<NoteEditRestore | null>(null);
  const restoreCounterRef = useRef(0);

  // 切换笔记或新建笔记时重置阅读/编辑位置快照，避免前一篇的 wasEditing 串到下一篇
  useEffect(() => {
    snapRef.current = { ...EMPTY_SNAP };
    setRestoreEdit(null);
  }, [ws.activeNoteId]);

  // 左栏停在「原文」时，划选记进笔记不切走，仅在「笔记」标签轻亮一次提示已落笔
  useEffect(() => {
    let timer = 0;
    const onFlash = () => {
      if (tab !== 'source') return;
      setNotesTabFlash(true);
      clearTimeout(timer);
      timer = window.setTimeout(() => setNotesTabFlash(false), 900);
    };
    window.addEventListener(COACH_LEFT_FLASH_EVENT, onFlash);
    return () => {
      window.removeEventListener(COACH_LEFT_FLASH_EVENT, onFlash);
      clearTimeout(timer);
    };
  }, [tab]);

  // 持续记录笔记区的滚动位置与编辑光标，确保外部点击引用角标切到原文后再点「笔记」时位置丝毫不丢
  const captureNotesSnapshot = () => {
    const box = notesBoxRef.current;
    if (!box || box.hidden) return;
    const livePos = positionRef.current?.capture();
    if (livePos) {
      snapRef.current = {
        ...snapRef.current,
        areaScroll: livePos.scrollTop,
        selStart: livePos.selStart,
        selEnd: livePos.selEnd,
        wasEditing: true,
        wasLive: true,
      };
      return;
    }
    const readEl = box.querySelector<HTMLElement>('.read-note');
    const areaEl = box.querySelector<HTMLTextAreaElement>('.note-body');
    const next = { ...snapRef.current, wasLive: false };
    if (readEl && readEl.getClientRects().length) {
      next.readScroll = readEl.scrollTop;
    }
    if (areaEl && !areaEl.hidden) {
      next.areaScroll = areaEl.scrollTop;
      next.selStart = areaEl.selectionStart ?? 0;
      next.selEnd = areaEl.selectionEnd ?? 0;
      next.wasEditing = true;
    }
    snapRef.current = next;
  };

  useEffect(() => {
    const box = notesBoxRef.current;
    if (!box || tab !== 'notes') return;
    const onTrack = () => captureNotesSnapshot();
    const onScrollTrack = (event: Event) => {
      if (event.target instanceof HTMLElement && event.target.matches('.read-note')) {
        snapRef.current = {
          ...snapRef.current,
          readScroll: event.target.scrollTop,
          wasEditing: false,
        };
        return;
      }
      captureNotesSnapshot();
    };
    const onFocusOut = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLTextAreaElement && target.matches('.note-body'))) return;
      const related = event.relatedTarget as Element | null;
      // 仅点笔记工具栏、引用角标、「看原文」或左栏「原文」标签时保留编辑态快照；其余失焦一律归零退出编辑态
      const keepEditing = Boolean(
        related &&
          (related.closest('.notes-toolbar') ||
            related.closest('.cite') ||
            related.closest('[data-coach-source]') ||
            related.closest('[data-coach-left-tab="source"]')),
      );
      if (!keepEditing) {
        snapRef.current = { ...snapRef.current, wasEditing: false };
      }
    };
    box.addEventListener('scroll', onScrollTrack, true);
    box.addEventListener('keyup', onTrack, true);
    box.addEventListener('mouseup', onTrack, true);
    box.addEventListener('input', onTrack, true);
    box.addEventListener('focusin', onTrack, true);
    box.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('selectionchange', onTrack);
    return () => {
      box.removeEventListener('scroll', onScrollTrack, true);
      box.removeEventListener('keyup', onTrack, true);
      box.removeEventListener('mouseup', onTrack, true);
      box.removeEventListener('input', onTrack, true);
      box.removeEventListener('focusin', onTrack, true);
      box.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('selectionchange', onTrack);
    };
  }, [tab, ws.activeNoteId, ws.notes.length]);

  const prevTabRef = useRef<CoachLeftTab>(tab);
  useLayoutEffect(() => {
    const prevTab = prevTabRef.current;
    prevTabRef.current = tab;
    if (prevTab === 'notes' && tab !== 'notes') {
      flushAllNoteDrafts('switch-panel');
      return;
    }
    if (tab !== 'notes' || prevTab === 'notes') return;
    const snap = snapRef.current;
    if (snap.wasEditing || snap.wasLive) {
      restoreCounterRef.current += 1;
      setRestoreEdit({
        nonce: restoreCounterRef.current,
        selStart: snap.selStart,
        selEnd: snap.selEnd,
        scrollTop: snap.areaScroll,
        live: snap.wasLive,
      });
      return;
    }
    const box = notesBoxRef.current;
    if (!box || snap.readScroll <= 0) return;
    const restoreRead = () => {
      const readEl = box.querySelector<HTMLElement>('.read-note');
      if (readEl) readEl.scrollTop = snap.readScroll;
    };
    restoreRead();
    const frame = requestAnimationFrame(restoreRead);
    return () => cancelAnimationFrame(frame);
  }, [tab]);

  // On reload and in a phone drawer there may not be a reader yet.
  // Follow once on entry, so the reader's Back button still reaches the list.
  const openedSection = useRef<string>();
  useLayoutEffect(() => {
    const id = !ws.study?.pack?.ptpack && tab === 'source' ? ws.guide?.at : undefined;
    if (openedSection.current === id) return;
    openedSection.current = id;
    if (!id || (leftView.mode !== 'list' && leftView.followStart === undefined)) return;
    const current = ws.guide?.nodes.find(n => n.id === id);
    if (current && (leftView.mode === 'list' || leftView.docId !== current.spans[0]?.docId)) {
      followSection(current, true);
    }
  }, [tab, ws.guide, ws.study?.pack?.ptpack, leftView, followSection]);

  const switchTab = (next: CoachLeftTab) => {
    if (tab === 'notes' && next !== 'notes') {
      captureNotesSnapshot();
      flushAllNoteDrafts('switch-panel');
    }
    if (fromCitation && next === 'notes') {
      const node = ws.guide?.nodes.find(n => n.id === ws.guide?.at);
      if (node) followSection(node, true);
    }
    onTabChange(next);
  };

  const handleTabListKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    let next: CoachLeftTab | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      next = tab === 'notes' ? 'source' : 'notes';
    } else if (event.key === 'Home') {
      next = 'source';
    } else if (event.key === 'End') {
      next = 'notes';
    }
    if (!next) return;
    event.preventDefault();
    if (next !== tab) switchTab(next);
    const target = next === 'notes' ? notesTabBtnRef.current : sourceTabBtnRef.current;
    target?.focus();
  };

  return (
    <aside
      className="panel left-panel coach-left"
      data-coach-left
      data-coach-left-view={tab}
      aria-label="笔记与原文"
    >
      <header className="panel-head coach-pane-head coach-left-head">
        <div
          className="coach-left-tabs"
          role="tablist"
          aria-label="左栏视图"
          onKeyDown={handleTabListKeyDown}
        >
          <button
            ref={sourceTabBtnRef}
            id="coach-left-tab-source"
            type="button"
            role="tab"
            aria-selected={tab === 'source'}
            aria-controls="coach-left-panel-source"
            tabIndex={tab === 'source' ? 0 : -1}
            className={`coach-left-tab${tab === 'source' ? ' is-active' : ''}`}
            data-coach-left-tab="source"
            onClick={() => switchTab('source')}
          >
            原文
          </button>
          <button
            ref={notesTabBtnRef}
            id="coach-left-tab-notes"
            type="button"
            role="tab"
            aria-selected={tab === 'notes'}
            aria-controls="coach-left-panel-notes"
            tabIndex={tab === 'notes' ? 0 : -1}
            className={`coach-left-tab${tab === 'notes' ? ' is-active' : ''}`}
            data-coach-left-tab="notes"
            data-flash={notesTabFlash ? 'true' : undefined}
            onClick={() => switchTab('notes')}
          >
            笔记
          </button>
        </div>

        <div className="coach-left-actions">
          {tab === 'source' && fromCitation && (
            <button type="button" data-coach-back-notes className="btn-link coach-back-notes"
              onClick={() => switchTab('notes')}>回到笔记</button>
          )}
          {tab === 'notes' && (
            <button
              type="button"
              className="icon-btn coach-new-note-btn"
              data-coach-new-note
              aria-label="新建笔记"
              data-tip="新建笔记"
              onClick={createNote}
            >
              <IconPlus size={16} />
            </button>
          )}
          {!inDrawer && onCollapse && (
            <button
              type="button"
              className="panel-toggle coach-pane-toggle"
              data-coach-desk-toggle="left"
              aria-label="收起原文与笔记"
              aria-expanded={true}
              aria-keyshortcuts="Alt+1"
              data-tip="收起左栏（Alt+1）"
              onClick={onCollapse}
            >
              <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <rect x="2" y="3" width="16" height="14" rx="3" /><path d="M8 3v14" />
              </svg>
            </button>
          )}
          {inDrawer && onCloseDrawer && (
            <button
              type="button"
              className="btn btn-sm drawer-close"
              aria-label="关闭笔记与原文面板"
              onClick={onCloseDrawer}
            >
              关闭
            </button>
          )}
        </div>
      </header>

      <div
        id="coach-left-panel-notes"
        role="tabpanel"
        aria-labelledby="coach-left-tab-notes"
        className="coach-left-body coach-left-notes"
        ref={notesBoxRef}
        hidden={tab !== 'notes'}
        aria-hidden={tab !== 'notes' ? 'true' : undefined}
      >
        {ws.notes.length === 0 ? (
          <div className="coach-notes-empty" data-coach-notes-empty>
            <p>划一句讲解，它会落在这里。</p>
          </div>
        ) : (
          <NotesTab
            key={`coach-notes-${activeNotebookId}`}
            tabId="tab-notes"
            beside
            coachLeft
            restoreEdit={restoreEdit}
            positionRef={positionRef}
          />
        )}
      </div>

      {tab === 'source' && (
        <div
          id="coach-left-panel-source"
          role="tabpanel"
          aria-labelledby="coach-left-tab-source"
          className="coach-left-body coach-left-source"
          data-coach-left-source
        >
          {ws.study?.pack?.ptpack && !fromCitation
            ? <ChapterPanel close={inDrawer ? onCloseDrawer : undefined}/>
            : <LeftPanel key={`coach-source-${activeNotebookId}`} inDrawer={inDrawer} embedded />}
        </div>
      )}
    </aside>
  );
}
