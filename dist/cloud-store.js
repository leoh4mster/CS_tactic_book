import { copy, uid, validateBackup } from './model.js';

const body = tactic => { const { history, ...document } = copy(tactic); return document; };
const signature = record => JSON.stringify({ document: body(record.tactic), deleted: record.deletedAt != null });
const records = book => [...book.tactics.map(tactic => ({ tactic, deletedAt: null })), ...book.trash];

// Async acknowledgements are explicit. save() only stages; it never claims a
// network write completed. A failed request holds its immutable operation ID so
// retrying a lost response is safe, including create/delete/restore.
export class CloudBookStore {
  constructor(bridge) {
    this.bridge = bridge; this.session = uid(); this.baseline = new Map(); this.pending = new Map();
    this.leases = new Map(); this.protected = false; this.dirty = false; this.issue = null;
    this.saving = false; this.mutating = false; this.disposed = false; this.timer = null; this.active = null; this.generation = 0; this.contentRevision = 0;
    this.onchange = () => {}; this.onrows = () => {}; this.onlock = () => {};
    this.db = this.book(bridge.rows); this.adopt(bridge.rows);
    this.heartbeat = setInterval(() => this.renew(), 20000);
    // Expiry is checked even when browser timer/network throttling delays renew.
    this.expiry = setInterval(() => {
      const lease = this.leases.get(this.active);
      if (lease && Date.now() >= lease.until) { this.leases.delete(this.active); this.onlock(true); this.onchange(); }
    }, 1000);
  }
  book(rows) {
    const db = { schema: 2, teams: [copy(this.bridge.team)], tactics: [], trash: [] };
    for (const row of rows) {
      if (row.tactic?.team !== this.bridge.team.id || !Number.isSafeInteger(row.version) || row.version < 1) throw Error('云端数据结构异常，已停止读取。');
      if (row.deletedAt == null) db.tactics.push(copy(row.tactic));
      else db.trash.push({ tactic: copy(row.tactic), deletedAt: row.deletedAt });
    }
    validateBackup(db); return db;
  }
  adopt(rows) { for (const row of rows) this.baseline.set(row.tactic.id, copy(row)); }
  load() { return this.db; }
  markDirty() { this.dirty = true; ++this.contentRevision; }
  editable(id) { return !this.mutating && this.holdsLease(id); }
  holdsLease(id) {
    if (this.disposed || this.protected) return false;
    if (!id) return true;
    const lease = this.leases.get(id);
    return Boolean(lease && lease.until > Date.now());
  }
  stage(db) {
    validateBackup(db);
    for (const record of records(db)) {
      const id = record.tactic.id, base = this.baseline.get(id), previous = this.pending.get(id);
      if ((!base || signature(base) !== signature(record)) || previous) {
        if (!this.holdsLease(id)) throw Object.assign(Error('编辑权已失效，修改仍在当前页面；请导出后重新申请编辑。'), { code: '55P03' });
        const revision = (previous?.revision || 0) + 1;
        this.pending.set(id, { record: copy(record), revision, request: previous?.request ?? null, requestRevision: previous?.requestRevision ?? null });
      }
    }
    this.db = db; this.dirty = this.pending.size > 0; ++this.contentRevision;
  }
  save(db) {
    if (this.disposed || this.mutating) return false;
    try {
      this.stage(db); this.issue = null;
      clearTimeout(this.timer); this.timer = setTimeout(() => this.drain(), 700);
      this.onchange(); return true;
    } catch (error) { this.fail(error); return false; }
  }
  fail(error) {
    this.issue = { kind: ['40001', '55P03', '42501', '28000'].includes(error.code) ? 'conflict' : 'network', message: error.message || '云端保存失败，当前修改尚未上传。' };
    if (this.issue.kind === 'conflict') { this.leases.clear(); this.onlock(true); }
    this.dirty = this.pending.size > 0 || this.dirty; this.onchange();
  }
  async drain() {
    clearTimeout(this.timer);
    if (this.inflight) return this.inflight;
    if (this.disposed || this.issue) return false;
    this.inflight = this.drainLoop().finally(() => { this.inflight = null; });
    return this.inflight;
  }
  async drainLoop() {
    this.saving = true; this.onchange();
    try {
      while (this.pending.size && !this.disposed) {
        const [id, pending] = this.pending.entries().next().value;
        if (!pending.request) { pending.requestRevision = pending.revision; pending.request = {
          id, session: this.session, version: this.baseline.get(id)?.version ?? 0,
          document: body(pending.record.tactic), deleted: pending.record.deletedAt != null, operation: uid(),
        }; }
        const revision = pending.requestRevision, request = copy(pending.request), previousDeleted = this.baseline.get(id)?.deletedAt != null;
        const row = await this.bridge.save(request);
        if (this.disposed) return false;
        this.book([row]); this.adopt([row]);
        this.leases.set(id, { until: Date.now() + 85000 });
        const latest = this.pending.get(id);
        if (latest?.revision === revision) {
          this.pending.delete(id); this.replaceRow(row);
          if (previousDeleted !== (row.deletedAt != null)) this.onrows(this.db);
        } else if (latest) { latest.request = null; latest.requestRevision = null; }
        this.dirty = this.pending.size > 0; this.onchange();
        if (id !== this.active && !this.pending.has(id)) await this.release(id);
      }
      return true;
    } catch (error) { this.fail(error); return false; }
    finally { this.saving = false; this.dirty = this.pending.size > 0 || Boolean(this.issue && this.dirty); this.onchange(); }
  }
  replaceRow(row) {
    // Don't replace the DOM while the user types. The app renders on navigation.
    const id = row.tactic.id, active = this.db.tactics.findIndex(t => t.id === id), trashed = this.db.trash.findIndex(entry => entry.tactic.id === id);
    if (active >= 0) this.db.tactics.splice(active, 1);
    if (trashed >= 0) this.db.trash.splice(trashed, 1);
    if (row.deletedAt == null) this.db.tactics.push(copy(row.tactic));
    else this.db.trash.push({ tactic: copy(row.tactic), deletedAt: row.deletedAt });
    ++this.contentRevision;
  }
  async acquire(id, force = false) {
    if (!force && id === this.active && this.editable(id) && !this.issue) { this.onlock(false); return; }
    const generation = ++this.generation, previous = this.active;
    this.active = id; this.onlock(Boolean(id));
    if (previous && previous !== id) {
      // Drain the previous draft before releasing its lease; failed drafts remain
      // exportable and the lease expires naturally if the network is down.
      await this.drain();
      if (!this.pending.has(previous)) await this.release(previous);
    }
    if (this.disposed || generation !== this.generation) return;
    if (!id) { this.onlock(false); return; }
    if (!this.baseline.has(id)) { this.leases.set(id, { until: Date.now() + 85000 }); this.onlock(false); return; }
    try {
      const row = await this.bridge.acquire(id, this.session);
      if (this.disposed || generation !== this.generation) { if (row.acquired && id !== this.active) await this.bridge.release(id, this.session).catch(() => {}); return; }
      this.book([row]);
      const base = this.baseline.get(id);
      if (this.pending.has(id) && base?.version !== row.version) {
        if (row.acquired) await this.bridge.release(id, this.session);
        throw Object.assign(Error('云端版本已变化。请导出保留草稿，再重新读取云端内容。'), { code: '40001' });
      }
      if (!this.pending.has(id)) { this.adopt([row]); this.replaceRow(row); }
      if (row.acquired) this.leases.set(id, { until: Date.now() + Math.max(0, Math.min(85000, row.ttl - 5000)) });
      else this.leases.delete(id);
      this.holder = row.holder;
      this.onlock(!row.acquired); this.onrows(this.db); this.onchange();
    } catch (error) { this.fail(error); this.onlock(true); }
  }
  async renew() {
    if (this.disposed) return;
    for (const [id, lease] of this.leases) {
      if (!this.baseline.has(id)) continue;
      try {
        const result = await this.bridge.renew(id, this.session);
        if (this.disposed) return;
        // A renew reply may predate our own acknowledged save. Older versions
        // are not conflicts, and a pending lost-response operation must retry.
        if (result.version > this.baseline.get(id)?.version && !this.saving && !this.pending.has(id)) throw Object.assign(Error('云端版本已变化，编辑已暂停。'), { code: '40001' });
        lease.until = Date.now() + Math.max(0, Math.min(85000, result.ttl - 5000));
      } catch (error) { if (this.disposed) return; this.leases.delete(id); this.fail(error); }
    }
    this.onlock(Boolean(this.active && !this.editable(this.active)));
  }
  async release(id) {
    this.leases.delete(id);
    if (this.baseline.has(id)) await this.bridge.release(id, this.session).catch(() => {});
  }
  async retry() {
    // First resolve immutable operations whose response may have been lost.
    // The server recognizes them even after expiry; it still rejects unknown
    // operations with a stale version/lease. Never assume retry renews a lease.
    const wasConflict = this.issue?.kind === 'conflict';
    this.issue = null;
    let ok = await this.drain();
    if (!ok && (wasConflict || this.issue?.kind === 'conflict')) {
      await this.acquire(this.active, true);
      if (!this.editable(this.active)) return false;
      this.issue = null; ok = await this.drain();
    }
    if (ok) await this.acquire(this.active, true);
    return ok && !this.issue;
  }
  async refresh() {
    if (this.mutating) throw Error('正在删除或恢复战术，请等待操作完成。');
    if (this.dirty || this.saving) throw Error('当前有未保存修改，请先重试保存或导出备份，再重新读取。');
    const generation = this.generation, revision = this.contentRevision, rows = await this.bridge.list();
    if (this.disposed || generation !== this.generation) return;
    // A draft may have been edited AND acknowledged while list() was pending.
    // Dirty alone cannot distinguish that from an unchanged page.
    if (this.dirty || this.saving || this.mutating || revision !== this.contentRevision) throw Error('刷新期间内容已变化，已保留当前内容；请稍后再刷新。');
    this.db = this.book(rows); this.baseline.clear(); this.adopt(rows); this.issue = null; this.onrows(this.db);
    await this.acquire(this.active, true);
  }
  async commit(buildCandidate, id) {
    if (this.disposed || this.mutating) throw Error('操作正在进行或页面已关闭，请勿重复操作。');
    // Freeze edits even if the confirmation dialog is dismissed while waiting.
    // Build from the acknowledged book, not a pre-drain snapshot.
    this.mutating = true; this.onlock(true); this.onchange();
    try {
      if (!(await this.drain()) || this.dirty || this.issue) throw Error('请先保存或导出当前草稿，再删除或恢复战术。');
      if (this.disposed) throw Error('页面已关闭，操作已停止。');
      if (!this.holdsLease(id)) {
        const row = await this.bridge.acquire(id, this.session);
        if (this.disposed) { if (row.acquired) await this.bridge.release(id, this.session).catch(() => {}); throw Error('页面已关闭，操作已停止。'); }
        if (!row.acquired) throw Error('此战术正在由队友编辑，请稍后重试。');
        if (row.version !== this.baseline.get(id)?.version) { await this.bridge.release(id, this.session); throw Error('战术版本已变化，请刷新后重新操作。'); }
        this.leases.set(id, { until: Date.now() + 85000 });
      }
      const old = this.db; this.stage(buildCandidate(this.db)); this.db = old;
      const ok = await this.drain();
      if (!ok) throw Error(this.issue?.message || '操作尚未确认，请重试保存；不要重复创建操作。');
      // drain() installs only acknowledged rows into the current book. Never
      // swap in the whole candidate after awaiting another network request.
      this.onrows(this.db);
      if (id !== this.active) await this.release(id);
    } finally {
      this.mutating = false;
      if (!this.disposed) { this.onlock(Boolean(this.active && !this.editable(this.active))); this.onchange(); }
    }
  }
  async create(tactic) {
    if (this.disposed || this.mutating) throw Error('请等待当前操作完成，再创建战术。');
    const request = { id: tactic.id, session: this.session, version: 0, document: body(tactic), deleted: false, operation: uid() };
    let row;
    try { row = await this.bridge.save(request); }
    catch (error) {
      try { row = await this.bridge.save(request); }
      catch { throw Error('创建结果尚未确认，请刷新团队战术库查看，避免重复创建。' + error.message); }
    }
    if (this.disposed) return;
    this.book([row]); this.adopt([row]); this.replaceRow(row); this.leases.set(tactic.id, { until: Date.now() + 85000 });
    this.onchange(); return row;
  }
  async importCopies(book, sourceTeamId, progress = () => {}) {
    if (this.disposed || this.mutating) throw Error('请等待当前操作完成，再导入。');
    if (this.dirty || this.saving) throw Error('请先处理未保存修改，再导入。');
    const selected = records(book).filter(record => record.tactic.team === sourceTeamId);
    // Each copied ID stays stable throughout retries in this invocation.
    const requests = selected.map(record => {
      const tactic = copy(record.tactic), id = uid(); tactic.id = id; tactic.team = this.bridge.team.id;
      for (const history of tactic.history) { history.data.id = id; history.data.team = tactic.team; }
      return { id, session: this.session, version: 0, document: body(tactic), deleted: record.deletedAt != null, operation: uid(), importHistory: tactic.history };
    });
    for (let i = 0; i < requests.length; i++) {
      const request = requests[i];
      let row;
      try { row = await this.bridge.save(request); }
      catch (error) {
        // Retry the same operation once, never invent a duplicate copied ID.
        try { row = await this.bridge.save(request); }
        catch { throw Error(`导入已确认 ${i}/${requests.length} 套；下一套结果未确认。请刷新查看后再决定是否补充导入。${error.message}`); }
      }
      if (this.disposed) return;
      this.book([row]); this.adopt([row]); this.replaceRow(row); await this.bridge.release(request.id, this.session).catch(() => {});
      progress(i + 1, requests.length);
    }
    this.onrows(this.db); return requests.length;
  }
  dispose() {
    this.disposed = true; ++this.generation; clearTimeout(this.timer); clearInterval(this.heartbeat); clearInterval(this.expiry);
    for (const id of this.leases.keys()) this.bridge.release(id, this.session).catch(() => {});
    this.leases.clear(); this.onlock(true);
  }
}
