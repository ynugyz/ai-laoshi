import { useEffect, useState } from 'react';
import { IconChevronDown } from './Icons';
import { useXunye } from '../state/XunyeContext';
import { activeNode } from '../lib/guide';
import {slugFor} from '../lib/courseIds';
import { writeView } from '../lib/view';
import { COACH_LEFT_FLASH_EVENT, type CoachDeskController } from '../lib/coachDesk';

export function CoachBar({ coachDesk }: { coachDesk?: CoachDeskController }) {
  const { ws, mutateWs, qaPending } = useXunye();
  const [leftFlash, setLeftFlash] = useState(false);
  useEffect(() => {
    let timer = 0;
    const onFlash = () => {
      setLeftFlash(true);
      clearTimeout(timer);
      timer = window.setTimeout(() => setLeftFlash(false), 900);
    };
    window.addEventListener(COACH_LEFT_FLASH_EVENT, onFlash);
    return () => {
      window.removeEventListener(COACH_LEFT_FLASH_EVENT, onFlash);
      clearTimeout(timer);
    };
  }, []);

  const guide = ws.guide;
  const node = activeNode(ws);
  const plan = guide?.plan;
  if (!guide || !node || !plan || !plan.ids.length) return null;

  const idx = plan.ids.indexOf(node.id);
  const stepNo = idx >= 0 ? idx + 1 : 1;
  const total = plan.ids.length;
  const pct = Math.min(100, Math.round((stepNo / total) * 100));

  function openRoute() {
    if (!guide || qaPending) return;
    mutateWs((prev) => (prev.guide ? { ...prev, guide: { ...prev.guide, paused: true } } : prev));
  }

  return (
    <div className="coach-bar" data-coach-bar data-edition={slugFor(ws.study?.pack?.id)}>
      <span className="coach-bar-progress" style={{ width: `${pct}%` }} aria-hidden="true" />
      <button
        type="button"
        className="coach-bar-step"
        data-coach-progress
        disabled={Boolean(qaPending)}
        onClick={openRoute}
        aria-label={`第 ${stepNo} 步，共 ${total} 步，切换章节`}
      >
        <span className="coach-bar-title">{node.title}</span>
        <span className="coach-chapter-label">切换章节 <IconChevronDown size={16}/></span>
      </button>
      <div className="coach-bar-actions">
        {ws.study?.pack?.ptpack && coachDesk?.active && coachDesk.band!=='one' &&
          <button type="button" className="btn-link coach-bar-toggle" data-coach-notes onClick={coachDesk.openMobileNotes}>笔记</button>}
        {coachDesk?.active && coachDesk.band === 'two' && (
          <>
            <button
              type="button"
              className={`btn-link coach-bar-toggle${coachDesk.showLeft ? ' is-active' : ''}`}
              data-coach-desk-toggle="left"
              data-coach-rail={!coachDesk.showLeft ? 'left' : undefined}
              data-flash={!coachDesk.showLeft && leftFlash ? 'true' : undefined}
              aria-pressed={coachDesk.showLeft}
              aria-keyshortcuts="Alt+1"
              onClick={() => coachDesk.toggleSide('left')}
            >
              {ws.study?.pack?.ptpack?'目录':'笔记'}
            </button>
            <button
              type="button"
              className={`btn-link coach-bar-toggle${coachDesk.showRight ? ' is-active' : ''}`}
              data-coach-desk-toggle="right"
              aria-pressed={coachDesk.showRight}
              aria-keyshortcuts="Alt+3"
              onClick={() => coachDesk.toggleSide('right')}
            >
              问一句
            </button>
          </>
        )}
        <button
          type="button"
          className="btn-link coach-bar-bench"
          data-coach-switch="bench" title="切换到复习工具"
          disabled={Boolean(qaPending)}
          onClick={() => writeView('bench')}
        >
          复习工具
        </button>
      </div>
    </div>
  );
}
