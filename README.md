# 🔗 ตัวย่อลิงก์ — URL shortener ที่เน้นความสั้นที่สุด

Node.js **ล้วน ไม่มี dependency** (ไม่ต้อง `npm install` อะไรเลย) ใช้ SQLite ที่มากับตัว Node
ออกแบบโดยมีเป้าหมายเดียว: ทำให้ลิงก์ที่ออกมาสั้นที่สุดเท่าที่ระบบหนึ่งจะทำได้

```
ต้นทาง   https://drive.google.com/drive/folders/1EB8CCifq0QsidroNyZ-I-WvHSAtTaJs_?usp=sharing  (84 ตัวอักษร)
ของเรา   http://localhost:8787/d                                                                (23 ตัวอักษร)
```

> ตอนใช้กับโดเมนจริงที่สั้น เช่น `s.my.id/d` จะเหลือแค่ **9 ตัวอักษร**

## สิ่งที่ต้องมี

- Node.js **23.4 ขึ้นไป** (แนะนำ 24 LTS) เพราะใช้โมดูล `node:sqlite` ในตัว — เช็คด้วย `node -v`

## เริ่มใช้งาน

```powershell
cd url-shortener
Copy-Item .env.example .env      # แก้เท่าที่จำเป็น (ไม่แก้เลยก็ได้)
node server.js                   # หรือ npm start (ถ้า PowerShell บล็อกสคริปต์ npm ให้ใช้คำสั่งนี้)
```

เปิด <http://localhost:8787> → วางลิงก์ยาว → ได้ลิงก์สั้น (คัดลอกให้อัตโนมัติ)

## ทำไมโค้ดถึงสั้นกว่าเจ้าอื่น

| ประเด็น | เจ้าทั่วไป | ที่นี่ |
|---|---|---|
| วิธีสร้างโค้ด | สุ่ม 6–7 ตัว เพื่อกันชนกัน (`bit.ly/Xy9kQ2`) | **ใช้ id ที่เพิ่มทีละ 1 แปลงเป็นฐาน 36** → ลิงก์แรกคือ `/1` ลิงก์ที่ 100 คือ `/2s` และไม่มีวันชนกัน |
| จุได้กี่ลิงก์ต่อความยาว | — | base36: 1 ตัว = 36, 2 ตัว = 1,296, **3 ตัว = 46,656**, 4 ตัว = 1.68 ล้าน |
| ตั้งโค้ดเอง | มักบังคับขั้นต่ำ 3–4 ตัว | **1 ตัวอักษรก็ได้** (`/d`, `/m`) |
| prefix ของ path | `/go/abc`, `/link/abc` | ไม่มี — โค้ดอยู่ระดับ root ทันที (`/d`) |
| ตัวพิมพ์ใหญ่-เล็ก | แยกกัน (คนพิมพ์ต่อมือพลาด) | ค่าเริ่มต้น **ไม่แยก** (`/D` = `/d`) |

อยากให้แน่นขึ้นอีก (สละความสะดวกพิมพ์): ตั้ง `ALPHABET=base62` และ `CODE_CASE_INSENSITIVE=0`

## สิ่งที่สำคัญกว่าโค้ด: ชื่อโดเมน

ความยาวลิงก์ = `โดเมน` + `/` + `โค้ด` → **ลดโดเมนได้ 1 ตัว ได้ผลกับทุก ลิงก์**

| ตัวอย่างโดเมน | ความยาวโดเมน | ลิงก์เต็ม (`/d`) | หมายเหตุ |
|---|---|---|---|
| `s.my.id` | 7 | **9** | ถูกมาก (~150–350 บาท/ปี — Niagahoster, Rumahweb) |
| `go.in.th` | 8 | 10 | `.in.th` ราคาถูก เปิดใช้งานง่าย |
| `s.xyz` / `s.site` | 5–6 | 7–8 | ปีแรกมักถูกมาก ต่ออายุแพงขึ้น |
| `s.co` / `s.tl` / `a.ly` | 4 | 6 | สั้นสุด แต่แพงและหาชื่อยาก |
| `ชื่อ-app.fly.dev` | 13+ | 15+ | ฟรี (ถ้าตั้งชื่อแอปสั้น ๆ) เหมาะช่วงทดสอบ |

