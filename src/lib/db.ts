import { canRefreshTeaching, needsTeachingRefresh, refreshCourseTurns, upgradeCourse } from './courseUpgrade.ts';
import type { CoursePreview } from './coursePack.ts';
import { normalizeSourceTree } from './sourceTree.ts';
// IndexedDB 持久化：按学习本隔离资料、切块、工作区、缓存，并负责无损迁移
import type {
  BoundaryMeta,
  BoundaryRecord,
  BoundaryStamp,
  BoundaryWrite,
  Chunk,
  Doc,
  Job,
  Notebook,
  NotebookTask,
  WorkspaceState,
} from './types.ts';
import { accountStore } from './account.ts';
import { attachInk, changeNoteInk, checkedInk, explicitlyClearedInk, liveInk, validInkDoc } from './notebookBackup.ts';
import { applyNoteRecovery, noteRecoveryStorageKey } from './noteProvenance.ts';
import type { InkDocV1, InkRow } from './inkCodec.ts';
import { migrateStudyPrefs } from './studyPrefsStorage.ts';
import { readLearn } from './learn.ts';
import {mergeHomeroom,readHomeroom,type HomeroomState} from './homeroom.ts'
import {cacheLedger,parseLedger,toLedger,type HomeroomLedger} from './homeroomLedger.ts'
import {readBrowserRev,writeBrowserRev,reconcileWorkspace,revKey,mergeLearn} from './tabSync.ts';
import {mergeProfiles,emptyProfile} from './studyProfile.ts';
import { profileFrom,writeProfile } from './learnerProfile.ts';
import { createDefaultWorkspace } from './types.ts';
import { normalizeQaMode } from './qaModes.ts';
import { normalizeDiscoveryState } from './discovery.ts';
import { normalizeHandoutState } from './handout.ts';
import { normalizeVideoState } from './videoOverview.ts';
import { normalizeExerciseState } from './controlledExercise.ts';

export const DB_NAME = 'xunye-db';
export const DB_VERSION = 3;
export const DEFAULT_NOTEBOOK_ID = 'nb-default';
export const DEFAULT_NOTEBOOK_NAME = '默认学习本';

const LEGACY_WORKSPACE_KEY = 'workspace';
const ACTIVE_NOTEBOOK_KEY = 'xunye.meta.activeNotebook';
const MIGRATION_KEY = 'xunye.meta.migration.v2';

export interface NotebookStoreOptions {
  name?: string;
  version?: number;
  factory?: IDBFactory;
  /** 口令资料库的第一本用随机编号。所有人都叫 nb-default 会在书房里撞名。 */
  first?: string;
}

export interface MigrationResult {
  migrated: boolean;
  defaultNotebookId: string;
}

export interface NotebookSnapshot {
  notebook: Notebook;
  docs: Doc[];
  chunks: Chunk[];
  workspace: WorkspaceState;
  cacheKeys: string[];
  ink?: InkRow[];
  photos?: { key:string; value:import('./photoStore.ts').StoredPhoto[] }[];
}

export interface BoundaryCommitResult {
  applied: boolean;
  duplicate: boolean;
  version: number;
  job: Job;
}

export class BoundaryConflictError extends Error {
  readonly reason: string;

  constructor(reason: string, message?: string) {
    super(message ?? reason);
    this.name = 'BoundaryConflictError';
    this.reason = reason;
  }
}

interface BoundaryRecordStorageRecord {
  notebookId: string;
  collection: string;
  id: string;
  value: BoundaryRecord;
  version: number;
  jobId: string;
  cancelState: BoundaryStamp['cancelState'];
  updatedAt: number;
}

interface MigrationRecord {
  version: number;
  migratedAt: number;
  defaultNotebookId: string;
}

type ScopedDocRecord = Doc & { notebookId: string };
type ScopedChunkRecord = Chunk & { notebookId: string };
type WorkspaceRecord = { notebookId: string; workspace: WorkspaceState; updatedAt: number };
type CacheRecord<T = unknown> = { notebookId: string; key: string; value: T; updatedAt: number };
type PendingInk = { id: string; createdAt: number; updatedAt: number; bases: number[]; value: InkDocV1 };

// 手写稿是本册内容。普通载入也读取它，不能依赖「包含照片」选项，或把整库照片拉进内存。
async function readInk(tx: IDBTransaction, id: string): Promise<InkRow[]> {
  const store = tx.objectStore('nb_cache');
  const records: CacheRecord<InkDocV1>[] = await reqDone(typeof IDBKeyRange === 'undefined'
    ? store.index('notebookId').getAll(id)
    : store.getAll(IDBKeyRange.bound([id, 'ink:'], [id, 'ink;'], false, true)));
  return records.filter(row => row.key.startsWith('ink:')).map(({ key, value }) => ({ key, value }));
}

function writeAttachments(tx: IDBTransaction, snapshot: NotebookSnapshot) {
  const store = tx.objectStore('nb_cache'), notebookId = snapshot.notebook.id;
  const rows = checkedInk(snapshot);
  for (const { key, value } of snapshot.photos ?? []) {
    if (!key.startsWith('photo:')) throw Error('照片分片编号无效');
    store.add({ notebookId, key, value, updatedAt: Date.now() });
  }
  for (const { key, value } of rows) store.add({ notebookId, key, value, updatedAt: Date.now() });
}

function getGlobalFactory(): IDBFactory {
  if (typeof indexedDB === 'undefined') {
    throw new Error('当前环境缺少 IndexedDB');
  }
  return indexedDB;
}

function ensureSchema(db: IDBDatabase): void {
  if (!db.objectStoreNames.contains('kv')) {
    db.createObjectStore('kv', { keyPath: 'key' });
  }
  if (!db.objectStoreNames.contains('notebooks')) {
    db.createObjectStore('notebooks', { keyPath: 'id' });
  }
  if (!db.objectStoreNames.contains('nb_docs')) {
    const store = db.createObjectStore('nb_docs', { keyPath: ['notebookId', 'id'] });
    store.createIndex('notebookId', 'notebookId', { unique: false });
  }
  if (!db.objectStoreNames.contains('nb_chunks')) {
    const store = db.createObjectStore('nb_chunks', { keyPath: ['notebookId', 'id'] });
    store.createIndex('notebookId', 'notebookId', { unique: false });
    store.createIndex('notebookDoc', ['notebookId', 'docId'], { unique: false });
  }
  if (!db.objectStoreNames.contains('nb_workspaces')) {
    db.createObjectStore('nb_workspaces', { keyPath: 'notebookId' });
  }
  if (!db.objectStoreNames.contains('nb_cache')) {
    const store = db.createObjectStore('nb_cache', { keyPath: ['notebookId', 'key'] });
    store.createIndex('notebookId', 'notebookId', { unique: false });
  }
  if (!db.objectStoreNames.contains('nb_boundary_meta')) {
    db.createObjectStore('nb_boundary_meta', { keyPath: 'notebookId' });
  }
  if (!db.objectStoreNames.contains('nb_boundary_jobs')) {
    const store = db.createObjectStore('nb_boundary_jobs', { keyPath: ['notebookId', 'jobId'] });
    store.createIndex('notebookId', 'notebookId', { unique: false });
  }
  if (!db.objectStoreNames.contains('nb_boundary_records')) {
    const store = db.createObjectStore('nb_boundary_records', {
      keyPath: ['notebookId', 'collection', 'id'],
    });
    store.createIndex('notebookId', 'notebookId', { unique: false });
    store.createIndex('notebookCollection', ['notebookId', 'collection'], { unique: false });
  }
}

function openRawDatabase(factory: IDBFactory, name: string, version: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let req: IDBOpenDBRequest;
    try {
      req = factory.open(name, version);
    } catch (err) {
      reject(err);
      return;
    }
    req.onupgradeneeded = () => {
      ensureSchema(req.result);
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        try {
          db.close();
        } catch {
          // 忽略关闭异常
        }
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('IndexedDB 打开失败'));
    req.onblocked = () => reject(new Error('IndexedDB 被其他连接占用'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB 事务失败'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB 事务已中止'));
  });
}

function reqDone<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB 请求失败'));
  });
}

async function withTx<T>(
  db: IDBDatabase,
  stores: string[],
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction) => Promise<T> | T,
): Promise<T> {
  const tx = db.transaction(stores, mode);
  const done = txDone(tx);
  try {
    const result = await run(tx);
    await done;
    return result;
  } catch (err) {
    try {
      tx.abort();
    } catch {
      // 事务可能已自动中止
    }
    await done.catch(() => undefined);
    throw err;
  }
}

