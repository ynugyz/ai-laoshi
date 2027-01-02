import { IconChevronRight, IconClose, IconDownload, IconMore, IconPlus, IconTrash } from '../Icons';
import { protectMath } from '../../lib/mathText';
import { useDismiss } from '../../lib/useDismiss';
import { MathText, loadRenderer } from '../MathText';
import { studyNotice } from '../../lib/studyCopy';
import {
  Suspense,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentType,
  type MutableRefObject,
  type RefAttributes,
} from 'react';
import {
  createNoteDraftController,
  flushAllNoteDrafts,
  readNoteEditorPref,
  registerNoteDraftFlusher,
  resolveNoteEditorMode,
  writeNoteEditorPref,
  type NoteDraftController,
  type NoteEditorMode,
  type NoteFlushReason,
  type NoteMetaPill,
} from '../../lib/noteDraft';
import {
  downloadText,
  serializeNote,
} from '../../lib/export';
import {
  entryKindLabel,
  formatSourceVersionLabel,
  formatNoteEntryBlock,
  generationLabel,
} from '../../lib/noteProvenance';
import { formatDate, formatDateTime } from '../../lib/provenance';
import type { NoteEntry, NoteEntryKind } from '../../lib/types';
import type { LiveFormatAction, LiveNoteExternalSync, LiveNoteHandle, LiveNoteProps } from '../LiveNote';
import { useXunye } from '../../state/XunyeContext';
import { changeNoteInk, liveInk } from '../../lib/notebookBackup';
import { saveInkWorkspace } from '../../lib/db';
import { mayPersist } from '../../lib/libraryAccount';
import { libraryApplying } from '../../lib/libraryEngine';
import type { InkDocV1 } from '../../lib/inkCodec';
import { InkPad, PanelBoundary as LiveNoteErrorBoundary } from '../InkSurface';
import { isSectionInk } from '../../lib/sectionInk';
import { useTabScroll } from './useTabScroll';
import { useTabSelection } from './useTabSelection';

type LiveNoteComponent = ComponentType<LiveNoteProps & RefAttributes<LiveNoteHandle>>;
const promptKey = 'xunye:ink-prompted';

function shouldOpenInkByDefault(
  note: { id: string; body: string; inkMeta?: { strokeCount: number } } | null,
  inkRows: { key: string; value: InkDocV1 }[],
): boolean {
  if (!note) return false;
  const hasInk = (note.inkMeta?.strokeCount ?? 0) > 0 ||
    inkRows.some((row) => row.key === 'ink:' + note.id && row.value.strokes.length > 0);
  if (!hasInk) return false;
  return !note.body.trim() || isSectionInk(note.id);
}

let liveNoteModulePromise: Promise<LiveNoteComponent> | null = null;

function loadLiveNoteComponent(): Promise<LiveNoteComponent> {
  return (liveNoteModulePromise ??= Promise.all([
    import('../LiveNote'),
    loadRenderer().catch(() => null),
  ])
    .then(([mod, katex]) => {
      if (katex && typeof mod.primeLiveNoteKatex === 'function') {
        mod.primeLiveNoteKatex(katex);
      }
      return mod.default;
    })
    .catch((err) => {
      liveNoteModulePromise = null;
      throw err;
    }));
}

function entryTagClass(kind: NoteEntryKind): string {
  if (kind === 'handwritten') return 'tag tag-sunken';
  if (kind === 'citation') return 'tag tag-accent';
  if (kind === 'hypothesis') return 'tag tag-mark';
  return 'tag tag-mark';
}

function entryOriginText(entry: NoteEntry): string {
  if (entry.origin === 'selection') return '原文选区';
  if (entry.origin === 'excerpt') return '原文摘录';
  if (entry.origin === 'answer') return '保存的回答';
  if (entry.origin === 'deduction') return '保存的推演';
  return '';
}

// 仅折叠逐字匹配的系统生成块。手改、旧版与导出都使用原来的正文。
function readingBody(body: string, entries: NoteEntry[]) {
  for (const entry of entries) {
    if(entry.kind !== 'generated' || entry.origin !== 'answer' || !entry.sourceRefs?.length)continue;
    const saved = formatNoteEntryBlock(entry);
    if(!body.includes(saved))continue;
    const main = entry.text.split('\n原句与出处\n')[0].replace(/^【AI 整理 · 请对照原文】\s*/, '');
    if(main.trim()) body=body.replace(saved, ()=>(entry.prompt ? '## ' + entry.prompt + '\n' : '')+main);
  }
  return body;
}

