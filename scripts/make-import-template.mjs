// 엑셀 가져오기 양식 만들기 (src/io/importTemplate.json 기준, 외부 통신 없음)
//   node scripts/make-import-template.mjs
//     → public/templates/import-template.xlsx (머리글 + 입력 예시, 머리글 메모에 형식)
//   node scripts/make-import-template.mjs --from tests/verification/company.json --out tests/verification/company-import.xlsx
//     → 앱 형식(Dataset) JSON의 내용을 양식에 채운 파일 (가상 데이터 검증용)
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const XLSX = require('xlsx');
const spec = JSON.parse(readFileSync(new URL('../src/io/importTemplate.json', import.meta.url), 'utf8'));

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const from = opt('from');
const out = opt('out') ?? 'public/templates/import-template.xlsx';

const label = (sheet, key, code) => {
  const col = spec.sheets.find((s) => s.name === sheet).columns.find((c) => c.key === key);
  return Object.entries(col.values).find(([, v]) => v === (code ?? ''))?.[0] ?? null;
};
const yn = (b) => (b ? 'Y' : 'N');
const v = (x) => (x === undefined ? null : x);

/** 배정의 재원. version 4 이하(고용 구분 + 현금/현물)는 앱의 변환 규칙(domain/migrate.ts v4→5)과 같게 옮긴다 */
function fundSourceOf(a, p) {
  if (a.fundSource) return a.fundSource;
  const isNew = p.hireType === 'new';
  if (a.fundType === 'inKind') return 'inKind';
  if (a.fundType === 'cash') return isNew ? 'cashNewHire' : 'cashMinistry';
  return isNew ? 'cashNewHire' : 'inKind';
}

/** Dataset → 시트별 데이터 행 */
function rowsFrom(d) {
  const person = new Map(d.persons.map((p) => [p.id, p]));
  const project = new Map(d.projects.map((p) => [p.id, p]));
  const company = d.company ?? { size: 'sme', specialistRegistered: false };
  return {
    회사: d.company ? [[company.name ?? null, label('회사', 'size', company.size), yn(company.specialistRegistered)]] : [],
    인력: d.persons.map((p) => [p.name, p.position, p.hireDate, v(p.resignDate)]),
    급여: d.persons.flatMap((p) =>
      p.salaryHistory.map((s) => {
        const c = s.components;
        const est = new Set(s.estimated ?? []);
        return [
          p.name,
          s.effectiveFrom,
          c.baseSalary,
          c.allowances,
          c.bonus,
          est.has('insuranceEmployer') ? null : c.insuranceEmployer,
          est.has('severanceReserve') ? null : c.severanceReserve,
          yn(c.include.allowances),
          yn(c.include.bonus),
          yn(c.include.insuranceEmployer),
          yn(c.include.severanceReserve),
        ];
      }),
    ),
    과제: d.projects.flatMap((p) =>
      p.periods.map((y) => [
        p.code,
        p.name,
        label('과제', 'projectType', p.projectType),
        yn(p.countsTowardLimit),
        y.year,
        y.start,
        y.end,
        v(p.laborCostAgreedByYear?.[y.year]?.cash),
        v(p.laborCostAgreedByYear?.[y.year]?.inKind),
        p.agency || null,
        v(p.cashRatioMin),
        v(p.laborCostCap),
        label('과제', 'partialMonth', p.partialMonth),
        p.businessName || null,
        p.ministry || null,
        v(p.laborCostCapByYear?.[y.year]), // 이전 양식의 열 (기존 합계가 있을 때만 열을 만듦)
      ]),
    ),
    배정: d.assignments.map((a) => [
      person.get(a.personId).name,
      project.get(a.projectId).code,
      a.rate,
      a.start,
      a.end,
      label('배정', 'role', a.role),
      label('배정', 'fundSource', fundSourceOf(a, person.get(a.personId))),
    ]),
    휴직: d.persons.flatMap((p) => p.leaves.map((l) => [p.name, l.start, l.end, l.type, v(l.monthlyPay)])),
    외부참여: d.externalParticipations.map((x) => [person.get(x.personId).name, x.title, x.organization || null, label('외부참여', 'role', x.role), x.start, x.end, x.rate]),
  };
}

const data = from ? rowsFrom(JSON.parse(readFileSync(from, 'utf8'))) : {};
const wb = XLSX.utils.book_new();

// 안내 시트 (가져오기에서는 읽지 않음)
const guide = [
  ['인건비 계산기 — 엑셀 가져오기 양식'],
  [],
  ['· 파일은 브라우저 안에서만 읽히며 서버로 전송되지 않습니다. 사용 후 설정 › 모든 데이터 삭제를 권장합니다.'],
  [`· ${spec.guide}`],
  ['· 시트 사이는 이름(인력)과 과제번호(과제)로 연결합니다. 같은 이름이 둘 이상이면 오류입니다.'],
  ['· 급여 시트는 비워도 됩니다. 급여가 없는 인원은 \'연봉 미입력\'으로 표시되고 금액 없이 참여율만 점검합니다.'],
  ['· 4대보험·퇴직충당금을 비우면 0원으로 계산합니다(추정하지 않음).'],
  ['· 머리글 칸에 마우스를 올리면 입력 형식이 보입니다.'],
  [],
  ['시트', '내용'],
  ['회사', '회사명, 기업 유형, 전문연구사업자 신고 (한 행, 선택)'],
  ['인력', '이름, 직급, 입사일, 퇴사일'],
  ['급여', '이름별 급여 이력 (적용 시작월마다 한 행, 비워도 됨)'],
  ['과제', '과제번호별 연차마다 한 행'],
  ['배정', '이름 × 과제번호 참여율'],
  ['휴직', '휴직 기간 (선택)'],
  ['외부참여', '다른 기관 과제 참여 (선택)'],
];
const gws = XLSX.utils.aoa_to_sheet(guide);
gws['!cols'] = [{ wch: 12 }, { wch: 60 }];
XLSX.utils.book_append_sheet(wb, gws, '안내');

for (const s of spec.sheets) {
  const headers = s.columns.map((c) => (c.required || c.requiredOnFirst ? `${c.header}*` : c.header));
  const rows = data[s.name] ?? [];
  // 양식에 없는 이전 열(기존 합계)은 --from 데이터에 값이 있을 때만 뒤에 붙임
  const legacy = (s.legacyColumns ?? []).filter((_, i) => rows.some((r) => r[s.columns.length + i] != null));
  const ws = XLSX.utils.aoa_to_sheet([[...headers, ...legacy.map((c) => c.header)], [...s.example, ...legacy.map((c) => c.example)], ...rows]);
  s.columns.forEach((c, i) => {
    const cell = ws[XLSX.utils.encode_cell({ r: 0, c: i })];
    cell.c = [{ a: 'template', t: c.note }];
    cell.c.hidden = true;
  });
  ws['!cols'] = s.columns.map((c) => ({ wch: Math.max(10, c.header.length * 2 + 4) }));
  XLSX.utils.book_append_sheet(wb, ws, s.name);
}

XLSX.writeFile(wb, out, { compression: true });
console.log('저장:', out);
