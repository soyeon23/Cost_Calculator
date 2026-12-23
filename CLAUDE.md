# 연구과제 인건비 계상 계산기 (R&D Personnel Cost Calculator)

## 1. 목적
- 정부 R&D 과제의 참여연구원 인건비 계상액을 연차·과제·인원별로 계산하고, 참여율·동시수행 규정 위반을 사전에 경고하는 웹앱.
- 대상 사용자: 중소기업 R&D 과제 담당자(사업기획·과제관리).

## 2. 절대 원칙 (위반 금지)
1. **서버 저장 없음**: 모든 데이터(연봉 포함)는 브라우저 안에서만 처리한다. 백엔드·DB·API 서버를 만들지 않는다.
2. **외부 전송 없음**: 분석 도구(GA 등), 외부 폰트 CDN, 오류 수집 서비스, 외부 API 호출을 넣지 않는다. 빌드 결과물은 정적 파일만으로 동작해야 한다.
3. **로컬 저장은 선택 사항**: 기본은 IndexedDB 자동 저장. 설정에서 끌 수 있어야 하며, "모든 데이터 삭제" 버튼을 제공한다.
4. **백업은 파일로만**: JSON 내보내기/가져오기로 데이터를 옮긴다.
5. **규정 수치는 하드코딩 금지**: 참여율 상한, 동시수행 과제 수, 반올림 단위 등은 모두 `rules` 설정(프리셋 JSON)으로 관리한다.
6. 계산 엔진은 UI와 분리된 순수 함수로 작성하고, 테스트 없이 계산 로직을 변경하지 않는다.

## 3. 기술 스택
- Vite + React + TypeScript (strict)
- 상태관리: Zustand
- 로컬 저장: IndexedDB (idb 라이브러리)
- 스키마 검증: Zod (가져오기 JSON 검증에 필수)
- 엑셀 출력: SheetJS(xlsx 0.20.3, 공식 배포 파일 https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz 를 설치 시점에만 받아 번들, package-lock에 주소·무결성 고정) — 브라우저에서 파일 생성. '엑셀 내려받기'를 누를 때만 같은 출처의 별도 파일로 불러옴(동적 import). 실행 중 외부 통신 없음. 엑셀 가져오기(D32)에서는 사용자가 고른 파일을 브라우저 안에서만 읽음
- UI: Tailwind CSS, Pretendard(npm `pretendard` 로컬 번들, 동적 서브셋 — CDN 금지) + 시스템 폰트 대체, 숫자는 tabular-nums
- 테스트: Vitest (계산 엔진 단위 테스트), 화면 테스트는 jsdom + Testing Library (개발용만, 빌드 결과물에 포함 안 됨), Playwright (주요 화면 E2E, 선택)
- 배포: GitHub Pages (저장소 `Cost_Calculator`, Vite `base: '/Cost_Calculator/'`, `.github/workflows/deploy.yml`에서 테스트 통과 후에만 배포, D34)
- `index.html`에 CSP 메타 태그 적용: `default-src 'self'; connect-src 'self'` (외부 통신 차단)
  - 개발 서버(`npm run dev`)에서만 제거한다(`vite.config.ts`). React Fast Refresh 인라인 스크립트가 막히기 때문. CSP 동작 확인은 `npm run build` 후 `npm run preview`.
  - CSP가 eval을 막으므로 Zod는 `jitless` 설정(`src/zodConfig.ts`, `main.tsx`에서 가장 먼저 import).

## 4. 폴더 구조
```
src/
  domain/          # 타입, Zod 스키마
  engine/          # 계산·검증 순수 함수 (UI 의존 금지)
    cost.ts        # 기준단가, 월별 계상액
    validate.ts    # 규정 검증
    aggregate.ts   # 과제·연차·인원별 집계
    report.ts      # 계산 + 검증 결과 묶음 (isComplete 등)
    estimate.ts    # 빠른 추가 인력의 4대보험·퇴직급여충당금 추정
    agreement.ts   # 협약 기준 스냅샷·연차별 비교·사전 승인 경고 (D41)
    goalSeek.ts    # 목표 금액 역산 도우미 (D42)
    capacity.ts    # 추가 과제 여력: 사람 × 달 여유·사용 가능 참여율·금액 (D44)
    capacityOptions.ts # 추가 과제 여력: 가정 반영·부족할 때 선택지 (D44)
    laborCost.ts   # 협약 인건비와 계상액의 재원별 비교 (검증·화면이 함께 씀, D46)
    split.ts       # 기간 나누기 (화면 '기간 나누기'와 도우미가 함께 씀)
    periods.ts     # 협약 기간 → 연차 자동 분할(1월~12월)·+ 연차·다시 나누기 계획 (과제 패널·추가 과제 여력이 함께 씀)
  rules/presets/   # 규정 프리셋 JSON
  store/           # Zustand + IndexedDB 영속화
  sample/          # 예시 데이터 (가상 인력·과제)
  io/              # 엑셀 가져오기(excelImport.ts, 양식 정의 importTemplate.json), JSON 백업(backup.ts), 엑셀 시트 구성(excel.ts, 순수 함수), 파일 이름·내려받기
  ui/
    cards/         # 계산기 화면 (카드형, ui-cards 브랜치) + 카드용 순수 함수(model.ts)
    calculator/    # 배정 팝오버 + 화면용 순수 함수(model.ts)
    panels/        # 인력·과제 상세 패널 (오른쪽)
    pages/         # 상세 결과(계상표·히트맵·검증 목록), 추가 과제 여력, 설정
    capacity/      # 추가 과제 여력 화면용 순수 함수(model.ts)
    components/
tests/engine/      # 계산 엔진 테스트
tests/store/       # 스토어 저장·불러오기 (fake-indexeddb)
tests/sample/      # 예시 데이터 의도 확인
tests/io/          # 백업 JSON 파싱, 이전 버전 백업 변환, 엑셀(내려받은 파일을 다시 읽어 엔진 값과 대조)
tests/verification/ # M6 가상컴퍼니 34명 검증 데이터(가상)와 예상값 엑셀 자동 비교 (README.md)
tests/fixtures/    # 이전 버전 백업 파일 backup-v1.json ~ backup-vN.json (버전을 올릴 때 새 파일 추가, 기존 파일 수정 금지)
tests/ui/          # 화면용 순수 함수, 계산기 화면 (jsdom)
```

