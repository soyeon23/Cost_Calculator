import { describe, expect, it } from 'vitest';
import type { Assignment, Dataset } from '../../src/domain/types';
import { computeReport } from '../../src/engine/report';
import { createSampleDataset } from '../../src/sample/sampleData';
import { employmentOf } from '../../src/ui/cards/employment';
import { barGeometry, eunNeun, euroRo, fmtRange, monthRanges, personStatus, rateSummary, summarize } from '../../src/ui/cards/model';
import { dataset, person, project, salary } from '../engine/fixtures';

const statusOf = (d: Dataset, personId: string) => {
  const r = computeReport(d);
  const p = d.persons.find((x) => x.id === personId)!;
  return personStatus(d, r, p, rateSummary(d, r, personId));
};
const pj = (id: string, name = id, start = '2026-01', end = '2026-12') => project({ id, name, periods: [{ year: 1, start, end }], laborCostCapByYear: { 1: 1e12 } });
const asg = (id: string, projectId: string, rate: number, extra: Partial<Assignment> = {}): Assignment => ({
  id,
  personId: 'p',
  projectId,
  role: 'member',
  start: '2026-01',
  end: '2026-12',
  rate,
  fundSource: 'inKind',
  ...extra,
});
const one = (over: Partial<Dataset> & { personExtra?: object } = {}) => {
  const { personExtra, ...rest } = over;
  return dataset({
    persons: [person({ id: 'p', name: '가나다', salaryByYear: { 2026: salary(36_000_000) }, ...personExtra })],
    projects: [pj('a', '과제 A'), pj('b', '과제 B'), pj('c', '과제 C')],
    ...rest,
  });
};

describe('표기', () => {
  it('연속 달 구간, 같은 해 / 해 넘김', () => {
    expect(monthRanges(['2027-02', '2026-12', '2027-01', '2027-04']).map(fmtRange)).toEqual(['2026-12~2027-02', '2027-04']);
    expect(fmtRange({ start: '2027-01', end: '2027-06' })).toBe('2027-01~2027-06');
  });
  it('숫자 뒤 조사: 는/은, 로/으로', () => {
    expect(eunNeun('2027-07~2027-12')).toBe('2027-07~2027-12는');
    expect(eunNeun('2027-01~2027-06')).toBe('2027-01~2027-06은');
    expect(eunNeun('2027-10')).toBe('2027-10은');
    expect(euroRo('2027-06')).toBe('2027-06으로');
    expect(euroRo('2027-12')).toBe('2027-12로');
    expect(euroRo('2027-07')).toBe('2027-07로');
    expect(euroRo('2027-03')).toBe('2027-03으로');
  });
});

describe('막대: 폭 = 상한의 120%, 상한에 세로선, 넘을 때만 빨강', () => {
  it('상한 100%', () => {
    expect(barGeometry(10000, 10000)).toEqual({ fillPct: (100 / 120) * 100, tickPct: 100 / 1.2, over: false });
    expect(barGeometry(11000, 10000).over).toBe(true);
    expect(barGeometry(11000, 10000).fillPct).toBeCloseTo((110 / 120) * 100);
    expect(barGeometry(15000, 10000).fillPct).toBe(100);
    expect(barGeometry(0, 10000).fillPct).toBe(0);
  });
});

