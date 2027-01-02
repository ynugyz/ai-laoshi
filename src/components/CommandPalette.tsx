import {allowsTool,useTools} from '../lib/optionalTools';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatDate, displayArtifactTitle } from '../lib/provenance';
import { sortExcerptsStable } from '../lib/noteProvenance';
import { isImeKeyEvent, shouldSubmitOnEnter } from '../lib/shortcuts';
import { REPORT_DEFINITIONS } from '../lib/generators';
import type { ArtifactMeta } from '../lib/types';
import { useXunye } from '../state/XunyeContext';
import { IconSearch } from './Icons';

interface Cmd {
  id: string;
  group: string;
  title: string;
  hint?: string;
  keywords?: string;
  run: () => void;
}

export function CommandPalette() {
  const enabled=useTools()
  const ctx = useXunye();
  const {
    docs,
    ws,
    dataset,
    viewport,
    setPaletteOpen,
    pickFiles,
    openReader,
    openSourceAnchor,
    ensureTab,
    openQuiz,
    createNote,
    generateOutlineLocal,
    generateReport,
    generateHandout,
    generateInfographic,
    generateVideoOverview,
    createControlledExercise,
    openCompare,
    openRecordedArtifact,
    openLecture,
    generateCards,
    toggleTheme,
    theme,
    setDrawer,
    mutateWs,
    showToast,
    reviewQuizAttempt,
  } = ctx;
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const composingRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const close = () => setPaletteOpen(false);

  const openArtifact = (a: ArtifactMeta) => {
    if (viewport.width < 1150) setDrawer(null);
    switch (a.kind) {
      case 'outline':
      case 'compare':
      case 'lecture':
        openRecordedArtifact(a);
        break;
      case 'cards':
        ensureTab('cards');
        break;
      case 'report':
        if (a.refId) {
          mutateWs((prev) => ({ ...prev, activeReportId: a.refId ?? prev.activeReportId }));
        }
        ensureTab('reports');
        break;
      case 'quiz':
        if (a.refId) reviewQuizAttempt(a.refId);
        break;
      case 'handout':
        if (a.refId) mutateWs((prev) => ({ ...prev, activeHandoutId: a.refId ?? prev.activeHandoutId }));
        ensureTab('handout');
        break;
      case 'infographic':
        if (a.refId) mutateWs((prev) => ({ ...prev, activeInfographicId: a.refId ?? prev.activeInfographicId }));
        ensureTab('infographic');
        break;
      case 'video':
        if (a.refId) mutateWs((prev) => ({ ...prev, activeVideoId: a.refId ?? prev.activeVideoId }));
        ensureTab('video');
        break;
      case 'exercise':
        if (a.refId) mutateWs((prev) => ({ ...prev, activeExerciseId: a.refId ?? prev.activeExerciseId }));
        ensureTab('exercise');
        break;
      case 'note': {
        const exists = ws.notes.some((n) => n.id === a.refId);
        if (!exists) {
          showToast('这篇笔记已经被删除了');
          return;
        }
        mutateWs((prev) => ({ ...prev, activeNoteId: a.refId ?? prev.activeNoteId }));
        ensureTab('notes');
        break;
      }
      default:
        ensureTab('qa');
    }
  };

  const commands = useMemo<Cmd[]>(() => {
    const checkedCount = ws.checkedDocIds.filter((id) => docs.some((d) => d.id === id)).length;
    const list: Cmd[] = [];

    list.push({
      id: 'import',
      group: '资料',
      title: '导入资料',
      hint: 'pdf / md / txt / csv / docx / pptx',
      keywords: 'import 导入 文件 pdf md txt csv docx pptx',
      run: pickFiles,
    });

    for (const doc of docs) {
      list.push({
        id: `open-doc-${doc.id}`,
        group: '资料',
        title: `打开《${doc.title}》`,
        hint: '左侧原文阅读器',
        keywords: `${doc.title} ${doc.type} 原文 阅读 ${doc.readerText ?? ''}`,
        run: () => openReader(doc.id),
      });
    }

    for (const note of ws.notes) {
      const title = note.title.trim() || '未命名笔记';
      list.push({
        id: `open-note-${note.id}`,
        group: '笔记',
        title: `打开笔记《${title}》`,
        hint: `手写 · ${formatDate(note.updatedAt)}`,
        keywords: `${title} ${note.body} 笔记 手写`,
        run: () => {
          mutateWs((prev) => ({ ...prev, activeNoteId: note.id }));
          ensureTab('notes');
        },
      });
    }

    const recentArtifacts = [...ws.artifacts].sort((a, b) => b.createdAt - a.createdAt).slice(0, 8);
    for (const a of recentArtifacts) {
      list.push({
        id: `recent-art-${a.id}`,
        group: '最近项',
        title: `最近产物：${displayArtifactTitle(a)}`,
        hint: formatDate(a.createdAt),
        keywords: `${a.title} ${a.summary ?? ''} ${a.kind} 最近 产物`,
        run: () => openArtifact(a),
      });
    }
    const recentExcerpts = sortExcerptsStable(ws.excerpts).slice(0, 8);
    for (const e of recentExcerpts) {
      const excerptTitle = e.text.length > 28 ? `${e.text.slice(0, 28)}…` : e.text;
      list.push({
        id: `recent-excerpt-${e.id}`,
        group: '最近项',
        title: `最近摘录：${excerptTitle}`,
        hint: `《${e.docTitle}》`,
        keywords: `${e.text} ${e.docTitle} 摘录 最近`,
        run: () => {
          if (e.anchor) openSourceAnchor(e.anchor);
          else openReader(e.docId, e.chunkId ?? undefined);
        },
      });
    }

    list.push(
      {
        id: 'focus-ask',
        group: '工作带',
        title: '聚焦提问输入框',
        hint: '快捷键 /',
        keywords: 'focus 聚焦 提问 输入',
        run: () => {
          if (viewport.width < 1150) setDrawer(null);
          ensureTab('qa');
          window.setTimeout(() => {
            document.querySelector<HTMLTextAreaElement>('.qa-textarea')?.focus();
          }, 80);
        },
      },
      {
        id: 'new-question',
        group: '工作带',
        title: '新问题',
        hint: '清空草稿并聚焦提问',
        keywords: 'new question 新问题 提问',
        run: () => {
          if (viewport.width < 1150) setDrawer(null);
          mutateWs((prev) => ({ ...prev, qaDraft: '' }));
          ensureTab('qa');
          window.setTimeout(() => {
            document.querySelector<HTMLTextAreaElement>('.qa-textarea')?.focus();
          }, 80);
        },
      },
      { id: 'tab-qa', group: '工作带', title: '前往「问答」', hint: '标签', run: () => ensureTab('qa') },
      { id: 'tab-graph', group: '工作带', title: '前往「图谱」', hint: '标签', run: () => ensureTab('graph') },
      { id: 'tab-notes', group: '工作带', title: '前往「笔记」', hint: '标签', run: () => ensureTab('notes') },
      { id: 'tab-cards', group: '工作带', title: '前往「闪卡」', hint: '标签', run: () => ensureTab('cards') },
      { id: 'tab-outline', group: '工作带', title: '前往「复习提纲」', hint: '标签', run: () => ensureTab('outline') },
      { id: 'tab-compare', group: '工作带', title: '前往「对照表」', hint: '标签', run: () => ensureTab('compare') },
      { id: 'tab-lecture', group: '工作带', title: '前往「朗读串讲（实验）」', hint: '标签', run: () => ensureTab('lecture') },
      {
        id: 'tab-discover',
        group: '工作带',
        title: '前往「发现与研究」',
        hint: '候选资料不直接作证',
        keywords: 'discover 发现 研究 候选 外部检索 快照 字幕 音频',
        run: () => ensureTab('discover'),
      },
      {
        id: 'quiz-start',
        group: '工作带',
        title: '开始闭卷自测',
        hint: '遮住讲义，独立做题',
        keywords: 'quiz 自测 闭卷 答题',
        run: openQuiz,
      },
    );

    list.push({
      id: 'new-note',
      group: '新建与生成',
      title: '新建笔记',
      hint: '手写',
      keywords: 'note 笔记 新建',
      run: createNote,
    });

    // R4-5：只暴露已真实跑通的四类报告，不列出未实现格式或空壳入口
    for (const def of REPORT_DEFINITIONS) {
      list.push({
        id: `gen-report-${def.kind}`,
        group: '新建与生成',
        title: def.label,
        hint: '带来源版本角标',
        keywords: `${def.kind} 报告 ${def.label} 新建 生成 学习指南 FAQ 简报 练习`,
        run: () => generateReport(def.kind),
      });
    }

    if (checkedCount > 0) {
      list.push(
        {
          id: 'gen-outline',
          group: '新建与生成',
          title: '生成复习提纲（本地摘录编排）',
          hint: '非 AI',
          keywords: 'outline 提纲 复习',
          run: generateOutlineLocal,
        },
        {
          id: 'gen-compare',
          group: '新建与生成',
          title: '生成对照表（本地规则）',
          hint: '多份资料并排',
          keywords: 'compare 对照表',
          run: () => openCompare(true),
        },
        {
          id: 'gen-lecture',
          group: '新建与生成',
          title: '重新编排朗读串讲（实验）',
          hint: '逐句跟读',
          keywords: 'lecture 听讲 双人',
          run: () => openLecture(true),
        },
        {
          id: 'gen-cards',
          group: '新建与生成',
          title: '从已勾选资料提取闪卡',
          hint: '术语定义句',
          keywords: 'cards 闪卡',
          run: generateCards,
        },
        {
          id: 'gen-handout',
          group: '新建与生成',
          title: '新建逐页讲义（带证据索引）',
          hint: '两版式 · 可编辑 · 阶段进度',
          keywords: 'handout 讲义 逐页 证据索引 单页重做 导出 信息图',
          run: generateHandout,
        },
        {
          id: 'gen-infographic',
          group: '新建与生成',
          title: '新建单页信息图（独立可打印）',
          hint: '真实指标与单位',
          keywords: 'infographic 信息图 单页 可打印 离线导出',
          run: generateInfographic,
        },
        {
          id: 'gen-video',
          group: '新建与生成',
          title: '新建视频概览（章节时间轴与字幕）',
          hint: '获准旁白 · 本地 WebM · 图文分镜',
          keywords: 'video 视频 概览 时间轴 字幕 分镜 旁白 WebM 图文分镜',
          run: generateVideoOverview,
        },
        {
          id: 'gen-exercise',
          group: '新建与生成',
          title: '新建交互练习',
          hint: '用现有题型练习',
          keywords: 'exercise 练习 交互 受控交互练习 模板 隔离 运算 图文分镜',
          run: createControlledExercise,
        },
      );
    }

    if (dataset) {
      list.push({
        id: 'data-derive',
        group: '新建与生成',
        title: '数据推演：抽检阈值',
        hint: '把推演问题放进问答输入框',
        keywords: '推演 百格 命中率 召回率 阈值 抽检',
        run: () => {
          ensureTab('qa');
          mutateWs((prev) => ({
            ...prev,
            qaDraft: '把抽检规则的阈值从 3 调到 4，命中率和召回率会怎么变？',
          }));
          showToast('已把抽检推演问题放进问答输入框');
          window.setTimeout(() => {
            document.querySelector<HTMLTextAreaElement>('.qa-textarea')?.focus();
          }, 80);
        },
      });
    }

    list.push(
      {
        id: 'open-backup',
        group: '学习本',
        title: '备份与恢复',
        hint: '检查备份后另建副本，不覆盖原本',
        keywords: 'backup 备份 本册 恢复 校验 完整性 冲突 本册备份 只读副本 分享副本',
        run: () => ensureTab('backup'),
      },
    );

    list.push({
      id: 'theme',
      group: '外观',
      title: theme === 'dark' ? '切换到浅色主题' : '切换到深色主题',
      hint: '切换明暗外观',
      keywords: 'theme 主题 深色 浅色 暖白 深墨 双主题只变颜色',
      run: toggleTheme,
    });

    if (viewport.width < 1150) {
      list.push({
        id: 'drawer-right',
        group: '外观',
        title: '打开复习面板',
        hint: '抽屉',
        keywords: '复习 右栏 抽屉',
        run: () => setDrawer('right'),
      });
    }
    if (viewport.width < 870) {
      list.push({
        id: 'drawer-left',
        group: '外观',
        title: '打开资料面板',
        hint: '抽屉',
        keywords: '资料 左栏 抽屉',
        run: () => setDrawer('left'),
      });
    }

    // 避免未使用告警：注意 openCompare 等已在上方引用
    return list.filter(({id})=>{
      if(id.startsWith('gen-report-'))return enabled.has('reports')
      if(id.startsWith('recent-art-'))return false
      if(id.startsWith('gen-')||id.startsWith('tab-'))return allowsTool(id.slice(4))
      return id!=='data-derive'||enabled.has('exercise')
    });
  }, [enabled,
    docs, ws.checkedDocIds, ws.notes, ws.artifacts, ws.excerpts, dataset, viewport.width, theme,
    pickFiles, openReader, openSourceAnchor, ensureTab, openQuiz, createNote, generateOutlineLocal, generateReport, openRecordedArtifact, openCompare,
    generateHandout, generateInfographic, generateVideoOverview, createControlledExercise,
    openLecture, generateCards, toggleTheme, setDrawer, mutateWs, showToast, reviewQuizAttempt,
  ]);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return commands;
    return commands.filter((c) =>
      `${c.group} ${c.title} ${c.hint ?? ''} ${c.keywords ?? ''}`.toLowerCase().includes(query),
    );
  }, [commands, q]);

  useEffect(() => {
    setIdx(0);
  }, [q]);

  const activeIdx = filtered.length ? Math.min(idx, filtered.length - 1) : 0;

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('.palette-row.is-selected');
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx]);

  const run = (cmd: Cmd | undefined) => {
    if (!cmd) return;
    close();
    if (viewport.width <= 600) setDrawer(null);
    window.setTimeout(() => cmd.run(), 0);
  };

  return (
    <div
      className="palette-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="palette popover" role="dialog" aria-modal="true" aria-label="命令面板">
        <div className="palette-inputwrap">
          <IconSearch size={18} />
          <input
            ref={inputRef}
            className="palette-input"
            placeholder="搜索资料、笔记或操作…"
            aria-label="搜索本内资料、笔记、命令与最近项"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={() => {
              composingRef.current = false;
            }}
            onBlur={() => {
              composingRef.current = false;
            }}
            onKeyDown={(e) => {
              const native = e.nativeEvent;
              if (
                isImeKeyEvent({
                  isComposing: native.isComposing,
                  keyCode: native.keyCode,
                  key: e.key,
                  composing: composingRef.current,
                })
              ) {
                return;
              }
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIdx((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
              } else if (e.key === 'Enter') {
                if (
                  !shouldSubmitOnEnter({
                    key: e.key,
                    shiftKey: e.shiftKey,
                    isComposing: native.isComposing,
                    keyCode: native.keyCode,
                    composing: composingRef.current,
                  })
                ) {
                  return;
                }
                e.preventDefault();
                run(filtered[activeIdx]);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                close();
              }
            }}
          />
          <span className="kbd">Esc</span>
        </div>
        <div className="palette-list" role="listbox" aria-label="命令列表" ref={listRef}>
          {filtered.length === 0 ? (
            <div className="palette-empty t-small">
              没找到相关内容。可以搜资料名、笔记名，或者试试「导入」「深色主题」。
            </div>
          ) : (
            filtered.map((cmd, i) => (
              <button
                key={cmd.id}
                data-command-id={cmd.id}
                type="button"
                role="option"
                aria-selected={i === activeIdx}
                className={`palette-row focus-inset ${i === activeIdx ? 'is-selected' : ''}`}
                onMouseEnter={() => setIdx(i)}
                onClick={() => run(cmd)}
              >
                <span className="palette-group t-meta">{cmd.group}</span>
                <span className="palette-title">{cmd.title}</span>
                {cmd.hint && <span className="palette-hint t-meta">{cmd.hint}</span>}
              </button>
            ))
          )}
        </div>
        <div className="palette-foot t-meta">
          <span><span className="kbd">↑</span> <span className="kbd">↓</span> 选择</span>
          <span><span className="kbd">Enter</span> 执行</span>
          <span><span className="kbd">Esc</span> 关闭</span>
        </div>
      </div>
    </div>
  );
}
