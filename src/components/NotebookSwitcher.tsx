import { account } from '../lib/account';
import { openCourseDialog } from '../lib/coursePack';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useDismiss } from '../lib/useDismiss';
import { useXunye, type NotebookDeleteImpact } from '../state/XunyeContext';
import type { Notebook } from '../lib/types';
import { IconChevronDown } from './Icons';

export function NotebookSwitcher() {
  const {
    notebooks,
    notebookMenuOpen: open,
    setNotebookMenuOpen: setOpen,
    ensureTab, drawer, setDrawer,
    activeNotebook,
    activeNotebookId,
    notebookSwitching,
    switchNotebook,
    createEmptyNotebook,
    createDemoNotebook,
    renameNotebookById,
    getNotebookDeleteImpact,
    deleteNotebookById,
    showToast,
  } = useXunye();

  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Notebook | null>(null);
  const [deleteImpact, setDeleteImpact] = useState<NotebookDeleteImpact | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const deleteTargetRef = useRef<Notebook | null>(null);

  const close = useCallback(() => {
    setOpen(false);
    setCreating(false);
    setRenamingId(null);
  }, [setOpen]);
  useDismiss(open, wrapRef, close);

  useEffect(() => {
    deleteTargetRef.current = deleteTarget;
  }, [deleteTarget]);

  useEffect(() => {
    if (!deleteTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.palette-overlay, .quiz-curtain')) return;
      e.preventDefault();
      e.stopPropagation();
      setDeleteTarget(null);
      setDeleteImpact(null);
      setDeleteLoading(false);
      window.setTimeout(() => {
        document.querySelector<HTMLElement>('.nb-trigger')?.focus();
      }, 0);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [deleteTarget]);

  const activeIndex = Math.max(
    0,
    notebooks.findIndex((item) => item.id === activeNotebookId),
  );
  const total = Math.max(1, notebooks.length);

  const handleSwitch = async (notebook: Notebook) => {
    if (notebookSwitching) return;
    if (notebook.id === activeNotebookId) {
      setOpen(false);
      return;
    }
    setOpen(false);
    await switchNotebook(notebook.id);
    if (drawer) setDrawer(null);
  };

  const startRename = (notebook: Notebook) => {
    setCreating(false);
    setRenamingId(notebook.id);
    setRenameValue(notebook.name);
  };

  const handleRenameSubmit = async (notebook: Notebook) => {
    if (!renameValue.trim()) {
      showToast('学习本名称不能为空');
      return;
    }
    const ok = await renameNotebookById(notebook.id, renameValue);
    if (ok) {
      setRenamingId(null);
      setRenameValue('');
    }
  };

  const handleCreateSubmit = async () => {
    if (!newName.trim() || notebookSwitching) return;
    const ok = await createEmptyNotebook(newName);
    if (ok) {
      setCreating(false);
      setNewName('');
      setOpen(false);
      if (drawer) setDrawer(null);
    }
  };

  const handleCreateDemo = async () => {
    if (notebookSwitching) return;
    const ok = await createDemoNotebook(`示例学习本 ${notebooks.length + 1}`);
    if (ok) {
      setCreating(false);
      setNewName('');
      setOpen(false);
      if (drawer) setDrawer(null);
    }
  };

  const openDeleteConfirm = async (notebook: Notebook) => {
    if (notebook.isDefault) {
      showToast('默认学习本不可删除');
      return;
    }
    setOpen(false);
    setDeleteTarget(notebook);
    setDeleteImpact(null);
    setDeleteLoading(true);
    try {
      const impact = await getNotebookDeleteImpact(notebook.id);
      if (deleteTargetRef.current?.id === notebook.id) {
        setDeleteImpact(impact);
      }
    } catch {
      if (deleteTargetRef.current?.id === notebook.id) {
        setDeleteTarget(null);
      }
      showToast('读取删除影响失败，请稍后再试');
    } finally {
      if (deleteTargetRef.current?.id === notebook.id) {
        setDeleteLoading(false);
      }
    }
  };

  const closeDeleteConfirm = () => {
    setDeleteTarget(null);
    setDeleteImpact(null);
    setDeleteLoading(false);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleteLoading || !deleteImpact || notebookSwitching) return;
    const targetId = deleteTarget.id;
    const ok = await deleteNotebookById(targetId);
    if (ok) closeDeleteConfirm();
  };

  return (
    <div className="nb-wrap" ref={wrapRef}>
      <button
        type="button"
        className="btn top-btn nb-trigger" data-tip="切换或管理学习本"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`切换学习本，当前《${activeNotebook.name}》`}
        disabled={notebookSwitching}
        onClick={() => setOpen(!open)}
      >
        <span className="nb-trigger-label sr-only">学习本</span>
        <span className="nb-current-name">{activeNotebook.name}</span>
        <span className={`nb-current-pos${total === 1 ? ' sr-only' : ''}`}>
          第 <span className="mono">{activeIndex + 1}</span> /{' '}
          <span className="mono">{total}</span> 本
        </span>
        <IconChevronDown size={14} />
      </button>

      {open && (
        <div className="nb-pop popover" role="dialog" aria-label="学习本">
          <div className="nb-pop-head">
            <span className="t-panel">艾老师 · 学习本</span>
            <span className="nb-position t-meta">
              当前位置：第 {activeIndex + 1} / {total} 本
            </span>
          </div>
          <div className="nb-pop-actions">
            <button type="button" className="btn btn-sm" data-nb-courses="true" onClick={() => {
              close();
              if (drawer) setDrawer(null);
              openCourseDialog('browse');
            }}>现成课程</button>
            <button type="button" className="btn btn-sm" data-open-backup="true" onClick={() => {
              close();
              if (drawer) setDrawer(null);
              ensureTab('backup');
            }}>备份与恢复</button>
          </div>
          <div className="nb-list" role="listbox" aria-label="切换学习本">
            {notebooks.map((notebook, index) => {
              const active = notebook.id === activeNotebookId;
              const renaming = renamingId === notebook.id;
              return (
                <div
                  key={notebook.id}
                  className={`nb-row ${active ? 'is-active' : ''}`}
                  role="option"
                  aria-selected={active}
                  data-notebook-id={notebook.id}
                >
                  {renaming ? (
                    <form
                      className="nb-rename-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleRenameSubmit(notebook);
                      }}
                    >
                      <input
                        className="input nb-rename-input"
                        aria-label="学习本名称"
                        value={renameValue}
                        autoFocus
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            e.stopPropagation();
                            const nbId = notebook.id;
                            setRenamingId(null);
                            setRenameValue('');
                            window.setTimeout(() => {
                              document
                                .querySelector<HTMLElement>(
                                  `.nb-row[data-notebook-id="${nbId}"] .nb-rename-btn`,
                                )
                                ?.focus();
                            }, 0);
                          }
                        }}
                      />
                      <button
                        type="submit"
                        className="btn btn-sm nb-rename-save"
                        disabled={!renameValue.trim()}
                      >
                        保存
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm nb-rename-cancel"
                        onClick={() => {
                          setRenamingId(null);
                          setRenameValue('');
                        }}
                      >
                        取消
                      </button>
                    </form>
                  ) : (
                    <>
                      <div className={account?"nb-switch-target":undefined} style={account?undefined:{display:"contents"}}>
                      <button
                        type="button"
                        className="nb-row-main"
                        onClick={() => void handleSwitch(notebook)}
                      >
                        <span className="nb-index">
                          第 <span className="mono">{index + 1}</span> 本
                        </span>
                        <span className="nb-row-name">{notebook.name}</span>
                        {notebook.isDefault && <span className="tag tag-sunken">默认</span>}
                        {active && <span className="tag tag-accent">当前</span>}
                      </button>
                      </div>
                      <div className="nb-row-actions">
                        <button
                          type="button"
                          className="btn-link nb-rename-btn"
                          onClick={() => startRename(notebook)}
                        >
                          改名
                        </button>
                        {notebook.isDefault ? (
                          <span
                            className="nb-protected t-meta"
                            aria-description="默认学习本受保护，不可删除"
                          >
                            不可删除
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="btn-link nb-delete-btn"
                            onClick={() => void openDeleteConfirm(notebook)}
                          >
                            删除
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
          <div className="nb-create">
            {creating ? (
              <form
                className="nb-create-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleCreateSubmit();
                }}
              >
                <input
                  className="input nb-create-input"
                  aria-label="新学习本名称"
                  placeholder="输入新学习本名称"
                  value={newName}
                  autoFocus
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setCreating(false);
                      window.setTimeout(() => {
                        document.querySelector<HTMLElement>('.nb-create-toggle')?.focus();
                      }, 0);
                    }
                  }}
                />
                <button
                  type="submit"
                  className="btn btn-sm nb-create-submit"
                  disabled={!newName.trim() || notebookSwitching}
                >
                  创建空本
                </button>
                <button
                  type="button"
                  className="btn btn-sm nb-create-cancel"
                  onClick={() => setCreating(false)}
                >
                  取消
                </button>
              </form>
            ) : (
              <div className="nb-create-row">
                <button
                  type="button"
                  className="btn btn-sm nb-create-toggle"
                  disabled={notebookSwitching}
                  onClick={() => {
                    setRenamingId(null);
                    setCreating(true);
                    setNewName(`学习本 ${notebooks.length + 1}`);
                  }}
                >
                  新建空本
                </button>
                <button
                  type="button"
                  className="btn btn-sm nb-create-demo"
                  data-create-demo-notebook="true"
                  disabled={notebookSwitching}
                  onClick={() => void handleCreateDemo()}
                >
                  新建干净示例本
                </button>
                <span className="t-meta">
                  示例本包含 4 份示例资料和练习，不带入当前学习本的内容。
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {deleteTarget && (
        <div
          className="nb-confirm-layer"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeDeleteConfirm();
          }}
        >
          <div
            className="nb-confirm popover"
            role="dialog"
            aria-modal="true"
            aria-label="删除学习本确认"
          >
            <h2 className="t-section">删除学习本《{deleteTarget.name}》？</h2>
            {deleteLoading || !deleteImpact ? (
              <p className="t-body">正在统计该学习本内的资料与笔记…</p>
            ) : (
              <>
                <p className="t-body nb-confirm-impact">
                  将永久删除这个学习本里的{' '}
                  <span className="mono">{deleteImpact.docs}</span> 份资料、
                  <span className="mono">{deleteImpact.notes}</span> 篇笔记、
                  <span className="mono">{deleteImpact.excerpts}</span> 条摘录、
                  <span className="mono">{deleteImpact.cards}</span> 张闪卡、
                  <span className="mono">{deleteImpact.qaTurns}</span> 条问答与{' '}
                  <span className="mono">{deleteImpact.artifacts}</span> 项复习材料。
                </p>
                <p className="t-meta">
                  {account?'只在本机的内容删除后无法恢复，至少要保留一本学习本。':'删除后不可恢复；其他学习本不受影响。默认学习本受保护，不可删除。'}
                </p>
              </>
            )}
            <div className="nb-confirm-actions">
              <button
                type="button"
                className="btn nb-confirm-cancel"
                autoFocus
                onClick={closeDeleteConfirm}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-weak nb-confirm-ok"
                disabled={deleteLoading || !deleteImpact || notebookSwitching}
                onClick={() => void handleConfirmDelete()}
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