describe('상태 한 문장 + 고칠 방법', () => {
  it('참여율 초과: 기간 + 합계 + 넘은 %p', () => {
    const s = statusOf(one({ assignments: [asg('1', 'a', 40), asg('2', 'b', 40), asg('3', 'c', 25, { start: '2026-03', end: '2026-08' })] }), 'p');
    expect(s.level).toBe('error');
    expect(s.text).toBe('참여율 초과 · 2026-03~2026-08');
    expect(s.reasons[0]!.hint).toBe('2026-03~2026-08 세 과제 합계가 105%예요. 한 과제를 5%p 줄이거나 기간을 조정하세요.');
  });

  it('참여율 초과(외부 과제 포함)', () => {
    const s = statusOf(
      one({
        assignments: [asg('1', 'a', 100)],
        externalParticipations: [{ id: 'x', personId: 'p', title: '외부', organization: '가상대', role: 'member', start: '2026-07', end: '2026-09', rate: 10 }],
      }),
      'p',
    );
    expect(s.text).toBe('참여율 초과(외부 과제 포함) · 2026-07~2026-09');
    expect(s.reasons[0]!.hint).toBe('2026-07~2026-09 두 과제(외부 과제 1개 포함) 합계가 110%예요. 한 과제를 10%p 줄이거나 기간을 조정하세요.');
  });

  it('퇴사 후 배정: 사람 기준 개월 수, 고칠 종료월', () => {
    const s = statusOf(one({ personExtra: { resignDate: '2026-06-30' }, assignments: [asg('1', 'a', 30), asg('2', 'b', 30)] }), 'p');
    expect(s.text).toBe('퇴사 후 배정 6개월 (계상 제외)'); // 배정 2건 × 6개월이어도 6개월
    expect(s.reasons[0]!.hint).toBe('2026-07~2026-12는 퇴사(2026-06-30) 후라 계상에서 빠졌어요. 배정 종료월을 2026-06으로 바꾸세요.');
  });

  it('휴직 중 배정', () => {
    const s = statusOf(one({ personExtra: { leaves: [{ start: '2026-02', end: '2026-07', type: '육아휴직' }] }, assignments: [asg('1', 'a', 30), asg('2', 'b', 30)] }), 'p');
    expect(s.text).toBe('휴직 중 배정 6개월 (계상 제외)');
    expect(s.reasons[0]!.hint).toBe('2026-02~2026-07은 육아휴직(2026-02~2026-07) 기간이라 계상에서 빠졌어요. 배정 기간을 휴직 전후로 나누세요.');
  });

  it('입사 전·과제 기간 밖·급여 없음', () => {
    expect(statusOf(one({ personExtra: { hireDate: '2026-03-02' }, assignments: [asg('1', 'a', 30)] }), 'p').reasons[0]!.hint).toBe(
      '2026-01~2026-02는 입사(2026-03-02) 전이라 계상에서 빠졌어요. 배정 시작월을 2026-03으로 바꾸세요.',
    );
    const out = statusOf(one({ projects: [pj('a', '과제 A', '2026-01', '2026-10')], assignments: [asg('1', 'a', 30)] }), 'p');
    expect(out.text).toBe('과제 기간 밖 배정 2개월 (계상 제외)');
    expect(out.reasons[0]!.hint).toBe("2026-11~2026-12는 '과제 A' 과제 기간 밖이라 계상에서 빠졌어요. 배정 기간을 과제 기간 안으로 맞추세요.");
    const ns = statusOf(
      dataset({
        persons: [person({ id: 'p', name: '가', salaryByYear: { 2026: salary(36_000_000) } })],
        projects: [project({ id: 'a', name: 'A', periods: [{ year: 1, start: '2025-12', end: '2026-12' }], laborCostCapByYear: { 1: 1e12 } })],
        assignments: [asg('1', 'a', 30, { start: '2025-12' })],
      }),
      'p',
    );
    expect(ns.text).toBe('연봉 미입력 1개월 (계상 제외)');
  });

  it('경고: 책임자·동시수행 (N/상한 · 기간), 오류가 있으면 오류가 먼저 + 외 N건', () => {
    const d = one({
      personExtra: { resignDate: '2026-10-31' },
      projects: ['a', 'b', 'c', 'd'].map((x) => pj(x, x.toUpperCase())),
      assignments: ['a', 'b', 'c', 'd'].map((x, i) => asg(String(i), x, 10, { role: 'PI', ...(i === 3 ? { start: '2026-04', end: '2026-09' } : {}) })),
    });
    const s = statusOf(d, 'p');
    expect(s.level).toBe('error');
    expect(s.text).toBe('퇴사 후 배정 2개월 (계상 제외) 외 1건');
    expect(s.reasons[1]).toMatchObject({ level: 'warning', text: '책임자 과제 4개 (상한 3개) · 2026-04~2026-09' });
    expect(s.reasons[1]!.hint).toBe('2026-04~2026-09 책임자 과제가 4개예요(상한 3개). 책임자로 맡은 과제를 1개 줄이거나 기간을 조정하세요.');
    expect(s.title).toBe('오류 · 퇴사 후 배정 2개월 (계상 제외)\n경고 · 책임자 과제 4개 (상한 3개) · 2026-04~2026-09');
  });

  it('동시수행만 있으면 경고 수준', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    const s = statusOf(one({ projects: ids.map((x) => pj(x)), assignments: ids.map((x, i) => asg(String(i), x, 10)) }), 'p');
    expect(s).toMatchObject({ level: 'warning', text: '동시수행 과제 6개 (상한 5개) · 2026-01~2026-12' });
  });

  it('정상', () => {
    expect(statusOf(one({ assignments: [asg('1', 'a', 50)] }), 'p')).toMatchObject({ text: '정상', reasons: [] });
    expect(statusOf(one({ assignments: [asg('1', 'a', 50)] }), 'p').level).toBeUndefined();
  });
});

