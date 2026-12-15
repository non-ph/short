// สำรองฐานข้อมูลแบบปลอดภัยต่อไฟล์ WAL (ใช้ได้แม้เซิร์ฟเวอร์กำลังรัน)
// วิธีใช้:  node deploy/backup.mjs          → เก็บไฟล์เก่าไว้ 30 ชุด
//           node deploy/backup.mjs 5        → เก็บไว้ 5 ชุด
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnvFile } from '../lib/env.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
loadEnvFile(join(ROOT, '.env'));

const src = resolve(ROOT, process.env.DB_FILE ?? join('data', 'links.db'));
const outDir = join(ROOT, 'backups');
mkdirSync(outDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const out = join(outDir, `links-${stamp}.db`);

const db = new DatabaseSync(src, { readOnly: true });
db.exec('PRAGMA busy_timeout = 5000;');
db.exec(`VACUUM INTO '${out.replace(/'/g, '')}'`);
const rows = db.prepare('SELECT COUNT(*) AS n FROM links').get().n;
db.close();

const keep = Math.max(1, Number(process.argv[2] ?? 30) || 30);
const all = readdirSync(outDir).filter((f) => /^links-.*\.db$/.test(f)).sort();
for (const old of all.slice(0, Math.max(0, all.length - keep))) {
  rmSync(join(outDir, old));
}

console.log(`✓ สำรองแล้ว: ${out} (${(statSync(out).size / 1024).toFixed(1)} KB, ${rows} ลิงก์)`);
console.log(`  เก็บไว้ ${keep} ชุดล่าสุด · ในโฟลเดอร์มี ${Math.min(all.length, keep)} ไฟล์`);
