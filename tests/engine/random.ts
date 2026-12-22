/** 무작위 데이터 (결정적, 합계 불변식·방식 비교 테스트용). 월 단위 기간, 입사 2020-01-01 */
import type { Assignment, Dataset, Person, Project, RulePreset } from '../../src/domain/types';
import { assignment, dataset, person, preset, project, salary } from './fixtures';

/** 결정적 의사난수 (mulberry32) */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomDataset(seed: number): Dataset {
  const r = rng(seed);
  const int = (min: number, max: number) => min + Math.floor(r() * (max - min + 1));
  const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;

  const presets: RulePreset[] = [
    preset({ id: 'default' }),
    preset({ id: 'round10', rounding: { unit: 10, mode: 'round' } }),
    preset({ id: 'ceil100', rounding: { unit: 100, mode: 'ceil' } }),
  ];

  const persons: Person[] = Array.from({ length: 6 }, (_, i) =>
    person({
      id: `p${i}`,
      hireDate: '2020-01-01',
      salaryByYear: {
        2026: salary(int(20_000_000, 90_000_000), { bonus: int(0, 5_000_000), allowances: int(0, 999_999) }),
        2027: salary(int(20_000_000, 90_000_000), { insuranceEmployer: int(0, 7_777_777) }),
        2028: salary(int(20_000_000, 90_000_000)),
      },
    }),
  );

  // 연월 인덱스 0 = 2026-01
  const toYm = (n: number) => ym(2026 + Math.floor(n / 12), (n % 12) + 1);
  const projects: Project[] = presets.map((pr, i) => {
    const s = int(0, 11); // 1차년도 시작: 2026년 중 임의 월, 연차는 12개월 단위
    return project({
      id: `pj${i}`,
      rulePresetId: pr.id,
      periods: [
        { year: 1, start: toYm(s), end: toYm(s + 11) },
        { year: 2, start: toYm(s + 12), end: toYm(s + 23) },
      ],
    });
  });

  const assignments: Assignment[] = Array.from({ length: 18 }, () => {
    const s = int(0, 29);
    const e = int(s, 29);
    const fund = r();
    return assignment({
      personId: `p${int(0, 5)}`,
      projectId: `pj${int(0, 2)}`,
      start: toYm(s),
      end: toYm(e),
      rate: int(1, 5000) / 100,
      fundSource: fund < 0.2 ? 'cashNewHire' : fund < 0.3 ? 'cashSpecialist' : fund < 0.4 ? 'cashMinistry' : 'inKind',
    });
  });

  return dataset({ persons, projects, assignments, presets });
}

