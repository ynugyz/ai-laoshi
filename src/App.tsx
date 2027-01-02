import {ChapterPanel,StudyPanel} from './components/ChapterPanel';
import {FirstLesson} from './components/FirstLesson';
import {usePreference} from './lib/preferences';
import {CourseHome} from './components/CourseHome';
import {OrganizeDialog} from './components/OrganizeDialog';
import {SelectionBar} from './components/SelectionBar';
import { useContextActions } from './components/ContextChips';
import {NOTE_JUMP} from './lib/noteSource';
import { importDirectory } from './lib/folderImport';
import { FolderProgress } from './components/FolderProgress';
import { SettingsDialog } from './components/SettingsDialog';
import { Tip } from './components/Tip';
import { PanelToggle } from './components/PanelToggle';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { coachOn, stage as coachStageOf } from './lib/coach';
import {
  COACH_LEFT_FLASH_EVENT,
  computeCoachDeskLayout,
  readCoachDeskPrefs,
  subscribeCoachDesk,
  toggleCoachDeskPrefs,
  toggleMediumSide,
  writeCoachDeskPrefs,
  type CoachDeskController,
  type CoachDeskSide,
  type CoachLeftTab,
} from './lib/coachDesk';
import { readView, subscribeView, writeView } from './lib/view';
import {
  computeLayout,
  splitLayout,
  openKindTabState,
  effectivePanels,
  nextPanelPrefs,
  normalizePanels,
  nudgePrefs,
  RESIZE_STEP,
  resetSidePref,
  resizeBounds,
  resizePrefs,
  workbenchMode,
  type PanelTarget,
} from './lib/workbench';
import { isShortcutIntent, pickEscapeLayer, resolveShortcut } from './lib/shortcuts';
import {
  enterQuizIsolation,
  exitQuizIsolation,
  pauseAllQuizAudio,
  resolveQuizGlobalKey,
} from './lib/quizIsolation';
import { isEditableElement } from './lib/focusReturn';
import { formatViewportCssVars, resolveViewportFrame } from './lib/mobileViewport';
import { XunyeProvider, useXunye } from './state/XunyeContext';
import { requestGuidedTourDismiss } from './lib/guidedTour';
import { blankHome } from './lib/home';
import { TopBar } from './components/TopBar';
import { LeftPanel } from './components/LeftPanel';
import { CoachLeft } from './components/CoachLeft';
import { CenterWorkbench } from './components/CenterWorkbench';
import { RightPanel } from './components/RightPanel';
import { CommandPalette } from './components/CommandPalette';
import { QuizOverlay } from './components/QuizOverlay';
import { splitImageFiles } from './lib/qaImages';
import { DRAFT_DRAG_EVENT, DRAFT_DROP_EVENT, isLinkLikeDrag, routeFileDrop } from './lib/draftDrop';
import { CoursePackDialog } from './components/CoursePackDialog';
import { openCourseDialog } from './lib/coursePack';
import { QaConsentDialog } from './components/QaConsentDialog';
import { ImportRevisionDialog } from './components/ImportRevisionDialog';

