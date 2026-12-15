const $ = (id) => document.getElementById(id);
const tokenBox = $('token');
tokenBox.value = localStorage.getItem('adminToken') ?? '';
tokenBox.addEventListener('change', () => {
  localStorage.setItem('adminToken', tokenBox.value.trim());
  loadList();
});

const authHeaders = () => {
  const t = tokenBox.value.trim();
  return t ? { Authorization: `Bearer ${t}` } : {};
};

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...authHeaders(), ...(options.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

const showError = (msg) => {
  const el = $('error');
  el.textContent = msg ?? '';
  el.hidden = !msg;
};

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  showError('');
  const body = {
    url: $('url').value.trim(),
    code: $('code').value.trim() || undefined,
    expiresIn: Number($('expiresIn').value) || undefined,
    maxClicks: $('maxClicks').value ? Number($('maxClicks').value) : undefined,
    note: $('note').value.trim() || undefined,
  };
  const btn = e.target.querySelector('button[type=submit]');
  btn.disabled = true;
  try {
    const data = await api('/api/shorten', { method: 'POST', body: JSON.stringify(body) });
    showResult(data);
    $('code').value = '';
    $('maxClicks').value = '';
    $('note').value = '';
    loadList();
  } catch (err) {
    showError(err.message);
  } finally {
    btn.disabled = false;
  }
});

function showResult({ shortUrl, url, code }) {
  const box = $('result');
  const a = $('shortUrl');
  a.href = shortUrl;
  a.textContent = shortUrl;
  $('origin').textContent = url;
  $('len').textContent = `${shortUrl.length} ตัวอักษร (โค้ด ${code.length} ตัว)`;
  box.hidden = false;
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(shortUrl).catch(() => {});
}

$('copy').addEventListener('click', async () => {
  const text = $('shortUrl').href;
  try {
    await navigator.clipboard.writeText(text);
    $('copy').textContent = 'คัดลอกแล้ว ✓';
  } catch {
    $('copy').textContent = 'ก๊อปเองไม่ได้ ✗';
  }
  setTimeout(() => { $('copy').textContent = 'คัดลอก'; }, 1500);
});

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

async function loadList() {
  const q = $('search').value.trim();
  try {
    const data = await api(`/api/links?limit=100${q ? `&q=${encodeURIComponent(q)}` : ''}`);
    $('summary').textContent =
      `${data.total.links} ลิงก์ · ${data.total.clicks} ครั้งที่ถูกกด · โค้ดใช้ตัวอักษรชุด ${data.alphabet}`;
    const rows = $('rows');
    if (!data.items.length) {
      rows.innerHTML = '<tr><td colspan="4" class="dim">ยังไม่มีลิงก์ — วางลิงก์ยาว ๆ ด้านบนแล้วกด “ย่อลิงก์”</td></tr>';
      return;
    }
    rows.innerHTML = data.items.map((it) => `
      <tr>
        <td><a href="${esc(it.shortUrl)}" target="_blank" rel="noopener">${esc(it.shortUrl)}</a></td>
        <td class="dim small">${esc(it.note ?? '')}${it.note ? ' · ' : ''}${esc(it.url)}</td>
        <td class="num">${it.clicks}</td>
        <td><button class="ghost del" data-code="${esc(it.code)}" title="ลบ">✕</button></td>
      </tr>`).join('');
    rows.querySelectorAll('.del').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm(`ลบ /${b.dataset.code} ?`)) return;
      try {
        await api(`/api/links/${encodeURIComponent(b.dataset.code)}`, { method: 'DELETE' });
        loadList();
      } catch (err) { showError(err.message); }
    }));
  } catch (err) {
    $('rows').innerHTML = `<tr><td colspan="4" class="dim">${esc(err.message)}</td></tr>`;
    $('summary').textContent = 'อ่านรายการไม่ได้';
  }
}

let timer;
$('search').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(loadList, 250); });
loadList();