## 5. 도메인 모델
```ts
type YearMonth = string; // "2027-03"

interface Dataset {
  version: 8;                // 1~7은 불러올 때 자동 변환 (domain/migrate.ts)
  company: CompanySettings;  // 회사 설정 (D35)
  persons: Person[];
  projects: Project[];
  assignments: Assignment[];
  externalParticipations: ExternalParticipation[];
  presets: RulePreset[];
  capacityScenarios?: CapacityScenario[]; // 추가 과제 여력의 가상 과제 (D44). 입력만 저장, 실제 계산·검증에 안 들어감
}

interface Person {
  id: string;
  name: string;
  position: string;          // 직급
  hireDate: string;          // YYYY-MM-DD
  resignDate?: string;       // YYYY-MM-DD. 퇴사월까지 계상
  // 고용 구분(hireType)은 없음 — 재원은 배정마다 (D35)
  hireDateEstimated?: boolean; // 이전 버전 빠른 추가의 입사일 기본값 (직접 입력 전까지 ESTIMATED_INPUT). 새로 만들지 않음 (C12)
  salaryHistory: SalaryRecord[]; // 급여 이력 (적용 시작월별)
  leaves: Leave[];           // 휴직 기간
}

interface SalaryRecord {
  effectiveFrom: YearMonth;  // 이 달부터 다음 이력 전까지 적용
  components: SalaryComponents;
  estimated?: ('insuranceEmployer' | 'severanceReserve')[]; // 자동 추정값 항목 (직접 고치면 빠짐)
}

interface Leave {
  start: YearMonth; end: YearMonth;
  type: '출산전후휴가' | '육아휴직' | '병가' | '기타';
  monthlyPay?: number;       // 출산전후휴가만: 회사 지급 의무 월 금액(정부 지원분 제외). 그 달은 이 금액 × 참여율로 계상 (D36)
}

interface SalaryComponents {
  baseSalary: number;        // 기본급(연)
  allowances: number;        // 수당(연)
  bonus: number;             // 상여(연)
  insuranceEmployer: number; // 4대보험 기관부담분(연) — 직접 입력 또는 요율 자동계산
  severanceReserve: number;  // 퇴직급여충당금(연)
  include: { allowances: boolean; bonus: boolean; insuranceEmployer: boolean; severanceReserve: boolean };
}

interface Project {
  id: string;
  code: string;              // 과제번호 (예: RS-2026-...)
  name: string;
  agency: string;            // 전담기관
  periods: ProjectPeriod[];  // 연차별 기간
  rulePresetId: string;
  projectType: 'rnd' | 'voucher' | 'other';
  countsTowardLimit: boolean; // 3책5공(동시수행·책임자 과제 수) 산입 여부. 기본 true
  laborCostAgreedByYear?: Record<number, { cash?: number; inKind?: number }>; // 연차별 협약 인건비, 재원별(키 = 연차, 둘 다 선택, D46)
  laborCostCapByYear?: Record<number, number>; // 기존 합계(v7 이전 연차별 한도). 현금·현물을 모두 넣으면 비교 안 함
  laborCostReviewYears?: number[]; // 연차를 다시 나눠 기간이 바뀐 연차 중 협약 인건비 확인 전 (D40)
  laborCostCap?: number;     // 과제 전체 기간 협약 인건비(현금 + 현물, 선택)
  cashRatioMin?: number;     // 현금 부담 최소 비율(%, 0~100, 선택)
  announceDate?: string;     // 공고일 YYYY-MM-DD (신규채용 인정 기간 판정)
  newHireFrom?: string;      // 신규채용 인정 시작 (기본: 공고일 6개월 전)
  newHireUntilMode?: 'projectEnd' | 'year1End' | 'custom'; // 인정 끝 (기본 과제 종료일)
  newHireUntil?: string;     // custom일 때
  partialMonth?: 'daily' | 'half' | 'full'; // 월 중 시작·종료 달: 일할 / 반월 / 한 달. 없으면 한 달, 새 과제는 일할 (D37)
  roundingOverride?: { unit: 1 | 1000; position: 'month' | 'row' | 'cell'; mode?: 'floor' | 'round' }; // 금액 반올림. mode 없으면 버림 (D47). 없으면 프리셋 · 셀별, 새 과제는 천 원 · 구간 행별 (D38)
  costMethod?: 'segment' | 'finalRate'; // 계상 표기 방식. 없으면 구간별 분리 (D39)
  finalRateAdjust?: Record<number, { target: number; personId: string }>; // 최종 참여율 끝자리 조정(키 = 연차)
  businessName?: string;     // 사업명 (별지 제3호서식, D41)
  stages?: { name: string; fromYear: number; toYear: number }[]; // 단계(연차 범위, 겹침 금지). 없으면 단계 없는 과제
  agreements?: AgreementSnapshot[]; // 협약 기준 스냅샷(마지막 = 기준). 저장 시점의 연차 × 재원 금액과 구간 행(성명·직급·연봉·기간·참여율·금액)을 고정
}

interface CompanySettings { size: 'sme' | 'midsize' | 'large'; specialistRegistered: boolean; name?: string /* 회사명, D41 */; }

interface ProjectPeriod { year: number; start: YearMonth; end: YearMonth; } // start·end는 YYYY-MM 또는 YYYY-MM-DD (D37)

interface Assignment {
  id: string;
  personId: string;
  projectId: string;
  role: 'PI' | 'member';     // 연구책임자 / 참여연구원
  start: YearMonth;          // YYYY-MM 또는 YYYY-MM-DD (D37)
  end: YearMonth;
  rate: number;              // 참여율 (0~100, 소수 둘째 자리까지)
  fundSource: 'inKind' | 'cashNewHire' | 'cashSpecialist' | 'cashMinistry'; // 재원 (필수). 현금 3가지 = 현금 (제65조④)
}

// 다른 기관 과제 참여. 금액 계산 없음, 참여율·과제 수 검증에만 사용
interface ExternalParticipation {
  id: string;
  personId: string;
  title: string;
  organization: string;
  role: 'PI' | 'member';
  start: YearMonth;
  end: YearMonth;
  rate: number;
}
```
- 이전 형식(version 1)의 `salaryByYear`는 불러올 때 `effectiveFrom = 'YYYY-01'` 이력으로 변환한다. IndexedDB 데이터는 변환 후 자동저장이 켜져 있으면 새 형식으로 다시 저장한다.
- version 2의 프리셋에 `salaryStaleMonths`가 없으면 기본 프리셋 값(12)으로 채워 version 3으로 변환한다.
- version 3의 프리셋에 `insuranceEmployerRate`가 없으면 기본 프리셋 값(0.105)으로 채워 version 4로 변환한다.
- version 4 → 5 (D35): 사람별 고용 구분을 배정 재원으로 옮긴다. 미지정: 기존 → 현물, 신규 → 현금-신규채용. 현물 지정 → 현물. 현금 지정: 신규 → 현금-신규채용, 기존 → 현금-중앙행정기관 인정 + 변환 안내 '재원 확인 필요'. 회사 설정 기본값(중소기업, 전문연구사업자 신고 안 함).
- version 5 → 6 (D41): 선택 항목(사업명·단계·협약 기준·회사명) 추가만이라 버전 번호만 올린다. 이전 앱이 새 백업의 협약 기준을 조용히 버리지 않고 '지원하지 않는 버전'으로 거절하게 하려는 것.
- version 6 → 7 (D44): 선택 항목(추가 과제 여력의 가상 과제 `capacityScenarios`) 추가만이라 버전 번호만 올린다. 이유는 5 → 6과 같음.
- version 7 → 8 (D40·D46): 선택 항목(재원별 협약 인건비 `laborCostAgreedByYear`, 확인 필요 연차 `laborCostReviewYears`) 추가만이라 버전 번호만 올린다. 기존 연차 기간과 한도 값은 바꾸지 않는다(한도는 합계로만 유지).
- 재원 제안(`engine/suggest.ts`, 제안만): 중소·중견 + 입사일이 신규채용 인정 기간 안 → 현금-신규채용(근거 표시). 대기업·공고일 미입력 → 현물. 전문연구사업자는 신고했을 때만 선택 가능.
- 빠른 추가 추정값(`engine/estimate.ts`, 원 미만 절사):
  - 4대보험 기관부담분 = (기본급 + 수당 + 상여) × `rules.insuranceEmployerRate`
  - 퇴직급여충당금 = (기본급 + 수당 + 상여) ÷ 12
  - 추정 항목이 남아 있는 이력은 기본급·수당·상여가 바뀌면 다시 추정한다. 추정 항목을 직접 고치거나 '확인'을 누르면 추정 표시가 빠진다.

