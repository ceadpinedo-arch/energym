const fs = require('fs');
const base = process.argv[2] || 'http://localhost:3000';
async function call(m, p, tk, b) {
  const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tk }, body: b ? JSON.stringify(b) : undefined });
  let j = {}; try { j = await r.json(); } catch (e) {}
  return { s: r.status, j };
}
async function main() {
  const cred = JSON.parse(fs.readFileSync('login.json', 'utf8'));
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cred) });
  const j = await r.json();
  const tk = j.token || j.accessToken || j.jwt;
  console.log('login', r.status);
  if (!tk) return;
  let x = await call('GET', '/api/feed/firma', tk);
  console.log('firma', x.s, 'cloud:', x.j.cloudName, 'folder:', x.j.folder, 'firma ok:', !!x.j.signature && x.j.signature.length === 40);
  x = await call('POST', '/api/feed', tk, { tipo: 'FOTO', fotos: ['https://evil.com/x.jpg'] });
  console.log('foto ajena (esperado 400):', x.s);
  x = await call('POST', '/api/feed', tk, { tipo: 'FOTO', texto: 'prueba del feed' });
  console.log('publicar', x.s);
  const id = x.j.id;
  x = await call('GET', '/api/feed', tk);
  console.log('feed', x.s, 'posts:', (x.j.posts || []).length, JSON.stringify((x.j.posts || [])[0]));
  if (!id) return;
  x = await call('POST', '/api/feed/' + id + '/reaccion', tk);
  console.log('reaccion 1', x.s, JSON.stringify(x.j));
  x = await call('POST', '/api/feed/' + id + '/reaccion', tk);
  console.log('reaccion 2 (quita)', x.s, JSON.stringify(x.j));
  x = await call('POST', '/api/feed/' + id + '/comentarios', tk, { texto: 'comentario de prueba' });
  console.log('comentar', x.s);
  x = await call('GET', '/api/feed/' + id + '/comentarios', tk);
  console.log('comentarios', x.s, (x.j.comentarios || []).length);
  x = await call('DELETE', '/api/feed/' + id, tk);
  console.log('borrar', x.s, JSON.stringify(x.j));
}
main().catch((e) => console.log('Error:', e.message));
