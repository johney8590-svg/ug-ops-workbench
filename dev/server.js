/** 本機示範伺服器：node dev/server.js → http://localhost:8787（示範帳號 jill / robert / gongwu，密碼 ugdemo1234） */
const http = require('http'), fs = require('fs'), path = require('path');
const { load } = require('./gas-shim'), { seed } = require('./seed');
const PORT = +process.env.PORT || 8787;
const { TODAY } = require('./seed');
const dAdd = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10), dSec = d => Date.parse(d + 'T04:00:00Z') / 1000;
// 示範用的 Google 評論資料（正式環境是讀評論監測的公開資料檔）
const web = { 'https://raw.githubusercontent.com/johney8590-svg/ug-review-monitor/main/docs/data/dashboard.json': {
  stores: [{ name: 'UG台北信義店', rating: 4.1, reviews: 909 }, { name: 'UG台北南京店', rating: 4.6, reviews: 312 }, { name: 'UG台北公館店', rating: 4.4, reviews: 520 }],
  gReviews: [{ store: 'UG台北信義店', stars: 1, ts: dSec(dAdd(TODAY, -2)), id: 'demo-r1', text: '等了二十分鐘才拿到，店員也沒有說明原因。' },
    { store: 'UG台北信義店', stars: 2, ts: dSec(dAdd(TODAY, -18)), id: 'demo-r2', text: '甜度做錯，反應後態度普通。' }] } };
const env = seed(load({ url: 'http://localhost:' + PORT + '/exec', props: { PHOTO_FOLDER_ID: 'PHOTOS' }, web }));
env.gas.Store.append('ratings', { date: dAdd(TODAY, -6), data: JSON.stringify({ '台北信義店': [4.2, 897], '台北南京店': [4.6, 309], '台北公館店': [4.3, 511] }) });
env.gas.syncReviews_();
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const root = path.join(__dirname, '..', 'docs');
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/exec') {
    if (req.method === 'GET') { const o = env.gas.doGet({ parameter: Object.fromEntries(u.searchParams) }); res.writeHead(200, { 'Content-Type': o.mime + '; charset=utf-8' }); return res.end(o.content); }
    let body = ''; req.on('data', c => { body += c; });
    return req.on('end', () => { env.gas.Store.reset(); const o = env.gas.doPost({ postData: { contents: body } }); res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(o.content); });
  }
  if (u.pathname === '/config.js') { res.writeHead(200, { 'Content-Type': TYPES['.js'] }); return res.end("window.UG_CONFIG = { API_URL: '/exec' };"); }
  const f = path.join(root, path.normalize(u.pathname === '/' ? 'index.html' : u.pathname).replace(/^(\.\.[\/\\])+/, ''));
  if (!f.startsWith(root) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
});
server.listen(PORT, () => console.log('http://localhost:' + PORT));
module.exports = { server, env };