หลักเลือกโดเมน: ไม่ต้องมี `www.`, ทำ HTTPS ฟรีได้ (Let's Encrypt), ใช้ TLD ที่ถูก และสั้นที่สุดที่ยังอ่านออก

## API

```http
POST /api/shorten
Content-Type: application/json
Authorization: Bearer <ADMIN_TOKEN>      # เฉพาะเมื่อตั้ง ADMIN_TOKEN

{ "url": "https://…", "code": "d", "expiresIn": 3600, "maxClicks": 10, "note": "โฟลเดอร์รูป" }
```

| ฟิลด์ | จำเป็น | ความหมาย |
|---|---|---|
| `url` | ใช่ | ลิงก์ปลายทาง (จะใส่หรือเว้น `https://` ก็ได้) |
| `code` | ไม่ | ตั้งโค้ดเอง 1–32 ตัวอักษร (0-9a-z) |
| `expiresIn` | ไม่ | หมดอายุภายในกี่วินาที (0 หรือเว้น = ไม่หมดอายุ) |
| `maxClicks` | ไม่ | กี่ครั้งแล้วปิดลิงก์ |
| `note` | ไม่ | ข้อความช่วยจำ ไม่เกิน 200 ตัวอักษร |

| Method + Path | ใช้ทำอะไร |
|---|---|
| `GET /:code` | redirect (302) ไปยังปลายทาง + นับคลิก |
| `GET /api/links?limit=&offset=&q=` | ดูรายการ / ค้นหา |
| `GET /api/links/:code` | สถิติ 1 ลิงก์ (จำนวนคลิก, กดล่าสุด) |
| `DELETE /api/links/:code` | ลบ |
| `GET /healthz` | health check สำหรับ load balancer |

ตัวอย่างด้วย `curl`:

```bash
curl -X POST https://s.my.id/api/shorten \
  -H 'content-type: application/json' \
  -H 'authorization: Bearer SECRET' \
  -d '{"url":"https://example.com/a-very-long-url","code":"x"}'
```

## ตัวแปรตั้งค่าทั้งหมด (ไฟล์ `.env`)

| ตัวแปร | ค่าเริ่มต้น | ความหมาย |
|---|---|---|
| `PORT` / `HOST` | `8787` / `0.0.0.0` | พอร์ตและเครือข่ายที่จะผูก |
| `BASE_URL` | (ว่าง) | โดเมนจริง เช่น `https://s.my.id` — ว่าง = ใช้ host จาก request |
| `ADMIN_TOKEN` | (ว่าง) | ถ้าตั้ง = ทุก API ที่อ่าน/แก้ข้อมูลต้องใส่ token |
| `TRUST_PROXY` | `0` | ตั้ง `1` เมื่ออยู่หลัง Caddy/nginx/Cloudflare |
| `ALPHABET` | `base36` | `base36` / `base62` / `base64url` |
| `CODE_CASE_INSENSITIVE` | `1` | `1` = มอง `/Abc` กับ `/abc` เป็นอันเดียวกัน |
| `RATE_LIMIT_PER_MIN` | `60` | สร้างได้กี่ครั้ง/นาที/IP (`0` = ไม่จำกัด) |
| `MAX_BODY_BYTES` | `65536` | ขนาด request body สูงสุด |
| `DEFAULT_TTL_SECONDS` / `MAX_TTL_SECONDS` | `0` / ~5 ปี | ค่าเริ่มต้นและเพดานของวันหมดอายุ |
| `ALLOW_PRIVATE_TARGETS` | `0` | `1` = อนุญาตให้ย่อลิงก์ที่ชี้เข้า localhost/LAN |
| `ALLOW_DELETE` | `1` | เปิดหรือปิดการลบ |
| `DB_FILE` | `./data/links.db` | ตำแหน่งไฟล์ฐานข้อมูล |
| `CORS_ORIGIN` | `*` | ระบุโดเมนหน้าเว็บจริงเมื่อใช้งานจริง |
| `ALLOW_CRAWLERS` | `0` | `0` = ส่ง robots.txt ห้ามบอททุกตัว (ลิงก์ย่อไม่ควรถูก index) |

## เรื่องความปลอดภัยและข้อควรรู้

- มี sẵnในระดับหนึ่ง: รับเฉพาะ http/https, กัน `javascript:` / `file:`, กัน SSRF ที่ชี้เข้าวงใน,
  rate limit ต่อ IP, จำกัดขนาด body, จองโค้ดที่ชนกับ path ของระบบ (`api`, `healthz`, …),
  redirect เป็น 302 พร้อม `Cache-Control: no-store` (นับคลิกได้ทุกครั้ง)
- **ตั้ง `ADMIN_TOKEN` ก่อนเปิดออก internet เสมอ** ถ้าไม่ตั้ง ใครก็สร้างลิงก์จากเซิร์ฟเวอร์คุณได้
- ใช้ 302 ไม่ใช่ 301 เพราะถ้าใช้ 301 เบราว์เซอร์จะจำไว้ ทำให้คุณนับคลิกและเปลี่ยนปลายทางไม่ได้
- การสำรองข้อมูล: คัดลอกโฟลเดอร์ `data/` (มีไฟล์ `.db` และ `.db-wal`) ตอนหยุดเซิร์ฟเวอร์ หรืออย่างน้อยตอนไม่มีการเขียน
- ถ้าเปลี่ยน `CODE_CASE_INSENSITIVE` จาก `1` เป็น `0` ภายหลัง โค้ดเดิมที่เคยเก็บเป็นตัวพิมพ์เล็กจะยังใช้ได้ แต่ระบบจะไม่กันชนแบบไม่แยกตัวพิมพ์อีกแล้ว

## deploy จริง

อ่านคู่มือทีละขั้นใน **[deploy/README.md](deploy/README.md)** — มีทั้ง
ทางทดลองฟรีด้วย Cloudflare Tunnel (ไม่ต้องมีโดเมน), ทางโดเมนสั้น + VPS, ไฟล์ `Caddyfile`,
`short.service`, สคริปต์ `setup-vps.sh`, `deploy.ps1` (ส่งโค้ดขึ้น VPS) และ `backup.mjs`

ตัวอย่างย่อ:

**Caddy** (ต่อทะเบียน HTTPS ให้อัตโนมัติ) — `/etc/caddy/Caddyfile`:

```caddyfile
s.my.id {
    encode gzip
    reverse_proxy 127.0.0.1:8787
}
```

แล้วตั้งใน `.env`: `BASE_URL=https://s.my.id` และ `TRUST_PROXY=1`

**systemd** — `/etc/systemd/system/short.service`:

```ini
[Unit]
Description=URL shortener
After=network.target

[Service]
WorkingDirectory=/opt/url-shortener
ExecStart=/usr/bin/node server.js
Environment=PORT=8787
Environment=HOST=127.0.0.1
Restart=always
User=www-data

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now short
```

บน Windows: ใช้ `pm2 start server.js --name short` หรือสร้าง Task ให้รันตอนบูต

## ทดสอบ

```powershell
node --test test/
```

ครอบคลุม: โค้ดแรกยาว 1 ตัวอักษร, redirect + นับคลิก, โค้ดกำหนดเอง, กันโค้ดซ้ำ,
ปฏิเสธ `javascript:` / IP วงใน / โค้ดต้องห้าม, `expiresIn` และ `maxClicks`, เรื่อง token,
การลบ และการตอบของหน้าเว็บ/asset

## โครงสร้างไฟล์

```
url-shortener/
├─ server.js            # HTTP + routing + handlers (จบในไฟล์เดียว)
├─ lib/
│  ├─ db.js             # SQLite: schema, จอง id → โค้ด, CRUD
│  ├─ codec.js          # แปลงเลข → base36/base62/base64url
│  └─ validate.js       # ตรวจ URL, รายการโค้ดต้องห้าม, กัน SSRF
├─ public/              # หน้าเว็บ (HTML/CSS/JS ล้วน ไม่มี build step)
├─ deploy/              # คู่มือ + ไฟล์ขึ้นเครื่องจริง
│  ├─ README.md         # ทีละขั้น: โดเมน, VPS, DNS, HTTPS, cron backup
│  ├─ setup-vps.sh      # ติดตั้ง Node 24 + Caddy + systemd บน Ubuntu/Debian
│  ├─ deploy.ps1        # ส่งโค้ดขึ้น VPS ผ่าน ssh/scp แล้ว restart
│  ├─ Caddyfile.example # reverse proxy + HTTPS อัตโนมัติ
│  ├─ short.service     # systemd unit (รีสตาร์ทอัตโนมัติเมื่อล่ม)
│  ├─ tunnel.ps1        # อุโมงค์ทดสอบฟรีผ่าน Cloudflare (ยังไม่มีโดเมนก็ลองได้)
│  └─ backup.mjs        # VACUUM INTO → ไฟล์สำรองใน backups/
└─ test/smoke.test.mjs  # ทดสอบ end-to-end
```

## คำถามที่พบบ่อย (FAQ)

**Q: ต้องติดตั้งอะไรเพิ่มไหม?**
A: ไม่ต้อง `npm install` เลย — โปรเจกต์นี้เป็น **Node.js ล้วน ไม่มี dependency** ใช้ SQLite ที่มากับตัว Node โดยอัตโนมัติ (ต้อง Node.js เวอร์ชัน 23.4 ขึ้นไป)

**Q: ลิงก์ที่สร้างออกมาสั้นแค่ไหนได้?**
A: ขึ้นการตั้งค่า `ALPHABET` ครับ — ค่าเริ่มต้น `base36` โค้ดแรกคือ `/1` ถ้าเปลี่ยนเป็น `base62` จะสั้นขึ้นอีก และถ้าตั้ง `CODE_CASE_INSENSITIVE=0` จะไม่แยกตัวพิมพ์ใหญ่-เล็ก

**Q: จะปลอดภัยไหม ถ้าเปิดใช้งานบนอินเทอร์เน็ต?**
A: มีการป้องกันมาตรฐานแล้วครับ — รับเฉพาะ `http/https`, กัน `javascript:` / `file:` กัน SSRF จำกัดขนาด body และ rate limit ต่อ IP แต่ **ต้องตั้ง `ADMIN_TOKEN` เสมอ** ก่อนเปิดให้คนอื่นใช้ เพื่อกันคนอื่นสร้างลิงก์จากเซิร์ฟเวอร์คุณ

**Q: ย้ายโดเมนหรือเปลี่ยนรหัสผ่าน มีผลกับลิงก์เดิมไหม?**
A: ลิงก์สั้นของคุณจะยังคงทำงานต่อได้เสมอ เพราะโค้ดถูกเก็บในฐานข้อมูล และเปลี่ยน `BASE_URL` ใน `.env` เพียงอย่างเดียวเท่านั้น ส่วนการตั้งค่าความปลอดภัยหรือรหัสผ่าน ก็แยกออกจากลิงก์เป้าหมายโดยสิ้นเชิง