describe('요약 3칸', () => {
  it('확인 필요 = 오류·경고가 있는 사람 수, 과제 경고는 따로, 과제는 금액 큰 순', () => {
    const d = createSampleDataset();
    const r = computeReport(d);
    const s = summarize(d, r);
    const people = new Set(r.issues.filter((i) => i.personId && i.level !== 'info').map((i) => i.personId));
    expect(s.errorPersons + s.warningPersons).toBe(people.size);
    expect(s.projects.map((p) => p.total)).toEqual([...r.projects.map((p) => p.total.total)].sort((a, b) => b - a));
    expect(s.projectWarnings).toBe(r.issues.filter((i) => !i.personId && i.level !== 'info').length);
  });
});

describe('재직·참여 상태 (겹치지 않음: 퇴사 > 휴직 > 참여 중 > 대기 > 미배정)', () => {
  const d = dataset({
    persons: [
      person({ id: 'on' }),
      person({ id: 'wait' }),
      person({ id: 'none' }),
      person({ id: 'ext' }),
      person({ id: 'leave', leaves: [{ start: '2026-06', end: '2026-08', type: '육아휴직' }] }),
      person({ id: 'left', resignDate: '2026-05-31' }),
    ],
    projects: [pj('pj')],
    assignments: [
      { ...asg('a1', 'pj', 10), personId: 'on' },
      { ...asg('a2', 'pj', 10, { start: '2026-09', end: '2026-12' }), personId: 'wait' },
      { ...asg('a3', 'pj', 10), personId: 'leave' },
      { ...asg('a4', 'pj', 10), personId: 'left' },
    ],
    externalParticipations: [{ id: 'x', personId: 'ext', title: '외부', organization: '', role: 'member', start: '2026-07', end: '2026-07', rate: 10 }],
  });
  const st = (id: string, ym = '2026-07') => employmentOf(d, d.persons.find((p) => p.id === id)!, { start: ym, end: ym }).status;
  it('기준월 2026-07', () => {
    expect(['on', 'wait', 'none', 'ext', 'leave', 'left'].map((id) => st(id))).toEqual(['참여 중', '대기', '미배정', '참여 중', '휴직', '퇴사']);
  });
  it('퇴사월 당월은 퇴사 아님, 휴직이 끝나면 참여 중', () => {
    expect(st('left', '2026-05')).toBe('참여 중');
    expect(st('leave', '2026-09')).toBe('참여 중');
    expect(st('ext', '2026-08')).toBe('대기');
  });
});
