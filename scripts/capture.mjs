// 화면 캡처 (개발용). 로컬 Chrome/Edge를 headless로 띄워 미리보기 서버 화면을 PNG로 저장한다.
// 외부 네트워크 없음: 127.0.0.1의 미리보기 서버와 Chrome 디버깅 포트만 사용.
//
// 사용법 (먼저 다른 창에서 npm run build && npm run preview):
//   node scripts/capture.mjs --sample                         예시 데이터 7명
//   node scripts/capture.mjs --data data/private/company.json 앱 형식(Dataset) JSON
//   node scripts/capture.mjs --empty                          빈 화면 (과제 0개)
//   node scripts/capture.mjs --projects-only data/private/company.json   빈 화면 (과제만, 연구원 0명)
//   --excel 을 붙이면 검토안을 하나 저장하고 '엑셀 내보내기'로 data/private/exports/ 에 저장 (화면 캡처는 생략)
//   --specialist 를 붙이면 회사 설정의 '전문연구사업자 신고'를 켜고 캡처
//   --settlement 를 붙이면 '급여 정산 기능 사용'을 켜고 계산기·계상표·협약 비교까지 캡처(또는 엑셀에 포함)
//   --open-review <검토안 이름>[,<이전 검토안 이름>] 을 붙이면 저장한 검토안을 열어 배정 참여율을 바꿔 가며 캡처
//   --widths <검토안 이름> 을 붙이면 신규 과제 검토를 폭 1440·1280·1100·700으로 바꿔 가며 가로 넘침을 재고 캡처 (--at 1440,1280 이면 그 폭만)
//   --sheet 를 붙이면 참여율 현황에서 한 화면에 보이는 사람 수와 가로 넘침을 폭 1536·1440·1280마다 재고 캡처
//   --create <검토안 이름> 을 붙이면 과제 만들기 창의 끝자리 조정 인원과 만든 과제의 정보 화면을 캡처
//   --amend <검토안 이름> 을 붙이면 공고일 기준 최대와 협약변경 반영 계획, 참여율 현황의 '협약변경 시 +n%'를 캡처
//   --sample --readme --out docs/images 는 README에 쓰는 캡처 3장만 다시 찍음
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
const settlement = args.includes('--settlement');
const openReview = opt('open-review');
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
  /** 글자로 단추를 누름. '▸'·'▾'는 신규 과제 검토의 첫 사람 줄을 펼치고 접음 */
  const click = (label) => ev(`(() => { const b=${label === '▸' || label === '▾' ? "document.querySelector('[data-expand]') ?? " : ''}[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)}); if(!b) return false; b.click(); return true; })()`);
  const shot = async (name, full = false) => {
    await sleep(500);
    const params = { format: 'png', captureBeyondViewport: full };
    if (full) {
      await ev('window.scrollTo(0, 0)'); // 고정된 상단이 가운데에 찍히지 않게
      await sleep(100);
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
  /** 입력칸에 쓰고 벗어남 (React 상태까지 바뀌게) */
  const type = (label, value) =>
    ev(`(() => { const el = document.querySelector('[aria-label=${JSON.stringify(label)}]'); if (!el) return false; el.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true })); el.blur(); return true; })()`);
  /** 라디오·체크박스를 이름으로 누름 */
  const tick = (label) => ev(`(() => { const el = [...document.querySelectorAll('label')].find((l) => l.textContent.trim() === ${JSON.stringify(label)})?.querySelector('input'); if (!el) return false; el.click(); return true; })()`);
  /** 연구책임자 후보 중 고를 수 있는 첫 사람 (D81) */
  const pickLead = () =>
    ev(`(() => { const el = document.querySelector('[aria-label="연구책임자 선택"]'); const o = [...(el?.options ?? [])].find((x) => x.value && !x.disabled); if (!o) return false;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, o.value); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  /** 신규 과제 검토에 가상 과제를 넣음 (사람이 있을 때만) */
  const fillReview = async () => {
    if (!(await click('신규 과제 검토'))) return false;
    await sleep(300);
    if (!(await tick('연구책임자'))) problems.push('연구책임자 체크 칸 없음');
    await sleep(100);
    for (const [label, value] of [
      ['과제명', '2027 신규 가상 과제(검토)'],
      ['사업기간 시작', '2027-04-01'],
      ['사업기간 종료', '2028-12-31'],
      ['연구책임자 최소 참여율', '10'],
      ['참여연구원 인원', '1'],
      ['참여연구원 최소 참여율', '10'],
      ['공고일', '2027-01-15'],
    ])
      if (!(await type(label, value))) problems.push(`입력칸 없음: ${label}`);
    await sleep(200);
    if (!(await pickLead())) problems.push('고를 수 있는 연구책임자가 없음');
    await sleep(200);
    return true;
  };
  if (args.includes('--specialist')) {
    await click('설정');
    await sleep(300);
    await ev(`[...document.querySelectorAll('label')].find((l) => l.textContent.trim() === '전문연구사업자 신고')?.click()`);
    await sleep(300);
  }
  if (settlement) {
    await click('설정');
    await sleep(300);
    await ev(`[...document.querySelectorAll('label')].find((l) => l.textContent.trim() === '급여 정산 기능 사용')?.click()`);
    await sleep(300);
  }
  if (excel) {
    const dir = resolve('data/private/exports');
    mkdirSync(dir, { recursive: true });
    await send('Log.enable');
    await send('Browser.setDownloadBehavior', { behavior: 'allowAndName', downloadPath: dir, eventsEnabled: true });
    await fillReview();
    await click('검토안 저장');
    await sleep(300);
    await click('참여율 현황');
    await sleep(300);
    await type('기준 시점', '2027-02-01');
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
  } else if (args.includes('--readme')) {
    // --sample --readme: README에 쓰는 캡처 3장. 신규 과제 검토는 예시 과제 A·C가 끝나 여유가 생긴 2028년 과제로
    const setting = async (label) => {
      await click('설정');
      await sleep(300);
      if (!(await ev(`(() => { const l = [...document.querySelectorAll('label')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); l?.click(); return !!l; })()`))) problems.push(`설정 없음: ${label}`);
      await sleep(300);
    };
    await click('참여율 현황');
    await sleep(300);
    await type('기준 시점', '2027-02-01');
    await shot('rate-status');
    await setting('전문연구사업자 신고');
    await click('신규 과제 검토');
    await sleep(300);
    for (const [label, value] of [
      ['과제명', '2028 신규 가상 과제'],
      ['사업기간 시작', '2028-01-01'],
      ['사업기간 종료', '2028-12-31'],
      ['공고일', '2028-01-15'],
      ['현금 목표 금액', '200000000'],
    ])
      if (!(await type(label, value))) problems.push(`입력칸 없음: ${label}`);
    await ev('window.scrollTo(0, 0)'); // 입력하며 내려간 화면을 맨 위로
    await sleep(1500); // 바뀐 금액 강조가 사라진 뒤
    await shot('review');
    await setting('급여 정산 기능 사용');
    await click('계산기');
    await shot('1-calc');
    console.log(problems.length ? '문제: ' + problems.join(' / ') : '콘솔 오류 없음');
    ws.close();
  } else if (opt('lead')) {
    // --lead "과제명,사람 이름": 3책5공 표시, 연봉만 붙여넣기, 과제·인력 정보의 연구책임자 (D90·D91)
    const [projectLabel, who] = opt('lead').split(',');
    const press = (label) => ev(`(() => { const b = document.querySelector('[aria-label=${JSON.stringify(label)}]'); b?.click(); return !!b; })()`);
    const toView = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.scrollIntoView({ block: 'center' })`);
    await type('기준 시점', '2027-02-01');
    await shot('lead-sheet');
    await click('엑셀에서 붙여넣기');
    await sleep(200);
    const names = JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll('[data-testid^="sheet-row-"] [aria-label$=" 선택"]')].map((x) => x.getAttribute('aria-label').replace(/ 선택$/, '')))`));
    const pasted = ['이름\t연봉\t적용 시작 월', ...names.map((n, i) => `${n}\t${['75,000,000\t2028-01', '40,000,000\t', '\t'][i] ?? '\t'}`), '가상없음\t50,000,000\t'].join('\n');
    await ev(`(() => { const el = document.querySelector('[aria-label="엑셀에서 복사한 내용"]'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, ${JSON.stringify(pasted)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await shot('lead-paste-salary');
    await click('취소');
    if (await press(`${projectLabel} 과제 정보 수정`)) {
      await sleep(300);
      await press(`${who} 연구책임자`);
      await toView('#project-people');
      await shot('lead-project');
      await click('저장');
      await sleep(300);
    } else console.log('과제 정보 버튼 없음 (이전 화면)');
    await press(`${who} 정보 수정·퇴사·삭제`);
    await sleep(200);
    await ev(`[...document.querySelectorAll('[role=menuitem]')].find((b) => b.textContent.trim() === '정보 수정')?.click()`);
    await sleep(300);
    await toView('[aria-label="연구책임자인 과제"]');
    await shot('lead-person');
    await click('취소');
    await shot('lead-sheet-after');
    await click('신규 과제 검토');
    await sleep(300);
    await ev(`document.querySelector('[aria-label$=" 열기"]')?.click()`);
    await shot('lead-review', true);
    console.log(problems.length ? '문제: ' + problems.join(' / ') : '콘솔 오류 없음');
    ws.close();
  } else if (opt('create')) {
    // --create "검토안 이름": 과제 만들기 창의 끝자리 조정 인원과, 만든 과제의 정보 화면 (D96)
    await click('신규 과제 검토');
    await sleep(300);
    if (!(await ev(`(() => { const b = document.querySelector('button[aria-label=${JSON.stringify(`${opt('create')} 열기`)}]'); b?.click(); return !!b; })()`))) problems.push('검토안 없음');
    await sleep(300);
    await shot('create-bar');
    await click('이 구성으로 과제 만들기');
    await sleep(300);
    if (!(await ev(`(() => { const t = document.querySelector('[data-testid="tail"]'); t?.scrollIntoView({ block: 'center' }); return !!t; })()`))) problems.push('끝자리 조정 없음');
    await shot('create-tail');
    await ev(`[...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim() === '과제 만들기')?.click()`);
    await sleep(500);
    await ev(`(() => { const d = document.querySelector('[data-testid="project-advanced"]'); if (d) d.open = true; document.querySelector('[data-testid="fund-adjust"]')?.scrollIntoView({ block: 'center' }); })()`);
    await shot('create-project');
    console.log(problems.length ? '문제: ' + problems.join(' / ') : '콘솔 오류 없음');
    ws.close();
  } else if (args.includes('--sheet')) {
    // --sheet: 참여율 현황에서 한 화면에 다 보이는 사람 수와 표의 가로 넘침을 폭마다 잼 (D101)
    for (const width of opt('at', '1536,1440,1280').split(',').map(Number)) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 740, deviceScaleFactor: 1.25, mobile: false });
      for (const mode of ['', 'salary', 'research']) {
        if (mode === 'salary' && !(await click('연봉 보기'))) continue;
        if (mode === 'research' && !(await tick('연구 인력만 보기'))) continue;
        await sleep(300);
        const m = JSON.parse(await ev(`JSON.stringify((() => { const b = document.querySelector('[data-testid="sheet-scroll"]'), r = document.documentElement;
          const foot = Math.min(document.querySelector('[data-testid="sheet-summary"] td')?.getBoundingClientRect().top ?? Infinity, r.clientHeight);
          return { rows: [...document.querySelectorAll('[data-testid^="sheet-row-"]')].filter((x) => x.getBoundingClientRect().bottom <= foot + 1).length, over: b.scrollWidth - b.clientWidth, page: r.scrollWidth - r.clientWidth }; })())`));
        console.log(`${width}${mode && ` ${mode}`}: 보이는 사람 ${m.rows}명 · 표 넘침 ${m.over} · 페이지 넘침 ${m.page}`);
        await shot(`sheet-${width}${mode && `-${mode}`}`);
        if (mode === 'salary') await click('연봉 가리기');
        if (mode === 'research') await ev(`document.querySelector('[data-testid="sheet-research"] input')?.click()`);
      }
    }
    await ev(`document.querySelector('[data-testid^="later-"]')?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`);
    await shot('sheet-later-tip');
    console.log(problems.length ? '문제: ' + problems.join(' / ') : '콘솔 오류 없음');
    ws.close();
  } else if (opt('widths')) {
    // --widths "검토안 이름": 폭마다 입력을 펼치고 접어 가로 넘침을 잼 (D95). 연봉을 보인 상태와 연차별로 펼친 줄도 함께. 이전 화면이면 접기는 건너뜀
    await click('신규 과제 검토');
    await sleep(300);
    if (!(await ev(`(() => { const b = document.querySelector('button[aria-label=${JSON.stringify(`${opt('widths')} 열기`)}]'); b?.click(); return !!b; })()`))) problems.push('검토안 없음');
    const measure = async (where) => {
      await sleep(300);
      const m = JSON.parse(await ev(`JSON.stringify((() => { const b = document.querySelector('[aria-label="사람별 검토 결과"]'), r = document.documentElement; return { page: r.scrollWidth - r.clientWidth, table: Math.max(...[...b.querySelectorAll('[data-scroll]')].map((x) => x.scrollWidth - x.clientWidth)), box: b.clientWidth, panes: [...b.querySelectorAll('[data-pane]')].map((x) => x.clientWidth).join('+'), view: r.clientWidth }; })())`));
      console.log(`${where}: 표 상자 ${m.box} (후보 + 배정 ${m.panes}) · 페이지 넘침 ${m.page} · 표 넘침 ${m.table}`);
      if (m.page > 0 || m.table > 0) problems.push(`${where}: 가로 스크롤`);
    };
    const toTable = () => ev(`(() => { const t = document.querySelector('[aria-label="사람별 검토 결과"]'); window.scrollTo(0, t.getBoundingClientRect().top + window.scrollY - 120); })()`);
    for (const width of opt('at', '1440,1280,1100,1099,700').split(',').map(Number)) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1.25, mobile: false });
      for (const folded of [false, true]) {
        const name = `${width}-${folded ? 'folded' : 'open'}`;
        if (folded && !(await click('« 입력 접기'))) continue;
        await measure(name);
        await ev('window.scrollTo(0, 0)');
        await shot(name);
        await toTable();
        await shot(`${name}-table`);
        await click('연봉 모두 보기');
        await click('▸');
        await measure(`${name} 연봉·연차 펼침`);
        await toTable();
        await shot(`${name}-shown`);
        await click('▾');
        await click('연봉 모두 가리기');
        // 좁으면 후보 목록을 열고, 한 명을 넣어 바뀐 내용과 [되돌리기]를 봄 (D108)
        const drawer = await ev(`(() => { const b = [...document.querySelectorAll('[data-pane="picked"] button')].find((x) => x.textContent === '+ 사람 넣기'); if (!b?.offsetParent) return false; b.click(); return true; })()`);
        await sleep(200);
        await ev(`document.querySelector('[aria-label$=" 배정에 넣기"]')?.click()`);
        await toTable();
        await measure(`${name} 한 명 넣음${drawer ? ' (후보 목록 열림)' : ''}`);
        await shot(`${name}-added`);
        await click('되돌리기');
        if (drawer) await click('닫기');
      }
      await click('입력 펼치기 »');
    }
    console.log(problems.length ? '문제: ' + problems.join(' / ') : '콘솔 오류 없음');
    ws.close();
  } else if (opt('amend')) {
    // --amend "검토안 이름": 연봉 인상 시 확보 가능한 참여율, 공고일 기준 최대, 협약변경 반영 계획 (D92·D93). 이전 화면이면 없는 것은 건너뜀
    const hover = (sel, kind) => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el?.dispatchEvent(new MouseEvent('${kind}', { bubbles: true })); return !!el; })()`);
    const tip = async (sel, name) => {
      await ev(`document.querySelector(${JSON.stringify(sel)})?.scrollIntoView({ block: 'center' })`);
      if (await hover(sel, 'mouseover')) await shot(name);
      await hover(sel, 'mouseout');
    };
    await type('기준 시점', '2027-03-01');
    await shot('amend-sheet');
    await tip('[data-testid^="gain-"]', 'amend-sheet-tip');
    // 엑셀 내보내기 창의 열 선택 (D94)
    await ev(`[...document.querySelectorAll('details label')].filter((l) => ['직급', '입사일'].includes(l.textContent.trim())).forEach((l) => l.querySelector('input').click())`);
    await click('엑셀 내보내기');
    await shot('export-dialog');
    await click('닫기');
    await click('신규 과제 검토');
    await sleep(300);
    await ev(`document.querySelector('button[aria-label=${JSON.stringify(`${opt('amend')} 열기`)}]')?.click()`);
    await shot('amend-off', true);
    await tip('[data-testid^="max-"]', 'amend-max-why');
    if (await ev(`(() => { const l = [...document.querySelectorAll('label')].find((x) => x.textContent.includes('협약변경 반영 계획 보기')); l?.querySelector('input').click(); return !!l; })()`)) {
      await click('▸');
      await shot('amend-on', true);
      await click('연차별 보기 ▴');
      await shot('amend-bar-open');
      await ev('window.scrollTo(0, document.documentElement.scrollHeight)');
      await sleep(200);
      const m = JSON.parse(await ev(`JSON.stringify({ row: document.querySelector('[aria-label="사람별 검토 결과"]').getBoundingClientRect().bottom, bar: document.querySelector('[data-review-bar]').getBoundingClientRect().top, over: document.documentElement.scrollWidth - document.documentElement.clientWidth })`));
      console.log(`마지막 행 아래 ${Math.round(m.row)} · 바 위 ${Math.round(m.bar)} · 가로 넘침 ${m.over}`);
      if (m.row > m.bar) problems.push('마지막 행이 바에 가려짐');
    }
    console.log(problems.length ? '문제: ' + problems.join(' / ') : '콘솔 오류 없음');
    ws.close();
  } else if (openReview) {
    // 저장한 검토안을 열어 배정 참여율 칸을 바꿔 가며 캡처 (D84). 이전 화면이면 '최대 참여율' 칸
    await click('신규 과제 검토');
    await sleep(300);
    const open = (name) => ev(`(() => { const b = document.querySelector('button[aria-label=${JSON.stringify(`${name} 열기`)}]'); b?.click(); return !!b; })()`);
    const names = openReview.split(',');
    if (!(await open(names[0]))) problems.push(`검토안 없음: ${names[0]}`);
    await shot('open', true);
    const first = await ev(`document.querySelector('[aria-label$=" 배정 참여율"], [aria-label$=" 최대 참여율"]')?.getAttribute('aria-label') ?? ''`);
    await type(first, '30');
    await shot('fixed-30', true);
    if (first.endsWith('배정 참여율')) {
      await ev(`(() => { const el = document.querySelector('[aria-label="올리는 순서"]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, 'even'); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await shot('fixed-30-even', true);
      await click('연봉 모두 보기');
      await shot('fixed-30-even-shown', true);
      // 첫 사람의 연차별 참여율·금액을 펼침 (D86)
      await click('▸');
      await shot('years-shown', true);
      await click('연봉 모두 가리기');
      await shot('years-hidden', true);
      await click('▾');
      const hover = (type) => ev(`[...document.querySelectorAll('[data-testid^="max-"]')][2]?.dispatchEvent(new MouseEvent('${type}', { bubbles: true }))`);
      await hover('mouseover');
      await sleep(200);
      await shot('max-why');
      await hover('mouseout');
      await type(first, '100');
      await shot('fixed-over-target', true);
      await type(first, '30');
      const second = await ev(`document.querySelectorAll('[aria-label$=" 배정 참여율"]')[2]?.getAttribute('aria-label') ?? ''`);
      await type(second, '95');
      await shot('fixed-over-max', true);
    }
    // 하단 요약 바 (D89): 보이는 화면 그대로 캡처하고, 끝까지 내렸을 때 표의 마지막 행이 바에 가려지지 않는지 잼
    if (await ev(`!!document.querySelector('[data-review-bar]')`)) {
      await open(names[0]);
      await type(first, '30');
      const covered = async (where) => {
        await ev('window.scrollTo(0, document.documentElement.scrollHeight)');
        await sleep(200);
        const m = JSON.parse(await ev(`JSON.stringify({ row: document.querySelector('[aria-label="사람별 검토 결과"]').getBoundingClientRect().bottom, bar: document.querySelector('[data-review-bar]').getBoundingClientRect(), view: document.documentElement.clientHeight, over: document.documentElement.scrollWidth - document.documentElement.clientWidth })`));
        console.log(`${where}: 마지막 행 아래 ${Math.round(m.row)} · 바 위 ${Math.round(m.bar.top)} · 바 아래 ${Math.round(m.bar.bottom)} · 화면 ${m.view} · 가로 넘침 ${m.over}`);
        if (m.row > m.bar.top || Math.abs(m.bar.bottom - m.view) > 1) problems.push(`${where}: 마지막 행이 가려지거나 바가 아래에 붙지 않음`);
      };
      await ev('window.scrollTo(0, 0)');
      await shot('bar-top');
      await covered('접힘');
      await shot('bar-bottom');
      await click('연차별 보기 ▴');
      await covered('펼침');
      await shot('bar-open');
      await click('연차별 접기 ▾');
      for (const width of [1100, 700]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 740, deviceScaleFactor: 1.25, mobile: false });
        await covered(`폭 ${width}`);
        await shot(`bar-${width}`);
      }
      await send('Emulation.setDeviceMetricsOverride', { width: 1536, height: 740, deviceScaleFactor: 1.25, mobile: false });
    }
    if (names[1]) {
      if (!(await open(names[1]))) problems.push(`검토안 없음: ${names[1]}`);
      await shot('open-old', true);
    }
    console.log(problems.length ? '문제: ' + problems.join(' / ') : '콘솔 오류 없음');
    ws.close();
  } else {
  // 참여율 현황 (D66): 예시 과제 3개가 모두 진행 중인 날을 기준 시점으로
  await click('참여율 현황');
  await sleep(300);
  if (sample) await type('기준 시점', '2027-02-01');
  await shot('rate-status');
  // 연봉을 보인 상태 (끄면 열이 숨음). 다시 가리고 이어감
  if ((await click('연봉 보기')) || (await click('연봉 모두 보기'))) {
    await shot('rate-status-salary');
    if (!(await click('연봉 가리기'))) await click('연봉 모두 가리기');
  }
  // 요약 카드로 거르기
  if (await ev(`(() => { const b = document.querySelector('[data-testid="card-low"]'); b?.click(); return !!b; })()`)) {
    await shot('rate-status-low');
    await ev(`document.querySelector('[data-testid="card-low"]').click()`);
  }
  if (!empty && !projectsOnly) {
    // 첫 번째 사람의 배정 창 (D65)
    await ev(`document.querySelector('[data-cell="0-0"] button')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 260 }))`);
    await sleep(300);
    if (await click('모든 과제 배정')) {
      await shot('assign');
      await click('취소');
    } else problems.push('배정 창을 열지 못함');
    // 신규 과제 검토 (D68)와 과제 만들기 확인 창
    if (await fillReview()) {
      // 배정 방식 (D81·D84): 최소로 → 목표 금액에 맞춰(채움) → 모자란 목표와 예비 여유 → 연차별
      await tick('최소로 배정');
      await shot('review-min', true);
      await tick('목표 금액에 맞춰 배정');
      await sleep(200);
      await type('현금 목표 금액', '40000000');
      await shot('review', true);
      await type('현금 목표 금액', '80000000');
      if (!(await type('다른 과제용으로 남겨둘 참여율(합계)', '70'))) problems.push('여유 남기기 칸 없음');
      await ev(`document.querySelector('[data-testid="margin-summary"]')?.closest('details')?.setAttribute('open', '')`);
      await shot('review-short', true);
      await ev(`document.querySelector('[data-testid="margin-summary"]')?.closest('details')?.removeAttribute('open')`);
      await type('다른 과제용으로 남겨둘 참여율(합계)', '');
      await tick('연차별');
      await sleep(200);
      await type('1차 현금 목표', '15000000');
      await type('2차 현금 목표', '45000000');
      await shot('review-years', true);
      await tick('기간 전체');
      await sleep(200);
      await type('현금 목표 금액', '40000000');
      if (await click('이 구성으로 과제 만들기')) {
        await shot('review-create');
        await click('취소');
      }
      // 검토안을 가정으로 포함 (D80): 스위치 → 확인 창 → 다른 검토안 → 참여율 현황 '가정 포함 보기'
      await click('검토안 저장');
      await sleep(300);
      if (await ev(`(() => { const el = document.querySelector('[role=switch]:not(:disabled)'); el?.click(); return !!el; })()`)) {
        await shot('assume-dialog');
        await click('가정으로 포함');
        await sleep(300);
        await click('+ 새 검토안');
        await fillReview();
        await type('과제명', '2027 두 번째 가상 과제(검토)');
        await shot('assume-review', true);
        await click('참여율 현황');
        await sleep(300);
        await ev(`[...document.querySelectorAll('label')].find((l) => l.textContent.trim().startsWith('가정 포함 보기'))?.querySelector('input').click()`);
        await shot('assume-status-before');
        if (await click('2027-04-01 기준으로 보기')) await shot('assume-status');
      } else problems.push('가정으로 포함할 검토안이 없음');
    }
    await click('상세 결과');
    await click('월별 히트맵');
    await shot('heatmap');
    await ev(`(() => { const s = document.querySelector('select[aria-label="기간"]'); if (!s) return; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ''); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await shot('heatmap-all');
    await click('검증 목록');
    await shot('issues', true);
    // 줄 끝 메뉴 → 삭제 확인 창, 여러 명 선택 (D83). 창은 취소해서 데이터는 그대로
    await click('참여율 현황');
    await sleep(300);
    const press = (selector) => ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el?.click(); return !!el; })()`);
    if (await press('button[aria-label$="정보 수정·퇴사·삭제"]')) {
      await shot('person-menu');
      await ev(`[...document.querySelectorAll('[role=menuitem]')].find((x) => x.textContent.trim() === '삭제')?.click()`);
      await shot('person-delete');
      await click('취소');
      await press('input[aria-label="보이는 사람 모두 선택"]');
      await shot('person-picked');
      await click('선택 해제');
    } else problems.push('줄 끝 메뉴 없음');
    await click('설정');
    await shot('settings', true);
  }
  if (settlement && (await click('계산기'))) {
    await shot('1-calc');
    // 정상 인원까지 모두 펼친 전체 길이
    await ev(`[...document.querySelectorAll('button')].find(b=>/^정상 \\d+명 더 보기$/.test(b.textContent.trim()))?.click()`);
    await shot('2-calc-all', true);
    await click('상세 결과');
    await click('계상표');
    await shot('3-detail-table');
    // 협약 비교(별지 제3호서식 A4 인쇄용 보기) → 과제 패널 → 목표 금액 맞추기 창 (D42·D43)
    await click('상세 결과');
    if (await click('협약 비교')) {
      await shot('6-detail-agreement', true);
      if (await click('과제 패널 › 협약 기준')) {
        await sleep(300);
        if (await ev(`(() => { const b = document.querySelector('button[aria-label="1차년도 목표 금액 맞추기"]'); b?.click(); return !!b; })()`)) await shot('7-goal-seek');
      }
    }
    // 월별 금액·필요 인상률 (fix-batch-2, D44): 창을 닫으려고 새로고침(데이터는 그대로) → 가상 과제 입력 → 결과 전체
    await send('Page.reload');
    await sleep(1500);
    await ev('window.confirm = () => true');
    await click('신규 과제 검토');
    if (await click('월별 금액·필요 인상률')) {
      await type('가상 과제명', '2027 신규 가상 과제(검토)');
      await type('과제 기간 시작', '2027-01-01');
      await type('과제 기간 종료', '2027-12-31');
      await type('목표 현금', '60000000');
      await type('목표 현물', '150000000');
      await shot('8-capacity', true);
    }
  }
  console.log(problems.length ? '문제: ' + problems.join(' / ') : '콘솔 오류 없음');
  ws.close();
  }
} finally {
  const closed = new Promise((r) => chrome.once('exit', r));
  chrome.kill();
  await Promise.race([closed, sleep(3000)]);
  // Chrome의 자식 프로세스가 임시 프로필을 잠깐 더 잡고 있을 수 있음
  for (let i = 0; existsSync(profile); i++) {
    await sleep(500);
    try {
      rmSync(profile, { recursive: true, force: true });
    } catch (e) {
      if (i >= 10) {
        console.log('임시 프로필을 지우지 못함:', profile, e.code);
        break;
      }
    }
  }
}