import { normalizeStudy } from './guide.ts';

function normalizeWorkspace(saved: WorkspaceState | undefined, now: number): WorkspaceState {
  if (!saved) return createDefaultWorkspace(now);
  const base = createDefaultWorkspace(now);
  const tasks = (saved as Partial<WorkspaceState>).tasks;
  return {
    ...base,
    ...normalizeStudy(saved),
    ...(saved.sourceTree ? {sourceTree:normalizeSourceTree(saved.sourceTree)} : {}),
    readRanges: Array.isArray(saved.readRanges) ? saved.readRanges : [],
    tasks: Array.isArray(tasks) ? (tasks as NotebookTask[]) : [],
    derived: saved.derived && typeof saved.derived === 'object' ? saved.derived : base.derived,
    layout: saved.layout ?? base.layout,
    qaMode: normalizeQaMode((saved as Partial<WorkspaceState>).qaMode),
    discovery: normalizeDiscoveryState(
      (saved as Partial<WorkspaceState>).discovery ?? base.discovery,
    ),
    preset:
      saved.preset &&
      typeof saved.preset === 'object' &&
      typeof saved.preset.seededAt === 'number' &&
      Array.isArray(saved.preset.sourceDocIds) &&
      Array.isArray(saved.preset.gaps)
        ? saved.preset
        : null,
    ...normalizeHandoutState(saved as Partial<WorkspaceState>),
    ...normalizeVideoState(saved as Partial<WorkspaceState>),
    ...normalizeExerciseState(saved as Partial<WorkspaceState>),
  };
}

function unscopeDoc(record: ScopedDocRecord): Doc {
  const { notebookId, ...doc } = record;
  void notebookId;
  return doc;
}

function unscopeChunk(record: ScopedChunkRecord): Chunk {
  const { notebookId, ...chunk } = record;
  void notebookId;
  return chunk;
}

export function shouldSeedDemo(
  notebook: Notebook,
  docs: Doc[],
  workspace: WorkspaceState,
): boolean {
  return Boolean(notebook.allowDemoSeed && docs.length === 0 && !workspace.seededAt);
}

export class NotebookStore {
  private readonly name: string;
  private readonly version: number;
  private readonly factory: IDBFactory;
  private readonly first?: string;
  private dbPromise: Promise<IDBDatabase> | null = null;
  private readyPromise: Promise<void> | null = null;
  private initialized = false;
  private readonly tabRev=new Map<string,number>();
  private readonly tabBase=new Map<string,WorkspaceState>();
  private readonly carried=new Set<string>();

  constructor(options: NotebookStoreOptions = {}) {
    this.name = options.name ?? DB_NAME;
    this.version = options.version ?? DB_VERSION;
    this.factory = options.factory ?? getGlobalFactory();
    this.first = options.first;
  }

  private async openRaw(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    const promise = openRawDatabase(this.factory, this.name, this.version).catch((err) => {
      this.dbPromise = null;
      throw err;
    });
    this.dbPromise = promise;
    return promise;
  }

  private async ensureReady(): Promise<IDBDatabase> {
    const db = await this.openRaw();
    if (!this.initialized) {
      if (!this.readyPromise) {
        this.readyPromise = this.runMigration(db)
          .then(() => {
            this.initialized = true;
          })
          .catch((err) => {
            this.readyPromise = null;
            throw err;
          });
      }
      await this.readyPromise;
    }
    return db;
  }

  async migrate(): Promise<MigrationResult> {
    const db = await this.openRaw();
    return this.runMigration(db);
  }

  async close(): Promise<void> {
    const pending = this.dbPromise;
    this.dbPromise = null;
    this.readyPromise = null;
    this.initialized = false;
    this.tabRev.clear();this.tabBase.clear();this.carried.clear();
    if (pending) {
      try {
        const db = await pending;
        db.close();
      } catch {
        // 打开失败时无需关闭
      }
    }
  }

  private async runMigration(db: IDBDatabase): Promise<MigrationResult> {
    const marker = await this.readKv<MigrationRecord>(db, MIGRATION_KEY);
    if (marker) {
      return {
        migrated: false,
        defaultNotebookId: marker.defaultNotebookId || DEFAULT_NOTEBOOK_ID,
      };
    }

    const legacyStores = ['kv'];
    const hasLegacyDocs = db.objectStoreNames.contains('docs');
    const hasLegacyChunks = db.objectStoreNames.contains('chunks');
    if (hasLegacyDocs) legacyStores.push('docs');
    if (hasLegacyChunks) legacyStores.push('chunks');

    const txRead = db.transaction(legacyStores, 'readonly');
    const kvStore = txRead.objectStore('kv');
    const workspaceReq = reqDone(
      kvStore.get(LEGACY_WORKSPACE_KEY) as IDBRequest<{ key: string; value: WorkspaceState } | undefined>,
    );
    const activeReq = reqDone(
      kvStore.get(ACTIVE_NOTEBOOK_KEY) as IDBRequest<{ key: string; value: string } | undefined>,
    );
    const docsReq = hasLegacyDocs
      ? reqDone(txRead.objectStore('docs').getAll() as IDBRequest<Doc[]>)
      : Promise.resolve([] as Doc[]);
    const chunksReq = hasLegacyChunks
      ? reqDone(txRead.objectStore('chunks').getAll() as IDBRequest<Chunk[]>)
      : Promise.resolve([] as Chunk[]);
    const [workspaceRec, activeRec, legacyDocs, legacyChunks] = await Promise.all([
      workspaceReq,
      activeReq,
      docsReq,
      chunksReq,
    ]);
    const legacyWorkspace = workspaceRec?.value;

    return withTx(
      db,
      ['kv', 'notebooks', 'nb_docs', 'nb_chunks', 'nb_workspaces', 'nb_cache'],
      'readwrite',
      async (tx) => {
        const txKv = tx.objectStore('kv');
        const existingMarker = await reqDone(
          txKv.get(MIGRATION_KEY) as IDBRequest<{ key: string; value: MigrationRecord } | undefined>,
        );
        if (existingMarker?.value) {
          return {
            migrated: false,
            defaultNotebookId: existingMarker.value.defaultNotebookId || DEFAULT_NOTEBOOK_ID,
          };
        }
        const now = Date.now();
        const firstId = this.first ?? DEFAULT_NOTEBOOK_ID;
        const allowDemoSeed = !this.first &&
          legacyDocs.length === 0 && legacyChunks.length === 0 && !legacyWorkspace;
        const notebook: Notebook = {
          id: firstId,
          name: this.first ? '我的学习本' : DEFAULT_NOTEBOOK_NAME,
          createdAt: now,
          updatedAt: now,
          isDefault: !this.first,
          allowDemoSeed,
        };
        tx.objectStore('notebooks').put(notebook);

        const docStore = tx.objectStore('nb_docs');
        for (const doc of legacyDocs) {
          docStore.put({ ...doc, notebookId: firstId });
        }
        const chunkStore = tx.objectStore('nb_chunks');
        for (const chunk of legacyChunks) {
          chunkStore.put({ ...chunk, notebookId: firstId });
        }
        tx.objectStore('nb_workspaces').put({
          notebookId: firstId,
          workspace: normalizeWorkspace(legacyWorkspace, now),
          updatedAt: now,
        });
        txKv.put({
          key: MIGRATION_KEY,
          value: {
            version: DB_VERSION,
            migratedAt: now,
            defaultNotebookId: firstId,
          },
        });
        if (!activeRec?.value) {
          txKv.put({ key: ACTIVE_NOTEBOOK_KEY, value: firstId });
        }
        return { migrated: true, defaultNotebookId: firstId };
      },
    );
  }

  private async readKv<T>(db: IDBDatabase, key: string): Promise<T | undefined> {
    const tx = db.transaction('kv', 'readonly');
    const record = await reqDone(
      tx.objectStore('kv').get(key) as IDBRequest<{ key: string; value: T } | undefined>,
    );
    return record?.value;
  }

  async kvGet<T>(key: string): Promise<T | undefined> {
    const db = await this.ensureReady();
    return this.readKv<T>(db, key);
  }

  async kvSet<T>(key: string, value: T): Promise<void> {
    const db = await this.ensureReady();
    await withTx(db, ['kv'], 'readwrite', (tx) => {
      tx.objectStore('kv').put({ key, value });
    });
  }

