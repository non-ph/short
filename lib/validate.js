// ตรวจความถูกต้องของ URL / โค้ด และกัน SSRF
import { lookup } from 'node:dns/promises';
import net from 'node:net';
import { ALPHABETS } from './codec.js';

export class HttpError extends Error {
  constructor(status, message, detail) {
    super(message);
    this.status = status;
    if (detail) this.detail = detail;
  }
}

/** ค่าเริ่มต้นของโค้ดที่ผู้ใช้ตั้งเอง (กันชน path ของระบบ เช่น /api) */
export const RESERVED_CODES = new Set([
  'api', 'healthz', 'admin', 'assets', 'static', 'public', 'lib', 'node_modules',
  'favicon.ico', 'robots.txt', 'sitemap.xml', 'index.html', 'style.css', 'app.js',
  'style', 'app', 'js', 'css', 'img', 'src', 'docs', 'doc',
]);

export function isValidCode(code, caseInsensitive, alphabetName) {
  if (typeof code !== 'string') return false;
  const alphabet = ALPHABETS[alphabetName] ?? ALPHABETS.base36;
  const allowed = caseInsensitive ? alphabet.toLowerCase() : alphabet;
  if (code.length < 1 || code.length > 32) return false;
  if (![...code].every((c) => allowed.includes(c))) return false;
  if (RESERVED_CODES.has(code.toLowerCase())) return false;
  return true;
}

/**
 * แปลง input เป็นผู้ใช้อื่นวางลงมา ให้เป็น URL ที่ redirect ได้ปลอดภัย
 * - เติม https:// ให้ถ้าลืมพิมพ์ scheme
 * - ยอมเฉพาะ http/https
 * - ต้องมี hostname ที่เป็น FQDN (มีจุด) หรือ localhost
 */
export function normalizeUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) throw new HttpError(400, 'ต้องใส่ url');
  let value = raw.trim().replace(/^["'<]+|["'>]+$/g, '');
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) value = `https://${value}`;

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new HttpError(400, 'url ไม่ถูกต้อง (ตัวอย่างที่ถูก: https://example.com/page)');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new HttpError(400, 'รองรับเฉพาะ http/https');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const isLocal = host === 'localhost' || host === 'localhost.localdomain';
  if (!net.isIP(host) && !host.includes('.') && !isLocal) {
    throw new HttpError(400, `hostname ไม่สมบูรณ์: ${host}`);
  }
  return url.toString();
}

const BLOCKED_V4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
];

function inCidr(ip, [cidr, bits]) {
  const toInt = (s) => s.split('.').map((p) => Number(p) >>> 0);
  const a = toInt(ip);
  const b = toInt(cidr);
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return ((a[0] << 24 | a[1] << 16 | a[2] << 8 | a[3]) >>> 0 & mask) === ((b[0] << 24 | b[1] << 16 | b[2] << 8 | b[3]) >>> 0 & mask);
}

function isPrivateAddress(ip) {
  if (net.isIP(ip) === 4) return BLOCKED_V4.some((c) => inCidr(ip, c));
  const v6 = ip.toLowerCase().split('%')[0];
  if (v6 === '::' || v6 === '::1') return true;
  if (v6.startsWith('fe80') || v6.startsWith('fc') || v6.startsWith('fd')) return true;
  const mapped = v6.match(/^::ffff:(.+)$/); // IPv4-mapped (::ffff:127.0.0.1)
  if (mapped) return isPrivateAddress(mapped[1]);
  return false;
}

/** กันคนใช้ตัวย่อลิงก์ชี้เข้า network ภายในของเซิร์ฟเวอร์ (SSRF) */
export async function assertSafeTarget(urlString, allowPrivate = false) {
  if (allowPrivate) return;
  const { hostname } = new URL(urlString);
  const host = hostname.replace(/^\[|\]$/g, '');

  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) {
    throw new HttpError(400, 'ไม่อนุญาตให้ชี้เข้า hostname ภายใน (ตั้ง ALLOW_PRIVATE_TARGETS=1 ถ้าต้องการเอง)');
  }
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new HttpError(400, 'ไม่อนุญาตให้ชี้เข้า IP ภายใน/วงส่วนตัว');
    return;
  }
  let records;
  try {
    records = await lookup(host, { all: true });
  } catch {
    return; // โดเมนยังไม่ resolve — ปล่อยผ่าน (owner รับผิดชอบปลายทางเอง)
  }
  if (records.some((r) => isPrivateAddress(r.address))) {
    throw new HttpError(400, 'โดเมนนี้ resolve ไปยัง IP ภายใน จึงไม่อนุญาต');
  }
}
