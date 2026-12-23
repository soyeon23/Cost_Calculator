// 검증용 입력 JSON(virtual_company_input_v2.json) → 앱 형식(Dataset version 4) 변환 (개발용)
//
// 사용법: node scripts/convert-verification.mjs [입력] [출력]
//   기본: data/private/virtual_company_input_v2.json → data/private/company.json
//
// 사용자가 승인한 변환만 한다 (안쪽 항목은 앱과 같아 그대로 옮김):
//   1. people → persons (내용 그대로)
//   2. version: 4 추가
//   3. presets: 앱의 기본 프리셋(src/rules/presets/default.json) 1개 추가
//   4. 입력의 company 필드는 앱 형식이 아니므로 옮기지 않고, 대신 회사 설정(중소기업 · 전문연구사업자 신고 안 함 · 회사명)을 넣음
//   5. 과제별 사업명(가상, 과제 유형에 맞춤 · 실제 사업명·기관명 아님) 추가 — 별지 제3호서식 머리 표용 (D43)
//   6. 과제마다 중앙행정기관 '가상부'(가상) 추가 (D48)
// 그 밖의 값(예: 바우처 과제의 countsTowardLimit)은 바꾸지 않는다.
import { readFileSync, writeFileSync } from 'node:fs';

const [input = 'data/private/virtual_company_input_v2.json', output = 'data/private/company.json'] = process.argv.slice(2);
const preset = JSON.parse(readFileSync(new URL('../src/rules/presets/default.json', import.meta.url), 'utf8'));
const src = JSON.parse(readFileSync(input, 'utf8'));

const expected = ['company', 'people', 'projects', 'assignments', 'externalParticipations'];
const unknown = Object.keys(src).filter((k) => !expected.includes(k));
const missing = expected.filter((k) => k !== 'company' && !(k in src));
if (unknown.length || missing.length) {
  // 승인되지 않은 구조 차이: 임의로 맞추지 않고 중단
  console.error(`구조가 다름 — 변환 중단\n  모르는 필드: ${unknown.join(', ') || '없음'}\n  없는 필드: ${missing.join(', ') || '없음'}`);
  process.exit(1);
}
if (src.projects.some((p) => p.rulePresetId !== preset.id)) {
  console.error(`기본 프리셋(${preset.id}) 외의 rulePresetId가 있음 — 변환 중단`);
  process.exit(1);
}

const COMPANY_NAME = '주식회사 가상컴퍼니';
/** 중앙행정기관 (가상, D48) */
const MINISTRY = '가상부';
/** 과제번호 → 가상 사업명 */
const BUSINESS_NAMES = {
  'RS-2026-90000001': '가상 제조AI 기술개발 사업',
  'RS-2026-90000002': '가상 자율제조 기술개발 사업',
  'RS-2026-90000003': '가상 산업AI 경량화 기술개발 사업',
  'RS-2027-90000004': '가상 산업안전 기술실증 사업',
  'AXV-2027-0001': '가상 AX 전환 바우처 사업',
};
const noName = src.projects.filter((p) => !BUSINESS_NAMES[p.code]);
if (noName.length) {
  console.error(`사업명이 정해지지 않은 과제: ${noName.map((p) => p.code).join(', ')} — 변환 중단`);
  process.exit(1);
}

const dataset = {
  version: 4,
  company: { size: 'sme', specialistRegistered: false, name: COMPANY_NAME },
  persons: src.people,
  projects: src.projects.map((p) => ({ ...p, businessName: BUSINESS_NAMES[p.code], ministry: MINISTRY })),
  assignments: src.assignments,
  externalParticipations: src.externalParticipations,
  presets: [preset],
};
writeFileSync(output, JSON.stringify(dataset, null, 2) + '\n');
console.log(
  `저장: ${output} (인력 ${dataset.persons.length} · 과제 ${dataset.projects.length} · 배정 ${dataset.assignments.length} · 외부 과제 ${dataset.externalParticipations.length})`,
);