// 文件拖放由窗口统一接收，移动选中的文本仍交给编辑器处理。
function useFileDrop() {
  const { imageDraft } = useXunye();
  const { ready, quiz, qaConsent, importConflict, importing, importFiles, showToast, activeNotebookId } = useXunye();
  const [dropping, setDropping] = useState(false);
  const blocked = !ready || Boolean(quiz || qaConsent || importConflict);
  useEffect(() => {
    let depth = 0;
    const setDraftDrag = (active: boolean) => {
      window.dispatchEvent(new CustomEvent(DRAFT_DRAG_EVENT, { detail: { active } }));
    };
    const reset = () => { depth = 0; setDropping(false); setDraftDrag(false); };
    const hasDraftDrop = () => Boolean(document.querySelector('[data-draft-drop]:not([data-disabled="true"])'));
    const inAskArea = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest('[data-coach-ask], [data-coach-ask-panel], .qa-inputbar'));
    const hasFiles = (event: DragEvent) => {
      const data = event.dataTransfer;
      return data && (Array.from(data.types).includes('Files') || data.files.length ||
        Array.from(data.items).some(item => item.kind === 'file'));
    };
    const hasLinkPayload = (event: DragEvent) => {
      const types = Array.from(event.dataTransfer?.types ?? []);
      return isLinkLikeDrag(types);
    };
    const isImageOnlyDrag = (event: DragEvent) => {
      const items = Array.from(event.dataTransfer?.items ?? []).filter(i => i.kind === 'file');
      if (!items.length) return true;
      return items.every(i => !i.type || i.type.startsWith('image/'));
    };
    const enter = (event: DragEvent) => {
      const files = hasFiles(event);
      const draftLink = !files && hasDraftDrop() && !inAskArea(event.target) && hasLinkPayload(event);
      if (!files && !draftLink) return;
      event.preventDefault();
      if (blocked) return;
      depth++;
      if (draftLink || (hasDraftDrop() && !inAskArea(event.target) && isImageOnlyDrag(event))) {
        setDropping(false);
        setDraftDrag(true);
      } else {
        setDraftDrag(false);
        setDropping(true);
      }
    };
    const over = (event: DragEvent) => {
      const files = hasFiles(event);
      const draftLink = !files && hasDraftDrop() && !inAskArea(event.target) && hasLinkPayload(event);
      if (!files && !draftLink) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = blocked ? 'none' : 'copy';
      if (blocked) return;
      if (draftLink || (hasDraftDrop() && !inAskArea(event.target) && isImageOnlyDrag(event))) {
        setDropping(false);
        setDraftDrag(true);
      } else {
        setDraftDrag(false);
        setDropping(true);
      }
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) {
        setDropping(false);
        setDraftDrag(false);
      }
    };
    const drop = (event: DragEvent) => {
      const target = event.target;
      const types = Array.from(event.dataTransfer?.types ?? []);
      const filesPresent = hasFiles(event);
      const draftActive = hasDraftDrop();
      const overAsk = inAskArea(target);
      const draftLink = !filesPresent && draftActive && !overAsk && isLinkLikeDrag(types);
      reset();
      if (!filesPresent && !draftLink) return;
      event.preventDefault();
      event.stopPropagation();
      if (blocked || document.querySelector('dialog[open]')) return;
      const files = Array.from(event.dataTransfer?.files ?? []);
      const entries = Array.from(event.dataTransfer?.items ?? []).map(item => item.webkitGetAsEntry?.()).filter((entry): entry is FileSystemEntry => !!entry);
      if (entries.some(entry => entry.isDirectory)) {
        if (importing) return showToast('正在导入上一份资料，请稍后再试。');
        return importDirectory(entries);
      }
      const { images, docs } = splitImageFiles(files);
      const routed = routeFileDrop({ images, docs, hasDraftDrop: draftActive, inAskArea: overAsk, types });
      if (routed.linkBlocked) {
        showToast('没收到图片，请在聊天里右键复制，再按 Ctrl+V');
        return;
      }
      if (routed.draftImage) {
        window.dispatchEvent(new CustomEvent(DRAFT_DROP_EVENT, {
          detail: { file: routed.draftImage, extra: routed.multiImageNotice },
        }));
      }
      if (routed.askImages.length) void imageDraft.add(routed.askImages);
      if (routed.docs.length) {
        if (importing) return showToast('正在导入上一份资料，请稍后再试。');
        const json = routed.docs.filter(f => /\.json$/i.test(f.name) || f.type === 'application/json');
        if (json.length === 1) openCourseDialog('import', json[0]);
        else if (json.length > 1) showToast('课程包或备份请一次拖入一份');
        const sources = routed.docs.filter(f => !json.includes(f));
        if (sources.length) void importFiles(sources);
      }
    };
    reset();
    window.addEventListener('dragenter', enter, true);
    window.addEventListener('dragover', over, true);
    window.addEventListener('dragleave', leave, true);
    window.addEventListener('drop', drop, true);
    window.addEventListener('blur', reset);
    window.addEventListener('dragend', reset);
    return () => {
      window.removeEventListener('dragenter', enter, true);
      window.removeEventListener('dragover', over, true);
      window.removeEventListener('dragleave', leave, true);
      window.removeEventListener('drop', drop, true);
      window.removeEventListener('blur', reset);
      window.removeEventListener('dragend', reset);
    };
  }, [activeNotebookId, blocked, importing, importFiles, showToast, imageDraft.add]);
  return dropping && !blocked;
}

