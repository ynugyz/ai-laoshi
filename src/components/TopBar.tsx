import {Feedback} from './Feedback';
import {ModelKey} from './ModelKey';
import { openCourseDialog } from '../lib/coursePack';
import { openSettings } from '../lib/settings';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useDismiss } from '../lib/useDismiss';
import { useXunye } from '../state/XunyeContext';
import { DEFAULT_NOTEBOOK_ID } from '../lib/db';
import { NotebookSwitcher } from './NotebookSwitcher';
import {
  BrandMark,
  IconMore,
  IconSearch,
} from './Icons';

export function TopBar({ onHome,coach, tabs, onTabMenu, onHelp,landing }: { onHome:()=>void;landing?:boolean; coach?: boolean; onHelp: () => void; tabs: (node: HTMLDivElement | null) => void; onTabMenu: () => void }) {
  const {
    viewport,
    server,
    refreshServerStatus,
    setPaletteOpen,
    setDrawer,
    ws, notebooks, activeNotebook, getNotebookDeleteImpact, restoreTab, ensureTab, showToast,
  } = useXunye();
  const desktopBook = !landing && viewport.width > 600;
  const otherDefault = notebooks.length === 2
    ? notebooks.find(book => (book.isDefault || book.id === DEFAULT_NOTEBOOK_ID) && book.id !== activeNotebook.id)
    : undefined;
  const [nonemptyDefault, setNonemptyDefault] = useState<string>();
  useEffect(() => {
    setNonemptyDefault(undefined);
    if (!desktopBook || !otherDefault) return;
    let live = true;
    // Consult the local book, not the number of courses in the public catalog.
    // A failed read must not hide a book that might contain the user's work.
    getNotebookDeleteImpact(otherDefault.id).then(
      counts => { if (live && Object.values(counts).some(n => n > 0)) setNonemptyDefault(otherDefault.id); },
      () => { if (live) setNonemptyDefault(otherDefault.id); },
    );
    return () => { live = false; };
  }, [desktopBook, otherDefault, activeNotebook.id, getNotebookDeleteImpact]);
  const showSwitcher = notebooks.length > 1 && (!otherDefault || nonemptyDefault === otherDefault.id);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useDismiss(menuOpen, menuRef, closeMenu);

  return (
    <header className="topbar">
      {landing?<span className="brand" aria-label="艾老师"><BrandMark size={26} className="brand-mark"/></span>:<button
        type="button"
        className="brand focus-inset"
        onClick={onHome}
        aria-label="艾老师 · 回首页选课" data-tip="回首页选课"
      >
        <BrandMark size={26} className="brand-mark" />
      </button>}

      {desktopBook && (showSwitcher ? <NotebookSwitcher /> :
        <span className="nb-current-name" style={{maxWidth:'none'}} title={activeNotebook.name}>{activeNotebook.name}</span>)}

      {!coach && viewport.width >= 870 && <div className="top-tabs" ref={tabs} />}
      <div className="top-tools">
      {viewport.width>=870&&<Feedback pack={ws.study?.pack?.ptpack}/>}
      <ModelKey/>
      <div className="top-actions">
        {!landing&&<button type="button" className="btn top-btn command-btn" aria-label="打开搜索" data-tip="查找资料和工具（Ctrl / ⌘ K）"
          aria-keyshortcuts="Control+K Meta+K" onClick={() => setPaletteOpen(true)}>
          <IconSearch size={16} />
          <span className="top-btn-text">搜索</span>
        </button>}
        <button type="button" className="icon-btn top-btn" data-settings aria-label="设置" data-tip="设置（Ctrl / ⌘ + ,）"
          onClick={()=>openSettings()}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
            <path d="M10 2h4l.7 2.6 2 .9 2.5-1 2 3.4-1.9 2 .1 1.9 1.9 2-1.9 3.6-2.6-.6-2 1.3L14 21h-4l-.8-2.9-2-1.3-2.6.6-1.9-3.6 1.9-2 .1-1.9-1.9-2 2-3.4 2.5 1 2-.9Z"/>
            <circle cx="12" cy="11.6" r="3.3" />
          </svg>
        </button>
        <div className="top-more" ref={menuRef} onBlur={e => {
          if (e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget)) closeMenu();
        }}>
          <button type="button" className="icon-btn top-btn" aria-label="更多选项" data-tip="课程包、提问记录与备份"
            data-top-more="true" aria-expanded={menuOpen} aria-haspopup="dialog"
            onClick={() => setMenuOpen(value => !value)}>
            <IconMore size={18} />
          </button>
          {menuOpen && (
            <div className="popover top-menu" role="dialog" aria-label="更多选项">
              {viewport.width<870&&<Feedback pack={ws.study?.pack?.ptpack}/>}
              <button type="button" className="menu-item" data-history onClick={() => {
                closeMenu(); setDrawer(null); ensureTab('qa');
                requestAnimationFrame(() => {
                  const history = document.querySelector<HTMLDetailsElement>('[data-qa-overview-details]');
                  if (history) {
                    history.open = true;
                    history.scrollIntoView({ block: 'start' });
                    history.querySelector('summary')?.focus({ preventScroll: true });
                  }
                });
              }}>提问记录</button>
              {ws.activeTabId && <button type="button" className="menu-item" data-current-tab onClick={() => {
                closeMenu(); onTabMenu();
              }}>当前标签</button>}
              {ws.closedTabs.length > 0 && <button type="button" className="menu-item restore-btn" onClick={() => {
                closeMenu(); restoreTab();
              }}>恢复最近关闭的标签</button>}
              <button type="button" className="menu-item" data-course-browse onClick={()=>{
                closeMenu();setDrawer(null);openCourseDialog('browse');
              }}>现成课程</button>
              <button type="button" className="menu-item" data-course-export onClick={()=>{
                closeMenu();setDrawer(null);openCourseDialog('export');
              }}>导出课程包</button>
              <button type="button" className="menu-item" data-course-import onClick={()=>{
                closeMenu();setDrawer(null);openCourseDialog('import');
              }}>导入课程包</button>
              <button type="button" className="menu-item" data-open-backup="true" onClick={() => {
                closeMenu();
                setDrawer(null);
                ensureTab('backup');
              }}>备份与恢复</button>
            </div>
          )}
        </div>
      </div>
      </div>
    </header>
  );
}