## 6. 계산 규칙 (engine/cost.ts, aggregate.ts, report.ts)
- 연간 총액 = 기본급 + (포함 체크된 항목들의 합)
- 월 기준단가 = 연간 총액 ÷ 12. 각 월에는 **그 월 이전(같은 달 포함)에 시작된 가장 최근 급여 이력**을 적용한다 (연중 인상 시 인상월부터 전환). 다음 이력이 없으면 마지막 이력이 계속 적용된다.
- 월 계상액 = 월 기준단가 × 참여율/100 × 그 달 계상 비율 (D37)
  - 계상 비율: 과제의 `partialMonth` — 일할(일수 ÷ 그 달 일수) / 반월(계상 시작일 1~15일이고 종료일 16일~말일이면 1, 아니면 0.5) / 한 달(1). 그 달의 계상 일 = 배정 ∩ 과제 연차 기간, 일할·반월이면 입사·퇴사일로도 좁힘. 월만 쓴 기간은 1일~말일이라 어느 방식이든 1.
- 계산은 **월 단위**로 수행한 뒤 집계한다.
- **반올림 위치** (D38): 기본은 '과제 × 인원 × 연차 × 재원' 셀 단위로 월 계상액을 합산한 뒤, 과제 프리셋의 `rules.rounding`(예: 천 원 미만 절사)을 셀마다 1회만 적용한다. 과제의 `roundingOverride`가 있으면 그 단위로 절사하되 위치가 구간 행별(배정 × 연차 × 같은 급여 구간마다, 셀 = 행의 합)이나 월별(월마다, 셀 = 월의 합)일 수 있다.
  - 최종 참여율 방식(D39): 셀마다 반영 연봉(Σ 연간 금액 × 그 달 비율 ÷ 12) × 최종 참여율(Σ 참여율 × 비율 ÷ Σ 비율, 프리셋 `finalRateRounding`, 임시 기본 소수 둘째 자리 반올림)을 1회 절사. 끝자리 조정 인원은 연차 합계가 목표 이하 최대가 되게 역산. 월 100%·과제 수 점검은 구간별 실제 참여율.
  - 그보다 위의 모든 합계(인원 합계, 연차 합계, 과제 합계, 현금+현물 합계)는 반올림된 셀 금액의 **단순 합**. 상위 합계에서 다시 반올림하지 않는다.
  - 항상 성립해야 하는 식: '합계 = 현금 + 현물', '과제 합계 = 인원별 금액의 합 = 연차별 금액의 합' (무작위 데이터 테스트로 확인).
- 셀 안의 월 계상액은 반올림 전 정확값(1/(120000 × 377580)원 단위 정수, bigint. 377580 = 28·29·30·31의 최소공배수)으로 합산한다. 원 미만 누적 오차 없음, 원으로 바꿀 때만 Number.
- 참여율은 소수 둘째 자리까지 받아 basis point(1% = 100bp) 정수로 변환해 계산·비교한다.
- **계상 제외 달**: 다음 달은 금액에 넣지 않고 검증 오류로 보고한다.
  - 과제 기간 밖, 입사월 이전, 퇴사월 다음 달 이후, 휴직 기간(출산전후휴가는 월 지급액이 없을 때만), 적용할 급여 없음(첫 급여 이력 시작월 이전)
- 퇴사월·휴직은 월 단위로 처리한다 (퇴사월은 계상, 휴직 기간에 걸친 달은 전부 제외).
- 출산전후휴가 달은 계상한다: 급여 이력 대신 휴가의 `monthlyPay` × 참여율. 육아휴직은 제외하고 간접비 안내만, 병가·기타는 제외 + 사내 규정 확인 (D36).
- 참여율 0% 배정의 계상액은 0원.
- 외부 참여 과제는 금액을 계산하지 않는다.
- **미완성 상태**: 검증 결과에 error가 1건이라도 있으면 보고서(`computeReport`)에 `isComplete: false`와 `errorCount`를 함께 반환한다. UI는 이 상태의 금액을 확정값처럼 보이게 하지 않는다. warning·info는 `isComplete`에 영향 없음 (`warningCount`, `infoCount`는 각각 별도 집계).
- 부분월(월 중 시작·종료·입사·퇴사)은 과제별 `partialMonth`로 처리한다(D37, 위 계상 비율). 값이 없는 이전 과제는 한 달.
- 설계 판단의 근거는 `docs/decisions.md` 참고.

