import { studyNotice } from '../../lib/studyCopy';
import { useEffect, useMemo, useState } from 'react';
import { downloadText } from '../../lib/export';
import { formatDateTime } from '../../lib/provenance';
import {
  READONLY_PACK_NOTICE,
  READONLY_PACK_VERSION,
  buildReadonlyPack,
  buildReadonlyPackPreview,
  inspectReadonlyPackHtml,
  isPublicShareSource,
  readonlyPackFileNames,
  renderReadonlyPackHtml,
  reopenReadonlyPack,
  serializeReadonlyPack,
  verifyReadonlyPack,
  type ReadonlyArtifactKind,
  type ReadonlyPack,
  type ReadonlyPackOptions,
  type ReadonlyPackPreview,
} from '../../lib/readonlyPack';
import { sourceRevisionOf } from '../../lib/sourceAnchor';
import { useXunye } from '../../state/XunyeContext';
import { useTabScroll } from './useTabScroll';

const ARTIFACT_KIND_LABELS: Record<ReadonlyArtifactKind, string> = {
  handout: '逐页讲义',
  infographic: '单页信息图',
  video_storyboard: '视频分镜',
  controlled_exercise: '交互练习',
  outline: '复习提纲',
  compare: '对照表',
};

const SOURCE_KIND_LABELS: Record<string, string> = {
  demo: '自创演示资料（可公开）',
  discovery: '已获准公开的资料（可公开）',
  user: '用户导入资料（默认剔除）',
  note: '笔记转来源（默认剔除）',
};

interface ReadonlyResultState {
  pack: ReadonlyPack;
  raw: string;
  html: string;
  filenames: { json: string; html: string };
  htmlCheckOk: boolean;
  checksum: string;
  completedAt: number;
}

interface ReopenState {
  state: 'ok' | 'fail';
  message: string;
}

