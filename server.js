#!/usr/bin/env node
// ตัวย่อลิงก์ (URL shortener) — Node.js ล้วน ไม่มี dependency
// วิธีใช้:  npm start  แล้วเปิด http://localhost:8787
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './lib/db.js';
import { loadEnvFile } from './lib/env.js';
import { createEncoder, codeLengthFor, ALPHABETS } from './lib/codec.js';
import {
  HttpError, RESERVED_CODES, isValidCode, normalizeUrl, assertSafeTarget,
} from './lib/validate.js';

const ROOT = resolve(fileURLToPath(import.meta.url), '..');

// โหลดไฟล์ .env ถ้ามี (ไม่ทับค่าที่ตั้งไว้ใน shell/systemd, ทนไฟล์ที่มี BOM)
const envLoaded = loadEnvFile(join(ROOT, '.env'));

const env = process.env;
// แปลงค่าจาก env / query string: null (ไม่ส่งมา) หรือค่าที่ไม่ใช่ตัวเลข → ใช้ default
const num = (v, d) => {
  if (v === undefined || v === null || v === '') return d;
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const bool = (v, d = false) => (v === undefined || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase()));

const config = {
  port: num(env.PORT, 8787),
  host: env.HOST ?? '0.0.0.0',
  baseUrl: (env.BASE_URL ?? '').replace(/\/+$/, ''),
  dbFile: env.DB_FILE ?? join(ROOT, 'data', 'links.db'),
  adminToken: env.ADMIN_TOKEN ?? '',
  trustProxy: bool(env.TRUST_PROXY, false),
  allowPrivateTargets: bool(env.ALLOW_PRIVATE_TARGETS, false),
  caseInsensitive: bool(env.CODE_CASE_INSENSITIVE, true),
  alphabet: env.ALPHABET ?? 'base36',
  rateLimitPerMin: num(env.RATE_LIMIT_PER_MIN, 60),
  maxBodyBytes: num(env.MAX_BODY_BYTES, 64 * 1024),
  defaultTtlSeconds: num(env.DEFAULT_TTL_SECONDS, 0),
  maxTtlSeconds: num(env.MAX_TTL_SECONDS, 60 * 60 * 24 * 365 * 5),
  allowDelete: bool(env.ALLOW_DELETE, true),
  corsOrigin: env.CORS_ORIGIN ?? '*',
  allowCrawlers: bool(env.ALLOW_CRAWLERS, false),
};

// กรณีมองโค้ดไม่แยกตัวพิมพ์ใหญ่-เล็ก ต้องใช้ alphabet ที่มีแต่ตัวพิมพ์เล็ก
// ไม่งั้น /Abc จะถูกเก็บเป็น /abc แล้วชนกับที่มีอยู่
let alphabetName = config.alphabet;
if (config.caseInsensitive && /[A-Z]/.test(ALPHABETS[alphabetName] ?? '')) {
  console.warn('[!] CODE_CASE_INSENSITIVE=1 จึงบังคับ ALPHABET=base36 (เดิม: %s)', alphabetName);
  alphabetName = 'base36';
}
const encode = createEncoder(alphabetName);

const store = new Store({ file: config.dbFile, caseInsensitive: config.caseInsensitive });

// ---------- helpers ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const publicFiles = new Map([
  ['/', 'index.html'],
  ['/style.css', 'style.css'],
  ['/app.js', 'app.js'],
]);

function send(res, status, body, headers = {}) {
  const isBuffer = Buffer.isBuffer(body);
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': isBuffer ? body.length : Buffer.byteLength(String(body)),
    ...headers,
  });
  res.end(body);
}

function json(res, status, data, headers = {}) {
  send(res, status, JSON.stringify(data, null, 2), {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': config.corsOrigin,
    ...headers,
  });
}

function html(res, status, text) {
  send(res, status, text, { 'Content-Type': 'text/html; charset=utf-8' });
}