function NoteReading({ body }: { body: string }) {
  const { masked, restore } = protectMath(body);
  return <div className="note-reading t-body">{masked.split('\n').map((line, i) => {
    if (!line.trim()) return null;
    const heading = /^#{1,4}\s+/.test(line);
    const label = /^\[\d+\]\s+《|^【生成内容|^来源：/.test(line);
    const text = line.replace(/^#{1,4}\s+/, '').replace(/^[-*+]\s+/, '• ');
    const content = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).map((word,j) => {
      const strong = word.startsWith('**');
      const part = j % 2 ? word.slice(strong ? 2 : 1, strong ? -2 : -1) : word;
      const node = <MathText key={j} text={restore(part)} />;
      return j % 2 === 0 ? node : strong ? <strong key={j}>{node}</strong> : <em key={j}>{node}</em>;
    });
    return heading ? <h3 key={i}>{content}</h3> : <p key={i} className={label ? 't-meta' : undefined}>{content}</p>;
  })}</div>;
}

export interface NoteEditRestore {
  nonce: number;
  selStart: number;
  selEnd: number;
  scrollTop: number;
  live?: boolean;
}

export interface NotePositionBridge {
  capture: () => { selStart: number; selEnd: number; scrollTop: number; live: boolean } | null;
  restore: (pos: { selStart: number; selEnd: number; scrollTop: number; live?: boolean }) => boolean;
}

