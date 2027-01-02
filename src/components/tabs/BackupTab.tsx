import {SiteArchive} from '../SiteArchive'
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { downloadText } from '../../lib/export';
import { formatDateTime } from '../../lib/provenance';
import {
  BACKUP_ALGORITHM,
  backupFilename,
  prepareNotebookRestore,
  verifyNotebookBackup,
  type NotebookBackupEnvelope,
  type NotebookRestorePlan,
} from '../../lib/notebookBackup';
import { useXunye } from '../../state/XunyeContext';
import { useTabScroll } from './useTabScroll';

interface BackupPreviewState {
  backup: NotebookBackupEnvelope;
  checksumOk: boolean;
  plan: NotebookRestorePlan;
}

export function BackupTab({ tabId }: { tabId: string }) {
  const {
    activeNotebook,
    docs,
    ws,
    notebooks,
    ensureTab,
    createNotebookBackup,
    restoreNotebookBackup, backupDrop, setBackupDrop,
    showToast,
  } = useXunye();
  const { ref: scrollRef, onScroll } = useTabScroll(tabId);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [createdInfo, setCreatedInfo] = useState<{ filename: string; checksum: string; version: number; createdAt: number } | null>(null);
  const [preview, setPreview] = useState<BackupPreviewState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restored, setRestored] = useState<{ name: string; id: string; conflicts: string[] } | null>(null);

  const handleCreateBackup = () => {
    const envelope = createNotebookBackup();
    const filename = backupFilename(activeNotebook.name, envelope.createdAt);
    downloadText(filename, JSON.stringify(envelope, null, 2), 'application/json;charset=utf-8');
    setCreatedInfo({
      filename,
      checksum: envelope.checksum,
      version: envelope.version,
      createdAt: envelope.createdAt,
    });
    showToast('备份文件已生成，请妥善保管。');
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) await loadFile(file);
  };

  const loadFile = async (file: File|string) => {
    setRestored(null);
    setError(null);
    try {
      const raw = typeof file==='string'?file:await file.text();
      const verified = verifyNotebookBackup(raw);
      if (!verified.ok || !verified.backup) {
        setPreview(null);
        setError(`备份校验未通过：${verified.issues.join('；')}`);
        return;
      }
      const plan = prepareNotebookRestore(verified.backup, notebooks, { now: Date.now() });
      setPreview({ backup: verified.backup, checksumOk: true, plan });
      showToast(
        plan.conflicts.length > 0
          ? `备份文件核对通过；有 ${plan.conflicts.length} 条重名提示，恢复时会新建学习本，不会覆盖现有内容`
          : '备份文件核对通过，恢复时会新建一个学习本，不会覆盖现有内容',
      );
    } catch {
      setPreview(null);
      setError('读取备份文件失败，未做任何改动。');
    }
  };

  // 拖入时页面可能还没挂载。由恢复页读取一次，取消或切换学习本不会留在工作区。
  const handled=useRef(new WeakSet<object>());
  useEffect(()=>{
    if(!backupDrop||handled.current.has(backupDrop))return;
    handled.current.add(backupDrop);
    setBackupDrop(null);
    if(backupDrop.book===activeNotebook.id)void loadFile(backupDrop.raw);
  },[backupDrop,activeNotebook.id,setBackupDrop]);

  const handleRestore = async () => {
    if (!preview || restoring) return;
    setRestoring(true);
    setError(null);
    try {
      const result = await restoreNotebookBackup(preview.backup);
      if (!result.ok || !result.id || !result.name) {
        setError(result.message ?? '恢复备份失败，未覆盖任何现有学习本。');
        return;
      }
      setRestored({
        name: result.name,
        id: result.id,
        conflicts: result.conflicts ?? preview.plan.conflicts.map((item) => item.message),
      });
      setPreview(null);
    } finally {
      setRestoring(false);
    }
  };

  const summary = preview?.backup.summary;

  return (
    <div className="tab-scroll" ref={scrollRef} onScroll={onScroll}>
      <div className="tab-page backup-page" data-backup-page-root="true">
        <div className="backup-block"><SiteArchive/></div>
        <header className="backup-head">
          <h2 className="video-title">备份与恢复</h2>
          <p className="t-small">把这本的资料、笔记和对话存成一个文件。换设备或清理浏览器前，先下载一份。</p>
          <p className="t-meta">
            《{activeNotebook.name}》 · 资料 {docs.length} 份 · 笔记{' '}
            {ws.notes.length} 篇 · 自由对话 {ws.qaTurns.length} 轮 · 自测记录 {ws.quizAttempts.length} 条 · 卡片{' '}
            {ws.cards.length} 张。
          </p>
          <button type="button" className="btn btn-sm" data-open-readonly="true"
            onClick={() => ensureTab('readonly')}>分享副本（先预览）</button>
        </header>

        <section className="backup-block" data-backup-section="create">
          <h3 className="video-block-title">备份这个学习本</h3>
          <p className="t-small">备份不含题目图片。文件里有你的私人记录，请勿公开。</p>
          <div className="backup-actions">
            <button
              type="button"
              className="btn btn-primary"
              data-backup-create="true"
              onClick={handleCreateBackup}
            >
              下载备份文件
            </button>
          </div>
          {createdInfo && (
            <div className="backup-note" data-backup-created-summary="true">
              已生成备份 · {formatDateTime(createdInfo.createdAt)}
              <details><summary>技术信息</summary>版本 v{createdInfo.version} · {BACKUP_ALGORITHM} · 完整性校验和{' '}
                <span className="mono">{createdInfo.checksum}</span></details>
            </div>
          )}
        </section>

        <section className="backup-block" data-backup-section="restore">
          <h3 className="video-block-title">用备份恢复</h3>
          <p className="t-small">
            先选文件，核对内容再恢复。恢复时会新建一个学习本，不覆盖已有资料。
          </p>
          <div className="backup-actions">
            <label className="btn backup-file-label">
              选择备份文件
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="backup-file-input"
                data-backup-file="true"
                onChange={(event) => void handleFileChange(event)}
              />
            </label>
          </div>

          {error && (
            <p className="backup-error" role="alert" data-backup-error="true">
              {error}
            </p>
          )}

          {preview && summary && (
            <div className="backup-preview" data-backup-preview="true">
              <div className="backup-preview-head">
                <h4>备份预览</h4>
                <span className="tag tag-ok" data-backup-integrity="ok">
                  完整性校验通过 · 版本 v{preview.backup.version}
                </span>
              </div>
              <p className="t-meta">
                原学习本《{preview.backup.payload.notebook.name}》 · {formatDateTime(preview.backup.createdAt)}
              </p>
              <details><summary>技术信息</summary>版本 v{preview.backup.version} · {preview.backup.algorithm} · 完整性校验和{' '}
                <span className="mono">{preview.backup.checksum}</span></details>
              <p className="t-small">
                资料 {summary.docCount} 份 · 笔记 {summary.noteCount} 篇 · 摘录{' '}
                {summary.excerptCount} 条 · 自由对话 {summary.qaTurnCount} 轮 · 卡片 {summary.cardCount} 张 · 讲义{' '}
                {summary.handoutCount} 份 · 信息图 {summary.infographicCount} 份 · 视频概览 {summary.videoCount} 份 · 交互练习{' '}
                {summary.exerciseCount} 份
              </p>
              <div className="backup-conflicts" data-backup-conflicts="true">
                <h5>冲突提示</h5>
                {preview.plan.conflicts.length === 0 ? (
                  <p className="t-small" data-backup-conflict="none">
                    没有重名冲突。
                  </p>
                ) : (
                  preview.plan.conflicts.map((conflict) => (
                    <p key={`${conflict.kind}-${conflict.existingId ?? ''}`} className="backup-conflict-row" data-backup-conflict={conflict.kind}>
                      {conflict.message}
                    </p>
                  ))
                )}
                <p className="t-small">
                  会新建《{preview.plan.newName}》，不覆盖现有学习本。原备份文件也会保留。
                </p>
              </div>
              <div className="backup-actions">
                <button
                  type="button"
                  className="btn"
                  data-backup-restore="true"
                  onClick={() => void handleRestore()}
                  disabled={restoring}
                >
                  {restoring ? '正在校验并恢复为新学习本…' : '恢复为新学习本（不覆盖现有）'}
                </button>
              </div>
            </div>
          )}

          {restored && (
            <p className="backup-restored" role="status" data-backup-restored="true">
              已恢复成新学习本《{restored.name}》，原来的学习本没有被改动。
              {restored.conflicts.length > 0 ? ` 恢复时已自动处理 ${restored.conflicts.length} 条重名提示。` : ''}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