function readBody(req) {
  return new Promise((resolvePromise, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > config.maxBodyBytes) {
        reject(new HttpError(413, `body ใหญ่เกิน ${config.maxBodyBytes} bytes`));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolvePromise(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function parseJsonBody(req) {
  const raw = (await readBody(req)).trim();
  if (!raw) return {};
  const text = raw.startsWith('{') || raw.startsWith('[') ? raw : decodeURIComponent(raw);
  const form = raw.includes('=') && !raw.startsWith('{');
  try {
    if (form) return Object.fromEntries(new URLSearchParams(text));
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'body ต้องเป็น JSON หรือ form-urlencoded');
  }
}

function clientIp(req) {
  if (config.trustProxy) {
    const xff = req.headers['x-forwarded-for'];
    if (xff) return String(xff).split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? 'unknown';
}

function requireAdmin(req) {
  if (!config.adminToken) return; // ไม่ตั้ง token = เปิดให้เจ้าของใช้ (รันในเครื่อง/network ส่วนตัว)
  const header = req.headers.authorization ?? '';
  const bearer = header.startsWith('Bearer ') ? header.slice(7) : '';
  const q = new URL(req.url, 'http://x').searchParams.get('token') ?? '';
  if (bearer !== config.adminToken && q !== config.adminToken) {
    throw new HttpError(401, 'ต้องใส่ token ผู้ดูแล (Authorization: Bearer <ADMIN_TOKEN>)');
  }
}

// rate limit แบบง่ายในหน่วยความจำ (ต่อ IP)
const hits = new Map();
function rateLimit(ip) {
  if (config.rateLimitPerMin <= 0) return;
  const now = Date.now();
  const windowStart = now - 60_000;
  const list = (hits.get(ip) ?? []).filter((t) => t > windowStart);
  if (list.length >= config.rateLimitPerMin) {
    throw new HttpError(429, `สร้างบ่อยเกิน ${config.rateLimitPerMin} ครั้ง/นาที`);
  }
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) for (const [k, v] of hits) { if (!v.some((t) => t > windowStart)) hits.delete(k); }
}

function resolveBaseUrl(req) {
  if (config.baseUrl) return config.baseUrl;
  const host = (config.trustProxy && req.headers['x-forwarded-host']) || req.headers.host;
  const proto = (config.trustProxy && String(req.headers['x-forwarded-proto'] ?? '').split(',')[0])
    || (req.socket.encrypted ? 'https' : 'http');
  if (!host) throw new HttpError(500, 'หา host ไม่เจอ — กำหนด BASE_URL ใน .env');
  if (!/^[A-Za-z0-9.\-:/\[\]]+$/.test(host)) throw new HttpError(400, 'header host ไม่ถูกต้อง');
  return `${proto}://${host}`;
}

const publicView = (row, baseUrl) => ({
  code: row.code,
  shortUrl: `${baseUrl}/${row.code}`,
  url: row.url,
  clicks: row.clicks,
  createdAt: row.created_at,
  lastClickedAt: row.last_clicked_at,
  expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
  maxClicks: row.max_clicks,
  note: row.note,
});

// ---------- handlers ----------
async function handleCreate(req, res) {
  requireAdmin(req);
  rateLimit(clientIp(req));
  const body = await parseJsonBody(req);

  const url = normalizeUrl(body.url);
  await assertSafeTarget(url, config.allowPrivateTargets);

  let code = null;
  if (body.code !== undefined && body.code !== null && String(body.code) !== '') {
    code = String(body.code).trim();
    if (config.caseInsensitive) code = code.toLowerCase();
    if (!isValidCode(code, config.caseInsensitive, alphabetName)) {
      throw new HttpError(400, `โค้ด "${code}" ใช้ไม่ได้ (ต้องเป็น ${alphabetName}, ยาว 1-${32} ตัว, ห้ามซ้ำกับ path ระบบ)`);
    }
    if (store.codeTaken(code)) throw new HttpError(409, `โค้ด "${code}" ถูกใช้แล้ว`);
  }

  let expiresIn = body.expiresIn !== undefined && body.expiresIn !== null && body.expiresIn !== ''
    ? Number(body.expiresIn)
    : config.defaultTtlSeconds;
  if (!Number.isFinite(expiresIn) || expiresIn < 0) throw new HttpError(400, 'expiresIn ต้องเป็นวินาที (0 = ไม่หมดอายุ)');
  expiresIn = Math.min(expiresIn, config.maxTtlSeconds);

  let maxClicks = null;
  if (body.maxClicks !== undefined && body.maxClicks !== null && body.maxClicks !== '') {
    maxClicks = Number(body.maxClicks);
    if (!Number.isInteger(maxClicks) || maxClicks < 1) throw new HttpError(400, 'maxClicks ต้องเป็นจำนวนเต็ม >= 1');
  }

  const note = body.note ? String(body.note).slice(0, 200) : null;
  const created = store.create({ encode, reserved: RESERVED_CODES, url, code, expiresIn, maxClicks, note });
  const row = store.get(created.code);
  json(res, 201, publicView(row, resolveBaseUrl(req)));
}

function handleList(req, res, url) {
  requireAdmin(req);
  const limit = Math.min(Math.max(num(url.searchParams.get('limit'), 50), 1), 500);
  const offset = Math.max(num(url.searchParams.get('offset'), 0), 0);
  const query = (url.searchParams.get('q') ?? '').slice(0, 200);
  const baseUrl = resolveBaseUrl(req);
  json(res, 200, {
    total: store.stats(),
    codeLengthAt: codeLengthFor(store.stats().links + 1, alphabetName),
    alphabet: alphabetName,
    items: store.list({ query, limit, offset }).map((r) => publicView(r, baseUrl)),
  });
}

function handleStats(req, res, code) {
  requireAdmin(req);
  const row = store.get(code);
  if (!row) throw new HttpError(404, 'ไม่พบลิงก์นี้');
  json(res, 200, publicView(row, resolveBaseUrl(req)));
}

async function handleDelete(req, res, code) {
  requireAdmin(req);
  if (!config.allowDelete) throw new HttpError(403, 'ผู้ดูแลปิดการลบไว้ (ALLOW_DELETE=0)');
  if (!store.remove(code)) throw new HttpError(404, 'ไม่พบลิงก์นี้');
  json(res, 200, { deleted: code });
}

const page = (title, body) => `<!doctype html><html lang="th"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font:16px/1.6 system-ui,'Segoe UI',Tahoma,sans-serif;max-width:40rem;margin:14vh auto;padding:0 1.2rem;color:#1f2937}
code{background:#f3f4f6;padding:.1rem .35rem;border-radius:.25rem}a{color:#2563eb}</style>
<h1>${title}</h1>${body}</html>`;

function redirectPage(res, { code, reason, wantsHtml }) {
  const messages = {
    'not-found': ['404 — ไม่พบลิงก์นี้', `<p>โค้ด <code>/${code}</code> ยังไม่มีในระบบ สร้างใหม่ได้ที่ <a href="/">หน้าแรก</a></p>`],
    expired: ['ลิงก์นี้หมดอายุแล้ว', `<p>โค้ด <code>/${code}</code> ถูกตั้งให้หมดอายุ สร้างใหม่ได้ที่ <a href="/">หน้าแรก</a></p>`],
    exhausted: ['ลิงก์นี้ครบจำนวนครั้งที่กำหนดแล้ว', `<p>โค้ด <code>/${code}</code> ถูกกดครบตามที่ตั้งไว้ (maxClicks) แล้ว</p>`],
  };
  const [title, body] = messages[reason] ?? messages['not-found'];
  if (reason === 'not-found' && !wantsHtml) {
    return json(res, 404, { error: 'not-found', code, hint: 'GET /:code' });
  }
  return html(res, reason === 'not-found' ? 404 : 410, page(title, body));
}

// ---------- router ----------
async function route(req, res) {
  const url = new URL(req.url, 'http://internal');
  let path;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    throw new HttpError(400, 'path มีการเข้ารหัสไม่ถูกต้อง');
  }
  const method = req.method === 'HEAD' ? 'GET' : req.method;

  if (method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': config.corsOrigin,
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Max-Age': '86400',
    });
    return res.end();
  }

  if (path === '/favicon.ico') return send(res, 204, Buffer.alloc(0));
  if (path === '/robots.txt') {
    const body = config.allowCrawlers ? 'User-agent: *\nAllow: /\n' : 'User-agent: *\nDisallow: /\n';
    return send(res, 200, body, { 'Content-Type': 'text/plain; charset=utf-8' });
  }
  if (path === '/healthz') return json(res, 200, { ok: true, ...store.stats(), alphabet: alphabetName });

  if (path === '/api/shorten' && method === 'POST') return handleCreate(req, res);
  if (path === '/api/links' && method === 'GET') return handleList(req, res, url);
  const apiLink = path.match(/^\/api\/links\/([^/]+)$/);
  if (apiLink && method === 'GET') return handleStats(req, res, apiLink[1]);
  if (apiLink && method === 'DELETE') return handleDelete(req, res, apiLink[1]);

  const asset = publicFiles.get(path);
  if (asset && method === 'GET') {
    const file = join(ROOT, 'public', asset); // path มาจาก allowlist เท่านั้น
    return send(res, 200, readFileSync(file), {
      'Content-Type': MIME[extname(asset)] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
  }

  const one = path.match(/^\/([A-Za-z0-9_-]{1,64})$/);
  if (one && method === 'GET') {
    const code = one[1];
    const wantsHtml = (req.headers.accept ?? '').includes('text/html');
    const { row, reason } = store.resolve(code);
    if (!row) return redirectPage(res, { code, reason: 'not-found', wantsHtml });
    if (reason) return redirectPage(res, { code, reason, wantsHtml });
    store.registerClick(row.id);
    res.writeHead(302, {
      Location: row.url,
      'Cache-Control': 'no-store',
      // เผื่อคนอยากดูปลายทางก่อนกด (บางเบราว์เซอร์ไม่แสดง header นี้ แต่มีไว้ไม่เสียหาย)
      'X-Redirects-To': row.url.length < 400 ? row.url : '(too long)',
    });
    return res.end();
  }

  throw new HttpError(404, `ไม่พบหน้า ${path}`);
}

const server = http.createServer(async (req, res) => {
  try {
    await route(req, res);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    if (status >= 500) console.error(err);
    const wantsHtml = (req.headers.accept ?? '').includes('text/html');
    if (wantsHtml && status !== 404) {
      html(res, status, page(`${status}`, `<p>${String(err.message).replace(/[<>]/g, '')}</p><p><a href="/">กลับหน้าแรก</a></p>`));
    } else {
      json(res, status, { error: err.message, status });
    }
  }
});

server.headersTimeout = 10_000;
server.keepAliveTimeout = 5_000;

server.listen(config.port, config.host, () => {
  const base = config.baseUrl || `http://localhost:${config.port}`;
  console.log(`✓ ตัวย่อลิงก์พร้อมใช้ที่ ${base}`);
  if (envLoaded) console.log(`  โหลด .env แล้ว ${envLoaded} ตัวแปร`);
  console.log(`  alphabet=${alphabetName} | caseInsensitive=${config.caseInsensitive} | db=${config.dbFile}`);
  console.log(`  ตอนนี้=${store.stats().links} ลิงก์ → ความยาวโค้ดถัดไป=${codeLengthFor(store.stats().links + 1, alphabetName)} ตัว`);
  if (!config.adminToken) {
    console.log('  [!] ยังไม่ตั้ง ADMIN_TOKEN — ถ้าเปิดออก internet ให้ตั้งก่อน');
  }
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { server.close(() => { store.close(); process.exit(0); }); });
}
