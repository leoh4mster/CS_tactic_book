import { seed, validateBackup, migrateBackup } from './model.js';

export const STORAGE_KEY = 'cs2-tactic-book-v1';
export const RECOVERY_PREFIX = `${STORAGE_KEY}-recovery-`;
export const LARGE_DATA_BYTES = 3 * 1024 * 1024;

// Inject access rather than reading window.localStorage at module initialization:
// privacy settings can make even the property getter throw.
export class LocalBookStore {
  constructor(getStorage) {
    this.getStorage = getStorage;
    this.baseline = undefined;
    this.issue = null;
    this.dirty = false;
    this.bytes = 0;
    this.recoveryKey = null;
  }

  get protected() {
    return this.baseline === undefined || ['corrupt', 'conflict'].includes(this.issue?.kind);
  }

  load() {
    try {
      this.baseline = this.getStorage().getItem(STORAGE_KEY);
    } catch {
      this.issue = { kind: 'unavailable' };
      return seed();
    }
    this.bytes = (this.baseline?.length || 0) * 2;
    if (this.baseline === null) return seed();
    try {
      return migrateBackup(JSON.parse(this.baseline));
    } catch {
      this.issue = { kind: 'corrupt' };
      return seed(); // Read-only examples. Never save these over the raw data.
    }
  }

  markDirty() { this.dirty = true; }

  writeFailure(error) {
    this.issue = { kind: error?.name === 'QuotaExceededError' ? 'quota' : 'unavailable' };
    return false;
  }

  save(data) {
    if (this.protected) return false;
    let raw;
    try {
      validateBackup(data);
      raw = JSON.stringify(data);
    } catch {
      this.issue = { kind: 'invalid' };
      return false;
    }
    try {
      const storage = this.getStorage();
      // Prevent known stale tabs from replacing an externally changed book.
      // This is not a cross-tab atomic transaction or a cloud editing lock.
      if (storage.getItem(STORAGE_KEY) !== this.baseline) {
        this.issue = { kind: 'conflict' };
        return false;
      }
      storage.setItem(STORAGE_KEY, raw); // Single atomic localStorage write.
      this.baseline = raw;
      this.bytes = raw.length * 2;
      this.issue = null;
      this.dirty = false;
      return true;
    } catch (error) { return this.writeFailure(error); }
  }

  restore(data) {
    if (this.issue?.kind !== 'corrupt') return false;
    let raw;
    try { raw = JSON.stringify(validateBackup(data)); }
    catch { return false; }
    try {
      const storage = this.getStorage();
      if (storage.getItem(STORAGE_KEY) !== this.baseline) {
        this.issue = { kind: 'conflict' };
        return false;
      }
      // The original is retained before replacement. Any failed write leaves
      // the primary record intact; never clear storage to make room.
      const key = this.recoveryKey || `${RECOVERY_PREFIX}${Date.now()}-${crypto.randomUUID()}`;
      storage.setItem(key, this.baseline);
      if (storage.getItem(key) !== this.baseline) throw new Error('Recovery verification failed');
      this.recoveryKey = key;
      storage.setItem(STORAGE_KEY, raw);
      this.baseline = raw;
      this.bytes = raw.length * 2;
      this.issue = null;
      this.dirty = false;
      return true;
    } catch (error) {
      // Remain protected even when recovery fails because of quota/access.
      this.issue = { kind: 'corrupt', recoveryError: error?.name === 'QuotaExceededError' ? 'quota' : 'unavailable' };
      return false;
    }
  }

  acceptExternal(raw) {
    if (raw === this.baseline) return { changed: false };
    if (this.dirty || this.protected || raw === null) {
      this.issue = { kind: 'conflict' };
      return { changed: false };
    }
    try {
      const data = migrateBackup(JSON.parse(raw));
      this.baseline = raw;
      this.bytes = raw.length * 2;
      this.issue = null;
      return { changed: true, data };
    } catch {
      this.issue = { kind: 'conflict' };
      return { changed: false };
    }
  }
}