## 7. 검증 규칙 (engine/validate.ts)
결과는 `{ level: 'error' | 'warning' | 'info', code, message, personId?, projectId?, assignmentId?, externalId?, month?, monthEnd?, salaryFrom?, projectYear? }[]` 로 반환.
| code | 내용 | 기본 수준 |
|---|---|---|
| RATE_OVER | 한 사람의 같은 달 참여율 합계(금액 기준: Σ 참여율 × 그 달 비율, D37) > `rules.maxTotalRate` (외부 과제·3책5공 미산입 과제·0% 포함) | error |
| RATE_OVERLAP_DAY | 금액 기준은 통과했지만 같은 날 걸친 참여율 합 > `rules.maxTotalRate` (일 단위 배정이 있을 때만) | warning |
| CONCURRENT_OVER | 같은 달 동시수행 과제 수 > `rules.maxConcurrentProjects` (외부 과제 포함, 미산입 과제·0% 제외) | warning |
| PI_OVER | 같은 달 책임자 과제 수 > `rules.maxPIProjects` (외부 과제 포함, 미산입 과제·0% 제외) | warning |
| OUT_OF_PERIOD | 배정 기간이 과제 기간을 벗어남 (해당 달은 계상 제외) | error |
| BEFORE_HIRE | 배정 시작월이 입사월보다 앞섬 (해당 달은 계상 제외) | error |
| AFTER_RESIGN | 퇴사월 다음 달 이후 배정 (배정당 1건, 해당 달은 계상 제외) | error |
| ON_LEAVE | 휴직(육아휴직·병가·기타) 기간 중 배정 (배정·휴직당 1건, 해당 달은 계상 제외) | error |
| LEAVE_PAY_MISSING | 출산전후휴가 기간 중 배정인데 월 지급액 없음 (배정·휴가당 1건, 해당 달은 계상 제외) | error |
| PARENTAL_LEAVE_INDIRECT | 육아휴직과 겹치는 배정이 있음: 4대보험 기관부담금·퇴직급여충당금은 간접비로 계상 가능(제69조⑤) (사람 × 육아휴직 1건, `month`~`monthEnd`) | info |
| NO_SALARY | 그 달에 적용할 급여 이력 없음 (배정당 1건, 계상 대상 달만 판정, 해당 달은 계상 제외) | error |
| CAP_OVER | 연차 × 재원별 계상액 > 협약 인건비 `laborCostAgreedByYear[연차]`(넣은 재원만, `projectYear` 포함) / 재원별 값이 모두 있지 않으면 연차 합계 > 기존 합계 `laborCostCapByYear[연차]` / 전체 기간 합계 > `laborCostCap` (선택). 비교는 `engine/laborCost.ts` (D46) | warning |
| CASH_RATIO | 과제 현금 비율(%) < `cashRatioMin` | warning |
| FINAL_RATE_MISMATCH | 최종 참여율 방식에서 끝자리 조정한 최종 참여율 ≠ 구간 가중 평균 | warning |
| FINAL_RATE_ADJUST_FAILED | 끝자리 조정 불가(조정 인원 계상액 없음·재원 둘 이상·목표 < 다른 인원 합계) | warning |
| AGREEMENT_CASH_CHANGED | 최신 협약 기준 대비 그 연차 현금(3종 합) 계상 인건비가 바뀜 — 사전 승인 필요(제73조①제4호) (D41) | warning |
| AGREEMENT_NEW_HIRE_DECREASED | 최신 협약 기준 대비 그 연차 현금-신규채용 인건비가 줄어듦 — 사전 승인 필요(제73조①제4호) | warning |
| CAP_NOT_SET | 협약 인건비가 비어 있는 연차, 또는 한쪽 재원만 넣었는데 빈 재원에 계상액이 있는 연차 (`projectYear` 포함) | info |
| LABOR_COST_REVIEW | 연차를 다시 나눠 기간이 바뀐 연차에 협약 인건비 값이 남아 있음(`laborCostReviewYears`). 값을 고치거나 '확인'을 누르면 사라짐 (과제 × 연차 1건, D40) | info |
| ZERO_RATE | 참여율 0% 배정·외부 과제 (과제 수 산정 제외 안내) | info |
| ESTIMATED_INPUT | 입사일 기본값(`hireDateEstimated`) 또는 급여 이력의 추정 항목(`estimated`)이 남아 있음 (사람별 1건) | info |
| ANNOUNCE_DATE_MISSING | 배정이 있는 과제에 공고일·신규채용 인정 시작이 없음 (대기업 제외) | info |
| NEW_HIRE_OUT_OF_WINDOW | 현금-신규채용 배정인데 입사일이 인정 기간 밖이거나 대기업 (공고일 없으면 판정 안 함) | warning |
| SPECIALIST_NOT_REGISTERED | 현금-전문연구사업자 배정인데 회사 설정에서 신고 안 함 | warning |
| UNASSIGNED_RECENT_HIRE | 기준일(`asOf`, 화면은 오늘) 3개월 이내 입사, 재직 중, 배정 0건 | info |
| SALARY_STALE | 계상된 달에 적용된 적용 시작월이 그 달보다 `rules.salaryStaleMonths`개월 이상 앞섬 (사람별·급여 이력별 1건, `month`~`monthEnd` 기간, `salaryFrom` 포함) | info |
- **건수 단위** (오류·경고·참고 N은 아래 단위로 센 건수. 연속된 달을 묶지 않는 코드와 묶는 코드가 섞여 있음):
  | 코드 | 1건의 단위 |
  |---|---|
  | RATE_OVER · RATE_OVERLAP_DAY · CONCURRENT_OVER · PI_OVER | 사람 × **월** (연속된 달도 달마다 1건. 예: 3개월 초과 = 3건) |
  | OUT_OF_PERIOD · AFTER_RESIGN · NO_SALARY | **배정** 1건 (해당 달이 떨어져 있어도 묶어 1건, 메시지에 개월 수·첫 달) |
  | BEFORE_HIRE | 배정 1건 (배정 시작월 기준) |
  | ON_LEAVE · LEAVE_PAY_MISSING | 배정 × 휴직 기간 1건 |
  | PARENTAL_LEAVE_INDIRECT | 사람 × 육아휴직 1건 |
  | CAP_OVER | 과제 × 연차 × 넘은 재원 1건(기존 합계 초과는 과제 × 연차 1건) + 전체 기간 1건 |
  | CASH_RATIO | 과제 1건 |
  | FINAL_RATE_MISMATCH | 셀(사람 × 과제 × 연차 × 재원) 1건 |
  | FINAL_RATE_ADJUST_FAILED | 과제 × 연차 1건 |
  | AGREEMENT_CASH_CHANGED · AGREEMENT_NEW_HIRE_DECREASED | 과제 × 연차 1건 (기준·지금 중 한쪽에만 있는 연차는 0원과 비교) |
  | CAP_NOT_SET · LABOR_COST_REVIEW | 과제 × 연차 1건 |
  | ZERO_RATE | 0% 배정 1건 · 0% 외부 과제 1건 |
  | SALARY_STALE | 사람 × 급여 이력 1건 (`month`~`monthEnd`) |
  | ESTIMATED_INPUT | 사람 1건 |
  | ANNOUNCE_DATE_MISSING | 과제 1건 |
  | NEW_HIRE_OUT_OF_WINDOW · SPECIALIST_NOT_REGISTERED | 배정 1건 |
  | UNASSIGNED_RECENT_HIRE | 사람 1건 |
  - 계상 제외 달(`excluded`)은 이와 별도로 **배정 × 월** 단위이고, 한 달에 사유는 1개(우선순위 6번)다. 그래서 오류 건수와 제외 개월 수는 다르다 (예: 배정 1건이 퇴사 후 6개월 → AFTER_RESIGN 1건, 제외 6개월).
  - 과제 수(CONCURRENT_OVER·PI_OVER)는 그 달에 배정이 있으면 퇴사 후·휴직 달도 센다(계상 제외와 별개).
- RATE_OVER·CONCURRENT_OVER·PI_OVER: 그 달에 참여한 내부 과제들의 프리셋 중 **가장 엄격한 값**(최솟값)을 적용한다. 외부 과제만 있는 달은 기본 프리셋.
- NO_SALARY는 계상 대상이 될 달(과제 기간 안, 재직, 휴직 아님)만 본다. 다른 오류와 중복 보고하지 않기 위함.
- CAP_OVER·CASH_RATIO: 계상표와 같은 금액(반올림된 셀의 합)으로 판정한다.
- error가 1건이라도 있으면 집계 결과는 미완성(`isComplete: false`)이다 (6번 참고).
- info는 위반이 아닌 입력 누락 안내. `isComplete`와 경고 수에 영향을 주지 않는다.
- SALARY_STALE: 계상된 달만 판정. 기준 개월 수는 그 달 계상된 과제들의 프리셋 중 가장 엄격한 값(최솟값). 금액에는 영향 없음.
- 보고서(`computeReport`)는 화면용으로 다음도 함께 반환한다 (엔진이 계산, 화면은 다시 계산하지 않음).
  - `excluded`: 계상에서 빠진 배정 월과 사유(입사 전 > 퇴사 후 > 휴직(출산휴가 지급액 없음 포함) > 과제 기간 밖 > 급여 없음 순으로 1개). 계상 월 + 제외 월 = 배정 전체 월.
  - `personMonths`: 인력·월별 참여율 합계와 항목(내부·외부 과제, 과제 수 산입 여부). RATE_OVER 판정과 같은 값.

## 8. 규정 프리셋 (rules/presets/default.json)
```json
{
  "id": "default",
  "label": "기본 (사용 전 최신 지침으로 확인)",
  "maxTotalRate": 100,
  "maxConcurrentProjects": 5,
  "maxPIProjects": 3,
  "rounding": { "unit": 1000, "mode": "floor" },
  "salaryStaleMonths": 12,
  "insuranceEmployerRate": 0.105,
  "finalRateRounding": { "decimals": 2, "mode": "round" },
  "researchAllowanceRate": 0.2
}
```
- 프리셋은 **기본 프리셋 1개**만 제공한다. 수치 변경은 `rules/presets/default.json`을 직접 수정한다 (프리셋 관리·복제 화면 없음).
- 설정 화면에 현재 프리셋 수치를 읽기 전용으로 표시하고, 그 상단에 "수치는 해당 연도 연구개발비 사용 기준·전담기관 지침으로 확인 필요" 문구를 고정 표시한다. `insuranceEmployerRate`(추정 요율)도 이 확인 대상에 포함.