export function ReadonlyCopyTab({ tabId }: { tabId: string }) {
  const { activeNotebook, docs, chunks, ws, showToast } = useXunye();
  const { ref: scrollRef, onScroll } = useTabScroll(tabId);
  const [title, setTitle] = useState('');
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[] | null>(null);
  const [selectedArtifactKeys, setSelectedArtifactKeys] = useState<string[]>([]);
  const [preview, setPreview] = useState<ReadonlyPackPreview | null>(null);
  const [result, setResult] = useState<ReadonlyResultState | null>(null);
  const [reopen, setReopen] = useState<ReopenState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [staleNotice, setStaleNotice] = useState<string | null>(null);

  const defaultTitle = `${activeNotebook.name} 分享副本`;
  const eligibleSourceIds = useMemo(
    () => docs.filter((doc) => isPublicShareSource(doc, ws.sourceArchive)).map((doc) => doc.id),
    [docs, ws.sourceArchive],
  );
  const effectiveSourceIds = useMemo(
    () => selectedSourceIds ?? eligibleSourceIds,
    [selectedSourceIds, eligibleSourceIds],
  );
  const snapshot = useMemo(
    () => ({ notebook: activeNotebook, docs, chunks, workspace: ws }),
    [activeNotebook, docs, chunks, ws],
  );
  const options = useMemo<ReadonlyPackOptions>(
    () => ({
      title: title.trim() || undefined,
      selectedSourceIds: effectiveSourceIds,
      selectedArtifactKeys,
    }),
    [title, effectiveSourceIds, selectedArtifactKeys],
  );
  const candidates = useMemo(
    () => buildReadonlyPackPreview(snapshot, options),
    [snapshot, options],
  );

  useEffect(() => {
    setTitle('');
    setSelectedSourceIds(null);
    setSelectedArtifactKeys([]);
    setPreview(null);
    setResult(null);
    setReopen(null);
    setError(null);
    setStaleNotice(null);
  }, [activeNotebook.id]);

  // 资料、版本或授权变化都会改变导出内容指纹：旧预览立即失效，不能继续直接导出新正文
  useEffect(() => {
    if (!preview) return;
    if (preview.fingerprint === candidates.fingerprint) return;
    setPreview(null);
    setResult(null);
    setReopen(null);
    setError(null);
    setStaleNotice('资料、版本或授权已变化，旧预览已失效，请重新预览后再导出。');
  }, [candidates.fingerprint, preview]);

  const clearPreview = () => {
    setPreview(null);
    setResult(null);
    setReopen(null);
    setError(null);
    setStaleNotice(null);
  };

  const toggleSource = (id: string) => {
    const next = effectiveSourceIds.includes(id)
      ? effectiveSourceIds.filter((item) => item !== id)
      : [...effectiveSourceIds, id];
    setSelectedSourceIds(next);
    clearPreview();
  };

  const toggleArtifact = (key: string) => {
    const next = selectedArtifactKeys.includes(key)
      ? selectedArtifactKeys.filter((item) => item !== key)
      : [...selectedArtifactKeys, key];
    setSelectedArtifactKeys(next);
    clearPreview();
  };

  const handlePreview = () => {
    const next = buildReadonlyPackPreview(snapshot, options);
    setPreview(next);
    setResult(null);
    setReopen(null);
    setError(null);
    setStaleNotice(null);
    showToast(
      next.canBuild
        ? '已生成分享副本预览（尚未导出任何文件）'
        : next.blockingIssues[0] ?? '请先勾选至少一份可公开来源',
    );
  };

  const handleGenerate = () => {
    if (!preview || !preview.canBuild) return;
    setError(null);
    setReopen(null);
    // 导出时按当前资料、当前版本、实际选项与授权重新核对，不信任旧预览里的结论
    const freshPreview = buildReadonlyPackPreview(snapshot, options);
    if (!freshPreview.canBuild || freshPreview.fingerprint !== preview.fingerprint) {
      setPreview(null);
      setResult(null);
      setStaleNotice('资料、版本或授权已变化，旧预览已失效，请重新预览后再导出。');
      return;
    }
    const actualSelectedIds = new Set(effectiveSourceIds);
    if (freshPreview.selectedSources.some((id) => !actualSelectedIds.has(id))) {
      setPreview(null);
      setResult(null);
      setError('导出复核未通过：实际勾选来源与预览不一致，已中止下载，请重新预览。');
      return;
    }
    for (const id of freshPreview.selectedSources) {
      const doc = docs.find((item) => item.id === id);
      if (!doc || !isPublicShareSource(doc, ws.sourceArchive)) {
        setPreview(null);
        setResult(null);
        setStaleNotice('资料、版本或授权已变化，旧预览已失效，请重新预览后再导出。');
        return;
      }
    }
    const built = buildReadonlyPack(snapshot, options);
    if (!built.ok || !built.pack) {
      setResult(null);
      setError(`只读包生成自检未通过：${built.issues.join('；') || '未知原因'}`);
      return;
    }
    for (const src of built.pack.sources) {
      const doc = docs.find((item) => item.id === src.id);
      const option = freshPreview.sources.find((item) => item.id === src.id);
      if (
        !doc ||
        !option?.eligible ||
        !isPublicShareSource(doc, ws.sourceArchive) ||
        sourceRevisionOf(doc).revisionId !== src.revisionId ||
        !actualSelectedIds.has(src.id)
      ) {
        setPreview(null);
        setResult(null);
        setError('导出复核未通过：来源版本或公开授权已变化，已中止下载，请重新预览。');
        return;
      }
    }
    const verified = verifyReadonlyPack(built.pack);
    if (!verified.ok) {
      setResult(null);
      setError(`只读包完整性校验未通过：${verified.issues.join('；')}`);
      return;
    }
    const html = renderReadonlyPackHtml(built.pack);
    const htmlCheck = inspectReadonlyPackHtml(built.pack, html);
    if (!htmlCheck.ok) {
      setResult(null);
      setError(`离线只读 HTML 自检未通过：${htmlCheck.issues.join('；')}`);
      return;
    }
    const raw = serializeReadonlyPack(built.pack);
    const filenames = readonlyPackFileNames(built.pack);
    downloadText(filenames.json, raw, 'application/json;charset=utf-8');
    downloadText(filenames.html, html, 'text/html;charset=utf-8');
    setResult({
      pack: built.pack,
      raw,
      html,
      filenames,
      htmlCheckOk: htmlCheck.ok,
      checksum: built.pack.checksum.value,
      completedAt: Date.now(),
    });
    showToast(
      `已生成分享副本（公开来源 ${built.pack.sources.length} 份 · 选定产物 ${built.pack.artifacts.length} 项）；仅本地保存，未上线、不分享`,
    );
  };

  const handleReopen = () => {
    if (!result) return;
    const reopened = reopenReadonlyPack(result.raw);
    if (
      reopened.verify.ok &&
      reopened.pack &&
      reopened.htmlCheck?.ok &&
      reopened.pack.checksum.value === result.checksum
    ) {
      const pack = reopened.pack;
      setReopen({
        state: 'ok',
        message: `离线重开抽查通过：版本 v${pack.packVersion} · 校验和一致（${pack.checksum.value}） · 公开来源 ${pack.sources.length} 份 · 选定产物 ${pack.artifacts.length} 项 · 中文/来源/产物/隐私/离线五项自检通过。`,
      });
      showToast('离线重开抽查通过：只读包校验和一致，五项自检通过');
      return;
    }
    const issues = [
      ...reopened.verify.issues,
      ...(reopened.htmlCheck?.issues ?? []),
    ];
    setReopen({
      state: 'fail',
      message: `离线重开抽查未通过：${Array.from(new Set(issues)).join('；') || '校验和不一致'}`,
    });
    showToast('离线重开抽查未通过，请重新生成分享副本');
  };

  const canGenerate = Boolean(preview && preview.canBuild && !result);

  return (
    <div className="tab-scroll" ref={scrollRef} onScroll={onScroll}>
      <div className="tab-page readonly-page" data-readonly-page-root="true">
        <header className="readonly-head">
          <p className="t-meta">
            分享副本 v{READONLY_PACK_VERSION} · 先预览后导出 · 仅保存在本机
          </p>
          <h2 className="video-title">分享副本（先预览）</h2>
          <p className="video-notice">{studyNotice(READONLY_PACK_NOTICE)}</p>
          <p className="t-small">
            把可公开的讲义和复习材料打包成离线文件，发给同学也能直接打开看。你的笔记、聊天、错题记录和 AI Key 会自动去掉，文件只保存在本机，不会自动上传。
          </p>
          <p className="t-meta">
            当前学习本：《{activeNotebook.name}》 · 资料 {docs.length} 份（可公开 {eligibleSourceIds.length} 份） · 本页不联网、不上传、不分享；备份请打开“备份与恢复”。
          </p>
        </header>

        <section className="backup-block" data-readonly-section="select">
          <h3 className="video-block-title">一、选择标题、公开讲义与附带复习材料</h3>
          <label className="readonly-field">
            <span className="t-small">分享副本标题</span>
            <input
              type="text"
              className="input readonly-title-input"
              data-readonly-title="true"
              aria-label="分享副本标题"
              placeholder={defaultTitle}
              maxLength={80}
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                clearPreview();
              }}
            />
          </label>

          <div className="readonly-pick" data-readonly-section="sources">
            <h4 className="readonly-pick-title">可公开来源（仅勾选的来源进入只读包）</h4>
            {candidates.sources.length === 0 ? (
              <p className="t-small">这个学习本还没有资料；非可公开来源默认剔除，不会进入分享副本。</p>
            ) : (
              <div className="readonly-check-list">
                {candidates.sources.map((option) => {
                  const checked = option.eligible && effectiveSourceIds.includes(option.id);
                  return (
                    <label
                      key={option.id}
                      className={`readonly-check-row${option.eligible ? '' : ' is-disabled'}`}
                      data-readonly-source={option.id}
                    >
                      <input
                        type="checkbox"
                        className="readonly-checkbox"
                        checked={checked}
                        disabled={!option.eligible}
                        onChange={() => toggleSource(option.id)}
                      />
                      <span className="readonly-check-main">
                        <span className="readonly-check-title">{option.title}</span>
                        <span className="t-meta">
                          {[
                            option.type,
                            `v${option.revisionNo}`,
                            SOURCE_KIND_LABELS[option.source] ?? option.source,
                          ].join(' · ')}
                          {option.reason ? ` · ${studyNotice(option.reason)}` : ''}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div className="readonly-pick" data-readonly-section="artifacts">
            <h4 className="readonly-pick-title">附带的复习材料（只包含引用了上述公开讲义的材料）</h4>
            {candidates.artifacts.length === 0 ? (
              <p className="t-small">
                这个学习本还没有可附带的复习材料。可先用已勾选的公开资料新建讲义、信息图、视频分镜、交互练习、复习提纲或对照表。
              </p>
            ) : (
              <div className="readonly-check-list">
                {candidates.artifacts.map((option) => {
                  const checked = option.eligible && selectedArtifactKeys.includes(option.key);
                  return (
                    <label
                      key={option.key}
                      className={`readonly-check-row${option.eligible ? '' : ' is-disabled'}`}
                      data-readonly-artifact={option.key}
                    >
                      <input
                        type="checkbox"
                        className="readonly-checkbox"
                        checked={checked}
                        disabled={!option.eligible}
                        onChange={() => toggleArtifact(option.key)}
                      />
                      <span className="readonly-check-main">
                        <span className="readonly-check-title">
                          {ARTIFACT_KIND_LABELS[option.kind] ?? option.kind} ·《{option.kind === 'controlled_exercise' ? option.title.replace(/^受控交互练习/, '交互练习') : option.title}》
                        </span>
                        <span className="t-meta">
                          {formatDateTime(option.createdAt)} · 引用来源 {option.sourceDocCount} 份
                          {option.reason ? ` · ${studyNotice(option.reason)}` : ''}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div className="backup-actions">
            <button
              type="button"
              className={canGenerate ? 'btn' : 'btn btn-primary'}
              data-readonly-preview-btn="true"
              onClick={handlePreview}
            >
              预览分享副本（先预览，不导出）
            </button>
          </div>
          {staleNotice && (
            <p className="backup-error" role="alert" data-readonly-stale="true">
              {staleNotice}
            </p>
          )}
          {error && (
            <p className="backup-error" role="alert" data-readonly-error="true">
              {studyNotice(error)}
            </p>
          )}
        </section>

        {preview && (
          <section
            className="backup-block readonly-preview"
            data-readonly-preview="true"
            data-readonly-can-build={preview.canBuild ? 'true' : 'false'}
          >
            <h3 className="video-block-title">二、预览结果（尚未导出任何文件）</h3>
            <p className="t-meta">
              标题：《{preview.title}》 · 可公开来源已选 {preview.selectedSources.length} 份 · 选定产物{' '}
              {preview.selectedArtifacts.length} 项 · 预估大小约{' '}
              {Math.max(1, Math.ceil(preview.estimatedBytes / 1024))} KB · 版本 v{READONLY_PACK_VERSION}
            </p>
            <p className="t-small">
              分享副本只保留公开资料、选中的复习材料和对应出处，不会带出你的聊天、错题、笔记、AI Key 或本机路径。只保存在本地，不会自动上传。
            </p>
            {preview.blockingIssues.length > 0 && (
              <div className="backup-error" role="alert" data-readonly-blocking="true">
                {preview.blockingIssues.map((issue) => (
                  <p key={issue}>{studyNotice(issue)}</p>
                ))}
              </div>
            )}
            {preview.warnings.length > 0 && (
              <div className="readonly-warnings" data-readonly-warnings="true">
                {preview.warnings.map((warning) => (
                  <p key={warning} className="t-small">
                    {studyNotice(warning)}
                  </p>
                ))}
              </div>
            )}
            <div className="readonly-excluded" data-readonly-excluded="true">
              <h4 className="readonly-pick-title">已自动隐藏的私人内容</h4>
              <p className="t-small">
                自由对话 {preview.excludedCounts.freeChat} 条 · 错题/自测/复查{' '}
                {preview.excludedCounts.wrongPractice} 条 · 薄弱标记与闪卡复习{' '}
                {preview.excludedCounts.weakMarkers} 条 · 笔记/摘录/归档{' '}
                {preview.excludedCounts.privateNotes} 条 · 非可公开来源{' '}
                {preview.excludedCounts.nonPublicSources} 份（其中无法确认授权旧记录{' '}
                {preview.excludedCounts.suspiciousSources} 份） · 被剔除选定产物{' '}
                {preview.excludedCounts.excludedArtifacts} 项 · 疑似登录信息或私人路径命中{' '}
                <span className="mono">{preview.sensitiveHits}</span> 处（已脱敏剔除）
              </p>
              <ul className="readonly-category-list">
                {preview.excluded.categories.map((category) => (
                  <li key={category} className="t-small">
                    {studyNotice(category)}
                  </li>
                ))}
              </ul>
              {preview.excluded.sources.length > 0 && (
                <p className="t-small">
                  已剔除来源：
                  {preview.excluded.sources
                    .map((item) => `《${item.title}》（${studyNotice(item.reason)}）`)
                    .join('、')}
                </p>
              )}
            </div>
            {canGenerate && (
              <div className="backup-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  data-readonly-generate="true"
                  onClick={handleGenerate}
                >
                  生成并下载分享副本（JSON + 离线 HTML）
                </button>
              </div>
            )}
          </section>
        )}

        {result && (
          <section className="backup-block readonly-result" data-readonly-result="true">
            <h3 className="video-block-title">三、已生成的本地分享副本</h3>
            <p className="t-small">已下载两个本地文件（不会自动上传或分享）：</p>
            <ul className="readonly-file-list">
              <li>
                <span className="mono">{result.filenames.json}</span> · 只读包 JSON（按允许字段清单生成，来源字段{' '}
                {result.pack.manifest.sourceFields.length} 项）
              </li>
              <li>
                <span className="mono">{result.filenames.html}</span> · 离线只读 HTML（无脚本、无外链、可直接离线打开）
              </li>
            </ul>
            <p className="t-meta">
              版本 v{result.pack.packVersion} · 校验和 <span className="mono">{result.checksum}</span> · 公开来源{' '}
              {result.pack.manifest.counts.sources} 份 · 选定产物 {result.pack.manifest.counts.artifacts} 项 ·
              证据索引 {result.pack.manifest.counts.evidence} 条 · 生成于 {formatDateTime(result.completedAt)}
            </p>
            <p className="t-small">
              离线 HTML 自检：{result.htmlCheckOk ? '中文、来源、产物、隐私、离线五项通过' : '未通过'}。
              {studyNotice(result.pack.notice)}
            </p>
            <div className="backup-actions">
              <button
                type="button"
                className="btn"
                data-readonly-reopen="true"
                onClick={handleReopen}
              >
                检查打包文件能否正常打开
              </button>
            </div>
            <p
              className={`readonly-reopen-status${reopen?.state === 'fail' ? ' is-fail' : ''}`}
              role="status"
              data-readonly-reopen-status={reopen?.state ?? 'idle'}
            >
              {reopen ? studyNotice(reopen.message) : '尚未执行离线重开抽查。'}
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
