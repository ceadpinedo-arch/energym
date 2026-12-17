const fs = require('fs');
const base = process.argv[2] || 'https://energym-production-7371.up.railway.app';

async function main() {
  const cred = JSON.parse(fs.readFileSync('login.json', 'utf8'));
  const r = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cred),
  });
  const j = await r.json();
  console.log('login:', r.status, 'campos:', Object.keys(j).join(', '));
  const tk = j.token || j.accessToken || j.jwt;
  if (!tk) { console.log('No encontre el token en la respuesta'); return; }
  const h = { Authorization: 'Bearer ' + tk };
  const m = await fetch(base + '/api/rangos/mio', { headers: h });
  console.log('/mio', m.status, JSON.stringify(await m.json()));
  const k = await fetch(base + '/api/rangos/ranking', { headers: h });
  const kj = await k.json();
  console.log('/ranking', k.status, 'total:', kj.total, 'primeros:', JSON.stringify((kj.top || []).slice(0, 3)));
}

main().catch((e) => console.log('Error:', e.message, e.cause));

