// โหลดไฟล์ .env แบบไม่ทับตัวแปรที่ถูกตั้งไว้ใน shell/systemd
// เขียนเองแทน process.loadEnvFile เพราะบน Windows PowerShell/Notepad มักเซฟเป็น UTF-8 BOM
// ซึ่งจะทำให้ชื่อตัวแปรบรรทัดแรกเพี้ยน (PORT กลายเป็น "\uFEFFPORT")
import { readFileSync } from 'node:fs';

export function loadEnvFile(file) {
  let text;
  try {
    text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  } catch {
    return 0; // ไม่มีไฟล์ .env ก็รันด้วยค่า default ได้
  }
  let loaded = 0;
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(line);
    if (!m) continue; // ข้าม comment และบรรทัดว่าง
    let value = m[2].trim();
    const quoted = (value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"));
    value = quoted ? value.slice(1, -1) : value.replace(/\s+#.*$/, '').trim(); // ตัดคอมเมนต์ท้ายบรรทัด
    if (process.env[m[1]] === undefined) {
      process.env[m[1]] = value;
      loaded += 1;
    }
  }
  return loaded;
}