## 9. 화면 (탭 4개: 계산기 · 상세 결과 · 추가 과제 여력 · 설정)
- 공통 상단: 로고·제목, 탭, 작은 글씨 "데이터는 이 브라우저에만 저장됩니다" + 자동저장 상태(마우스를 올리면 "입력한 데이터는 이 브라우저에만 저장되며 서버로 전송되지 않습니다"), 오른쪽 '+ 과제'(테두리 버튼) · '+ 연구원'(채운 버튼, 이름·직급·기본급(연)·입사일(필수)·퇴사일(선택), 4대보험·퇴직급여충당금은 추정값, C12).
- 재직·참여 상태(이번 달 기준, 겹치지 않음): 퇴사 > 휴직 > 참여 중 > 대기(배정은 있으나 이번 달 아님) > 미배정(재직 중, 배정 0건). 목록 이름 옆에 '참여 중'이 아닐 때만 표시 (D35).
- 화면 밀도: 기본 글자 14px, 상태 문구·표 머리글·보조 문구는 최소 13px. 금액 오른쪽 정렬·천 단위 쉼표, 숫자는 Pretendard + tabular-nums(고정폭 코딩 글꼴 쓰지 않음).
- 날짜는 브라우저 달력 대신 텍스트 입력: 연월은 `YYYY-MM`, 입사·퇴사일은 `YYYY-MM` 또는 `YYYY-MM-DD` (월만 넣으면 입사 1일·퇴사 말일).
  - `YYYYMMDD`·`YYYYMM`·점·빗금 구분도 받아 칸을 벗어나거나 Enter를 누르면 위 형식으로 바꿈(`domain/dateInput.ts`, 엑셀 불러오기와 같은 규칙, D45). 읽을 수 없거나 없는 날짜면 칸 아래에 '날짜 형식을 확인하세요(예: 2025-04-01)', 저장 막음.
- 색: 진녹색 강조·회녹색 배경 + 빨강(오류·상한 초과)·주황(경고)만.
1. **계산기** (메인, 최대 폭 1200px): 두 질문에만 답한다 — 전체 기간 총 인건비 / 확인이 필요한 사람 (D27). 금액은 모두 전체 기간 엔진 값(`computeReport`).
   - 요약 (C10, `ui/cards/projectTable.ts`)
     - 과제별 표: 과제(이름표), 현재 연차(기간, 오늘 기준. 시작 전이면 1차년도·종료면 마지막 연차를 '시작 전'·'종료'로), 계상액, 협약 인건비(합계, 마우스를 올리면 재원별), 협약 대비 %(넘으면 빨강, 합계 안이어도 한 재원이 넘으면 '현금 초과'), 연구수당 한도(= 연차 인건비(현금+현물) × `rules.researchAllowanceRate`, 고시 제26조① 안내). 과제명 → 과제 패널, 행 → 목록을 그 과제로 거름(다시 누르면 해제), '계상표 ›' → 상세 결과.
       - 표 아래 작은 한 줄: '등록 과제 전체 기간 합계 N원 · 현금 · 현물 · 미완성 · 오류 N명'(오류가 있을 때) / '확정' / '입력 전'.
     - 확인 필요 N명: 오류·경고가 있는 사람 수, '오류 N명 · 경고 N명 · 과제 경고 N건'(과제 경고 = 협약 인건비 초과·현금 비율, 누르면 상세 결과 › 검증 목록). 칸을 누르면 목록이 '확인 필요'로 걸러짐.
     - 과제 패널에는 모든 연차의 계상액·협약 인건비·연구수당 한도.
   - 과제 패널 (C11): 필수 항목만 먼저 — 과제명, 과제번호, 협약 기간(빈칸으로 시작, 넣으면 항상 1월~12월 단위로 연차 자동 분할, `engine/periods.ts`, D40. 저장된 연차는 자동으로 다시 나누지 않음. 다시 나눌 때는 차수별 '전 → 후' 확인창, 기간이 바뀐 연차의 값은 두고 '확인 필요'), 연차별 협약 인건비(현금·현물 입력, 합계는 표시만, 기존 합계는 보여 주고 지우기만, D46). 그 밖(전담기관·유형·프리셋·3책5공·현금 최소 비율·전체 기간 협약 인건비·신규채용 인정 기간·월 중 계산·표기 방식·반올림)은 '추가 설정'에 접고, 제목 옆에 기본값과 다른 항목을 이름표로 표시.
   - 과제 패널 › 협약 기준 (B1, D41): [협약 기준으로 저장](이름 기본 '최초 협약' → 'N차 변경 승인', 과제에 오류가 있으면 확인창), 목록(최신 = '기준', 삭제는 확인창), 기준 대비 연차별 현금·신규채용 현금·합계(바뀐 연차에 '사전 승인 필요(제73조①제4호)'). 저장소의 값으로 계산(패널에서 고치고 저장 안 한 값은 제외). 엑셀 불러오기는 협약 기준을 지우므로 확인창에 건수 안내, JSON 백업 안내에 '협약 기준 시점의 연봉도 포함됩니다. 공유하지 마세요'.
   - 목표 금액 역산 도우미 (B2, D42, `ui/panels/GoalSeekDialog.tsx`): 과제 패널 연차 행 [목표 금액 맞추기] 또는 끝자리 조정 안내의 [도우미 열기]. 입력: 재원(현금/현물)·적용 시작일·목표 금액(연차 전체, 지난 구간 포함). 사람별 지금 참여율·참여율 여유·최대 참여율(입력)·제안·금액. 방식: 지정한 사람에게 배분('지정 인원의 참여율을 같은 폭(%p)으로 올립니다', 조정 인원 선택 · 기본값 표시) / 기존 비율대로 / 사람별 직접 지정. 입력을 바꾸면 바로 다시 계산, [적용] + 확인창 후 반영. '참여율은 실제 업무 비중으로 정하세요(고시 제65조②…)'.
   - 인력 상세 급여: '상여' 칸에 "연구수당·연구개발능률성과급은 넣지 마세요 (고시 제65조③)" (C13).
   - 도구 줄 (C6~C9, `ui/cards/listTools.ts`): 검색 '이름·직급·과제로 찾기'(이름·직급·과제명·과제번호·역할·재원·상태, 띄어 쓴 낱말은 모두 맞아야 함), [확인 필요 N | 전체 N], '과제: 전체 ▾', '정렬: 문제 우선 ▾'(이름순·인건비순·참여율순), 오른쪽 '배정 없음 N명은 숨김 · 문제가 있는 사람이 맨 위'(누르면 배정 없는 인원을 맨 아래에 표시).
     - 그 아래 '전체 N명 · 참여 중 N · 대기 N · 미배정 N · 휴직 N · 퇴사 N'(이번 달 기준). 숫자를 누르면 그 상태만.
   - 목록: 이름(직급) | 월 최대 참여율 막대 | % | 인건비 | 상태.
     - 정렬: 오류 → 경고 → 정상, 같은 수준은 가장 심각한 사유 순(참여율 초과 → 퇴사 후 → 휴직 → 입사 전 → 과제 기간 밖 → 급여 없음 → 책임자 → 동시수행) → 등록 순. 정상은 처음 1명만, '정상 N명 더 보기'. 배정 없음(내부 배정·외부 과제 모두 없음)은 기본 숨김, 어느 정렬이든 맨 아래. 검색·상태·과제로 거르는 중에는 모두 표시. '정상 N명 더 보기' 접기는 '문제 우선'이고 거르지 않을 때만. 방금 추가했거나 이동해 온 인원은 계속 표시.
     - 막대: 폭 기준 = 상한의 120%, 상한 위치에 세로선(빨간 막대 위에서는 흰색 2px). 상한을 넘을 때만 빨강, 그 외 녹색 한 가지. 값은 `personMonths`의 최댓값(외부 포함).
     - 상태: 점 + 한 문장, 사유가 여러 개면 가장 심각한 것 + '외 N건'(마우스를 올리면 전체). 오류 빨강·경고 주황·정상 회색. 예: '참여율 초과 · 2027-01~2027-06', '참여율 초과(외부 과제 포함) · 2027-07~2027-09', '퇴사 후 배정 6개월 (계상 제외)', '책임자 과제 4개 (상한 3개) · 2027-03~2027-11'. 계상 제외 개월 수는 사람 기준(배정이 여러 건이어도 같은 달은 1개월).
     - 행 전체를 누르면 펼침. 오류·경고가 있는 첫 번째 사람은 처음부터 펼침.
   - 펼친 행: 고칠 방법 한 문장(참여율 초과 = 기간 + 합계 + 넘은 %p, 계상 제외 = 어느 달이 왜 빠졌는지 + 고칠 값), 사유가 더 있으면 아래에 나열. '+ 과제 배정', '인력 상세 ›'(급여는 여기서). 과제 행: 과제명, 기본값과 다른 항목만 이름표('기간: 2027-01~2027-06' '역할: 연구책임자' '재원: 현금-신규채용', 누르면 배정 팝오버) + '설정' 버튼, [− 숫자 +](1% 단위, 소수 둘째 자리 직접 입력), 금액. 외부 참여 과제는 금액 없이 한 줄.
   - '+ 과제 배정' → '배정할 과제 선택' 창(과제명 · 과제 기간) → 고르면 배정 팝오버가 열린다 (C3). 팝오버의 '기간 나누기'는 나눌 날(YYYY-MM 또는 YYYY-MM-DD)에서 배정을 두 줄로 나누고 참여율·역할·재원을 복사 (C4). 참여율 초과인 사람은 펼친 행에 [초과 기간만 나누기]: 초과 구간 앞뒤로 나눈 팝오버를 열고 참여율은 사용자가 정함, 적용 전에는 저장 안 함 (C5, `ui/calculator/split.ts`).
   - 배정 팝오버: 참여 기간([과제 시작부터] [입사월부터] [이번 달부터] / [과제 종료까지] [퇴사월까지] 또는 직접 입력)과 재원(제안값 + 근거, '공고문의 신규채용 기준을 확인하세요')을 정해야 저장. 기간을 짐작해 넣지 않는다 (D35, D27 변경). 비우면 삭제(과제 전체 기간 · 참여 · 현물이 아니면 확인창).
   - 예시 데이터를 보는 중(모든 id가 예시의 것, `ui/sampleState.ts`)이면 맨 위에 'ⓘ 예시 데이터를 보고 있습니다 [예시 지우고 시작하기]'. 고친 것이 없으면 바로, 있으면 확인창 후 빈 데이터로. 직접 과제·연구원을 추가하면 안내가 사라짐 (C1).
   - 빈 화면: 과제 0개 → '먼저 과제를 추가하세요' + [+ 과제] + '예시 데이터로 둘러보기'. 과제는 있고 연구원 0명 → '연구원을 추가하고 과제별 참여율을 입력하세요' + [+ 연구원]. 요약은 0원·0명·'과제 없음'.
   - 펼친 행의 고칠 방법 문장만 '…예요. …하세요.' 말투(사용자 디자인). 그 밖의 문구는 개조식.
