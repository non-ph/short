#!/usr/bin/env bash
# รันบน VPS (Ubuntu 22.04/24.04 หรือ Debian 12) ครั้งเดียวหลัง SSH เข้าเครื่อง
# วิธีใช้:  บล็อกโฟลเดอร์ url-shortener ขึ้น /opt/url-shortener ก่อน แล้ว:
#           sudo bash /opt/url-shortener/deploy/setup-vps.sh
set -euo pipefail

APP_DIR=/opt/url-shortener
DOMAIN="${DOMAIN:-}"          # ใส่ทีหลังก็ได้ ผ่านไฟล์ .env (BASE_URL)

if [[ $EUID -ne 0 ]]; then echo "รันด้วย sudo"; exit 1; fi
command -v node >/dev/null && echo "Node ที่ติดตั้งแล้ว: $(node -v)"

echo "==> ติดตั้ง Node.js 24.x"
curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
apt-get install -y nodejs ca-certificates curl rsync

if ! command -v caddy >/dev/null; then
  echo "==> ติดตั้ง Caddy (HTTPS อัตโนมัติ)"
  apt-get install -y debian-keyring debian-archive-keyring apt-transport-https gnupg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update && apt-get install -y caddy
fi

echo "==> เตรียมโฟลเดอร์แอป"
mkdir -p "$APP_DIR/data"
chown -R www-data:www-data "$APP_DIR"

if [[ ! -f "$APP_DIR/.env" ]]; then
  cp "$APP_DIR/.env.example" "$APP_DIR/.env"
  echo "   สร้าง $APP_DIR/.env แล้วแก้ BASE_URL + ADMIN_TOKEN ให้เสร็จก่อนรีสตาร์ท"
fi

if [[ ! -f /etc/caddy/Caddyfile.bak ]]; then
  cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak 2>/dev/null || true
  echo "   มีไฟล์ตัวอย่าง Caddyfile ที่ deploy/Caddyfile.example — คัดลอกไปใช้แล้ว reload"
fi

echo "==> ติดตั้งระบบ service"
cp "$(dirname "$0")/short.service" /etc/systemd/system/short.service
systemctl daemon-reload
systemctl enable short

if command -v ufw >/dev/null; then
  ufw allow OpenSSH >/dev/null || true
  ufw allow 80/tcp >/dev/null || true
  ufw allow 443/tcp >/dev/null || true
fi

systemctl restart short
sleep 1
systemctl --no-pager --lines=20 status short || true
echo
echo "เสร็จแล้ว — ถัดไป:"
echo "  1) แก้ $APP_DIR/.env  (BASE_URL=https://โดเมนของคุณ, ADMIN_TOKEN=รหัสสุ่มยาว ๆ, TRUST_PROXY=1)"
echo "  2) คัดลอก deploy/Caddyfile.example ไปที่ /etc/caddy/Caddyfile แล้วแก้ชื่อโดเมน"
echo "  3) sudo systemctl reload caddy && sudo systemctl restart short"
echo "  4) ตั้ง DNS: A record ของโดเมน ชี้มาที่ IP เครื่องนี้"
