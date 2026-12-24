// 화면 캡처 (개발용). 로컬 Chrome/Edge를 headless로 띄워 미리보기 서버 화면을 PNG로 저장한다.
// 외부 네트워크 없음: 127.0.0.1의 미리보기 서버와 Chrome 디버깅 포트만 사용.
//
// 사용법 (먼저 다른 창에서 npm run build && npm run preview):
//   node scripts/capture.mjs --sample                         예시 데이터 7명
//   node scripts/capture.mjs --data data/private/company.json 앱 형식(Dataset) JSON
//   node scripts/capture.mjs --empty                          빈 화면 (과제 0개)
//   node scripts/capture.mjs --projects-only data/private/company.json   빈 화면 (과제만, 연구원 0명)
//   --excel 을 붙이면 상세 결과 › 계상표의 '엑셀 내려받기'를 눌러 data/private/exports/ 에 저장 (화면 캡처는 생략)
// 옵션: --url http://localhost:4173/Cost_Calculator/  --out data/private/captures  --chrome "C:\...\chrome.exe"
// 별도 임시 프로필을 쓰므로 평소 브라우저의 데이터는 건드리지 않는다.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const sample = args.includes('--sample');
const empty = args.includes('--empty');
const excel = args.includes('--excel');
const projectsOnly = opt('projects-only');
const dataFile = opt('data') ?? projectsOnly;
if (!sample && !empty && !dataFile) {
  console.error('사용법: node scripts/capture.mjs --sample | --data <JSON> | --empty | --projects-only <JSON>');
  process.exit(1);
}
const url = opt('url', 'http://localhost:4173/Cost_Calculator/');
const out = resolve(opt('out', 'data/private/captures'));
const chromePath =
  opt('chrome') ??
  ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync);
if (!chromePath) throw new Error('Chrome/Edge를 찾지 못함: --chrome 으로 경로 지정');
let dataset = dataFile ? JSON.parse(readFileSync(dataFile, 'utf8')) : undefined;
if (projectsOnly) dataset = { ...dataset, persons: [], assignments: [], externalParticipations: [] };
if (empty) {
  const preset = JSON.parse(readFileSync(new URL('../src/rules/presets/default.json', import.meta.url), 'utf8'));
  dataset = { version: 4, persons: [], projects: [], assignments: [], externalParticipations: [], presets: [preset] };
}
const tag = sample ? 'sample' : empty ? 'empty-no-projects' : projectsOnly ? 'empty-no-persons' : (dataFile.split(/[\\/]/).pop() ?? 'data').replace(/\.json$/, '');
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
  const problems = [];
  let downloaded;
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) (pending.get(m.id)(m), pending.delete(m.id));
    if (m.method === 'Runtime.exceptionThrown') problems.push('exception: ' + m.params.exceptionDetails.exception?.description);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push('log: ' + m.params.entry.text);
    if (m.method === 'Browser.downloadProgress' && m.params.state === 'completed') downloaded = m.params.filePath;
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
  if (excel) {
    const dir = resolve('data/private/exports');
    mkdirSync(dir, { recursive: true });
    await send('Log.enable');
    await send('Browser.setDownloadBehavior', { behavior: 'allowAndName', downloadPath: dir, eventsEnabled: true });
    await click('상세 결과');
    await click('계상표');
    await sleep(300);
    await click('엑셀 내보내기');
    await sleep(300);
    await click('내려받기');
    for (let i = 0; i < 50 && !downloaded; i++) await sleep(200);
    const name = await ev(`document.querySelector('[role=status]')?.textContent ?? ''`);
    if (!downloaded) throw new Error('엑셀 내려받기 실패: ' + name + ' ' + problems.join(' / '));
    // allowAndName은 임시 이름(GUID)으로 저장하므로 화면에 표시된 파일 이름으로 바꾼다
    const target = join(dir, name.replace(/^내려받음: /, ''));
    renameSync(downloaded, target);
    console.log('엑셀 저장:', target);
    console.log(problems.length ? '콘솔 오류: ' + problems.join(' / ') : '콘솔 오류 없음 (CSP 포함)');
    ws.close();
  } else {
  await click('계산기');
  await shot('1-calc');
  if (!empty && !projectsOnly) {
    // 정상 인원까지 모두 펼친 전체 길이
    await ev(`[...document.querySelectorAll('button')].find(b=>/^정상 \\d+명 더 보기$/.test(b.textContent.trim()))?.click()`);
    await shot('2-calc-all', true);
    await click('상세 결과');
    await click('계상표');
    await shot('3-detail-table');
    await click('참여율 현황');
    await shot('4-detail-heatmap');
    await click('설정');
    await shot('5-settings');
    // 협약 비교(별지 제3호서식 A4 인쇄용 보기) → 과제 패널 → 목표 금액 맞추기 창 (D42·D43)
    await click('상세 결과');
    if (await click('협약 비교')) {
      await shot('6-detail-agreement', true);
      if (await click('과제 패널 › 협약 기준')) {
        await sleep(300);
        if (await ev(`(() => { const b = document.querySelector('button[aria-label="1차년도 목표 금액 맞추기"]'); b?.click(); return !!b; })()`)) await shot('7-goal-seek');
      }
    }
    // 추가 과제 여력 (fix-batch-2, D44): 창을 닫으려고 새로고침(데이터는 그대로) → 가상 과제 입력 → 결과 전체
    await send('Page.reload');
    await sleep(1500);
    await ev('window.confirm = () => true');
    if (await click('추가 과제 여력')) {
      const type = (label, value) =>
        ev(`(() => { const el = document.querySelector('[aria-label=${JSON.stringify(label)}]'); if (!el) return false;
          const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, ${JSON.stringify(value)});
          el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await type('가상 과제명', '2027 신규 가상 과제(검토)');
      await type('과제 기간 시작', '2027-01-01');
      await type('과제 기간 종료', '2027-12-31');
      await type('목표 현금', '60000000');
      await type('목표 현물', '150000000');
      await shot('8-capacity', true);
    }
    // 인원·참여율 표 (D61): 기준 연도는 마지막 해가 아닌 2027년(예시 과제 3개가 모두 있는 해)
    if (await click('인원·참여율')) {
      await ev(`(() => { const s = document.querySelector('[aria-label="기준 연도"]'); if (![...s.options].some((o) => o.value === '2027')) return;
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, '2027'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await shot('9-rate-sheet');
    }
  }
  ws.close();
  }
} finally {
  chrome.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}