export function NotesTab({ tabId, beside = false, coachLeft = false, restoreEdit, positionRef, onSplit }: {
  tabId: string;
  beside?: boolean;
  coachLeft?: boolean;
  restoreEdit?: NoteEditRestore | null;
  positionRef?: MutableRefObject<NotePositionBridge | null>;
  onSplit?: () => void;
}) {
  const {
    ws,
    activeNotebook,
    activeNotebookId, theme,
    mutateWs,
    createNote, ensureTab,
    updateNote,
    deleteNote,
    restoreNoteVersion,
    convertNoteToSource,
    openNoteSource,
    showToast,
  } = useXunye();
  const { ref: scrollRef, onScroll } = useTabScroll(tabId);
  const { onMouseUp } = useTabSelection(tabId);
  const [converting, setConverting] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [editing, setEditing] = useState(false);
  const [storedEditorPref, setStoredEditorPref] = useState<NoteEditorMode | null>(() => readNoteEditorPref());
  const [liveComp, setLiveComp] = useState<LiveNoteComponent | null>(null);
  const [liveLoadFailed, setLiveLoadFailed] = useState(false);

  const notes = ws.notes;
  // 第一笔自动新建的演算页先列在侧栏，主动保存或点选时再打开，避免同屏出现两张活动画布。
  const autoSheet = coachLeft && !ws.activeNoteId && isSectionInk(notes[0]?.id??'');
  const activeNote = notes.find((n) => n.id === ws.activeNoteId) ?? (autoSheet ? null : notes[0] ?? null);
  const [inkOpen, setInkOpen] = useState(() => shouldOpenInkByDefault(activeNote, liveInk(ws)));
  const [inkSaveError, setInkSaveError] = useState('');
  const [penPrompt, setPenPrompt] = useState(false);
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!activeNote || inkOpen) return;
    try { if (localStorage.getItem(promptKey) === '1') return; } catch { return; }
    const detect = (e: PointerEvent) => {
      if (e.pointerType !== 'pen' || !page.current?.getClientRects().length) return;
      stop();
      try { if (localStorage.getItem(promptKey) !== '1') setPenPrompt(true); } catch { /* 不打扰 */ }
    };
    // 从鼠标切到悬停笔且仍在同一元素内时，部分内核只送 pointermove。
    const stop = () => {
      window.removeEventListener('pointerenter', detect, true);
      window.removeEventListener('pointermove', detect);
      window.removeEventListener('pointerdown', detect);
    };
    window.addEventListener('pointerenter', detect, { passive: true, capture: true });
    window.addEventListener('pointermove', detect, { passive: true });
    window.addEventListener('pointerdown', detect, { passive: true });
    return stop;
  }, [activeNote?.id, inkOpen]);
  const flusherId = useId();
  const [draftBody, setDraftBody] = useState(activeNote?.body ?? '');
  const [externalSync, setExternalSync] = useState<LiveNoteExternalSync>(() => ({
    seq: 0,
    body: activeNote?.body ?? '',
  }));
  const draftCtrlRef = useRef<NoteDraftController | null>(null);
  const liveEditorRef = useRef<LiveNoteHandle | null>(null);
  const updateNoteRef = useRef(updateNote);
  updateNoteRef.current = updateNote;

  const modeInfo = resolveNoteEditorMode({
    stored: storedEditorPref,
    bodyLength: draftBody.length,
    loadFailed: liveLoadFailed,
  });
  const useLiveEditor = modeInfo.effective === 'live';

  // 仅当真正进入笔记且处于 live 模式时才动态懒加载 CodeMirror 6 + KaTeX 样式
  useEffect(() => {
    if (!activeNote || !useLiveEditor || liveComp || liveLoadFailed) return;
    let cancelled = false;
    void loadLiveNoteComponent()
      .then((Comp) => {
        if (!cancelled) setLiveComp(() => Comp);
      })
      .catch(() => {
        if (!cancelled) {
          setLiveLoadFailed(true);
          showToast('编辑器没加载出来，先用普通编辑');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeNote?.id, useLiveEditor, liveComp, liveLoadFailed, showToast]);

  const lastNoticeRef = useRef<string | null>(null);
  useEffect(() => {
    if (modeInfo.notice && modeInfo.notice !== lastNoticeRef.current) {
      lastNoticeRef.current = modeInfo.notice;
      showToast(modeInfo.notice);
    } else if (!modeInfo.notice) {
      lastNoticeRef.current = null;
    }
  }, [modeInfo.notice, showToast]);

  const [located,setLocated]=useState('');
  useEffect(()=>{
    setLocated('');
    const show=(e:Event)=>{
      const {id,quote}=(e as CustomEvent).detail;
      if(id!==activeNote?.id)return;
      setInkOpen(false);
      setList(false); setSheet(null);
      if (useLiveEditor && liveEditorRef.current) {
        if (quote) liveEditorRef.current.scrollToQuote(quote);
        return;
      }
      setEditing(false); setLocated(quote??'');
      requestAnimationFrame(()=>scrollRef.current?.querySelector('[data-note-located]')?.scrollIntoView({block:'center'}));
    };
    window.addEventListener('xunye:show-line',show);
    return ()=>window.removeEventListener('xunye:show-line',show);
  },[activeNote?.id, useLiveEditor]);
  const liveReady = useLiveEditor && Boolean(liveComp);
  const reading = !liveReady && !editing && Boolean(draftBody);
  const [list, setList] = useState(false);
  const [sheet, setSheet] = useState<'sources' | 'versions' | 'convert' | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [status, setStatus] = useState('');
  const dirty = useRef(false);
  const titleSnapshotted = useRef(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  const tools = useRef<HTMLDivElement>(null);
  const dismiss = useCallback(() => setMenuOpen(false), []);
  useDismiss(menuOpen, tools, dismiss);
  const appliedRestoreNonce = useRef(0);

  // 初始化与切换笔记 / 同步外部写入的草稿控制器（不修改只读打开的旧笔记）
  useEffect(() => {
    if (!activeNote) {
      draftCtrlRef.current?.dispose();
      draftCtrlRef.current = null;
      setDraftBody('');
      return;
    }
    const ctrl = draftCtrlRef.current;
    if (!ctrl) {
      draftCtrlRef.current = createNoteDraftController({
        noteId: activeNote.id,
        initialBody: activeNote.body,
        onCommit: ({ noteId, body, snapshot }) => {
          dirty.current = true;
          updateNoteRef.current(noteId, { body }, { snapshot });
        },
      });
      setDraftBody(activeNote.body);
      setExternalSync((prev) => ({ seq: prev.seq + 1, body: activeNote.body }));
      return;
    }
    if (ctrl.getNoteId() !== activeNote.id) {
      ctrl.switchNote(activeNote.id, activeNote.body);
      setDraftBody(activeNote.body);
      setExternalSync((prev) => ({ seq: prev.seq + 1, body: activeNote.body }));
      return;
    }
    if (ctrl.syncExternal(activeNote.body)) {
      setDraftBody(activeNote.body);
      setExternalSync((prev) => ({ seq: prev.seq + 1, body: activeNote.body }));
    }
  }, [activeNote?.id, activeNote?.body]);

  // 注册全局 flush 与组件卸载兜底写回（visibilitychange / pagehide / beforeunload 统一由 XunyeContext 托管，避免双监听竞态）
  useEffect(() => {
    const flushNow = (reason: NoteFlushReason) => {
      draftCtrlRef.current?.flush(reason);
    };
    const unregister = registerNoteDraftFlusher(flusherId, flushNow);
    return () => {
      unregister();
      draftCtrlRef.current?.dispose();
      draftCtrlRef.current = null;
    };
  }, [flusherId]);

  useEffect(() => {
    if (!positionRef) return;
    positionRef.current = {
      capture() {
        if (liveReady && liveEditorRef.current) {
          const pos = liveEditorRef.current.capturePosition();
          return pos ? { ...pos, live: true } : null;
        }
        return null;
      },
      restore(pos) {
        if (liveReady && liveEditorRef.current) {
          liveEditorRef.current.restorePosition(pos);
          return true;
        }
        return false;
      },
    };
    return () => {
      if (positionRef) positionRef.current = null;
    };
  }, [positionRef, liveReady]);

  useEffect(() => {
    setEditing(false); setSheet(null); setMenuOpen(false); setList(false);
    setInkOpen(shouldOpenInkByDefault(activeNote, liveInk(ws)));
    setInkSaveError('');
    setPenPrompt(false);
    titleSnapshotted.current = false;
  }, [activeNotebookId, activeNote?.id]);
  useEffect(() => {
    if (restoreEdit && restoreEdit.nonce > appliedRestoreNonce.current && activeNote) {
      setList(false);
      setSheet(null);
      if (liveReady && liveEditorRef.current) {
        appliedRestoreNonce.current = restoreEdit.nonce;
        liveEditorRef.current.restorePosition(restoreEdit);
        return;
      }
      setEditing(true);
    }
  }, [restoreEdit, activeNote?.id, liveReady]);
  useEffect(() => {
    if (liveReady || !editing || !restoreEdit || restoreEdit.nonce <= appliedRestoreNonce.current) return;
    const field = editor.current;
    if (!field || field.hidden) return;
    appliedRestoreNonce.current = restoreEdit.nonce;
    const len = field.value.length;
    const start = Math.min(Math.max(0, restoreEdit.selStart), len);
    const end = Math.min(Math.max(start, restoreEdit.selEnd), len);
    field.focus({ preventScroll: true });
    try {
      field.setSelectionRange(start, end);
    } catch {
      // 忽略无法恢复的选区异常
    }
    field.scrollTop = restoreEdit.scrollTop;
  }, [liveReady, editing, restoreEdit]);
  useEffect(() => {
    let timer = 0;
    const failed = () => {
      clearTimeout(timer); dirty.current = true; setStatus('保存失败，请保留此页');
    };
    const written = () => {
      if (!dirty.current) return;
      dirty.current = false; clearTimeout(timer); setStatus('已保存在本机');
      timer = window.setTimeout(() => setStatus(''), 2000);
    };
    window.addEventListener('xunye:notes-written', written);
    window.addEventListener('xunye:notes-write-failed', failed);
    return () => {
      window.removeEventListener('xunye:notes-written', written);
      window.removeEventListener('xunye:notes-write-failed', failed);
      clearTimeout(timer);
    };
  }, []);
  const edit = (action?: LiveFormatAction) => {
    if (liveReady && liveEditorRef.current) {
      if (action) liveEditorRef.current.applyFormat(action);
      else liveEditorRef.current.focus();
      return;
    }
    setEditing(true);
    requestAnimationFrame(() => {
      const field = editor.current;
      if (!field) return;
      field.focus({ preventScroll:true });
      if (!action) return;
      if (action === 'undo' || action === 'redo') { document.execCommand(action); return; }
      const { selectionStart: start, selectionEnd: end, value } = field;
      const line = action === 'heading' || action === 'list';
      const from = line ? value.lastIndexOf('\n', start - 1) + 1 : start;
      const selected = value.slice(from, end);
      const prefix = action === 'heading' ? '## ' : '- ';
      const inserted = line ? selected.split('\n').map(s => s.startsWith(prefix)
        ? s.slice(prefix.length) : prefix + s.replace(/^#{1,4}\s+/, '')).join('\n') : action + selected + action;
      field.setSelectionRange(from, end);
      if (document.execCommand('insertText', false, inserted) && !line) {
        field.setSelectionRange(start + action.length, end + action.length);
      }
    });
  };
  const entries = activeNote?.entries ?? [];
  const versions = activeNote?.versions ?? [];
  const lineage = activeNote
    ? (ws.sourceLineage ?? []).filter((item) => item.noteId === activeNote.id)
    : [];

  useEffect(() => {
    if (!autoSheet && (!ws.activeNoteId || !notes.some((n) => n.id === ws.activeNoteId)) && notes.length > 0) {
      mutateWs((prev) => ({ ...prev, activeNoteId: prev.notes[0].id }));
    }
  }, [autoSheet,ws.activeNoteId, notes, mutateWs]);

  const handleExport = () => {
    if (!activeNote) return;
    flushAllNoteDrafts('external-write');
    const body = draftCtrlRef.current?.getDraft() ?? activeNote.body;
    const name = (activeNote.title.trim() || '未命名笔记').replace(/[\\/:*?"<>|]/g, '_');
    downloadText(`${name}.md`, serializeNote({ ...activeNote, body }));
  };

  const handleExportPdf = async () => {
    if (exportingPdf) return;
    flushAllNoteDrafts('external-write');
    const draftOverride =
      activeNote && draftCtrlRef.current?.getNoteId() === activeNote.id
        ? { noteId: activeNote.id, body: draftCtrlRef.current.getDraft() }
        : null;
    const effectiveNotes = draftOverride
      ? ws.notes.map((n) => (n.id === draftOverride.noteId ? { ...n, body: draftOverride.body } : n))
      : ws.notes;
    const inkRows = liveInk(ws);
    const noteIds = new Set(effectiveNotes.map((n) => n.id));
    const hasText = effectiveNotes.some((n) => (n.body ?? '').trim().length > 0);
    const hasInk = inkRows.some(
      (row) => row.key.startsWith('ink:') && noteIds.has(row.key.slice(4)) && row.value.strokes.length > 0,
    );
    if (!hasText && !hasInk) {
      showToast('这本还没有写下文字笔记或手写页，记一笔就能导出整本 PDF');
      return;
    }
    setExportingPdf(true);
    try {
      const { collectNotebookPdfInput, exportNotebookPdf } = await import('../../lib/notebookPdfExport');
      const input = collectNotebookPdfInput(activeNotebook, ws, inkRows, draftOverride);
      const result = await exportNotebookPdf(input, {
        loadKatex: loadRenderer,
        loadStrokeSvgPath: () => import('../InkPad').then((m) => m.strokeSvgPath),
      });
      if (!result.ok && result.message) showToast(result.message);
    } catch {
      showToast('整本 PDF 未能生成，请稍后重试');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleDelete = () => {
    if (!activeNote) return;
    flushAllNoteDrafts('external-write');
    if (window.confirm(`确定删除笔记《${activeNote.title.trim() || '未命名笔记'}》吗？`)) {
      deleteNote(activeNote.id);
    }
  };

  const handleConvert = async () => {
    if (!activeNote || converting) return;
    flushAllNoteDrafts('external-write');
    setConverting(true);
    try {
      await convertNoteToSource(activeNote.id);
    } finally {
      setConverting(false);
    }
  };

  const handleToggleEditorMode = () => {
    flushAllNoteDrafts('switch-panel');
    if (useLiveEditor) {
      writeNoteEditorPref('plain');
      setStoredEditorPref('plain');
      setEditing(true);
      requestAnimationFrame(() => editor.current?.focus({ preventScroll: true }));
    } else {
      setLiveLoadFailed(false);
      writeNoteEditorPref('live');
      setStoredEditorPref('live');
      if (draftBody.length > 50_000) {
        showToast('笔记较长，已切换为普通编辑');
      }
    }
  };

  const handleUnresolvedSource = useCallback(
    (_pill: NoteMetaPill) => {
      setSheet('sources');
    },
    [],
  );

  const handleLiveLocalEdit = useCallback((nextBody: string) => {
    const ctrl = draftCtrlRef.current;
    const next = ctrl ? ctrl.onEdit(nextBody) : nextBody;
    setDraftBody(next);
  }, []);

  const handleLiveFocus = useCallback(() => {
    draftCtrlRef.current?.onFocus();
  }, []);

  const handleLiveBlur = useCallback(() => {
    draftCtrlRef.current?.onBlur();
  }, []);

  const handleLiveBoundaryError = useCallback(() => {
    setLiveLoadFailed(true);
    showToast('编辑器没加载出来，先用普通编辑');
  }, [showToast]);

  const sourceCount = entries.reduce((n,e) => n + (e.sourceRefs?.length ?? 0),0);
  const hasAi = entries.some(e => e.provenance === 'live_ai') || /【(?:AI 整理|生成内容 · AI 生成)/.test(draftBody);
  const actions = [
    ['undo','撤销','↶'], ['redo','重做','↷'], ['heading','正文与小标题','正文⌄'],
    ['**','粗体','B'], ['*','斜体','I'], ['list','列表','☷'], ['$','公式','∑'],
  ] as const;
  const formatButtons = actions.map(([key,label,icon]) =>
    <button type="button" key={key} data-format={key} aria-label={label} data-tip={label}
      onMouseDown={e=>e.preventDefault()} onClick={()=>{ dismiss(); edit(key); }}>{icon}</button>);
  const LiveNoteView = liveReady ? liveComp : null;
  const switchView = (ink: boolean) => {
    if (ink || penPrompt) {
      try { localStorage.setItem(promptKey, '1'); } catch { /* 本次隐藏 */ }
      setPenPrompt(false);
    }
    flushAllNoteDrafts('switch-panel');
    setMenuOpen(false); setSheet(null); setInkOpen(ink);
  };
  const commitInk = (value: InkDocV1) => {
    if (!activeNote || libraryApplying() || !mayPersist()) {
      showToast('正在切换学习本，请稍后再写');
      return false;
    }
    dirty.current = true;
    setInkSaveError('');
    mutateWs(prev => {
      const next = changeNoteInk(prev, activeNote.id, value);
      // 提笔即写，和现有自动保存使用相同的事务、跨标签冲突保护和恢复流程。
      void saveInkWorkspace(prev, next, activeNote.id, activeNotebookId)
        .catch(() => {
          const msg = '手写稿没存上，先别关页面，建议下载这个学习本的备份';
          setInkSaveError(msg);
          showToast(msg);
        });
      return next;
    });
    return true;
  };
  return (
    <section ref={page} className={coachLeft ? 'notes-page notes-page--coach' : 'notes-page'} aria-label="笔记"
      data-ink-view={inkOpen || undefined}>
      {!coachLeft ? (
        <header className="panel-head">
          <div className="crumb">
            <button type="button" onClick={beside ? onSplit : () => ensureTab('qa')}>复习</button>
            <IconChevronRight size={16} />
            <button type="button" onClick={() => setList(true)}>笔记</button>
          </div>
          <div className="notes-head-actions">
            <button
              type="button"
              className="notes-pdf-btn"
              data-notes-export-pdf
              disabled={exportingPdf}
              aria-label="导出整本 PDF"
              data-tip="把这本里的笔记和手写稿导出成可打印的 PDF"
              onClick={() => void handleExportPdf()}
            >
              <IconDownload size={14} />
              <span>{exportingPdf ? '准备中…' : '导出整本 PDF'}</span>
            </button>
            {onSplit && <button type="button" className="icon-btn side-close" onClick={onSplit}
              aria-label={beside ? '关闭并排' : '在右侧打开'} data-tip={beside ? '返回复习卡' : '边看笔记边提问'}>
              {beside ? <IconClose size={17}/> : <span aria-hidden="true">↗</span>}
            </button>}
          </div>
        </header>
      ) : (
        <div className="coach-notes-subbar">
          {notes.length > 1 || list ? (
            <button type="button" className="btn-link" data-coach-note-list onClick={() => setList((v) => !v)}>
              {list ? '返回当前笔记' : `全部笔记（${notes.length}）`}
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            className="btn-link notes-pdf-subbtn"
            data-notes-export-pdf
            disabled={exportingPdf}
            aria-label="导出整本 PDF"
            data-tip="把这本里的笔记和手写稿导出成可打印的 PDF"
            onClick={() => void handleExportPdf()}
          >
            <IconDownload size={13} />
            <span>{exportingPdf ? '准备中…' : '导出整本 PDF'}</span>
          </button>
        </div>
      )}
      {list || !activeNote ? (
        <div className="tab-scroll note-list">
          <button type="button" className="btn" onClick={createNote}><IconPlus size={16}/>新笔记</button>
          {notes.map(note => <button key={note.id} type="button" className="note-choice" onClick={() => {
            flushAllNoteDrafts('switch-note');
            mutateWs(prev=>({...prev,activeNoteId:note.id})); setList(false); setSheet(null);
          }}><span>{note.title.trim() || '未命名笔记'}</span><time className="t-meta">{formatDate(note.updatedAt)}</time></button>)}
        </div>
      ) : <>
        <div className="note-heading">
          <input className="note-title" placeholder="新笔记" aria-label="笔记标题" value={activeNote.title}
            onFocus={()=>{titleSnapshotted.current=false;}}
            onBlur={()=>{titleSnapshotted.current=false;}}
            onChange={e=>{
              const takeSnapshot=!titleSnapshotted.current;
              titleSnapshotted.current=true;
              dirty.current=true;
              updateNote(activeNote.id,{title:e.target.value},{snapshot:takeSnapshot});
            }} />
          {status && <span className="note-status t-meta" role="status" data-error={status.startsWith('保存失败')}>{status}</span>}
          <div className="ink-switch" role="group" aria-label="笔记视图">
            <button type="button" aria-pressed={!inkOpen} onClick={() => switchView(false)}>文字</button>
            <button type="button" aria-pressed={inkOpen} data-ink-open onClick={() => switchView(true)}>
              手写{activeNote.inkMeta && !inkOpen && <i aria-label="已有手写稿" />}</button>
          </div>
          <button className="icon-btn" aria-label="删除笔记" data-tip="删除前需要确认" onClick={handleDelete}><IconTrash size={16}/></button>
        </div>
        {penPrompt && !inkOpen && <div className="ink-prompt">
          检测到触控笔，切换手写？
          <button type="button" className="btn-link" onClick={() => switchView(true)}>切换</button>
          <button type="button" className="btn-link" onClick={() => switchView(false)}>暂不</button>
        </div>}
        {inkOpen && <LiveNoteErrorBoundary onError={() => {
          setInkOpen(false); showToast('手写工具未能加载，请联网刷新后重试');
        }}>
          <Suspense fallback={<p className="t-meta" role="status">正在打开草稿纸…</p>}>
            <InkPad key={activeNotebookId + ':' + activeNote.id}
              value={liveInk(ws).find(row => row.key === 'ink:' + activeNote.id)?.value}
              dark={theme === 'dark'} notice={inkSaveError || undefined} onChange={commitInk} notify={showToast}/>
          </Suspense>
        </LiveNoteErrorBoundary>}
        <div className="notes-toolbar" role="toolbar" aria-label="笔记工具">
          {formatButtons}
          <div className="notes-toolbar-end">
            <button
              type="button"
              className="note-editor-toggle"
              data-note-editor-toggle
              data-editor-mode={useLiveEditor ? 'live' : 'plain'}
              aria-pressed={!useLiveEditor}
              aria-label={useLiveEditor ? '切换到源码编辑' : '切换到实时预览编辑'}
              data-tip={useLiveEditor ? '切换到源码编辑' : '切换到实时预览编辑'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleToggleEditorMode}
            >
              {useLiveEditor ? '源码' : '预览'}
            </button>
            <div className="notes-tools" ref={tools}>
              <button type="button" aria-label="笔记选项" aria-expanded={menuOpen} data-note-menu
                onClick={()=>setMenuOpen(!menuOpen)}><IconMore size={18}/></button>
              {menuOpen && <div className="popover menu">
                <div className="small-format">{formatButtons}</div>
                <button type="button" className="menu-item" onClick={()=>{dismiss(); handleExport();}}>导出 Markdown</button>
                <button type="button" className="menu-item" data-notes-menu-export-pdf onClick={()=>{dismiss(); void handleExportPdf();}}>导出整本 PDF</button>
                <button type="button" className="menu-item" onClick={()=>{dismiss(); setSheet('versions');}}>历史版本</button>
                <button type="button" className="menu-item" onClick={()=>{dismiss(); setSheet('convert');}}>转为资料</button>
              </div>}
            </div>
          </div>
        </div>
        {modeInfo.notice && (
          <div className="note-editor-notice t-meta" role="status" data-note-fallback={modeInfo.fallbackReason ?? ''}>
            {modeInfo.notice}
          </div>
        )}
        <div
          className="note-writing"
          data-note-editor-active={liveReady ? 'live' : 'plain'}
          onMouseUp={liveReady ? undefined : onMouseUp}
        >
          {LiveNoteView ? (
            <LiveNoteErrorBoundary key={`eb-${activeNote.id}`} onError={handleLiveBoundaryError}>
              <LiveNoteView
                ref={liveEditorRef}
                noteId={activeNote.id}
                initialValue={draftBody}
                externalSync={externalSync}
                entries={entries}
                onLocalEdit={handleLiveLocalEdit}
                onFocus={handleLiveFocus}
                onBlur={handleLiveBlur}
                onOpenSource={openNoteSource}
                onUnresolvedSource={handleUnresolvedSource}
              />
            </LiveNoteErrorBoundary>
          ) : (
            <>
              {reading && <div className="tab-scroll read-note" ref={scrollRef} onScroll={onScroll} tabIndex={0}
                role="textbox" aria-readonly="true" aria-label="阅读笔记" onClick={() => {
                  if (window.getSelection()?.isCollapsed !== false) edit();
                }} onKeyDown={e => {if (e.key === 'Enter') edit();}}>
                {located ? <div className="note-reading" style={{whiteSpace:'pre-wrap'}}>
                  {draftBody.includes(located)?<>
                    {draftBody.slice(0,draftBody.indexOf(located))}<span data-note-located>{located}</span>
                    {draftBody.slice(draftBody.indexOf(located)+located.length)}
                  </>:<><p data-note-located>笔记已修改，当时写的是：{located}</p>{draftBody}</>}
                </div>:<NoteReading body={readingBody(draftBody,entries)} />}
              </div>}
              <textarea key={activeNote.id} ref={editor} className="note-body t-body" hidden={reading}
                aria-label="笔记正文" placeholder="写下你的想法…" value={draftBody}
                onFocus={()=>{setEditing(true); draftCtrlRef.current?.onFocus();}}
                onBlur={()=>{draftCtrlRef.current?.onBlur(); setEditing(false);}}
                onChange={e=>{
                  const ctrl = draftCtrlRef.current;
                  const next = ctrl ? ctrl.onEdit(e.target.value) : e.target.value;
                  setDraftBody(next);
                }} />
            </>
          )}
        </div>
        <div className="note-sheet" hidden={!sheet}>
          <button type="button" className="btn-link" onClick={()=>setSheet(null)}>收起</button>
          <div hidden={sheet !== 'sources'}>
            {entries.length > 0 && (
              <section className="note-entries" aria-label="笔记出处条目">
                <div className="note-section-head">
                  <h3 className="note-section-title">出处</h3>
                  <span className="t-meta">
                    <span className="mono">{entries.length}</span> 条
                  </span>
                </div>
                <ul className="note-entry-list">
                  {entries.map((entry) => (
                    <li
                      key={entry.id}
                      className={`note-entry note-entry--${entry.kind}`}
                      data-entry-kind={entry.kind}
                    >
                      <div className="note-entry-head">
                        <span className={entryTagClass(entry.kind)}>
                          {entry.provenance === 'live_ai' ? 'AI 生成' : studyNotice(entryKindLabel(entry))}
                        </span>
                      </div>
                      <details className="note-entry-detail" open={sheet === 'sources'}>
                        <summary className="t-meta">{entry.sourceRefs?.length ? entry.sourceRefs.length + ' 处原文' : '记录'}</summary>
                        <p className="t-meta">{entryOriginText(entry)} · {formatDateTime(entry.createdAt)}</p>
                        {entry.generation && <p className="t-meta">{studyNotice(entry.generation.label)} {entry.generation.model}</p>}
                      {entry.kind === 'handwritten' && (
                        <p className="note-entry-text">{entry.text || '（手写内容见上方正文）'}</p>
                      )}
                      {entry.kind === 'citation' && (
                        <p className="note-entry-text">{entry.text}</p>
                      )}
                      {entry.kind === 'hypothesis' && entry.hypothesis && (
                        <>
                          <dl className="note-entry-hypo">
                            <div>
                              <dt>条件</dt>
                              <dd>{entry.hypothesis.conditionText}</dd>
                            </div>
                            <div>
                              <dt>原记录</dt>
                              <dd>{entry.hypothesis.originalText}</dd>
                            </div>
                            <div>
                              <dt>
                                {entry.hypothesis.isHypothesis === false ? '当前值' : '假设值'}
                              </dt>
                              <dd>{entry.hypothesis.hypothesisText}</dd>
                            </div>
                            <div>
                              <dt>计算器版本</dt>
                              <dd className="mono">{entry.hypothesis.calculatorVersion}</dd>
                            </div>
                          </dl>
                          <p className="note-entry-text">{entry.text}</p>
                        </>
                      )}
                      {entry.kind === 'generated' && (
                        <>
                          <p className="note-entry-gen-meta t-meta">
                            来自
                            {studyNotice(entry.generation?.label ??
                              generationLabel(entry.provenance, entry.generation?.model))}
                            {entry.prompt ? ` · 提问：${entry.prompt}` : ''}
                          </p>
                          <p className="note-entry-text">{entry.text}</p>
                        </>
                      )}
                      {entry.sourceRefs && entry.sourceRefs.length > 0 && (
                        <div className="note-entry-sources">
                          {entry.sourceRefs.map((ref, index) => (
                            <button
                              key={`${ref.notebookId}-${ref.sourceId}-${ref.revisionId}-${index}`}
                              type="button"
                              className="btn-link note-source-link note-source-detail"
                              onClick={() => openNoteSource(ref)}
                              data-tip="回到原出处（含旧版与跨本）"
                            >
                              看原出处：{formatSourceVersionLabel(ref)}
                              {entry.provenance === 'live_ai' && entry.origin === 'answer' && ref.quote &&
                                (entry.sourceRefs?.length ?? 0) > 1 && ` · “${ref.quote.slice(0, 32)}${ref.quote.length > 32 ? '…' : ''}”`}
                            </button>
                          ))}
                        </div>
                      )}
                      </details>
                    </li>
                  ))}
                </ul>
              </section>
            )}

          </div>
          <div hidden={sheet !== 'versions'}>
            {!versions.length && <p>还没有旧版</p>}
            {versions.length > 0 && (
              <section className="note-versions" aria-label="笔记旧版">
                <div className="note-section-head">
                  <h3 className="note-section-title">旧版保留</h3>
                  <span className="t-meta">
                    <span className="mono">{versions.length}</span> 版
                  </span>
                </div>
                <ul className="note-version-list">
                  {[...versions].reverse().map((version) => (
                    <li key={version.version} className="note-version-row">
                      <div className="note-version-head">
                        <span className="tag tag-sunken mono">v{version.version}</span>
                        <span className="t-meta">{version.reason}</span>
                        <span className="t-meta mono">{formatDateTime(version.savedAt)}</span>
                        <button
                          type="button"
                          className="btn-link"
                          onClick={() => restoreNoteVersion(activeNote.id, version.version)}
                        >
                          恢复此版（先留当前）
                        </button>
                      </div>
                      <p className="note-version-snippet t-meta">
                        {version.title.trim() || '未命名笔记'} ·{' '}
                        {(version.body || '').slice(0, 80) || '（空）'}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            )}

          </div>
          <div hidden={sheet !== 'convert'}>
            <section className="note-source-convert" aria-label="转为学习资料">
              <div className="note-section-head">
                <h3 className="note-section-title">资料</h3>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void handleConvert()}
                  disabled={converting || !draftBody.trim()}
                  data-tip="把当前笔记转为当前学习本内的一份新资料，并记录上游"
                >
                  {converting ? '转换中…' : '转为资料'}
                </button>
              </div>
              <p className="t-meta">
                存成一份固定副本，之后改笔记不会跟着变。上游笔记与来源版本会记录在案，并拒绝直接或间接循环引用。
              </p>
              {lineage.length > 0 && (
                <ul className="note-lineage-list">
                  {lineage.map((item) => {
                    const upstreamNotes = item.upstreamNoteIds
                      .map((id) => notes.find((note) => note.id === id)?.title.trim() || '未命名笔记')
                      .map((title) => `《${title}》`);
                    const upstreamSources = item.upstreamSources.map(
                      (ref) => `《${ref.docTitle}》v${ref.revisionNo ?? 1}`,
                    );
                    return (
                      <li key={item.sourceId} className="note-lineage-row t-meta">
                        <div>
                          已转为来源《{item.docTitle}》 · 上游笔记{' '}
                          <span className="mono">{item.upstreamNoteIds.length}</span> 项 · 上游资料{' '}
                          <span className="mono">{item.upstreamSources.length}</span> 项
                        </div>
                        {upstreamNotes.length > 0 && (
                          <div className="note-lineage-detail">
                            上游笔记：{upstreamNotes.join('、')}
                          </div>
                        )}
                        {upstreamSources.length > 0 && (
                          <div className="note-lineage-detail">
                            上游资料：{upstreamSources.join('、')}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </div>
        <button className="note-footer" data-note-sources aria-expanded={sheet==='sources'}
          onClick={()=>setSheet(sheet==='sources'?null:'sources')}>
          {sourceCount} 处出处{hasAi && ' · 含 AI 生成内容'}<IconChevronRight size={14}/>
        </button>
      </>}
    </section>
  );
}