2. **상세 결과**: 계상표 · 참여율 현황 · 검증 목록 · 협약 비교 전환.
   - 협약 비교 (B4, D43, `ui/pages/AgreementPage.tsx`, 값은 `io/agreementForms.ts`): 과제 선택 → 'A4 인쇄용 보기 · 별지 제3호서식'(테두리, [인쇄 · PDF 저장] = 브라우저 인쇄, 원래계획 = 최신 협약 기준 · 없으면 빈칸 + '협약 기준 미저장') + 당초·변경 비교표(협약 기준이 있을 때).
   - 계상표: 최대 폭 1200px, 열 머리글(현금·현물·합계 등)은 스크롤해도 고정. 위에 '엑셀 내려받기'(과제 필터와 관계없이 항상 전체 과제, 옆에 안내). 과제 필터(계산기에서 옮김), 과제명을 누르면 과제 패널. 과제 → 연차 → 인원 순. 현금·현물·합계 열, 연차 소계·과제 합계·전체 합계. 금액 마스킹 없이 "결과 화면에는 개인별 인건비가 그대로 표시됩니다" 한 줄 안내. 미완성이면 '미완성 · 오류 N건' 글자. 계상 제외 달이 있는 인원은 행에 사유·개월 수 표시.
   - 참여율 현황: 행=인력, 열=월 히트맵(데이터의 첫 달~마지막 달). 칸 = 그 달 참여율 합계(외부 포함). 상한 초과 빨강, 정확히 100% 진한 남색, 퇴사 후·휴직 달 회색 빗금, 과제 수 경고 주황 테두리, 계상 제외 달 빨간 테두리. 마우스를 올리면 과제별 참여율과 사유.
   - 검증 목록: 수준·코드·인력·과제로 거르기. 항목을 누르면 계산기의 해당 칸·행으로 이동해 강조, 인력·과제 정보가 원인이면 패널도 엶.
3. **추가 과제 여력** (fix-batch-2, D44, `ui/pages/CapacityPage.tsx`, 계산 `engine/capacity.ts`·`capacityOptions.ts`): 신규 과제 수주 검토용 시뮬레이션. 실제 데이터는 바꾸지 않는다.
   - 왼쪽 입력: 저장한 가상 과제 목록(열기·삭제), 가상 과제명 · 과제 기간(연차 자동 분할) · 3책5공 산입 · 목표(현금·현물). '추가 설정'(기본값과 다른 항목은 이름표): 공고일, 월 중 계산(기본 일할), 반올림(기본 천 원 · 구간 행별), 대상 인력(직급으로 고르기)·사람별 최대 참여율, 연구책임자, 최소 참여율, 가정(신규 채용: 월급여·입사일·인원 / 연봉 인상: 인상률·대상).
   - 오른쪽 결과: 고정 안내(이론상 상한, 제65조②·④), 최대 편성 가능액(전체·현금 가능·현물, 연차별, 목표 / 가능 / 부족·남음), '가정 반영' 줄(본 결과와 따로), 사람별 월별 사용 가능 참여율(제외 달은 [입사 전] [퇴사 후] [휴직] [3책5공] [여유 0%] [여유 부족] [급여 없음]) + 월별 여력 줄, 제외 인원 목록, 부족할 때 선택지(현금: 신규 채용 필요 인원 / 현물: 연봉 인상·시작 시기 1·3·6개월 / 참여율 재조정 안내 / 전문연구사업자 신고).
   - 가상 과제는 `capacityScenarios`에 입력만 저장, 계산기·검증·과제별 표·3책5공 개수에 안 들어감.
   - [이 결과로 과제 만들기]: 미리보기(배정할 사람 고르기: 처음에는 선택 안 함 · [여유 있는 사람 모두 선택] · 선택 인원 수, 기본 참여율 0%, [사용 가능 참여율로 채우기]는 눌렀을 때만) → 확인창 → 실제 과제·배정 반영 → 과제 패널.