function Shell() {
  useContextActions();
  const dropping = useFileDrop();
  const ctx = useXunye();
  const {
    ready,
    viewport,
    ws,
    mutateWs,
    drawer,
    setDrawer,
    leftView,
    backToList,
    paletteOpen,
    setPaletteOpen,
    closeQuiz,
    openQuiz,
    toggleTheme,
    ensureTab,
    quiz,
    toast,
    activeNotebookId,
  } = ctx;

  const [catalog,setCatalog]=useState(false);
  const [studyPanel,openStudyPanel]=useState<CoachLeftTab>();
  const [help, setHelp] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const tourOpenRef = useRef(false);
  tourOpenRef.current = tourOpen;
  const [tabHost, setTabHost] = useState<HTMLDivElement | null>(null);
  const [tabRequest, setTabRequest] = useState(0);
  const phone = viewport.width <= 600;
  const currentKind = ws.tabs.find(tab => tab.id === ws.activeTabId)?.kind;
  const reviewActive = !drawer && currentKind && ['cards','graph','outline','lecture','compare','reports',
    'handout','infographic','video','exercise','discover'].includes(currentKind);
  const mode = workbenchMode(viewport.width);
  const panels = normalizePanels(ws.panels);
  const visiblePanels = effectivePanels(panels);
  const reading = leftView.mode !== 'list';
  const [split, setSplit] = usePreference<{ book: string; tab: string; previous: string; reader?:string } | null>('split',activeNotebookId,null);
  const beside = split?.book === activeNotebookId && currentKind === 'qa' && mode === 'three'
    ? ws.tabs.find(tab => tab.id === split.tab) : undefined;
  useEffect(() => { if (ready && mode==='three' && !beside && split) setSplit(null); }, [ready, mode, beside, split, setSplit]);
  // A reading pane has a different width budget from the file list. Restore
  // its section with the split, without counting a fresh hint or trapping Back.
  const activeSplit=useRef('')
  useLayoutEffect(()=>{
    if(!ready||!beside||!split){activeSplit.current='';return}
    const key=activeNotebookId+'#'+beside.id
    const doc=leftView.mode==='reader'?leftView.docId:undefined
    if(activeSplit.current!==key){
      activeSplit.current=key
      if(split.reader&&!doc){
        const node=ws.guide?.nodes.find(n=>n.spans[0]?.docId===split.reader)
        if(node){ctx.followSection(node,true);return}
      }
    }
    if(doc!==split.reader)setSplit({...split,reader:doc})
  },[ready,activeNotebookId,beside,split,leftView,ws.guide,ctx.followSection,setSplit])
  const view = useSyncExternalStore(subscribeView, readView);
  const sideTab = beside;
  // 空本或导师态只改变当前布局，不持久化折叠偏好。切换工作台或导入后自动恢复原栏宽与面板状态。
  const landing = catalog||currentKind==='qa' && !reading && !sideTab && blankHome(ws,ctx.docs);
  const coachMode = !catalog&&currentKind==='qa' && !sideTab && (
    (view === 'coach' && blankHome(ws, ctx.docs)) ||
    coachOn(view, ws.guide, ws.qaTurns.length > 0)
  );
  const coachStep = coachMode && Boolean(ws.guide && !ws.guide.paused && coachStageOf(ws.guide) === 'step');
  const deskPrefs = useSyncExternalStore(subscribeCoachDesk, readCoachDeskPrefs);
  const [mediumSide, setMediumSide] = useState<CoachDeskSide | null>(null);
  const defaultLeftTab: CoachLeftTab = ws.notes.length ? 'notes' : 'source';
  const [chosenLeftTab, setCoachLeftTab] = usePreference<CoachLeftTab|undefined>('left',activeNotebookId,undefined);
  const coachLeftTab = chosenLeftTab ?? defaultLeftTab;
  const [leftFromCitation, setLeftFromCitation] = useState(false);
  const [askHost, setAskHost] = useState<HTMLDivElement | null>(null);
  const [leftRailFlash, setLeftRailFlash] = useState(false);
  const lastExplicitNonceRef = useRef<number>(leftView.nonce ?? 0);
  const deskLayout = computeCoachDeskLayout(viewport.width, deskPrefs, mediumSide);
  const coachDeskActive = coachStep && deskLayout.enabled;
  useLayoutEffect(() => {
    setLeftFromCitation(false);
  }, [activeNotebookId, coachDeskActive]);
  const packedLesson = coachDeskActive && !!ws.study?.pack?.ptpack;
  const coachDeskWide = coachDeskActive && deskLayout.band !== 'one';
  const showCoachLeft = coachDeskWide && deskLayout.showLeft;
  const showCoachRight = coachDeskWide && deskLayout.showRight;
  const tabletCoachDrawer = coachDeskActive && !phone && mode === 'one' && drawer === 'left';
  // 跨平板断点时保留原左栏到布局完成。若正在手写，将同一实例移入抽屉或双栏。
  const [leftBand, setLeftBand] = useState<typeof deskLayout.band | null>(null);
  const movingLeft = coachDeskActive && !phone && leftBand !== null && leftBand !== deskLayout.band;
  useLayoutEffect(() => {
    const writing = movingLeft && document.querySelector('.coach-left-notes:not([hidden]) .ink-paper');
    if (writing && deskLayout.band === 'one') setDrawer('left');
    if (writing && deskLayout.band === 'two') setMediumSide('left');
    setLeftBand(showCoachLeft || tabletCoachDrawer || writing ? deskLayout.band : null);
  }, [movingLeft, deskLayout.band, showCoachLeft, tabletCoachDrawer, setDrawer]);

  useEffect(() => {
    if (!coachDeskActive || deskLayout.band !== 'two') setMediumSide(null);
  }, [coachDeskActive, deskLayout.band]);

  // 导师步骤态点引用角标或「看原文」时，左栏平滑切到「原文」并定位；点阅读器返回时回「笔记」
  useEffect(() => {
    if (!coachDeskActive) return;
    const explicit = leftView.mode !== 'list' && leftView.followStart === undefined;
    const nonce = leftView.nonce ?? 0;
    if (explicit && nonce !== lastExplicitNonceRef.current) {
      lastExplicitNonceRef.current = nonce;
      if(packedLesson){
        setDrawer(null);
        openStudyPanel('source');
        return;
      }
      setCoachLeftTab('source');
      setLeftFromCitation(true);
      if (deskLayout.band === 'three') {
        const cur = readCoachDeskPrefs();
        if (!cur.left) writeCoachDeskPrefs({ ...cur, left: true });
      } else if (deskLayout.band === 'two') {
        setMediumSide('left');
      }
      return;
    }
    if (leftView.mode === 'list' && leftFromCitation) {
      setLeftFromCitation(false);
      setCoachLeftTab('notes');
    }
  }, [coachDeskActive, packedLesson, deskLayout.band, leftView.mode, leftView.followStart, leftView.nonce, leftFromCitation, setCoachLeftTab, setDrawer]);

  useEffect(() => {
    let timer = 0;
    const onFlash = () => {
      setLeftRailFlash(true);
      clearTimeout(timer);
      timer = window.setTimeout(() => setLeftRailFlash(false), 900);
    };
    window.addEventListener(COACH_LEFT_FLASH_EVENT, onFlash);
    return () => {
      window.removeEventListener(COACH_LEFT_FLASH_EVENT, onFlash);
      clearTimeout(timer);
    };
  }, []);

  const toggleCoachSide = useCallback((side: CoachDeskSide) => {
    if (!coachDeskActive) return;
    if (deskLayout.band === 'three') {
      writeCoachDeskPrefs(toggleCoachDeskPrefs(readCoachDeskPrefs(), side));
    } else if (deskLayout.band === 'two') {
      setMediumSide((prev) => toggleMediumSide(prev, side));
    }
  }, [coachDeskActive, deskLayout.band]);

  const openCoachLeftTab = useCallback((tab: CoachLeftTab) => {
    if (packedLesson) { openStudyPanel(tab); return; }
    setCoachLeftTab(tab);
    if (!coachDeskActive) return;
    if (deskLayout.band === 'three') {
      const cur = readCoachDeskPrefs();
      if (!cur.left) writeCoachDeskPrefs({ ...cur, left: true });
    } else if (deskLayout.band === 'two') {
      setMediumSide('left');
    } else {
      setDrawer('left');
    }
  }, [packedLesson, coachDeskActive, deskLayout.band, setDrawer, setCoachLeftTab]);

  const openMobileNotes = useCallback(() => {
    if(packedLesson){openStudyPanel('notes');return}
    setCoachLeftTab('notes');
    setDrawer('left');
  }, [packedLesson, setDrawer, setCoachLeftTab]);

  const coachDeskController = useMemo<CoachDeskController>(() => ({
    active: coachDeskActive,
    band: deskLayout.band,
    showLeft: showCoachLeft,
    showRight: showCoachRight,
    leftTab: coachLeftTab,
    askHost: showCoachRight ? askHost : null,
    toggleSide: toggleCoachSide,
    openLeftTab: openCoachLeftTab,
    openMobileNotes,
  }), [coachDeskActive, deskLayout.band, showCoachLeft, showCoachRight, coachLeftTab, askHost, toggleCoachSide, openCoachLeftTab, openMobileNotes]);

  const explicitReading = reading && leftView.followStart === undefined;
  const showLeft = coachDeskWide
    ? false
    : coachMode
      ? coachStep && !deskLayout.enabled && mode !== 'one' && explicitReading
      : !landing && mode !== 'one' && (reading || visiblePanels.left);
  const showRight = !coachMode && !landing && !sideTab && mode === 'three' && visiblePanels.right;
  const options = { split: Boolean(sideTab), hideLeft: !showLeft, hideRight: !showRight };
  const layout = computeLayout(viewport.width, ws.layout.leftW, ws.layout.rightW, reading,
    { ...options, readerW: ws.layout.readerW });
  const plan = splitLayout(viewport.width, layout.left, ws.layout.sideRatio);
  const [resizing, setResizing] = useState(false);
  const openBeside = (tab: string) => {
    setSplit({ book: activeNotebookId, tab, previous: split?.previous ?? ws.activeTabId, reader:leftView.mode==='reader'?leftView.docId:undefined });
    mutateWs(prev => openKindTabState(prev, 'qa'));
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.side-close')?.focus());
  };
  useEffect(()=>{
    const jump=(event:Event)=>{
      const {id,quote}=(event as CustomEvent).detail;
      if (coachDeskActive) {
        mutateWs(prev => ({ ...prev, activeNoteId: id }));
        setLeftFromCitation(false);
        openCoachLeftTab('notes');
        requestAnimationFrame(() => requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('xunye:show-line', { detail: { id, quote } }))));
        return;
      }
      setDrawer(null);
      if (coachMode) {
        ctx.showToast('已放入笔记', {
          label: '去看',
          kind: 'action',
          onClick: () => {
            writeView('bench');
            mutateWs(prev => ({ ...openKindTabState(prev, 'notes'), activeNoteId: id }));
            requestAnimationFrame(() => requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('xunye:show-line', { detail: { id, quote } }))));
          },
        });
        return;
      }
      const next=openKindTabState(ws,'notes');
      mutateWs(prev=>({...openKindTabState(prev,'notes'), activeNoteId:id}));
      if(quote && mode==='three') {
        const tab=next.tabs.find(t=>t.kind==='notes')!;
        mutateWs(prev=>({...prev,tabs:next.tabs,activeTabId:tab.id}));
        openBeside(tab.id);
      }
      requestAnimationFrame(()=>requestAnimationFrame(()=>window.dispatchEvent(new CustomEvent('xunye:show-line',{detail:{id,quote}}))));
    };
    window.addEventListener(NOTE_JUMP,jump);
    return ()=>window.removeEventListener(NOTE_JUMP,jump);
  });
  const closeBeside = () => {
    setSplit(null);
    if (split) mutateWs(prev => prev.tabs.some(t => t.id === split.previous)
      ? { ...prev, activeTabId: split.previous } : prev);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.tab.is-active .tab-main')?.focus());
  };
  const gridTemplateColumns = coachDeskWide
    ? deskLayout.gridTemplateColumns
    : mode === 'one' ? undefined : coachMode
      ? (showLeft ? 'var(--left-w) 8px minmax(0, 1fr)' : 'minmax(0, 1fr)')
      : landing ? 'minmax(0,1fr)' : [
        showLeft ? 'var(--left-w)' : '40px', '8px', 'minmax(0, 1fr)',
        ...(mode === 'three' && !sideTab ? ['8px', showRight ? 'var(--right-w)' : '40px'] : []),
      ].join(' ');
  const leftBounds = resizeBounds(viewport.width, ws.layout, 'left', reading, options);
  const rightBounds = resizeBounds(viewport.width, ws.layout, 'right', reading, options);

  const paletteRef = useRef(paletteOpen);
  const quizRef = useRef(quiz);
  const appBgRef = useRef<HTMLDivElement>(null);
  const quizOpen = Boolean(quiz);
  const drawerRef = useRef(drawer);
  const leftViewRef = useRef(leftView);
  paletteRef.current = paletteOpen;
  quizRef.current = quiz;
  drawerRef.current = drawer;
  leftViewRef.current = leftView;

  // 跨断点改变布局形态时收起抽屉，避免残留状态在缩回窄屏时意外弹出
  useEffect(() => {
    if (mode === 'one' && !phone && document.querySelector('.coach-left-notes:not([hidden]) .ink-paper')) return;
    setDrawer(null);
  }, [mode, setDrawer]);

  // R7-5 手机视口与键盘避让：跟踪 visualViewport，驱动 --vvh/--vvtop/--kb-inset；输入聚焦时滚入可见区
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return undefined;
    const root = document.documentElement;
    const scrollFocusedIntoView = () => {
      const active = document.activeElement;
      if (!(active instanceof HTMLElement)) return;
      if (!active.matches('input, textarea, select, [contenteditable="true"]')) return;
      try {
        active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } catch {
        // 忽略滚动异常
      }
    };
    let unoccluded = window.innerHeight;
    let lastWidth = window.innerWidth;
    const applyViewportVars = () => {
      const visual = window.visualViewport;
      const frame = resolveViewportFrame({
        layoutWidth: window.innerWidth,
        layoutHeight: window.innerHeight,
        visual: visual
          ? {
              width: visual.width,
              height: visual.height,
              offsetTop: visual.offsetTop,
              offsetLeft: visual.offsetLeft,
              scale: visual.scale,
            }
          : null,
      });
      const vars = formatViewportCssVars(frame);
      root.style.setProperty('--vvh', vars['--vvh']);
      root.style.setProperty('--vvtop', vars['--vvtop']);
      root.style.setProperty('--kb-inset', vars['--kb-inset']);
      const typing = document.activeElement?.matches('textarea, input:not([type=checkbox]):not([type=radio]), [contenteditable=true]');
      // 部分 Android 键盘同时缩短布局视口和可见视口。
      if (!typing || window.innerWidth !== lastWidth) unoccluded = window.innerHeight;
      lastWidth = window.innerWidth;
      const heightLoss = unoccluded - frame.height;
      root.dataset.keyboardOpen = frame.keyboardOpen || (typing && heightLoss >= 120) ? 'true' : 'false';
      if (frame.keyboardOpen) window.setTimeout(scrollFocusedIntoView, 60);
    };
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches('input, textarea, select, [contenteditable="true"]')) return;
      window.setTimeout(() => {
        try {
          target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        } catch {
          // 忽略滚动异常
        }
      }, 80);
    };
    applyViewportVars();
    window.addEventListener('resize', applyViewportVars);
    window.addEventListener('orientationchange', applyViewportVars);
    window.visualViewport?.addEventListener('resize', applyViewportVars);
    window.visualViewport?.addEventListener('scroll', applyViewportVars);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', applyViewportVars);
    return () => {
      window.removeEventListener('resize', applyViewportVars);
      window.removeEventListener('orientationchange', applyViewportVars);
      window.visualViewport?.removeEventListener('resize', applyViewportVars);
      window.visualViewport?.removeEventListener('scroll', applyViewportVars);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', applyViewportVars);
    };
  }, []);

  // R5-2 闭卷隔离：背景从渲染与页面查找树彻底移除，进入即暂停所有音频
  useEffect(() => {
    if (appBgRef.current) {
      appBgRef.current.inert = quizOpen;
    }
  }, [quizOpen]);

  useEffect(() => {
    if (!quizOpen) return;
    enterQuizIsolation();
    return () => exitQuizIsolation();
  }, [quizOpen]);

  // 全局快捷键：Ctrl/⌘ K 命令面板、Alt 组合切栏/换题/换主题、/ 聚焦提问；Esc 每次只退顶层并归焦
  useEffect(() => {
    const focusAskInput = (clearDraft: boolean) => {
      if (clearDraft) mutateWs((prev) => ({ ...prev, qaDraft: '' }));
      ensureTab('qa');
      if (drawerRef.current) setDrawer(null);
      window.setTimeout(() => {
        document.querySelector<HTMLTextAreaElement>('.qa-textarea')?.focus();
      }, 0);
    };
    const togglePanel = (target: PanelTarget) => {
      if (coachDeskActive) {
        if (deskLayout.band === 'three') {
          writeCoachDeskPrefs(toggleCoachDeskPrefs(readCoachDeskPrefs(), target));
          return;
        }
        if (deskLayout.band === 'two') {
          setMediumSide((prev) => toggleMediumSide(prev, target));
          return;
        }
        if (target === 'left') {
          if (drawerRef.current === 'left') setDrawer(null);
          else setDrawer('left');
        } else if (target === 'center') {
          setDrawer(null);
        }
        return;
      }
      const currentMode = workbenchMode(viewport.width);
      if (!drawerRef.current && target !== 'center') {
        document.querySelector<HTMLElement>(`button[data-panel="${target}"]`)?.focus({ preventScroll: true });
      }
      if (target === 'left') {
        if (currentMode === 'one') {
          setDrawer(drawerRef.current === 'left' ? null : 'left');
          return;
        }
        const control = document.querySelector<HTMLButtonElement>('.panel-toggle[data-panel="left"]');
        if (control) control.click();
        else mutateWs((prev) => ({ ...prev, panels: nextPanelPrefs(prev.panels, 'left') }));
        return;
      }
      if (target === 'right') {
        if (currentMode !== 'three') {
          setDrawer(drawerRef.current === 'right' ? null : 'right');
          return;
        }
        const control = document.querySelector<HTMLButtonElement>('.panel-toggle[data-panel="right"]');
        if (control) control.click();
        else mutateWs((prev) => ({ ...prev, panels: nextPanelPrefs(prev.panels, 'right') }));
        return;
      }
      if (drawerRef.current) setDrawer(null);
      mutateWs((prev) => ({ ...prev, panels: nextPanelPrefs(prev.panels, 'center') }));
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('dialog[open]')) return;
      const editable = isEditableElement(e.target as Element | null);
      const shortcutInput = {
        key: e.key,
        code: e.code,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        shiftKey: e.shiftKey,
        isComposing: e.isComposing,
        keyCode: e.keyCode,
        editable,
        quizOpen: Boolean(quizRef.current),
        paletteOpen: paletteRef.current,
      };
      if (quizRef.current) {
        const quizKey = resolveQuizGlobalKey({
          key: e.key,
          code: e.code,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          altKey: e.altKey,
          shiftKey: e.shiftKey,
          isComposing: e.isComposing,
          keyCode: e.keyCode,
          editable,
        });
        if (quizKey.blocked) {
          e.preventDefault();
          e.stopPropagation();
          if (quizKey.pauseAudio) pauseAllQuizAudio();
          return;
        }
      }
      const action = resolveShortcut(shortcutInput);
      if (quizRef.current && isShortcutIntent(shortcutInput)) {
        e.preventDefault();
        return;
      }
      if (action) {
        e.preventDefault();
        if (action === 'palette') setPaletteOpen(!paletteRef.current);
        else if (action === 'theme') toggleTheme();
        else if (action === 'tab-qa') { setDrawer(null); ensureTab('qa'); }
        else if (action === 'tab-graph') { setDrawer(null); ensureTab('graph'); }
        else if (action === 'tab-notes') { setDrawer(null); ensureTab('notes'); }
        else if (action === 'new-question') focusAskInput(true);
        else if (action === 'focus-ask') focusAskInput(false);
        else if (action === 'quiz') openQuiz();
        else if (action === 'panel-left') togglePanel('left');
        else if (action === 'panel-center') togglePanel('center');
        else if (action === 'panel-right') togglePanel('right');
        return;
      }
      if (e.key === 'Escape') {
        const layer = pickEscapeLayer({
          paletteOpen: paletteRef.current,
          quizOpen: Boolean(quizRef.current),
          tourOpen: tourOpenRef.current,
          drawer: drawerRef.current,
          readerOpen:
            leftViewRef.current.mode === 'reader' || leftViewRef.current.mode === 'archive',
        });
        if (!layer) return;
        if (layer === 'reader' && editable) return;
        e.preventDefault();
        if (layer === 'palette') setPaletteOpen(false);
        else if (layer === 'quiz') closeQuiz();
        else if (layer === 'guided-tour') requestGuidedTourDismiss();
        else if (layer === 'drawer-right' || layer === 'drawer-left') setDrawer(null, 'restore');
        else if (layer === 'reader') backToList('escape');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    viewport.width,
    coachDeskActive,
    deskLayout.band,
    mutateWs,
    ensureTab,
    toggleTheme,
    openQuiz,
    setPaletteOpen,
    closeQuiz,
    setDrawer,
    backToList,
  ]);

  const startResize = (side: 'left' | 'right', e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    setResizing(true);
    const startX = e.clientX;
    const startW = side === 'left' ? layout.left : layout.right;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const nextValue = side === 'left' ? startW + dx : startW - dx;
      mutateWs((prev) => {
        const next = resizePrefs(viewport.width, prev.layout, side, nextValue, reading, options);
        if (next === prev.layout) return prev;
        return { ...prev, layout: next };
      });
    };
    const onUp = () => {
      setResizing(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const nudgeWidth = (side: 'left' | 'right', delta: number) => {
    mutateWs((prev) => {
      const next = nudgePrefs(viewport.width, prev.layout, side, delta, reading, options);
      if (next === prev.layout) return prev;
      return { ...prev, layout: next };
    });
  };

  const resetWidth = (side: 'left' | 'right') => {
    mutateWs((prev) => {
      const next = resetSidePref(prev.layout, side, reading);
      if (next === prev.layout) return prev;
      return { ...prev, layout: next };
    });
  };

  if (!ready) {
    return ctx.storageIssue === 'load'
      ? <div className="app-loading app-load-failed" role="alert">
          <p>学习本没能打开。原来的内容没有改动。</p>
          <button type="button" className="btn btn-primary" onClick={() => location.reload()}>重新打开</button>
        </div>
      : <div className="app-loading">正在打开本地资料库…</div>;
  }

  return (
    <div className={`app${quizOpen ? ' app--quiz-open' : ''}`}>
      <div
        ref={appBgRef}
        className="app-bg"
        data-coach-shell={coachMode ? 'true' : undefined}
        data-mobile-page={phone ? drawer ?? 'qa' : undefined}
        data-quiz-hidden={quizOpen ? 'true' : undefined}
        aria-hidden={quizOpen ? 'true' : undefined}
      >
      <TopBar onHome={()=>{setDrawer(null);setSplit(null);ensureTab('qa');setCatalog(true)}} landing={landing} coach={coachMode} onHelp={() => setHelp(true)} tabs={setTabHost} onTabMenu={() => setTabRequest(n => n + 1)} />
      <Tip />
      <SelectionBar key={'SelectionBar-'+activeNotebookId} coachStep={coachStep} hasLeftPane={showCoachLeft}/>
      <main
        data-landing={landing||undefined}
        data-coach-desk={coachDeskWide ? deskLayout.band : undefined}
        data-resizing={resizing || undefined} className={`workspace workspace-${mode}${coachDeskWide ? ' workspace-coach-desk' : ''}`}
        style={
          {
            '--left-w': `${layout.left}px`,
            '--right-w': `${layout.right}px`,
            ...(gridTemplateColumns ? { gridTemplateColumns } : {}),
          } as CSSProperties
        }
      >
        {catalog?<div data-clean-home className="catalog-return">
          <div className="qa-wrap"><div className="qa-empty"><CourseHome opened={()=>setCatalog(false)}/></div></div>
        </div>:<>
        {coachDeskWide && deskLayout.showLeftRail && (
          <button
            type="button"
            className="panel-toggle panel-rail coach-desk-rail"
            data-coach-rail="left"
            data-coach-desk-toggle="left"
            data-flash={leftRailFlash ? 'true' : undefined}
            aria-label={packedLesson?"展开章节目录":"展开左侧笔记栏"}
            aria-expanded={false}
            aria-keyshortcuts="Alt+1"
            data-tip={packedLesson?"展开目录（Alt+1）":"展开笔记（Alt+1）"}
            onClick={() => toggleCoachSide('left')}
          >
            <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <rect x="2" y="3" width="16" height="14" rx="3" /><path d="M8 3v14" />
            </svg>
          </button>
        )}
        {(showCoachLeft || tabletCoachDrawer || movingLeft) && (
          <div className={tabletCoachDrawer ? 'drawer-layer' : 'coach-left-slot'}>
            {tabletCoachDrawer && <button type="button" className="drawer-scrim"
              aria-label="关闭面板" tabIndex={-1} onClick={() => setDrawer(null)} />}
            <div className={tabletCoachDrawer ? 'drawer drawer-left' : undefined}
              role={tabletCoachDrawer ? 'dialog' : undefined} aria-modal={tabletCoachDrawer || undefined}
              aria-label={tabletCoachDrawer ? '资料' : undefined}>
              {packedLesson?<ChapterPanel close={tabletCoachDrawer?()=>setDrawer(null):undefined}
                collapse={tabletCoachDrawer?undefined:()=>toggleCoachSide('left')}/>:<CoachLeft
                key={`coach-left-${activeNotebookId}`}
                tab={coachLeftTab}
                onTabChange={(next) => {
                  setLeftFromCitation(false);
                  setCoachLeftTab(next);
                }}
                inDrawer={tabletCoachDrawer}
                onCloseDrawer={() => setDrawer(null)}
                onCollapse={() => toggleCoachSide('left')}
              />}
            </div>
          </div>
        )}
        {!coachDeskWide && mode !== 'one' && showLeft && (
          <>
            <LeftPanel key={`left-${activeNotebookId}`} />
            <div
              className="resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label="调整左栏宽度"
              aria-valuemin={leftBounds.min}
              aria-valuemax={leftBounds.max}
              aria-valuenow={layout.left}
              tabIndex={0}
              data-tip="拖动调整左栏宽度，双击恢复默认"
              onPointerDown={(e) => startResize('left', e)}
              onDoubleClick={() => resetWidth('left')}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                  e.preventDefault();
                  nudgeWidth('left', e.key === 'ArrowLeft' ? -RESIZE_STEP : RESIZE_STEP);
                }
              }}
            />
          </>
        )}

        {!coachMode && !landing && mode !== 'one' && !showLeft && <><PanelToggle side="left" folded /><span /></>}
        <CenterWorkbench coach={coachMode} coachDesk={coachDeskController} tabHost={tabHost} tabRequest={tabRequest} sideTab={sideTab} openBeside={mode === 'three' ? openBeside : undefined} plan={plan}
          closeBeside={closeBeside} dropping={dropping} key={`center-${activeNotebookId}`} />

        {showCoachRight && (
          <aside className="panel right-panel coach-right" data-coach-right data-coach-ask-panel aria-label="问一句">
            <header className="panel-head coach-pane-head">
              <h2 className="t-panel">问一句</h2>
              <button
                type="button"
                className="panel-toggle coach-pane-toggle"
                data-coach-desk-toggle="right"
                aria-label="收起问一句"
                aria-expanded={true}
                aria-keyshortcuts="Alt+3"
                data-tip="收起问一句（Alt+3）"
                onClick={() => toggleCoachSide('right')}
              >
                <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <rect x="2" y="3" width="16" height="14" rx="3" /><path d="M12 3v14" />
                </svg>
              </button>
            </header>
            <div className="coach-right-host" ref={setAskHost} />
          </aside>
        )}
        {coachDeskWide && deskLayout.showRightRail && (
          <button
            type="button"
            className="panel-toggle panel-rail coach-desk-rail"
            data-coach-rail="right"
            data-coach-desk-toggle="right"
            aria-label="展开问一句"
            aria-expanded={false}
            aria-keyshortcuts="Alt+3"
            data-tip="展开问一句（Alt+3）"
            onClick={() => toggleCoachSide('right')}
          >
            <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <rect x="2" y="3" width="16" height="14" rx="3" /><path d="M12 3v14" />
            </svg>
          </button>
        )}

        {!coachMode && !landing && mode === 'three' && !sideTab && !showRight && <><span /><PanelToggle side="right" folded onExpand={sideTab ? () => setSplit(null) : undefined} /></>}
        {!coachDeskWide && mode === 'three' && showRight && (
          <>
            <div
              className="resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label="调整右栏宽度"
              aria-valuemin={rightBounds.min}
              aria-valuemax={rightBounds.max}
              aria-valuenow={layout.right}
              tabIndex={0}
              data-tip="拖动调整右栏宽度，双击恢复默认"
              onPointerDown={(e) => startResize('right', e)}
              onDoubleClick={() => resetWidth('right')}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                  e.preventDefault();
                  nudgeWidth('right', e.key === 'ArrowLeft' ? RESIZE_STEP : -RESIZE_STEP);
                }
              }}
            />
            <RightPanel key={`right-${activeNotebookId}`} />
          </>
        )}
        </>}
      </main>

      {mode !== 'three' && drawer && !tabletCoachDrawer && !(mode === 'two' && drawer === 'left') && (
        <div className="drawer-layer">
          {!phone && <button
            type="button"
            className="drawer-scrim"
            aria-label="关闭面板"
            tabIndex={-1}
            onClick={() => setDrawer(null)}
          />}
          <div
            className={`drawer drawer-${drawer}`}
            role={phone ? 'region' : 'dialog'}
            aria-modal={phone ? undefined : true}
            aria-label={drawer === 'left' ? '资料' : '复习'}
          >
            {drawer === 'left' ? (
              packedLesson ? <ChapterPanel close={()=>setDrawer(null)}/> : coachDeskActive ? (
                <CoachLeft
                  key={`drawer-coach-left-${activeNotebookId}`}
                  tab={coachLeftTab}
                  onTabChange={(next) => {
                    setLeftFromCitation(false);
                    setCoachLeftTab(next);
                  }}
                  inDrawer
                  onCloseDrawer={() => setDrawer(null)}
                />
              ) : (
                <LeftPanel
                  key={`drawer-left-${activeNotebookId}`}
                  inDrawer
                  onCloseDrawer={phone ? undefined : () => setDrawer(null)}
                />
              )
            ) : (
              <RightPanel
                key={`drawer-right-${activeNotebookId}`}
                inDrawer
                onCloseDrawer={phone ? undefined : () => setDrawer(null)}
              />
            )}
          </div>
        </div>
      )}

      {phone && !coachMode && !landing && (
        <nav className="mobile-tabs" aria-label="学习导航">
          <button type="button" data-panel="left" aria-label="打开资料面板"
            aria-current={drawer === 'left' ? 'page' : undefined} aria-keyshortcuts="Alt+1"
            onClick={() => {
              if (drawer === 'left' && reading) backToList();
              else setDrawer('left');
            }}>资料</button>
          <button type="button" data-panel="qa" aria-current={!drawer && !reviewActive ? 'page' : undefined}
            aria-keyshortcuts="Alt+Q" onClick={() => { setDrawer(null); ensureTab('qa'); }}>问答</button>
          <button type="button" data-panel="right" aria-label="打开复习面板"
            aria-current={drawer === 'right' || reviewActive ? 'page' : undefined} aria-keyshortcuts="Alt+3"
            onClick={() => setDrawer('right')}>复习</button>
        </nav>
      )}
      {paletteOpen && <CommandPalette />}
      <OrganizeDialog key={'OrganizeDialog-'+activeNotebookId}/>
      {packedLesson&&studyPanel&&<StudyPanel key={studyPanel} notes={studyPanel==='notes'} close={()=>openStudyPanel(undefined)}/>}
      <SettingsDialog />
      <FirstLesson />
      <CoursePackDialog />
      <QaConsentDialog />
      <ImportRevisionDialog />
      <FolderProgress key={'FolderProgress-'+activeNotebookId}/>
      {ctx.storageIssue === 'save' && <div className="storage-strip" role="alert">
        <span>刚才的改动没存上，先别关页面。</span>
        <button type="button" className="btn btn-sm" onClick={ctx.downloadNotebookBackup}>下载备份</button>
      </div>}
      {toast && (
        <div className="toast popover" role="status" aria-live="polite">
          {toast}
          {ctx.toastAction && (
            <button
              type="button"
              data-undo-entry={ctx.toastAction.kind === 'undo' ? '' : undefined}
              data-toast-action={ctx.toastAction.kind ?? 'action'}
              onClick={() => ctx.toastAction?.onClick()}
            >
              {ctx.toastAction.label}
            </button>
          )}
        </div>
      )}
      </div>
      {quiz && <QuizOverlay key={quiz.idempotencyKey ?? quiz.attemptId ?? 'setup'} />}
    </div>
  );
}

export default function App() {
  return (
    <XunyeProvider>
      <Shell />
    </XunyeProvider>
  );
}
