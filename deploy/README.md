# จาก 0 → ใช้ลิงก์สั้นได้จากมือถือ

## เลือกทางที่ตรงกับการใช้งานของคุณ

| ทาง | ค่าใช้จ่าย | ได้ลิงก์แบบไหน | เหมาะกับ |
|---|---|---|---|
| **A. อุโมงค์ทดสอบ** (ใช้ไฟล์ `tunnel.ps1`) | ฟรี ไม่ต้องมีโดเมน | `https://คำสุ่ม4คำ.trycloudflare.com/d` | ลองวันนี้ ให้เพื่อนกดทดสอบ |
| **B. โดเมนสั้น + VPS เล็ก** (แนะนำ) | ~150–350 บาท/ปี (โดเมน) + ~100–180 บาท/เดือน (VPS) | `s.my.id/d` = **9 ตัวอักษร** | ใช้งานจริงระยะยาว |
| **C. Cloudflare Workers + D1** | ฟรีเกือบตลอด | `<ชื่อ>.sub.workers.dev/d` (หรือโดเมนของคุณ) | อยากได้ serverless ไม่ต้องดูแลเครื่อง — ต้องเขียนตัวใหม่คนละโครง (อ่านหัวข้อ deploy ใน README หลัก) |

> ข้อจริงที่ควรรู้: **ทาง A ไม่เหมาะใช้จริง** เพราะชื่อสุ่มยาวกว่าต้นทางเดิมเสียอีก มันมีไว้พิสูจน์ว่า "ระบบเวิร์กเวลาออก internet" เท่านั้น

---

## ทาง A — ทดลองเดี๋ยวนี้ (5 นาที)

```powershell
# 1) เปิดเซิร์ฟเวอร์ (ถ้ายังไม่ได้เปิด)
cd url-shortener
node server.js

# 2) เปิดอีกหน้าต่างหนึ่ง แล้วสร้างอุโมงค์ (ครั้งแรกจะติดตั้ง cloudflared ให้)
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\tunnel.ps1
```

สคริปต์จะพิมพ์ `https://xxxx.trycloudflare.com` ออกมา → เอาไปใส่ `BASE_URL` ใน `.env`
แล้วรีสตาร์ท `node server.js` (ตั้ง `TRUST_PROXY=1` ด้วย) ก็เปิดลิงก์จากมือถือได้เลย

ปิดอุโมงค์: `powershell -File deploy\tunnel.ps1 -Kill`

---

## ทาง B — ใช้งานจริง (โดเมนสั้น + VPS)

### 1) จดโดเมนสั้น
เลือกชื่อที่สั้นที่สุดที่ยังว่าง เช่น `s.my.id`, `go.in.th`, `s.xyz`

- `.my.id` / `.web.id` — Niagahoster, Rumahweb, DomaiNesia (ถูกมาก)
- `.in.th` — ลงทะเบียนที่ thnic.in.th (ถูก เปิดง่าย ไม่ต้องใช้เอกสารบริษัท)
- จดกับ Cloudflare Registrar ก็ได้ ค่าธรรมเนียมเท่าต้นทุน ราคา `.com/.net` จะถูกกว่าที่อื่น

ระหว่างจด ให้ตั้งชื่อที่ **ไม่ต้องพิมพ์ `www.`** และสะกดง่ายเวลาบอกต่อปากต่อปาก

### 2) ซื้อ VPS เล็กที่สุดก็พอ
ระบบนี้กินแรมราว 50MB และแทบไม่ใช้ CPU → แพลน 512MB–1GB ก็เหลือ ๆ
ตัวเลือก: Hetzner CX22 (~4 EUR), DigitalOcean/Vultr/Linode ($4–6), Oracle Cloud Always Free ($0 แต่ขอการ์ด)

### 3) ส่งโค้ดขึ้นเครื่อง

```powershell
cd url-shortener
# ทำให้โฟลเดอร์ปลายทางมีอยู่ก่อน (ทำครั้งเดียว)
ssh root@IP-ของ-VPS "mkdir -p /opt/url-shortener/data"

# ส่งโค้ดขึ้น (ไม่ทับ .env และ data/ บนเซิร์ฟเวอร์)
scp -r server.js lib public deploy package.json README.md root@IP-ของ-VPS:/opt/url-shortener/

# ตั้งค่าครั้งแรกบนเครื่อง
ssh root@IP-ของ-VPS
sudo bash /opt/url-shortener/deploy/setup-vps.sh
```

### 4) ใส่ค่าที่จำเป็น

```bash
sudo nano /opt/url-shortener/.env
```

```ini
BASE_URL=https://โดเมนของคุณ
ADMIN_TOKEN=<รหัสยาว ๆ สุ่มเอง>     # สร้าง: node -e "console.log(crypto.randomUUID().replaceAll('-',''))"
TRUST_PROXY=1
CORS_ORIGIN=https://โดเมนของคุณ
```

จากนั้นคัดลอกไฟล์ Caddy แล้วเปิดใช้:

```bash
sudo cp /opt/url-shortener/deploy/Caddyfile.example /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile        # แก้ s.my.id → โดเมนของคุณ
sudo systemctl reload caddy
sudo systemctl restart short
```

### 5) ตั้ง DNS
ที่หน้าจัดการโดเมน เพิ่ม **A record**: `@` → IP ของ VPS (และ `CNAME www` → ตัวโดเมน ถ้าอยากกันคนพิมพ์ www)
รอ 5–10 นาที แล้วเช็ค: `nslookup โดเมนของคุณ`

### 6) ทดสอบ

```bash
curl -s https://โดเมนของคุณ/healthz
curl -s -X POST https://โดเมนของคุณ/api/shorten \
  -H 'content-type: application/json' -H 'authorization: Bearer <ADMIN_TOKEN>' \
  -d '{"url":"https://example.com/ยาวมาก","code":"t"}'
```

---

## สำรองข้อมูลอัตโนมัติ (แนะนำ)

```cron
# 03:10 ทุกวัน เก็บไฟล์สำรองล่าสุด 14 ชุด
10 3 * * * cd /opt/url-shortener && /usr/bin/node deploy/backup.mjs 14 >> /var/log/short-backup.log 2>&1
```

บน Windows: `node deploy\backup.mjs` (ทดสอบแล้ว ทำงานได้แม้เซิร์ฟเวอร์กำลังรัน)
กู้คืน: หยุด service → คัดลอกไฟล์ใน `backups/` ทับ `data/links.db` → สตาร์ทใหม่

---

## เช็คก่อนปล่อยใช้งานจริง

- [ ] ตั้ง `ADMIN_TOKEN` แล้ว (ไม่งั้นใครก็สร้างลิงก์จากเครื่องคุณได้)
- [ ] `BASE_URL` ชี้โดเมนจริง + `TRUST_PROXY=1` เมื่ออยู่หลัง Caddy/nginx
- [ ] HTTPS ใช้ได้แล้ว (Caddy จัดการให้อัตโนมัติ)
- [ ] เปิดหน้าเว็บแล้วลองสร้าง/ลบ/กดลิงก์จากมือถือ
- [ ] ตั้ง cron สำรองข้อมูลแล้ว
- [ ] ลอง `curl -I https://โดเมน/โค้ดที่มี` เห็น `HTTP/2 302` และ `Location` ถูกต้อง
- [ ] ลอง restart แล้วลิงก์เดิมยังอยู่ (ข้อมูลอยู่ในไฟล์ `data/links.db` เท่านั้น)