4. **설정**: 회사(기업 유형, 전문연구사업자 신고), 자동저장 on/off(끌 때 확인창: 취소 · 끄기 · 'JSON 백업 후 끄기'), 급여 표시(인력 상세 급여를 처음부터 표시, 저장하지 않음), 예시 데이터 불러오기, 모든 데이터 삭제, 기본 프리셋 수치(읽기 전용, 확인 필요 문구), 백업·엑셀.
   - 프리셋 수치마다 근거 조항(월 참여율 상한: 제65조⑦ / 동시수행·책임자 과제 수: 3책5공 · 국가연구개발혁신법 시행령 / 연구수당: 제26조①), 아래에 과제마다 정하는 값의 근거(현금 최소 비율·신규채용 인정 끝: 사업별 공고, 현금 재원: 제65조④, 반월: 기관 관행). '모든 데이터 삭제' 설명에 '처음 화면으로 돌아갑니다' (C14). 기관 유형별 상한 프리셋은 보류.
   - 'JSON 백업 내려받기': `rnd-cost-backup-YYYYMMDD-HHmm.json` (현재 데이터 그대로, 최신 버전).
   - '양식 내려받기'(`public/templates/import-template.xlsx`, `node scripts/make-import-template.mjs`로 생성) · '엑셀 불러오기': 시트 회사(선택, 한 행: 회사명·기업 유형·전문연구사업자 신고)·인력·급여·과제(협약 인건비 현금·현물 열, 사업명 열 선택. 이전 양식의 '연차별 한도'는 기존 합계로 계속 읽음)·배정·휴직·외부참여, 이름·과제번호로 연결(같은 이름 둘 이상이면 오류). 실패 시 기존 데이터 유지 + 시트·행·열·사유 표, 성공 시 미리보기(인력·과제·배정·급여 미입력 수) → 덮어쓰기 확인. 옆에 '파일은 이 브라우저 안에서만 읽히며 서버로 전송되지 않습니다. 사용 후 모든 데이터 삭제를 권장합니다' (D32).
   - 급여 미입력(급여 이력 없음) 인원: 계산기에서 '급여 미입력: 참여율 점검 전용' 안내, 인건비 0원, 그 인원의 NO_SALARY는 상태·확인 필요에서 제외. 엔진 결과·상세 결과·엑셀은 그대로 오류 (D33).
   - 'JSON 불러오기': Zod 검증 + 참조 검사. 실패하면 기존 데이터는 그대로 두고 한국어 오류 목록 표시. 성공하면 '현재 데이터를 덮어씁니다' 확인창(현재·불러올 건수) 후 반영. 이전 버전은 자동 변환하고 안내.
- **엑셀 파일** (`rnd-cost-YYYYMMDD-HHmm.xlsx`, 미완성이면 `…_미완성.xlsx`): 기본 시트 4개 + 협약 양식 시트, 금액은 숫자(`#,##0`), 모두 엔진 값 그대로(다시 계산하지 않음).
  - 계상표: 과제 → 연차 → 인원 행, 연차 소계·과제 합계·전체 합계. '구분' 열로 행 종류 구분, 비고에 계상 제외 개월 수.
  - 인원별: 인원 → 과제 → 연차로 같은 금액을 다시 묶음(과제 소계·인원 합계·전체 합계).
  - 검증결과: 오류 → 경고 → 참고 전체 목록(수준·코드·항목·내용·인력·과제·연차·기간).
  - 정보: 생성 일시, 데이터 버전, 완성 여부, 건수, 적용 프리셋 수치(확인 필요 문구 포함).
  - 당초·변경 비교(협약 기준이 있는 과제), 별지3_과제번호(현금이 있는 과제마다, 별지 제3호서식, 천 원 미만 절사 후 다시 합, 칸 병합): 검증결과와 정보 사이 (D43).
  - 추가 과제 여력_가상 과제명(저장한 가상 과제마다, 시뮬레이션): 서식 시트 뒤, 정보 앞 (D44).
  - 미완성이면 모든 시트 맨 위에 '오류 N건이 있어 확정값이 아닙니다' + 빈 줄.

## 10. 개발 단계
- **M1 계산 엔진 (완료)**: 타입·Zod 스키마, cost/validate/aggregate/report, Vitest 테스트(경계 케이스 포함). UI 없음.
- **M2 입력 화면 (완료)**: 인력·과제·참여배정 입력 + IndexedDB 자동저장 + '예시 데이터 불러오기' 버튼 (가상 인력 5명, 과제 3개).
- **M2.5 도메인 확장 (완료)**: 퇴사, 급여 이력, 휴직, 외부 참여 과제, 과제 유형·3책5공 산입, 참여율 0% 처리. 예시 데이터 7명(퇴사자·4월 연봉 인상자 추가).
- **M3 결과·검증 화면 (완료)**: 결과 계상표, 참여율 히트맵, 검증 목록(필터·입력 화면 이동), 미완성 상태 표시, 급여 갱신 누락 알림(SALARY_STALE).
- **UI 단순화 (ui-simplify 브랜치)**: 탭 3개(계산기·상세 결과·설정), 단일 표 계산기, 인력·과제 패널, 빠른 추가 추정값(ESTIMATED_INPUT).
- **카드형 디자인 (완료, master 병합)**: 34명 데이터로 표 화면(ui-simplify, 보관)과 비교해 카드 화면 선택(D25). 화면 캡처 `node scripts/capture.mjs`, 검증 데이터 변환 `node scripts/convert-verification.mjs`.
- **M4 입출력 (완료)**: JSON 백업/복원(Zod 검증, 이전 버전 자동 변환), 엑셀 내보내기. company.json 엑셀은 `node scripts/capture.mjs --data data/private/company.json --excel` (preview 서버 필요, `data/private/exports/`에 저장).
- **M5 보류**: 단순화된 계산기에서 즉시 재계산으로 대체 (참여율을 바꾸면 총액·인원별 금액이 바로 바뀜, D30). 프리셋은 기본 프리셋 1개와 JSON 수정만 지원 (관리 화면 없음).
- **M6 최종 검증 (완료)**: 가상컴퍼니 34명(`tests/verification/`)의 예상값 엑셀과 엔진 결과를 자동 비교 — 셀 93개 1원 단위, 과제·연차별 합계와 한도·현금 비율 판정, 검증 결과(코드·대상·월), 계상 제외 달, 앱 엑셀 인원별 합계가 모두 일치 (D31). 통과한 뒤에만 배포 진행.
- **배포**(GitHub 원격 저장소, Pages): M6 통과 후 사용자가 요청할 때만 진행. 그 전에는 원격 저장소를 만들거나 push하지 않는다. 준비(README·LICENSE·Actions·base 경로)는 완료, D34.

