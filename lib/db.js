// ชั้นฐานข้อมูล (SQLite ในตัว Node — ไม่ต้องติดตั้งอะไรเพิ่ม)
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export class Store {
  constructor({ file = 'data/links.db', caseInsensitive = true } = {}) {
    this.caseInsensitive = caseInsensitive;
    if (file !== ':memory:') {
      mkdirSync(dirname(resolve(file)), { recursive: true });
    }
    this.db = new DatabaseSync(file);
    this.#migrate();
    this.#prepare();
  }

  #migrate() {
    const db = this.db;
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA busy_timeout = 5000;');
    // COLLATE NOCASE = มอง /Abc กับ /abc เป็นโค้ดเดียวกัน (พิมพ์ต่อมือไม่พลาด)
    const collate = this.caseInsensitive ? 'COLLATE NOCASE' : '';
    db.exec(`
      CREATE TABLE IF NOT EXISTS links (
        id              INTEGER PRIMARY KEY,
        code            TEXT NOT NULL UNIQUE ${collate},
        url             TEXT NOT NULL,
        clicks          INTEGER NOT NULL DEFAULT 0,
        created_at      TEXT NOT NULL,
        last_clicked_at TEXT,
        expires_at      INTEGER,
        max_clicks      INTEGER,
        note            TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_links_created_at ON links(created_at DESC);
    `);
  }

  #prepare() {
    const db = this.db;
    this.stmt = {
      insert: db.prepare(
        `INSERT INTO links (id, code, url, created_at, expires_at, max_clicks, note)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ),
      byCode: db.prepare('SELECT * FROM links WHERE code = ?'),
      byId: db.prepare('SELECT * FROM links WHERE id = ?'),
      codeTaken: db.prepare('SELECT 1 FROM links WHERE code = ?'),
      maxId: db.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM links'),
      count: db.prepare('SELECT COUNT(*) AS n FROM links'),
      click: db.prepare(
        `UPDATE links SET clicks = clicks + 1, last_clicked_at = ? WHERE id = ?`,
      ),
      page: db.prepare('SELECT * FROM links ORDER BY id DESC LIMIT ? OFFSET ?'),
      search: db.prepare(
        'SELECT * FROM links WHERE code LIKE ? OR url LIKE ? ORDER BY id DESC LIMIT ? OFFSET ?',
      ),
      remove: db.prepare('DELETE FROM links WHERE code = ?'),
      totalClicks: db.prepare('SELECT COALESCE(SUM(clicks), 0) AS n FROM links'),
    };
  }

  normalize(code) {
    return this.caseInsensitive ? String(code).toLowerCase() : String(code);
  }

  codeTaken(code) {
    return this.stmt.codeTaken.get(this.normalize(code)) !== undefined;
  }

  /** หา id ถัดไป + โค้ดที่ว่างจริง (ข้ามโค้ดที่จองไว้/ชนแล้ว) */
  allocateId(encode, reserved) {
    let id = Number(this.stmt.maxId.get().n) + 1;
    for (let guard = 0; guard < 1_000_000; guard += 1) {
      const code = encode(id);
      const free = !reserved.has(code.toLowerCase()) && !this.codeTaken(code);
      if (free) return { id, code };
      id += 1;
    }
    throw new Error('หาโค้ดว่างไม่ได้เลย (น่าจะพังที่ฐานข้อมูล)');
  }

  /**
   * สร้างลิงก์ใหม่ ถ้า id ชนกัน (มีคนกดสร้างพร้อมกัน) จะลองใหม่ให้อัตโนมัติ
   * @returns {{id:number, code:string}}
   */
  create({ encode, reserved, url, code = null, expiresIn = null, maxClicks = null, note = null }) {
    const now = new Date().toISOString();
    const expiresAt = expiresIn ? Date.now() + expiresIn : null;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const assigned = code
        ? { id: Number(this.stmt.maxId.get().n) + 1, code }
        : this.allocateId(encode, reserved);
      try {
        this.stmt.insert.run(
          assigned.id,
          this.normalize(assigned.code),
          url,
          now,
          expiresAt,
          maxClicks,
          note,
        );
        return assigned;
      } catch (err) {
        const msg = String(err?.message ?? err);
        const collision = /UNIQUE|PRIMARY/i.test(msg);
        if (!collision) throw err;
        if (code) throw new Error(`โค้ด "${code}" ถูกใช้แล้ว`);
      }
    }
    throw new Error('สร้างลิงก์ไม่สำเร็จ (มีการแข่งขันสูง ลองอีกครั้ง)');
  }

  get(code) {
    return this.stmt.byCode.get(this.normalize(code));
  }

  /** คืน { row, reason } — reason = null แปลว่า ใช้ได้ */
  resolve(code, now = Date.now()) {
    const row = this.get(code);
    if (!row) return { row: null, reason: 'not-found' };
    if (row.expires_at !== null && row.expires_at < now) return { row, reason: 'expired' };
    if (row.max_clicks !== null && row.clicks >= row.max_clicks) return { row, reason: 'exhausted' };
    return { row, reason: null };
  }

  registerClick(id) {
    this.stmt.click.run(new Date().toISOString(), id);
  }

  list({ query = '', limit = 50, offset = 0 } = {}) {
    if (!query) return this.stmt.page.all(limit, offset);
    const like = `%${query}%`;
    return this.stmt.search.all(like, like, limit, offset);
  }

  remove(code) {
    return this.stmt.remove.run(this.normalize(code)).changes > 0;
  }

  stats() {
    return { links: Number(this.stmt.count.get().n), clicks: Number(this.stmt.totalClicks.get().n) };
  }

  close() {
    this.db.close();
  }
}