  private async resolveActiveNotebook(db: IDBDatabase): Promise<Notebook> {
    const tx = db.transaction(['kv', 'notebooks'], 'readonly');
    const activeReq = reqDone(
      tx.objectStore('kv').get(ACTIVE_NOTEBOOK_KEY) as IDBRequest<{ key: string; value: string } | undefined>,
    );
    const notebooksReq = reqDone(
      tx.objectStore('notebooks').getAll() as IDBRequest<Notebook[]>,
    );
    const [activeRec, notebooks] = await Promise.all([activeReq, notebooksReq]);
    const activeId = activeRec?.value;
    const notebook =
      notebooks.find((item) => item.id === activeId) ??
      notebooks.find((item) => item.isDefault) ??
      notebooks[0];
    if (!notebook) throw new Error('缺少可用学习本');
    return notebook;
  }

  private async resolveNotebookId(db: IDBDatabase, notebookId?: string): Promise<string> {
    if (notebookId) return notebookId;
    return (await this.resolveActiveNotebook(db)).id;
  }

  async listNotebooks(): Promise<Notebook[]> {
    const db = await this.ensureReady();
    const tx = db.transaction('notebooks', 'readonly');
    const notebooks = await reqDone(tx.objectStore('notebooks').getAll() as IDBRequest<Notebook[]>);
    return notebooks.sort(
      (a, b) =>
        Number(b.isDefault) - Number(a.isDefault) ||
        a.createdAt - b.createdAt ||
        a.id.localeCompare(b.id),
    );
  }

  async getNotebook(id: string): Promise<Notebook | undefined> {
    const db = await this.ensureReady();
    const tx = db.transaction('notebooks', 'readonly');
    return await reqDone(tx.objectStore('notebooks').get(id) as IDBRequest<Notebook | undefined>);
  }

  async getActiveNotebook(): Promise<Notebook> {
    const db = await this.ensureReady();
    return this.resolveActiveNotebook(db);
  }

  async getActiveNotebookId(): Promise<string> {
    return (await this.getActiveNotebook()).id;
  }

  async setActiveNotebook(id: string): Promise<Notebook> {
    const db = await this.ensureReady();
    return withTx(db, ['notebooks', 'kv'], 'readwrite', async (tx) => {
      const notebook = await reqDone(
        tx.objectStore('notebooks').get(id) as IDBRequest<Notebook | undefined>,
      );
      if (!notebook) throw new Error(`学习本不存在：${id}`);
      tx.objectStore('kv').put({ key: ACTIVE_NOTEBOOK_KEY, value: id });
      return notebook;
    });
  }

  async renameNotebook(id: string, name: string): Promise<Notebook> {
    const db = await this.ensureReady();
    const trimmed = name.trim();
    if (!trimmed) throw new Error('学习本名称不能为空');
    return withTx(db, ['notebooks'], 'readwrite', async (tx) => {
      const store = tx.objectStore('notebooks');
      const notebook = await reqDone(
        store.get(id) as IDBRequest<Notebook | undefined>,
      );
      if (!notebook) throw new Error(`学习本不存在：${id}`);
      const updated: Notebook = { ...notebook, name: trimmed, updatedAt: Date.now() };
      store.put(updated);
      return updated;
    });
  }