## 11. 테스트 필수 케이스
- 연도 경계를 넘는 배정에서 연도별 단가 전환, 연중 급여 변경(예: 4월 인상) 시 변경월부터 단가 전환
- 첫 급여 이력 이전 달은 NO_SALARY, 마지막 이력은 다음 이력 전까지 계속 적용
- 퇴사월까지 계상, 다음 달부터 AFTER_RESIGN·계상 제외
- 월 중 시작·종료(일할·반월·한 달), 부록 예시 1, 금액 기준 참여율과 같은 날 겹침, 월급 5,000만 원 × 일할 조합의 bigint 정확도, 일 단위 입력이 없으면 세 방식 결과가 같은지 (`tests/engine/partialMonth.test.ts`)
- 휴직 기간 배정은 ON_LEAVE·계상 제외. 출산전후휴가는 월 지급액으로 계상, 없으면 LEAVE_PAY_MISSING·계상 제외. 육아휴직은 PARENTAL_LEAVE_INDIRECT(info) (`tests/engine/leave.test.ts`)
- 외부 참여 과제가 참여율 합계·동시수행·책임자 과제 수에 포함되고 금액에는 영향 없음
- 3책5공 미산입 과제와 0% 배정은 과제 수에서 제외되고 참여율 합계에는 포함, 0%는 ZERO_RATE(info)
- 이전 형식(salaryByYear) 백업·IndexedDB 데이터가 자동 변환되는지
- 참여율 합계 정확히 100% (통과) / 101% (오류)
- 과제 기간 밖 배정, 입사 전 배정
- 포함 체크 해제 항목이 단가에서 빠지는지
- 반올림이 '인원 × 연차 × 현금/현물' 셀에서 1회만 적용되는지 (월별 반올림 누적 오차 없음). 과제별 단위 × 위치(월별·구간 행별·셀별), 부록 예시 1 행별 절사 (`tests/engine/rounding.test.ts`)
- '합계 = 현금 + 현물', '과제 합계 = 인원별 금액의 합'이 항상 성립하는지
- 최종 참여율 방식: 부록 예시 2(끝자리 조정 40.69% → 8,951, 합계 26,499, 불일치 경고), 예시 1 가상A와 같은 금액, 셀 안 참여율이 하나면 구간별과 같음, 조정 실패 경고 (`tests/engine/finalRate.test.ts`)
- 검증 오류가 있으면 `isComplete: false`와 오류 개수가 반환되는지
- 협약 인건비: 현금만·현물만 초과, 정확히 같은 금액, 한쪽만 입력, 기존 합계 비교와 대체, v7 백업의 한도를 합계로만 유지 (`tests/engine/laborCost.test.ts`)
- 연차 자동 분할: 1월~12월, 윤년 2월 29일·1월 1일·12월 시작·같은 해 종료, 빈틈·겹침 없음, + 연차, 다시 나누기(12개월 3개 → 4개, 확인 필요, 지워질 값, 협약 기준 안내) (`tests/engine/periods.test.ts`, `tests/ui/projectPanel.test.tsx`)
- 날짜 입력: 6가지 형식, 윤년, 없는 날짜 거절, 화면과 엑셀이 같은 결과 (`tests/engine/dateInput.test.ts`)
- 손상된 JSON 가져오기 시 앱이 깨지지 않고 오류 메시지 표시, 기존 데이터 유지
- 가상컴퍼니 34명 예상값 엑셀과 엔진·앱 엑셀 결과가 모두 같은지 (`tests/verification/company.test.ts`)
- 모든 이전 버전 백업 파일(`tests/fixtures/backup-vN.json`)이 한 번에 최신 버전으로 변환되고 같은 계산 결과
- 엑셀: 내려받은 파일을 다시 읽어 계상표·인원별 합계가 엔진 값과 같고 '합계 = 현금 + 현물', 미완성 안내·파일 이름
- 빠른 추가 추정값(4대보험·퇴직급여충당금) 계산, 추정 표시와 ESTIMATED_INPUT(info), 이전 버전 프리셋의 요율 자동 채움
- 계산기 화면(오른쪽 패널 총액·과제별 금액, 카드 인건비·소계·과제별 금액, 최대 월 참여율)이 엔진 값과 같은지 (jsdom 화면 테스트)
- 배정별 재원: 제안 규칙(중소·대기업, 인정 기간 경계일, 공고일 없음, 전문연구사업자), 새 검증 코드, v4→v5 변환(기존 인력 현금 지정 → 현금-중앙행정기관 인정 + 안내), 새 배정은 참여 기간을 정해야 저장 (`tests/engine/fundSource.test.ts`)
- 협약 기준: 부록 예시 1 당초 24,779 스냅샷 → 변경 27,779에서 1차년도 현금 변경 경고, 신규채용 감액, 연차 사이 이동, 스냅샷 2개면 최신 기준, 저장 후 연봉이 바뀌어도 스냅샷 고정 (`tests/engine/agreement.test.ts`)
- 별지 제3호서식·당초·변경 비교: 부록 예시 1 재원 A 원래계획 24,779 / 변경 후 27,779, 재원 3종 + 단계(합계 = A + B + C, 전체기간 = 연차 합, 단계 계), 원 단위 과제 천 원 절사 후 다시 합, 스냅샷 2개면 최신, 엑셀 다시 읽기 (`tests/io/agreementForms.test.ts`)
- 역산 도우미: 부록 예시 1(가상A 50.00%, 잔액 0), 같은 폭 + 조정 인원을 바꾸면 다른 사람이 끝자리, 최대 참여율·여유, 지난 구간·다음 연차 그대로, 무작위 데이터에서 목표 이하 + 0.01% 더 올리면 초과 (`tests/engine/goalSeek.test.ts`)
- 추가 과제 여력 (D44): fix-batch-2 부록 예시(현물 12,720,000 / 현금 9,000,000, 월별 1,520,000·5,720,000, 제외 사유, 목표 대비 부족 6,000,000 · 남음 720,000), 3책5공 미산입 19,920,000, 신규 채용 필요 1명, 연봉 인상 5%(전체 13,356,000 · 가상E 9,450,000 / 시작일 기준 재직자는 가상E 제외), 시작 시기 1·3·6개월, 사용 가능 참여율로 실제 과제를 만들면 참여율 초과·3책5공 경고 없고 금액 같음, 엑셀 다시 읽기 (`tests/engine/capacity*.test.ts`, `tests/ui/capacityPage.test.tsx`)

## 12. 작업 규칙 (Claude Code용)
- 마일스톤 단위로 작업하고, 각 단계 끝에 `npm run test`와 `npm run build` 통과 확인.
- 마일스톤이 끝날 때마다 테스트가 통과한 상태에서 로컬 git 커밋. 원격 저장소 생성·push는 사용자 요청 시에만.
- 설계 판단을 새로 내리거나 바꾸면 `docs/decisions.md`에 기록.
- 외부 네트워크를 호출하는 의존성 추가 전 반드시 사용자에게 확인.
- 프로세스 종료: 이번 작업에서 직접 띄운 프로세스만 PID로 종료한다. 이름·창 제목으로 여러 프로세스를 한꺼번에 종료하지 않는다(예: `taskkill /IM chrome.exe` 금지). 사용자가 띄운 서버(예: 5173 개발 서버)는 건드리지 않는다.
- 계산 로직 변경 시 관련 테스트를 먼저 추가·수정.
- UI 문구는 한국어, 개조식. 예외: 계산기 펼친 행의 고칠 방법 한 문장은 '…예요. …하세요.' (D27).
