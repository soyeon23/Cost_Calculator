// 화면 캡처 (개발용). 로컬 Chrome/Edge를 headless로 띄워 미리보기 서버 화면을 PNG로 저장한다.
// 외부 네트워크 없음: 127.0.0.1의 미리보기 서버와 Chrome 디버깅 포트만 사용.
//
// 사용법 (먼저 다른 창에서 npm run build && npm run preview):
//   node scripts/capture.mjs --sample                         예시 데이터 7명
//   node scripts/capture.mjs --data data/private/company.json 앱 형식(Dataset) JSON
// 옵션: --url http://localhost:4173  --out data/private/captures  --chrome "C:\...\chrome.exe"
// 별도 임시 프로필을 쓰므로 평소 브라우저의 데이터는 건드리지 않는다.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const sample = args.includes('--sample');
const dataFile = opt('data');
if (!sample && !dataFile) {
  console.error('사용법: node scripts/capture.mjs --sample | --data <앱 형식 JSON>');
  process.exit(1);
}
const url = opt('url', 'http://localhost:4173');
const out = resolve(opt('out', 'data/private/captures'));
const chromePath =
  opt('chrome') ??
  ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync);
if (!chromePath) throw new Error('Chrome/Edge를 찾지 못함: --chrome 으로 경로 지정');
const dataset = dataFile ? JSON.parse(readFileSync(dataFile, 'utf8')) : undefined;
const tag = sample ? 'sample' : (dataFile.split(/[\\/]/).pop() ?? 'data').replace(/\.json$/, '');
mkdirSync(out, { recursive: true });

const port = 9300 + Math.floor(Math.random() * 400);
const profile = mkdtempSync(join(tmpdir(), 'capture-'));
const chrome = spawn(chromePath, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, 'about:blank']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200);
    try {
      target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
    } catch {}
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) (pending.get(m.id)(m), pending.delete(m.id));
  });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
  const click = (label) => ev(`(() => { const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)}); if(!b) return false; b.click(); return true; })()`);
  const shot = async (name, full = false) => {
    await sleep(500);
    const params = { format: 'png', captureBeyondViewport: full };
    if (full) {
      const h = await ev('document.documentElement.scrollHeight');
      params.clip = { x: 0, y: 0, width: 1536, height: h, scale: 1 };
    }
    const r = await send('Page.captureScreenshot', params);
    const file = join(out, `${tag}-${name}.png`);
    writeFileSync(file, Buffer.from(r.result.data, 'base64'));
    console.log('저장:', file);
  };

  await send('Page.enable');
  await send('Runtime.enable');
  // 1920×1080 · 배율 125% 와 같은 표시 영역
  await send('Emulation.setDeviceMetricsOverride', { width: 1536, height: 740, deviceScaleFactor: 1.25, mobile: false });
  await send('Page.navigate', { url });
  await sleep(1500);
  await ev('window.confirm = () => true');
  if (sample) {
    await click('설정');
    await sleep(300);
    await click('예시 데이터 불러오기');
  } else {
    // 앱과 같은 IndexedDB 위치에 넣고 새로고침 → 앱이 검증·형식 변환 후 불러옴
    const put = `new Promise((ok, fail) => { const q = indexedDB.open('rnd-cost-calculator', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('app');
      q.onsuccess = () => { const tx = q.result.transaction('app', 'readwrite'); tx.objectStore('app').put(${JSON.stringify(dataset)}, 'dataset'); tx.oncomplete = () => { q.result.close(); ok('ok'); }; tx.onerror = () => fail(tx.error); };
      q.onerror = () => fail(q.error); })`;
    console.log('데이터 넣기:', await ev(put));
    await send('Page.reload');
    await sleep(1500);
  }
  await sleep(800);
  const err = await ev(`document.querySelector('[role=alert]')?.innerText ?? ''`);
  if (err) console.log('불러오기 오류:', err);
  await click('계산기');
  await shot('1-calc-default');
  await click('모두 접기');
  await shot('2-calc-collapsed');
  console.log('접힌 카드 중 화면 안에 다 보이는 수:', await ev(`[...document.querySelectorAll('[data-testid^=card-]')].filter(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight}).length`));
  await click('모두 펼치기');
  await shot('3-calc-expanded-full', true);
  await click('상세 결과');
  await shot('4-detail-table');
  await click('참여율 현황');
  await shot('5-detail-heatmap');
  await click('설정');
  await shot('6-settings');
  ws.close();
} finally {
  chrome.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}
