// ทดสอบแบบ end-to-end: boot เซิร์ฟเวอร์จริงแล้วยิง API จริง — รันด้วย `npm test`
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 18000 + Math.floor(Math.random() * 900);
const BASE = `http://127.0.0.1:${PORT}`;
let child;

async function waitReady() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`${BASE}/healthz`);
      if (res.ok) return;
    } catch { /* ยังไม่พร้อม */ }
    await sleep(150);
  }
  throw new Error('เซิร์ฟเวอร์ไม่ตอบสนอง');
}

before(async () => {
  child = spawn(process.execPath, [join(ROOT, 'server.js')], {
    cwd: ROOT,
    stdio: 'ignore',
    env: { ...process.env, PORT, HOST: '127.0.0.1', DB_FILE: ':memory:', RATE_LIMIT_PER_MIN: '0', ADMIN_TOKEN: 'test-token' },
  });
  await waitReady();
});

after(() => child?.kill());

const post = (path, body) => fetch(`${BASE}${path}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-token' },
  body: JSON.stringify(body),
});

test('สร้างลิงก์แรกได้โค้ด 1 ตัวอักษร (สั้นที่สุด)', async () => {
  const res = await post('/api/shorten', { url: 'https://www.google.com/maps/place/กรุงเทพมหานคร' });
  assert.equal(res.status, 201);
  const data = await res.json();
  assert.equal(data.code, '1');
  assert.equal(data.shortUrl, `${BASE}/1`);
  assert.equal(data.clicks, 0);
});

test('redirect 302 และนับคลิก + มองไม่แยกตัวพิมพ์ใหญ่-เล็ก', async () => {
  const res = await fetch(`${BASE}/1`, { redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.match(res.headers.get('location'), /google\.com/);
  const again = await fetch(`${BASE}/A`, { redirect: 'manual' }); // 1 กับ A ไม่เกี่ยวกัน
  assert.equal(again.status, 404);
  const stats = await fetch(`${BASE}/api/links/1`, { headers: { Authorization: 'Bearer test-token' } });
  const data = await stats.json();
  assert.equal(data.clicks, 1);
});

test('โค้ดกำหนดเองสั้นสุด 1 ตัวอักษร + กันชนโค้ดซ้ำ', async () => {
  const ok = await post('/api/shorten', { url: 'https://example.com/very/long/path?a=1', code: 'd' });
  assert.equal(ok.status, 201);
  assert.equal((await ok.json()).code, 'd');
  const dupe = await post('/api/shorten', { url: 'https://example.com', code: 'D' });
  assert.equal(dupe.status, 409);
});

test('ไม่รับ url ที่ไม่ปลอดภัย / ชี้เข้าวงใน / path ของระบบ', async () => {
  assert.equal((await post('/api/shorten', { url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await post('/api/shorten', { url: 'http://127.0.0.1:8080/admin' })).status, 400);
  assert.equal((await post('/api/shorten', { url: 'not a url at all' })).status, 400);
  assert.equal((await post('/api/shorten', { url: 'https://example.com', code: 'api' })).status, 400);
});

test('expiresIn ติดลบถูกปฏิเสธ / maxClicks หมดแล้วตอบ 410', async () => {
  const exp = await (await post('/api/shorten', { url: 'https://example.com/x', expiresIn: -1 })).json();
  assert.ok(!exp.shortUrl, 'expiresIn ติดลบต้องไม่ผ่าน');

  const capped = await post('/api/shorten', { url: 'https://example.com/once', maxClicks: 1 });
  const { code } = await capped.json();
  assert.equal((await fetch(`${BASE}/${code}`, { redirect: 'manual' })).status, 302);
  assert.equal((await fetch(`${BASE}/${code}`, { redirect: 'manual' })).status, 410);
});

test('ต้องมี token สำหรับ API จัดการรายการ', async () => {
  assert.equal((await fetch(`${BASE}/api/links`)).status, 401);
  assert.equal((await fetch(`${BASE}/api/links`, { headers: { Authorization: 'Bearer nope' } })).status, 401);
  const ok = await fetch(`${BASE}/api/links`, { headers: { Authorization: 'Bearer test-token' } });
  const data = await ok.json();
  assert.ok(data.items.length >= 3);
  assert.equal(data.alphabet, 'base36');
});

test('ลบได้ / ไม่มี token ไม่ได้', async () => {
  assert.equal((await fetch(`${BASE}/api/links/d`, { method: 'DELETE' })).status, 401);
  const del = await fetch(`${BASE}/api/links/d`, { method: 'DELETE', headers: { Authorization: 'Bearer test-token' } });
  assert.equal(del.status, 200);
  assert.equal((await fetch(`${BASE}/d`, { redirect: 'manual' })).status, 404);
});

test('หน้าเว็บและ asset ตอบ 200', async () => {
  for (const p of ['/', '/style.css', '/app.js', '/healthz']) {
    assert.equal((await fetch(`${BASE}${p}`)).status, 200, p);
  }
  assert.equal((await fetch(`${BASE}/../../etc/passwd`)).status, 404);
});
