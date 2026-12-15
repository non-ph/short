// เครื่องมือแปลง id เป็น "โค้ดสั้นที่สุด"
// แนวคิด: ใช้ id ที่เพิ่มทีละ 1 (auto-increment) แทนสุ่มเลข
// ทำให้โค้ดสั้นเรียงตามลำดับ (1, 2, ... z, 10, 11 ...) และไม่มีทางชนกัน
// ถ้าสุ่มโค้ด ต้องเผื่อความยาวยาวขึ้นกันชน → ลิงก์ยาวขึ้นโดยไม่จำเป็น

export const ALPHABETS = {
  // 0-9a-z : อ่าน/พิมพ์ง่าย ไม่สับสนตัวพิมพ์เล็ก-ใหญ่ (ค่าเริ่มต้น)
  base36: '0123456789abcdefghijklmnopqrstuvwxyz',
  // 0-9a-zA-Z : แน่นขึ้น แต่ต้องแยก a/A (พิมพ์ต่อมือยากขึ้น)
  base62: '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ',
  // 0-9a-zA-Z + -_ : แน่นสุด แต่ _ กับ - มักหลุดจากระบบ auto-link ของบางแอป
  base64url: '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_',
};

export function createEncoder(name = 'base36') {
  const alphabet = ALPHABETS[name];
  if (!alphabet) {
    throw new Error(`ALPHABET ไม่รู้จัก: ${name} (ใช้ได้: ${Object.keys(ALPHABETS).join(', ')})`);
  }
  const base = BigInt(alphabet.length);

  return function encode(n) {
    let num = BigInt(n);
    if (num <= 0n) throw new Error('id ต้องมากกว่า 0');
    let out = '';
    while (num > 0n) {
      out = alphabet[Number(num % base)] + out;
      num /= base;
    }
    return out;
  };
}

/** ความยาวโค้ด (หลัก) ที่จะได้ที่จำนวนลิงก์สะสม n — ใช้แสดงในหน้า UI */
export function codeLengthFor(n, name = 'base36') {
  const base = BigInt(ALPHABETS[name].length);
  const target = BigInt(Math.max(1, n));
  let len = 1;
  let capacity = base;
  while (target > capacity) {
    len += 1;
    capacity *= base;
  }
  return len;
}