  async createNotebook(
    name: string,
    options: { id?: string; now?: number; activate?: boolean; allowDemoSeed?: boolean } = {},
  ): Promise<Notebook> {
    const db = await this.ensureReady();
    const trimmed = name.trim();
    if (!trimmed) throw new Error('学习本名称不能为空');
    const now = options.now ?? Date.now();
    const id =
      options.id ?? `nb-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const notebook: Notebook = {
      id,
      name: trimmed,
      createdAt: now,
      updatedAt: now,
      isDefault: false,
      allowDemoSeed: Boolean(options.allowDemoSeed),
    };
    await withTx(db, ['notebooks', 'nb_workspaces', 'kv'], 'readwrite', async (tx) => {
      const existing = await reqDone(
        tx.objectStore('notebooks').get(id) as IDBRequest<Notebook | undefined>,
      );
      if (existing) throw new Error(`学习本已存在：${id}`);
      tx.objectStore('notebooks').add(notebook);
      tx.objectStore('nb_workspaces').put({
        notebookId: id,
        workspace: createDefaultWorkspace(now),
        updatedAt: now,
      });
      if (options.activate) {
        tx.objectStore('kv').put({ key: ACTIVE_NOTEBOOK_KEY, value: id });
      }
    });
    return notebook;
  }

  async deleteNotebook(id: string): Promise<void> {
    const db = await this.ensureReady();
    await withTx(
      db,
      [
        'notebooks',
        'nb_docs',
        'nb_chunks',
        'nb_workspaces',
        'nb_cache',
        'nb_boundary_meta',
        'nb_boundary_jobs',
        'nb_boundary_records',
        'kv',
      ],
      'readwrite',
      async (tx) => {
        const notebooks = tx.objectStore('notebooks');
        const notebook = await reqDone(
          notebooks.get(id) as IDBRequest<Notebook | undefined>,
        );
        if (!notebook) return;
        if (notebook.isDefault) throw new Error('默认学习本不可删除');
        // 在删除事务中再核对一次，避免两个入口同时删空账户库。
        if (this.first && (await reqDone(notebooks.getAll())).length < 2) throw new Error('至少保留一本学习本');

        const docKeys = await reqDone(
          tx.objectStore('nb_docs').index('notebookId').getAllKeys(id) as IDBRequest<IDBValidKey[]>,
        );
        for (const key of docKeys) tx.objectStore('nb_docs').delete(key);
        const chunkKeys = await reqDone(
          tx.objectStore('nb_chunks').index('notebookId').getAllKeys(id) as IDBRequest<IDBValidKey[]>,
        );
        for (const key of chunkKeys) tx.objectStore('nb_chunks').delete(key);
        const cacheKeys = await reqDone(
          tx.objectStore('nb_cache').index('notebookId').getAllKeys(id) as IDBRequest<IDBValidKey[]>,
        );
        for (const key of cacheKeys) tx.objectStore('nb_cache').delete(key);
        tx.objectStore('nb_workspaces').delete(id);
        const jobKeys = await reqDone(
          tx.objectStore('nb_boundary_jobs').index('notebookId').getAllKeys(id) as IDBRequest<IDBValidKey[]>,
        );
        for (const key of jobKeys) tx.objectStore('nb_boundary_jobs').delete(key);
        const recordKeys = await reqDone(
          tx.objectStore('nb_boundary_records').index('notebookId').getAllKeys(id) as IDBRequest<IDBValidKey[]>,
        );
        for (const key of recordKeys) tx.objectStore('nb_boundary_records').delete(key);
        tx.objectStore('nb_boundary_meta').delete(id);
        notebooks.delete(id);
        tx.objectStore('kv').delete('sync:' + id);

        const activeRec = await reqDone(
          tx.objectStore('kv').get(ACTIVE_NOTEBOOK_KEY) as IDBRequest<
            { key: string; value: string } | undefined
          >,
        );
        if (activeRec?.value === id) {
          const remaining = await reqDone(
            notebooks.getAll() as IDBRequest<Notebook[]>,
          );
          const fallback = remaining.find((item) => item.isDefault) ?? remaining[0];
          if (fallback) {
            tx.objectStore('kv').put({ key: ACTIVE_NOTEBOOK_KEY, value: fallback.id });
          }
        }
      },
    );
  }

  async getDocs(notebookId?: string): Promise<Doc[]> {
    const db = await this.ensureReady();
    const targetId = await this.resolveNotebookId(db, notebookId);
    const tx = db.transaction('nb_docs', 'readonly');
    const docs = await reqDone(
      tx.objectStore('nb_docs').index('notebookId').getAll(targetId) as IDBRequest<ScopedDocRecord[]>,
    );
    return docs.map(unscopeDoc).sort((a, b) => a.addedAt - b.addedAt);
  }

  async getChunks(notebookId?: string): Promise<Chunk[]> {
    const db = await this.ensureReady();
    const targetId = await this.resolveNotebookId(db, notebookId);
    const tx = db.transaction('nb_chunks', 'readonly');
    const chunks = await reqDone(
      tx.objectStore('nb_chunks').index('notebookId').getAll(targetId) as IDBRequest<ScopedChunkRecord[]>,
    );
    return chunks
      .map(unscopeChunk)
      .sort((a, b) => a.docId.localeCompare(b.docId) || a.order - b.order);
  }

  async saveDocWithChunks(doc: Doc, chunks: Chunk[], notebookId?: string): Promise<void> {
    const db = await this.ensureReady();
    const targetId = await this.resolveNotebookId(db, notebookId);
    await withTx(db, ['notebooks', 'nb_docs', 'nb_chunks'], 'readwrite', async (tx) => {
      const notebook = await reqDone(
        tx.objectStore('notebooks').get(targetId) as IDBRequest<Notebook | undefined>,
      );
      if (!notebook) throw new Error(`学习本不存在：${targetId}`);
      const chunkStore = tx.objectStore('nb_chunks');
      const oldKeys = await reqDone(
        chunkStore.index('notebookDoc').getAllKeys([targetId, doc.id]) as IDBRequest<IDBValidKey[]>,
      );
      for (const key of oldKeys) chunkStore.delete(key);
      tx.objectStore('nb_docs').put({ ...doc, notebookId: targetId });
      for (const chunk of chunks) {
        chunkStore.put({ ...chunk, notebookId: targetId });
      }
    });
  }

  async deleteDoc(docId: string, notebookId?: string): Promise<void> {
    const db = await this.ensureReady();
    const targetId = await this.resolveNotebookId(db, notebookId);
    await withTx(db, ['nb_docs', 'nb_chunks'], 'readwrite', async (tx) => {
      tx.objectStore('nb_docs').delete([targetId, docId]);
      const chunkKeys = await reqDone(
        tx.objectStore('nb_chunks').index('notebookDoc').getAllKeys([targetId, docId]) as IDBRequest<
          IDBValidKey[]
        >,
      );
      for (const key of chunkKeys) tx.objectStore('nb_chunks').delete(key);
    });
  }

  // 只返回书名和课包标识。读取目录不能重置其他学习本的跨标签编辑基线。
  async courseBooks(){
    const db=await this.ensureReady();
    const tx=db.transaction(['nb_workspaces','notebooks'],'readonly');
    const [rows,books]=await Promise.all([
      reqDone(tx.objectStore('nb_workspaces').getAll() as IDBRequest<WorkspaceRecord[]>),
      reqDone(tx.objectStore('notebooks').getAll() as IDBRequest<Notebook[]>),
    ]);
    const byId=new Map(rows.map(row=>[row.notebookId,row.workspace?.study?.pack]));
    return books.map(({id,name})=>{
      const pack=byId.get(id);
      return {id,name,packId:pack?.id,rev:pack?.rev};
    });
  }

  /** 读到的最新进度和新目录一起提交。保留原 notebook、sync:*、照片、笔迹和后台任务。 */
  async upgradeCourse(id:string,view:CoursePreview):Promise<boolean> {
    const db=await this.ensureReady();
    const key=revKey(id);
    const stamp=await withTx(db,['notebooks','nb_workspaces','nb_docs','nb_chunks'],'readwrite',async tx=>{
      const workspaces=tx.objectStore('nb_workspaces');
      const docs=tx.objectStore('nb_docs'),chunks=tx.objectStore('nb_chunks');
      const [notebook,record,materials,pieces]=await Promise.all([
        reqDone(tx.objectStore('notebooks').get(id) as IDBRequest<Notebook|undefined>),
        reqDone(workspaces.get(id) as IDBRequest<WorkspaceRecord|undefined>),
        reqDone(docs.index('notebookId').getAll(id) as IDBRequest<ScopedDocRecord[]>),
        reqDone(chunks.index('notebookId').getAll(id) as IDBRequest<ScopedChunkRecord[]>),
      ]);
      if(!notebook || !record)throw Error('原学习本不存在');
      const current={notebook,workspace:record.workspace,docs:materials.map(unscopeDoc),chunks:pieces.map(unscopeChunk)};
      const next=upgradeCourse(current,view);
      if(next===current)return 0;
      const official=new Set(view.docs.map(d=>d.id));
      const ids=new Set(view.chunks.map(c=>c.id));
      for(const c of pieces){
        if(official.has(c.docId) && !ids.has(c.id))chunks.delete([id,c.id]);
        if(!official.has(c.docId) && ids.has(c.id))throw Error('资料分块重名，原本已保留');
      }
      for(const doc of next.docs)if(official.has(doc.id))docs.put({...doc,notebookId:id});
      for(const chunk of view.chunks)chunks.put({...chunk,notebookId:id});
      const updatedAt=Math.max(Date.now(),record.updatedAt+1,readBrowserRev(key)+1);
      workspaces.put({notebookId:id,workspace:next.workspace,updatedAt});
      return updatedAt;
    });
    if(stamp)writeBrowserRev(key,stamp);
    return !!stamp;
  }

  // One site-wide view, derived from the same notebook transactions as progress.
  async homeroomLedger(){
    const db=await this.ensureReady()
    const tx=db.transaction('nb_workspaces','readonly')
    const rows=await reqDone(tx.objectStore('nb_workspaces').getAll() as IDBRequest<WorkspaceRecord[]>)
    return toLedger(rows.flatMap(row=>readHomeroom(row.workspace.learn?.homeroom)??[]))
  }

  // Import facts under the same transaction as their notebook. Missing courses
  // stay in the default notebook and participate in the same read-only scan.
  async importHomeroom(input:HomeroomLedger){
    const incoming=parseLedger(JSON.stringify(input))
    const db=await this.ensureReady()
    const stamps=await withTx(db,['nb_workspaces'],'readwrite',async tx=>{
      const table=tx.objectStore('nb_workspaces')
      const rows=await reqDone(table.getAll() as IDBRequest<WorkspaceRecord[]>)
      const seen=new Set(rows.flatMap(r=>r.workspace.learn?.homeroom?.records.map(e=>e.id)??[]))
      const target=(pack:string)=>rows.find(r=>r.workspace.study?.pack?.id===pack)??rows.find(r=>r.notebookId===this.first)
      const changes=new Map<WorkspaceRecord,Partial<HomeroomState>>()
      for(const e of incoming.events){
        if(seen.has(e.id))continue
        const dst=target(e.sectionRef.split('#')[0])
        if(!dst)throw Error('学习本暂不可用')
        const change=changes.get(dst)??{records:[]}
        change.records!.push(e)
        changes.set(dst,change)
      }
      const home=rows.find(r=>r.notebookId===this.first)
      if(incoming.triage&&home)changes.set(home,{...changes.get(home),triage:incoming.triage})
      const updates:[string,number][]=[]
      for(const [row,patch] of changes){
        const learn=row.workspace.learn??{v:1 as const,log:[]}
        const homeroom=mergeHomeroom(readHomeroom(learn.homeroom),patch)
        if(JSON.stringify(homeroom)===JSON.stringify(learn.homeroom))continue
        const key=revKey(row.notebookId)
        const updatedAt=Math.max(Date.now(),row.updatedAt+1,readBrowserRev(key)+1)
        table.put({...row,updatedAt,workspace:{...row.workspace,learn:{...learn,homeroom}}})
        updates.push([key,updatedAt])
      }
      return updates
    })
    for(const [k,t] of stamps)writeBrowserRev(k,t)
  }

  async studyProfile(){
    const db=await this.ensureReady()
    const tx=db.transaction('nb_workspaces','readonly')
    const rows=await reqDone(tx.objectStore('nb_workspaces').getAll() as IDBRequest<WorkspaceRecord[]>)
    return rows.reduce((all,row)=>mergeProfiles(all,readLearn(row.workspace?.learn).profile),emptyProfile())
  }

  async learnerProfile(){
    const db=await this.ensureReady();
    const tx=db.transaction('nb_workspaces','readonly');
    const rows=await reqDone(tx.objectStore('nb_workspaces').getAll() as IDBRequest<WorkspaceRecord[]>);
    return profileFrom(rows.filter(row=>row.workspace?.learn).map(row=>readLearn(row.workspace.learn).log));
  }

  // 提笔与 IDB 提交之间可能立即刷新。每个标签页仅暂存尚未提交的最新矢量稿，
  // 不含文字，按资料库、学习本隔离。旧事务结束不能清掉后续一笔。
  private inkJournal(id: string) {
    const key = 'xunye:ink-recovery:' + JSON.stringify([this.name, id]);
    let pending: PendingInk[] = [];
    try {
      const raw = sessionStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) pending = parsed.filter(p => p && Array.isArray(p.bases) &&
          Number.isSafeInteger(p.updatedAt) && p.updatedAt >= 0 && validInkDoc(p.value));
      }
    } catch { /* 禁用会话存储时仍可直接写 IDB。 */ }
    return { pending, write(rows: PendingInk[]) {
      try {
        if (rows.length) sessionStorage.setItem(key, JSON.stringify(rows));
        else sessionStorage.removeItem(key);
      } catch { /* 不影响事务提交 */ }
    } };
  }

  async saveInkWorkspace(prev: WorkspaceState, next: WorkspaceState, noteId: string, id: string) {
    const note = next.notes.find(n => n.id === noteId);
    const before = prev.notes.find(n => n.id === noteId);
    if (!note || !before || prev === next) return;
    const { pending, write } = this.inkJournal(id);
    const last = pending.find(p => p.id === noteId && p.updatedAt === before.updatedAt);
    const bases = [...(last?.bases ?? []), before.inkMeta?.updatedAt ?? 0];
    const value = liveInk(next).find(row => row.key === 'ink:' + noteId)?.value;
    write([...pending.filter(p => p.id !== noteId), {
      id: noteId, createdAt: note.createdAt, updatedAt: note.updatedAt, bases,
      value: value ?? { v: 1, w: 720, h: 960, strokes: [] },
    }]);
    await this.saveWorkspace(next, id);
  }

  private async recoverInk(ws: WorkspaceState, id: string) {
    const { pending, write } = this.inkJournal(id);
    if (!pending.length) return ws;
    let next = ws;
    // 新笔记本身可能也在文字恢复信封里，沿用它的原版本检查。
    try { next = applyNoteRecovery(ws, localStorage.getItem(noteRecoveryStorageKey(id)), id).ws; }
    catch { /* 只恢复已有笔记的笔迹 */ }
    for (const item of pending) {
      const disk = ws.notes.find(n => n.id === item.id);
      const note = next.notes.find(n => n.id === item.id);
      if (!note || note.createdAt !== item.createdAt || !item.bases.includes(disk?.inkMeta?.updatedAt ?? 0) ||
          (disk && disk.updatedAt >= item.updatedAt)) continue;
      next = changeNoteInk(next, item.id, item.value, item.updatedAt);
    }
    if (next === ws) { write([]); return ws; }
    try { await this.saveWorkspace(next, id); }
    catch { /* 保留临时副本，交给工作台重试保存或导出备份。 */ }
    return next;
  }

  async loadWorkspace(notebookId?: string): Promise<WorkspaceState | undefined> {
    const db = await this.ensureReady();
    const targetId = await this.resolveNotebookId(db, notebookId);
    const tx = db.transaction(['nb_workspaces', 'nb_cache'], 'readonly');
    const [record, ink] = await Promise.all([
      reqDone(tx.objectStore('nb_workspaces').get(targetId) as IDBRequest<WorkspaceRecord | undefined>),
      readInk(tx, targetId),
    ]);
    const ws=record?.workspace ? attachInk(migrateStudyPrefs(normalizeStudy(record.workspace),targetId),
      checkedInk({ workspace: record.workspace, ink })) : undefined;
    this.tabRev.set(targetId,record?.updatedAt??0);
    if(ws)this.tabBase.set(targetId,structuredClone(ws));
    else this.tabBase.delete(targetId);
    this.carried.delete(targetId);
    return ws ? this.recoverInk(ws, targetId) : undefined;
  }

  /** 搬入按一次确认做成一个事务。占位本只允许替换刚为这次登录创建的空本。 */
  async addCopies(copies: NotebookSnapshot[], placeholder?: string, replace?:{active:string;applySettings:()=>void}): Promise<void> {
    if (!copies.length) return;
    const db=await this.ensureReady();
    const stores=['notebooks','nb_docs','nb_chunks','nb_workspaces','nb_cache','kv']
    if(replace)stores.push('nb_boundary_records','nb_boundary_jobs','nb_boundary_meta')
    await withTx(db,stores,'readwrite',async tx=>{
      const books=tx.objectStore('notebooks');
      if(replace){
        for(const name of stores)if(name!=='kv')tx.objectStore(name).clear()
      }
      if (placeholder) {
        if (placeholder!==this.first || copies[0].notebook.id!==placeholder) throw Error('目标学习本已变化');
        const rows=await reqDone(books.getAll()) as Notebook[];
        if(rows.length!==1 || rows[0].id!==placeholder) throw Error('目标学习本已变化');
        books.delete(placeholder);
        tx.objectStore('nb_workspaces').delete(placeholder);
      }
      for (const copy of copies) {
        const {notebook,docs,chunks,workspace}=copy;
        const notebookId=notebook.id;
        books.add(notebook);
        for (const doc of docs) tx.objectStore('nb_docs').add({...doc,notebookId});
        for (const chunk of chunks) tx.objectStore('nb_chunks').add({...chunk,notebookId});
        tx.objectStore('nb_workspaces').add({notebookId,workspace,updatedAt:Date.now()});
        writeAttachments(tx, copy);
      }
      tx.objectStore('kv').put({key:ACTIVE_NOTEBOOK_KEY,value:replace?.active??copies[0].notebook.id});
      replace?.applySettings()
    });
  }

  /** 资料、分块、工作区、图片、手写稿和同步基线一起替换。失败时旧本仍完整。 */
  async replaceNotebookSnapshot(snapshot:NotebookSnapshot, sync:unknown, insertOnly=false):Promise<void>{
    const db=await this.ensureReady();
    const {notebook,docs,chunks,workspace}=snapshot;
    const id=notebook.id;
    if(!this.first || !id || id===DEFAULT_NOTEBOOK_ID || notebook.isDefault)throw Error('账户学习本编号不符');
    await withTx(db,['notebooks','nb_docs','nb_chunks','nb_workspaces','nb_cache','kv',
      'nb_boundary_meta','nb_boundary_jobs','nb_boundary_records'],'readwrite',async tx=>{
      const books=tx.objectStore('notebooks');
      const previous=await reqDone(books.get(id));
      if(insertOnly && previous)throw Error('学习本已存在');
      const workspaces=tx.objectStore('nb_workspaces');
      const prior=await reqDone(workspaces.get(id) as IDBRequest<WorkspaceRecord|undefined>);
      // 经核验的空清单与旧调用方漏传手写字段有别，后者不得清空已有笔迹。
      if (!snapshot.ink && !liveInk(workspace).length && prior?.workspace.notes.some(n => n.inkMeta)) {
        throw Error('缺少手写分片清单，已保留本机版本');
      }
      const learn=mergeLearn(prior?.workspace.learn,workspace.learn);
      if(previous){
        for(const name of ['nb_docs','nb_chunks','nb_cache','nb_boundary_jobs','nb_boundary_records']){
          const store=tx.objectStore(name);
          for(const key of await reqDone(store.index('notebookId').getAllKeys(id)))store.delete(key);
        }
        tx.objectStore('nb_boundary_meta').delete(id);
      }
      books.put(notebook);
      for(const doc of docs)tx.objectStore('nb_docs').add({...doc,notebookId:id});
      for(const chunk of chunks)tx.objectStore('nb_chunks').add({...chunk,notebookId:id});
      writeAttachments(tx, snapshot);
      workspaces.put({notebookId:id,workspace:learn?{...workspace,learn}:workspace,updatedAt:Math.max(Date.now(),(prior?.updatedAt??0)+1)});
      tx.objectStore('kv').put({key:'sync:'+id,value:sync});
    });
  }

  async writeNotebookSnapshot(
    snapshot: NotebookSnapshot,
    options: { activate?: boolean } = {},
  ): Promise<void> {
    const db = await this.ensureReady();
    const { notebook, docs, chunks, workspace } = snapshot;
    await withTx(
      db,
      ['notebooks', 'nb_docs', 'nb_chunks', 'nb_workspaces', 'nb_cache', 'kv'],
      'readwrite',
      async (tx) => {
        const notebookStore = tx.objectStore('notebooks');
        const existing = await reqDone(
          notebookStore.get(notebook.id) as IDBRequest<Notebook | undefined>,
        );
        if (existing) throw new Error(`学习本已存在：${notebook.id}`);
        notebookStore.add(notebook);
        writeAttachments(tx, snapshot);
        const docStore = tx.objectStore('nb_docs');
        const chunkStore = tx.objectStore('nb_chunks');
        for (const doc of docs) {
          docStore.put({ ...doc, notebookId: notebook.id });
        }
        for (const chunk of chunks) {
          chunkStore.put({ ...chunk, notebookId: notebook.id });
        }
        tx.objectStore('nb_workspaces').put({
          notebookId: notebook.id,
          workspace,
          updatedAt: Date.now(),
        });
        if (options.activate) {
          tx.objectStore('kv').put({ key: ACTIVE_NOTEBOOK_KEY, value: notebook.id });
        }
      },
    );
  }

  async saveWorkspace(ws: WorkspaceState, notebookId?: string): Promise<void> {
    const db = await this.ensureReady();
    const targetId = await this.resolveNotebookId(db, notebookId);
    const key=revKey(targetId);
    const stores=['notebooks','nb_workspaces','nb_cache'];
    if(canRefreshTeaching(ws.study?.pack))stores.push('nb_docs','nb_chunks');
    const saved=await withTx(db, stores, 'readwrite', async (tx) => {
      const notebook = await reqDone(
        tx.objectStore('notebooks').get(targetId) as IDBRequest<Notebook | undefined>,
      );
      if (!notebook) throw new Error(`学习本不存在：${targetId}`);
      // 必须在同一读写事务里重读。localStorage 通知可能被禁用，也可能晚于事务提交。
      const table=tx.objectStore('nb_workspaces');
      const disk=await reqDone(table.get(targetId) as IDBRequest<WorkspaceRecord|undefined>);
      const rev=disk?.updatedAt??0, localRev=this.tabRev.get(targetId)??-1;
      const remote=readBrowserRev(key);
      const stale=this.carried.has(targetId)||localRev>=0&&(rev!==localRev||remote>localRev);
      const workspace=reconcileWorkspace(this.tabBase.get(targetId),disk?.workspace,ws,stale);
      // 旧标签可能刚打开另一节，磁盘上还没有同号回合。只在跨版续答时读取已提交的新版原文。
      if(disk&&needsTeachingRefresh(ws.study?.pack,workspace.study?.pack)){
        const current=new Set(disk.workspace.qaTurns);
        if(workspace.qaTurns.some(t=>!current.has(t)&&t.guide?.fromPack&&t.guide.role==='teach')){
          const [docs,chunks]=await Promise.all([
            reqDone(tx.objectStore('nb_docs').index('notebookId').getAll(targetId) as IDBRequest<ScopedDocRecord[]>),
            reqDone(tx.objectStore('nb_chunks').index('notebookId').getAll(targetId) as IDBRequest<ScopedChunkRecord[]>),
          ]);
          workspace.qaTurns=refreshCourseTurns(ws,workspace,docs.map(unscopeDoc),chunks.map(unscopeChunk),targetId,current);
        }
      }
      const updatedAt=Math.max(Date.now(),rev+1,localRev+1,remote+1);
      // 摘要与变动的分片必须同生共死。普通打字和自动保存不反复写整本手写稿。
      const cache = tx.objectStore('nb_cache');
      const old = new Map(disk?.workspace.notes.map(n => [n.id, n.inkMeta]));
      for (const note of workspace.notes) {
        const before = old.get(note.id);
        old.delete(note.id);
        if (before?.updatedAt === note.inkMeta?.updatedAt) continue;
        const key = 'ink:' + note.id;
        if (!note.inkMeta) {
          if (!explicitlyClearedInk(ws, key)) throw Error('旧工作区缺少手写稿，已保留当前版本');
          cache.delete([targetId, key]);
          continue;
        }
        const value = liveInk(ws).find(row => row.key === key)?.value;
        if (!value || !validInkDoc(value) || note.inkMeta.strokeCount !== value.strokes.length) {
          throw Error('手写草稿不完整，已保留上次保存的版本');
        }
        cache.put({ notebookId: targetId, key, value, updatedAt });
      }
      for (const id of old.keys()) cache.delete([targetId, 'ink:' + id]);
      table.put({notebookId:targetId,workspace,updatedAt});
      return {updatedAt,stale};
    });
    this.tabRev.set(targetId,saved.updatedAt);
    if(saved.stale)this.carried.add(targetId);
    this.tabBase.set(targetId,ws);
    writeBrowserRev(key,saved.updatedAt);
    const { pending, write } = this.inkJournal(targetId);
    if (pending.length) {
      const keep = pending.filter(item => !ws.notes.some(note => note.id === item.id &&
        (note.inkMeta?.updatedAt === item.updatedAt || !note.inkMeta && note.updatedAt === item.updatedAt)));
      if (keep.length !== pending.length) write(keep);
    }
  }

  async getCache<T>(key: string, notebookId?: string): Promise<T | undefined> {
    const db = await this.ensureReady();
    const targetId = await this.resolveNotebookId(db, notebookId);
    const tx = db.transaction('nb_cache', 'readonly');
    const record = await reqDone(
      tx.objectStore('nb_cache').get([targetId, key]) as IDBRequest<CacheRecord<T> | undefined>,
    );
    return record?.value;
  }

  async setCache<T>(key: string, value: T, notebookId?: string): Promise<void> {
    const db = await this.ensureReady();
    const targetId = await this.resolveNotebookId(db, notebookId);
    await withTx(db, ['notebooks', 'nb_cache'], 'readwrite', async (tx) => {
      const notebook = await reqDone(
        tx.objectStore('notebooks').get(targetId) as IDBRequest<Notebook | undefined>,
      );
      if (!notebook) throw new Error(`学习本不存在：${targetId}`);
      tx.objectStore('nb_cache').put({
        notebookId: targetId,
        key,
        value,
        updatedAt: Date.now(),
      });
    });
  }

  async deleteCache(key: string, notebookId?: string): Promise<void> {
    const db = await this.ensureReady();
    const targetId = await this.resolveNotebookId(db, notebookId);
    await withTx(db, ['nb_cache'], 'readwrite', (tx) => {
      tx.objectStore('nb_cache').delete([targetId, key]);
    });
  }

  async listCacheKeys(notebookId?: string): Promise<string[]> {
    const db = await this.ensureReady();
    const targetId = await this.resolveNotebookId(db, notebookId);
    const tx = db.transaction('nb_cache', 'readonly');
    const keys = await reqDone(tx.objectStore('nb_cache').index('notebookId').getAllKeys(targetId) as IDBRequest<IDBValidKey[]>);
    return keys.map((key) => String((key as [string, string])[1]));
  }

  async clearCache(notebookId?: string): Promise<void> {
    const db = await this.ensureReady();
    const targetId = await this.resolveNotebookId(db, notebookId);
    await withTx(db, ['nb_cache'], 'readwrite', async (tx) => {
      const store = tx.objectStore('nb_cache');
      const keys = await reqDone(
        store.index('notebookId').getAllKeys(targetId) as IDBRequest<IDBValidKey[]>,
      );
      for (const key of keys) if (!String((key as [string,string])[1]).startsWith('ink:')) store.delete(key);
    });
  }

  async getBoundaryMeta(notebookId?: string): Promise<BoundaryMeta> {
    const db = await this.ensureReady();
    const targetId = await this.resolveNotebookId(db, notebookId);
    const tx = db.transaction('nb_boundary_meta', 'readonly');
    const record = await reqDone(
      tx.objectStore('nb_boundary_meta').get(targetId) as IDBRequest<BoundaryMeta | undefined>,
    );
    return record ?? { notebookId: targetId, version: 0, switchSeq: 0, updatedAt: 0 };
  }

  async switchBoundaryNotebook(id: string): Promise<{ notebook: Notebook; meta: BoundaryMeta }> {
    const db = await this.ensureReady();
    return withTx(
      db,
      ['notebooks', 'kv', 'nb_boundary_meta'],
      'readwrite',
      async (tx) => {
        const notebook = await reqDone(
          tx.objectStore('notebooks').get(id) as IDBRequest<Notebook | undefined>,
        );
        if (!notebook) throw new Error(`学习本不存在：${id}`);
        const activeRec = await reqDone(
          tx.objectStore('kv').get(ACTIVE_NOTEBOOK_KEY) as IDBRequest<
            { key: string; value: string } | undefined
          >,
        );
        const metaStore = tx.objectStore('nb_boundary_meta');
        let meta = await reqDone(metaStore.get(id) as IDBRequest<BoundaryMeta | undefined>);
        if (!meta) meta = { notebookId: id, version: 0, switchSeq: 0, updatedAt: 0 };
        if (activeRec?.value !== id) {
          meta = {
            ...meta,
            version: meta.version + 1,
            switchSeq: meta.switchSeq + 1,
            updatedAt: Date.now(),
          };
          metaStore.put(meta);
          tx.objectStore('kv').put({ key: ACTIVE_NOTEBOOK_KEY, value: id });
        }
        return { notebook, meta };
      },
    );
  }

  async createBoundaryJob(job: Job): Promise<{ job: Job; deduplicated: boolean }> {
    const db = await this.ensureReady();
    return withTx(db, ['notebooks', 'nb_boundary_jobs'], 'readwrite', async (tx) => {
      const notebook = await reqDone(
        tx.objectStore('notebooks').get(job.notebookId) as IDBRequest<Notebook | undefined>,
      );
      if (!notebook) throw new Error(`学习本不存在：${job.notebookId}`);
      const store = tx.objectStore('nb_boundary_jobs');
      const existing = await reqDone(
        store.index('notebookId').getAll(job.notebookId) as IDBRequest<Job[]>,
      );
      const duplicate = existing.find(
        (item) =>
          item.jobId === job.jobId ||
          Boolean(job.requestKey && item.requestKey === job.requestKey),
      );
      if (duplicate) return { job: duplicate, deduplicated: true };
      store.put(job);
      return { job, deduplicated: false };
    });
  }

  async getBoundaryJob(notebookId: string, jobId: string): Promise<Job | undefined> {
    const db = await this.ensureReady();
    const tx = db.transaction('nb_boundary_jobs', 'readonly');
    return await reqDone(
      tx.objectStore('nb_boundary_jobs').get([notebookId, jobId]) as IDBRequest<Job | undefined>,
    );
  }

  async listBoundaryJobs(notebookId?: string): Promise<Job[]> {
    const db = await this.ensureReady();
    const targetId = await this.resolveNotebookId(db, notebookId);
    const tx = db.transaction('nb_boundary_jobs', 'readonly');
    const jobs = await reqDone(
      tx.objectStore('nb_boundary_jobs').index('notebookId').getAll(targetId) as IDBRequest<Job[]>,
    );
    return jobs.sort((a, b) => a.createdAt - b.createdAt || a.jobId.localeCompare(b.jobId));
  }

  async cancelBoundaryJob(notebookId: string, jobId: string): Promise<Job> {
    const db = await this.ensureReady();
    return withTx(db, ['nb_boundary_jobs'], 'readwrite', async (tx) => {
      const store = tx.objectStore('nb_boundary_jobs');
      const job = await reqDone(store.get([notebookId, jobId]) as IDBRequest<Job | undefined>);
      if (!job) throw new Error(`任务不存在：${jobId}`);
      if (job.status === 'completed' || job.cancelState === 'completed') return job;
      if (job.status === 'cancelled' || job.cancelState === 'cancelled') return job;
      const updated: Job = {
        ...job,
        status: 'cancelled',
        cancelState: 'cancelled',
        updatedAt: Date.now(),
      };
      store.put(updated);
      return updated;
    });
  }

  async failBoundaryJob(notebookId: string, jobId: string, message: string): Promise<Job | undefined> {
    const db = await this.ensureReady();
    return withTx(db, ['nb_boundary_jobs'], 'readwrite', async (tx) => {
      const store = tx.objectStore('nb_boundary_jobs');
      const job = await reqDone(store.get([notebookId, jobId]) as IDBRequest<Job | undefined>);
      if (!job) return undefined;
      if (job.status === 'completed' || job.status === 'cancelled') return job;
      const updated: Job = {
        ...job,
        status: 'failed',
        cancelState: 'failed',
        error: message,
        updatedAt: Date.now(),
      };
      store.put(updated);
      return updated;
    });
  }

  async commitBoundaryJob(input: {
    job: Job;
    writes: BoundaryWrite[];
    result?: unknown;
  }): Promise<BoundaryCommitResult> {
    const db = await this.ensureReady();
    const now = Date.now();
    return withTx(
      db,
      ['notebooks', 'nb_boundary_meta', 'nb_boundary_jobs', 'nb_boundary_records'],
      'readwrite',
      async (tx) => {
        const notebook = await reqDone(
          tx.objectStore('notebooks').get(input.job.notebookId) as IDBRequest<Notebook | undefined>,
        );
        if (!notebook) {
          throw new BoundaryConflictError(
            'notebook_not_found',
            `学习本不存在：${input.job.notebookId}`,
          );
        }
        const metaStore = tx.objectStore('nb_boundary_meta');
        const currentMeta =
          (await reqDone(metaStore.get(input.job.notebookId) as IDBRequest<BoundaryMeta | undefined>)) ?? {
            notebookId: input.job.notebookId,
            version: 0,
            switchSeq: 0,
            updatedAt: 0,
          };
        const jobStore = tx.objectStore('nb_boundary_jobs');
        const storedJob = await reqDone(
          jobStore.get([input.job.notebookId, input.job.jobId]) as IDBRequest<Job | undefined>,
        );
        if (!storedJob) {
          throw new BoundaryConflictError('job_not_found', `任务不存在：${input.job.jobId}`);
        }
        const cancelledStates = new Set(['cancel_requested', 'cancelled']);
        if (
          cancelledStates.has(storedJob.cancelState) ||
          cancelledStates.has(input.job.cancelState) ||
          storedJob.status === 'cancelled'
        ) {
          throw new BoundaryConflictError('cancelled', '任务已取消，迟到结果不得写入');
        }
        if (storedJob.status === 'completed' || storedJob.cancelState === 'completed') {
          return { applied: false, duplicate: true, version: currentMeta.version, job: storedJob };
        }
        if (storedJob.version !== input.job.version) {
          throw new BoundaryConflictError(
            'stale_version',
            `任务原始版本 ${storedJob.version} 与提交版本 ${input.job.version} 不一致`,
          );
        }
        if (input.job.version !== currentMeta.version) {
          throw new BoundaryConflictError(
            'stale_version',
            `任务版本 ${input.job.version} 与当前版本 ${currentMeta.version} 不一致`,
          );
        }
        for (const write of input.writes) {
          const value = write.value as BoundaryRecord & BoundaryStamp;
          if (
            !value ||
            value.notebookId !== input.job.notebookId ||
            value.version !== input.job.version ||
            value.jobId !== input.job.jobId
          ) {
            throw new BoundaryConflictError(
              'stamp_mismatch',
              `记录 ${write.collection}/${write.id} 的本号/版本/任务号不匹配`,
            );
          }
          if (cancelledStates.has(value.cancelState) || value.cancelState === 'failed') {
            throw new BoundaryConflictError('cancelled', '记录携带取消状态，拒绝写入');
          }
        }
        const recordStore = tx.objectStore('nb_boundary_records');
        for (const write of input.writes) {
          recordStore.put({
            notebookId: input.job.notebookId,
            collection: write.collection,
            id: write.id,
            value: write.value,
            version: input.job.version,
            jobId: input.job.jobId,
            cancelState: write.value.cancelState,
            updatedAt: now,
          } satisfies BoundaryRecordStorageRecord);
        }
        const updatedJob: Job = {
          ...storedJob,
          status: 'completed',
          cancelState: 'completed',
          updatedAt: now,
          ...(input.result !== undefined ? { result: input.result } : {}),
        };
        jobStore.put(updatedJob);
        metaStore.put({
          ...currentMeta,
          version: currentMeta.version + 1,
          updatedAt: now,
        });
        return {
          applied: true,
          duplicate: false,
          version: currentMeta.version + 1,
          job: updatedJob,
        };
      },
    );
  }

  async getBoundaryRecord<T = BoundaryRecord>(
    collection: string,
    id: string,
    notebookId?: string,
  ): Promise<T | undefined> {
    const db = await this.ensureReady();
    const targetId = await this.resolveNotebookId(db, notebookId);
    const tx = db.transaction('nb_boundary_records', 'readonly');
    const record = await reqDone(
      tx.objectStore('nb_boundary_records').get([targetId, collection, id]) as IDBRequest<
        BoundaryRecordStorageRecord | undefined
      >,
    );
    return record?.value as T | undefined;
  }

  async listBoundaryRecords<T = BoundaryRecord>(
    collection: string,
    notebookId?: string,
  ): Promise<T[]> {
    const db = await this.ensureReady();
    const targetId = await this.resolveNotebookId(db, notebookId);
    const tx = db.transaction('nb_boundary_records', 'readonly');
    const records = await reqDone(
      tx.objectStore('nb_boundary_records').index('notebookCollection').getAll([targetId, collection]) as IDBRequest<
        BoundaryRecordStorageRecord[]
      >,
    );
    return records.map((record) => record.value as T);
  }

  async getSnapshot(notebookId?: string, includePhotos = false): Promise<NotebookSnapshot> {
    const db = await this.ensureReady();
    const targetId = await this.resolveNotebookId(db, notebookId);
    const tx = db.transaction(
      ['notebooks', 'nb_docs', 'nb_chunks', 'nb_workspaces', 'nb_cache'],
      'readonly',
    );
    const notebookReq = reqDone(
      tx.objectStore('notebooks').get(targetId) as IDBRequest<Notebook | undefined>,
    );
    const docsReq = reqDone(
      tx.objectStore('nb_docs').index('notebookId').getAll(targetId) as IDBRequest<ScopedDocRecord[]>,
    );
    const chunksReq = reqDone(
      tx.objectStore('nb_chunks').index('notebookId').getAll(targetId) as IDBRequest<ScopedChunkRecord[]>,
    );
    const wsReq = reqDone(
      tx.objectStore('nb_workspaces').get(targetId) as IDBRequest<WorkspaceRecord | undefined>,
    );
    const cacheReq = reqDone(
      tx.objectStore('nb_cache').index('notebookId').getAllKeys(targetId) as IDBRequest<IDBValidKey[]>,
    );
    const photoReq = includePhotos
      ? reqDone(tx.objectStore('nb_cache').index('notebookId').getAll(targetId) as IDBRequest<CacheRecord<import('./photoStore.ts').StoredPhoto[]>[]>)
      : undefined;
    const [notebook, docsRaw, chunksRaw, wsRecord, cacheKeysRaw, cache, inkRows] = await Promise.all([
      notebookReq,
      docsReq,
      chunksReq,
      wsReq,
      cacheReq, photoReq, includePhotos ? undefined : readInk(tx, targetId),
    ]);
    if (!notebook) throw new Error(`学习本不存在：${targetId}`);
    const workspace = wsRecord?.workspace ? normalizeStudy(wsRecord.workspace) : createDefaultWorkspace();
    const ink = checkedInk({ workspace, ink: inkRows ?? (cache as CacheRecord<unknown>[])
      .filter(row => row.key.startsWith('ink:')).map(({key,value}) => ({key, value: value as InkDocV1})) });
    return {
      notebook,
      docs: docsRaw.map(unscopeDoc).sort((a, b) => a.addedAt - b.addedAt),
      chunks: chunksRaw
        .map(unscopeChunk)
        .sort((a, b) => a.docId.localeCompare(b.docId) || a.order - b.order),
      workspace: attachInk(workspace, ink),
      ink,
      ...(cache ? { photos:cache.filter(row=>row.key.startsWith('photo:')).map(({key,value})=>({key,value})) } : {}),
      cacheKeys: cacheKeysRaw
        .map((key) => (Array.isArray(key) ? String(key[1]) : String(key)))
        .sort(),
    };
  }
}

let defaultStore: NotebookStore | null = null;
export let restoringSite=false
export async function overwriteSite(books:NotebookSnapshot[],active:string,applySettings:()=>void){
  if(restoringSite)throw Error('正在恢复')
  restoringSite=true
  try{await getDefaultStore().addCopies(books,undefined,{active,applySettings})}
  catch(error){restoringSite=false;throw error}
  await homeroomLedger().catch(()=>{})
}

function getDefaultStore(): NotebookStore {
  if (!defaultStore) defaultStore = new NotebookStore(accountStore());
  return defaultStore;
}

export async function replaceNotebookSnapshot(snapshot:NotebookSnapshot, sync:unknown, insertOnly=false) {
  return getDefaultStore().replaceNotebookSnapshot(snapshot,sync,insertOnly);
}

let ledgerTicket=0
export async function homeroomLedger(){
  const ticket=++ledgerTicket
  const data=await getDefaultStore().homeroomLedger()
  if(ticket===ledgerTicket)cacheLedger(data)
  return data
}
export async function importHomeroomLedger(data:HomeroomLedger){
  if(restoringSite)throw Error('正在恢复存档')
  await getDefaultStore().importHomeroom(data)
  const result=await homeroomLedger()
  window.dispatchEvent(new Event('linear-ledger'))
  return result
}
let profileTicket=0;
export const readStudyProfile=()=>getDefaultStore().studyProfile();
export async function refreshProfile(){
  const ticket=++profileTicket;
  void homeroomLedger().catch(()=>{});
  try {
    const profile=await getDefaultStore().learnerProfile();
    if(ticket===profileTicket)writeProfile(profile);
  }catch{/* 派生缓存不可用时不影响学习本保存。 */}
}
export async function closeDefaultStore(): Promise<void> {
  if (!defaultStore) return;
  const store = defaultStore;
  defaultStore = null;
  await store.close();
}

export async function migrateLegacyData(): Promise<MigrationResult> {
  return getDefaultStore().migrate();
}

export async function loadNotebookSession(notebookId?: string): Promise<{
  notebook: Notebook;
  docs: Doc[];
  chunks: Chunk[];
  workspace: WorkspaceState;
}> {
  const store = getDefaultStore();
  const notebook = notebookId
    ? await store.getNotebook(notebookId)
    : await store.getActiveNotebook();
  if (!notebook) throw new Error(`学习本不存在：${notebookId}`);
  const [docs, chunks, workspace] = await Promise.all([
    store.getDocs(notebook.id),
    store.getChunks(notebook.id),
    store.loadWorkspace(notebook.id),
  ]);
  return {
    notebook,
    docs,
    chunks,
    workspace: workspace ?? createDefaultWorkspace(),
  };
}

export const upgradeListedCourse=(id:string,view:CoursePreview)=>getDefaultStore().upgradeCourse(id,view);
export const courseBooks=()=>getDefaultStore().courseBooks();

export async function listNotebooks(): Promise<Notebook[]> {
  return getDefaultStore().listNotebooks();
}

export async function getNotebook(id: string): Promise<Notebook | undefined> {
  return getDefaultStore().getNotebook(id);
}

export async function getActiveNotebook(): Promise<Notebook> {
  return getDefaultStore().getActiveNotebook();
}

export async function setActiveNotebook(id: string): Promise<Notebook> {
  return getDefaultStore().setActiveNotebook(id);
}

export async function createNotebook(
  name: string,
  options?: { id?: string; now?: number; activate?: boolean; allowDemoSeed?: boolean },
): Promise<Notebook> {
  return getDefaultStore().createNotebook(name, options);
}

export async function renameNotebook(id: string, name: string): Promise<Notebook> {
  return getDefaultStore().renameNotebook(id, name);
}

export async function deleteNotebook(id: string): Promise<void> {
  return getDefaultStore().deleteNotebook(id);
}

export async function switchBoundaryNotebook(
  id: string,
): Promise<{ notebook: Notebook; meta: BoundaryMeta }> {
  return getDefaultStore().switchBoundaryNotebook(id);
}

export async function getNotebookSnapshot(id: string, includePhotos = false): Promise<NotebookSnapshot> {
  return getDefaultStore().getSnapshot(id, includePhotos);
}

export async function getNotebookCache<T>(key: string, notebookId?: string): Promise<T | undefined> {
  return getDefaultStore().getCache<T>(key, notebookId);
}

export async function setNotebookCache<T>(
  key: string,
  value: T,
  notebookId?: string,
): Promise<void> {
  return getDefaultStore().setCache(key, value, notebookId);
}

export async function deleteNotebookCache(key: string, notebookId?: string): Promise<void> {
  return getDefaultStore().deleteCache(key, notebookId);
}

export async function listNotebookCacheKeys(notebookId?: string): Promise<string[]> {
  return getDefaultStore().listCacheKeys(notebookId);
}

export async function clearNotebookCache(notebookId?: string): Promise<void> {
  return getDefaultStore().clearCache(notebookId);
}

export async function idbGetAllDocs(notebookId?: string): Promise<Doc[]> {
  return getDefaultStore().getDocs(notebookId);
}

export async function idbGetAllChunks(notebookId?: string): Promise<Chunk[]> {
  return getDefaultStore().getChunks(notebookId);
}

export async function idbSaveDocWithChunks(
  doc: Doc,
  chunks: Chunk[],
  notebookId?: string,
): Promise<void> {
  return getDefaultStore().saveDocWithChunks(doc, chunks, notebookId);
}

export async function idbDeleteDoc(docId: string, notebookId?: string): Promise<void> {
  return getDefaultStore().deleteDoc(docId, notebookId);
}

export async function loadWorkspace(notebookId?: string): Promise<WorkspaceState | undefined> {
  return getDefaultStore().loadWorkspace(notebookId);
}

export async function saveWorkspace(ws: WorkspaceState, notebookId?: string): Promise<void> {
  return getDefaultStore().saveWorkspace(ws, notebookId);
}

export function saveInkWorkspace(prev: WorkspaceState, next: WorkspaceState, noteId: string, notebookId: string) {
  return getDefaultStore().saveInkWorkspace(prev, next, noteId, notebookId);
}

export async function idbWriteNotebookSnapshot(
  snapshot: NotebookSnapshot,
  options: { activate?: boolean } = {},
): Promise<void> {
  return getDefaultStore().writeNotebookSnapshot(snapshot, options);
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  return getDefaultStore().kvGet<T>(key);
}

export async function kvSet<T>(key: string, value: T): Promise<void> {
  return getDefaultStore().kvSet(key, value);
}
