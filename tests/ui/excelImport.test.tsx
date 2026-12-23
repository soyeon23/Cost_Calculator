// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import * as XLSX from 'xlsx';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeReport } from '../../src/engine/report';
import { createSampleDataset } from '../../src/sample/sampleData';
import { appStore } from '../../src/store';
import { CalcPage } from '../../src/ui/cards/CalcPage';
import { IMPORT_TEMPLATE_URL } from '../../src/ui/fileActions';
import { SettingsPage } from '../../src/ui/pages/SettingsPage';
import { fromV3 } from '../io/v3Rows';
import templateB64 from '../../public/templates/import-template.xlsx?inline';

const templateBytes = () => Uint8Array.from(atob(templateB64.slice(templateB64.indexOf(',') + 1)), (c) => c.charCodeAt(0));
function xlsxFile(rows: Record<string, unknown[][]>, name = '가상.xlsx'): File {
  const wb = XLSX.read(templateBytes(), { type: 'array' });
  for (const [sheet, data] of Object.entries(rows)) XLSX.utils.sheet_add_aoa(wb.Sheets[sheet]!, fromV3(sheet, data), { origin: -1 });
  return new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer], name);
}
/** 가상 데이터: 급여는 가상하나만, 가상두리는 급여 미입력 */
const rows = () => ({
  인력: [
    ['가상하나', '책임연구원', '2019-03', null],
    ['가상두리', '연구원', '2020-01', null],
  ],
  급여: [['가상하나', '2026-01', 60_000_000, 0, 0, null, null, null, null, null, null]],
  과제: [
    ['RS-0000-00000201', '가상 과제 가', null, null, 1, '2026-01', '2026-12', null, null, null, null],
    ['RS-0000-00000202', '가상 과제 나', null, null, 1, '2026-01', '2026-12', null, null, null, null],
  ],
  배정: [
    ['가상하나', 'RS-0000-00000201', 50, '2026-01', '2026-12', null, '현물'],
    ['가상두리', 'RS-0000-00000201', 60, '2026-01', '2026-12', null, '현물'],
    ['가상두리', 'RS-0000-00000202', 50, '2026-03', '2026-05', null, '현물'],
  ],
});
const choose = async (file: File) => {
  fireEvent.change(screen.getByLabelText('엑셀 파일 선택'), { target: { files: [file] } });
  return screen.findByRole(/status|alert/ as unknown as 'status', {}, { timeout: 3000 }).catch(() => undefined);
};

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  act(() => appStore.getState().replaceDataset(createSampleDataset()));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('설정 › 엑셀 불러오기', () => {
  it('양식 내려받기 링크(같은 출처 정적 파일)와 개인정보 안내 문구', () => {
    render(<SettingsPage />);
    const a = screen.getByRole('link', { name: '양식 내려받기' }) as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe(IMPORT_TEMPLATE_URL);
    expect(IMPORT_TEMPLATE_URL).toMatch(/^\/?(\.\/)?templates\/import-template\.xlsx$|templates\/import-template\.xlsx$/);
    expect(a.getAttribute('download')).toBe('import-template.xlsx');
    expect(screen.getByText('파일은 이 브라우저 안에서만 읽히며 서버로 전송되지 않습니다. 사용 후 모든 데이터 삭제를 권장합니다')).toBeTruthy();
  });

  it('미리보기(인력·과제·배정·급여 미입력) → 불러오기 → 덮어쓰기 확인 → 반영', async () => {
    render(<SettingsPage />);
    const before = appStore.getState().dataset;
    fireEvent.change(screen.getByLabelText('엑셀 파일 선택'), { target: { files: [xlsxFile(rows())] } });
    const preview = await screen.findByRole('status', { name: '불러오기 미리보기' }, { timeout: 3000 });
    expect(within(preview).getByTestId('preview-persons').textContent).toBe('2명');
    expect(within(preview).getByTestId('preview-projects').textContent).toBe('2개');
    expect(within(preview).getByTestId('preview-assignments').textContent).toBe('3건');
    expect(within(preview).getByTestId('preview-nosalary').textContent).toBe('1명 (금액 계산 안 함, 참여율은 점검)');
    expect(appStore.getState().dataset).toBe(before); // 아직 반영 안 됨
    fireEvent.click(within(preview).getByRole('button', { name: '불러오기' }));
    const msg = vi.mocked(window.confirm).mock.calls[0]![0];
    expect(msg).toContain('현재 데이터를 덮어씁니다.');
    expect(msg).toContain(`- 현재: 인력 ${before.persons.length}명 · 과제 ${before.projects.length}개`);
    expect(msg).toContain('- 불러올 파일: 인력 2명 · 과제 2개 · 배정 3건 · 외부 과제 0건');
    expect(appStore.getState().dataset.persons.map((p) => p.name)).toEqual(['가상하나', '가상두리']);
    expect(screen.getByRole('status').textContent).toMatch(/^불러옴: 가상\.xlsx/);
  });

  it('협약 기준이 있으면 덮어쓰기 확인창에 "협약 기준 N건도 지워집니다" (D41)', async () => {
    const d = appStore.getState().dataset;
    const snap = { id: 'ag1', savedAt: '2026-12-22T10:00', label: '최초 협약', periods: d.projects[0]!.periods, cells: [], rows: [] };
    act(() => appStore.getState().upsertProject({ ...d.projects[0]!, agreements: [snap, { ...snap, id: 'ag2' }] }));
    render(<SettingsPage />);
    expect(screen.getByTestId('backup-salary-note').textContent).toBe('백업 파일에는 협약 기준 시점의 연봉도 포함됩니다. 공유하지 마세요');
    fireEvent.change(screen.getByLabelText('엑셀 파일 선택'), { target: { files: [xlsxFile(rows())] } });
    fireEvent.click(within(await screen.findByRole('status', { name: '불러오기 미리보기' }, { timeout: 3000 })).getByRole('button', { name: '불러오기' }));
    expect(vi.mocked(window.confirm).mock.calls[0]![0]).toContain('- 협약 기준 2건도 지워집니다 (엑셀 양식에 없음). JSON 백업을 먼저 받으세요.');
  });

  it('가상 과제(추가 과제 여력)가 있으면 확인창에 건수 (D44)', async () => {
    const scenario = { id: 'cs1', name: '가상 검토 과제', start: '2027-01', end: '2027-06', countsTowardLimit: true, rulePresetId: 'default', savedAt: '2026-12-22T10:00' };
    act(() => appStore.getState().replaceDataset({ ...createSampleDataset(), capacityScenarios: [scenario, { ...scenario, id: 'cs2' }] }));
    render(<SettingsPage />);
    fireEvent.change(screen.getByLabelText('엑셀 파일 선택'), { target: { files: [xlsxFile(rows())] } });
    fireEvent.click(within(await screen.findByRole('status', { name: '불러오기 미리보기' }, { timeout: 3000 })).getByRole('button', { name: '불러오기' }));
    expect(vi.mocked(window.confirm).mock.calls[0]![0]).toContain('- 추가 과제 여력의 가상 과제 2건도 지워집니다 (엑셀 양식에 없음).');
    expect(appStore.getState().dataset.capacityScenarios).toBeUndefined();
  });

  it("'회사' 시트에 행이 있으면 그 값으로, 없으면 지금 회사 설정 유지", async () => {
    const cur = appStore.getState().dataset.company;
    render(<SettingsPage />);
    fireEvent.change(screen.getByLabelText('엑셀 파일 선택'), { target: { files: [xlsxFile(rows(), '회사없음.xlsx')] } });
    fireEvent.click(within(await screen.findByRole('status', { name: '불러오기 미리보기' }, { timeout: 3000 })).getByRole('button', { name: '불러오기' }));
    expect(appStore.getState().dataset.company).toEqual(cur);

    fireEvent.change(screen.getByLabelText('엑셀 파일 선택'), { target: { files: [xlsxFile({ ...rows(), 회사: [['가상 상사', '중견기업', 'Y']] }, '회사있음.xlsx')] } });
    fireEvent.click(within(await screen.findByRole('status', { name: '불러오기 미리보기' }, { timeout: 3000 })).getByRole('button', { name: '불러오기' }));
    expect(appStore.getState().dataset.company).toEqual({ size: 'midsize', specialistRegistered: true, name: '가상 상사' });
  });

  it('미리보기에 참여율 미정 건수 (D57)', async () => {
    render(<SettingsPage />);
    const r = rows();
    r.배정[0]![2] = null as unknown as number;
    fireEvent.change(screen.getByLabelText('엑셀 파일 선택'), { target: { files: [xlsxFile(r)] } });
    const preview = await screen.findByRole('status', { name: '불러오기 미리보기' }, { timeout: 3000 });
    expect(within(preview).getByTestId('preview-assignments').textContent).toBe('3건 · 참여율 미정 1건 (금액 제외)');
  });

  it('확인창에서 취소하면 그대로', async () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    render(<SettingsPage />);
    const before = appStore.getState().dataset;
    fireEvent.change(screen.getByLabelText('엑셀 파일 선택'), { target: { files: [xlsxFile(rows())] } });
    fireEvent.click(within(await screen.findByRole('status', { name: '불러오기 미리보기' }, { timeout: 3000 })).getByRole('button', { name: '불러오기' }));
    expect(appStore.getState().dataset).toBe(before);
  });

  it('오류: 기존 데이터 그대로, 시트·행·열·사유 표', async () => {
    render(<SettingsPage />);
    const before = appStore.getState().dataset;
    const bad = rows();
    bad.배정[0]![1] = 'RS-없음';
    bad.배정[1]![2] = 120;
    fireEvent.change(screen.getByLabelText('엑셀 파일 선택'), { target: { files: [xlsxFile(bad, '오류.xlsx')] } });
    const alert = await screen.findByRole('alert', {}, { timeout: 3000 });
    expect(alert.textContent).toContain("'오류.xlsx'을(를) 불러오지 못함 · 현재 데이터는 그대로 · 오류 2건");
    const cells = within(alert)
      .getAllByRole('row')
      .slice(1)
      .map((tr) => within(tr).getAllByRole('cell').map((td) => td.textContent));
    expect(cells).toEqual([
      ['배정', '3', '과제번호', "과제 시트에 없는 과제번호 ('RS-없음')"],
      ['배정', '4', '참여율', '0~100 범위 밖 (120)'],
    ]);
    expect(window.confirm).not.toHaveBeenCalled();
    expect(appStore.getState().dataset).toBe(before);
  });

  it('엑셀이 아닌 파일', async () => {
    render(<SettingsPage />);
    fireEvent.change(screen.getByLabelText('엑셀 파일 선택'), { target: { files: [new File(['hello'], 'a.xlsx')] } });
    const alert = await screen.findByRole('alert', {}, { timeout: 3000 });
    expect(alert.textContent).toContain("가져오기 양식의 시트(회사, 인력, 급여, 과제, 배정, 휴직, 외부참여)가 없음. 설정의 '양식 내려받기'로 받은 파일에 입력해 주세요");
  });
});

describe('계산기: 연봉 미입력 (A4, D52)', () => {
  const load = async () => {
    const { importExcel } = await import('../../src/io/excelImport');
    const r = importExcel(XLSX, new Uint8Array(await xlsxFile(rows()).arrayBuffer()));
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    act(() => appStore.getState().replaceDataset(r.dataset));
    return r.dataset;
  };

  it('금액 대신 연봉 미입력, 합계에 제외 인원, 참여율 초과 점검은 그대로', async () => {
    const d = await load();
    render(<CalcPage />);
    const two = d.persons.find((p) => p.name === '가상두리')!.id;
    const one = d.persons.find((p) => p.name === '가상하나')!.id;
    // 가상두리: 60 + 50 = 110% (2026-03~2026-05) → 참여율 초과 오류는 그대로, 연봉 미입력도 사유 (D52)
    expect(screen.getByTestId(`status-${two}`).textContent).toBe('참여율 초과 · 2026-03~2026-05 외 1건');
    expect(screen.getByTestId(`status-${two}`).getAttribute('title')).toBe('오류 · 참여율 초과 · 2026-03~2026-05\n오류 · 연봉 미입력 · 금액 계산 안 함');
    expect(screen.getByTestId(`person-total-${two}`).textContent).toBe('연봉 미입력');
    expect(screen.getByTestId('total-missing').textContent).toBe(' · 연봉 미입력 1명 제외');
    expect(screen.getByTestId(`max-rate-${two}`).textContent).toBe('110%');
    // 엔진의 연봉 미입력 오류와 같음
    expect(computeReport(d).issues.some((i) => i.code === 'NO_SALARY' && i.personId === two)).toBe(true);
    expect(screen.getByTestId('completeness').textContent).toBe('미완성 · 오류 1명');
    expect(screen.getByTestId(`status-${one}`).textContent).toBe('정상');
  });

  it('참여율 문제가 없어도 연봉 미입력은 확인 필요, 상태로 거르기, 총액은 미완성', async () => {
    const d = await load();
    const two = d.persons.find((p) => p.name === '가상두리')!.id;
    act(() => appStore.getState().deleteAssignment(d.assignments[2]!.id));
    render(<CalcPage />);
    expect(screen.getByTestId(`status-${two}`).textContent).toBe('연봉 미입력 · 금액 계산 안 함');
    expect(screen.getByTestId('completeness').textContent).toBe('미완성 · 오류 1명');
    expect(screen.getByTestId('check-count').textContent).toBe('1명');
    expect(screen.getByTestId(`hint-${two}`).textContent).toBe('연봉이 비어 있어 인건비를 계산하지 않았어요. 인력 상세에서 연봉을 입력하세요.');
    fireEvent.click(screen.getByRole('button', { name: '연봉 미입력 1' }));
    expect(screen.getAllByTestId(/^row-/).map((x) => x.getAttribute('data-testid'))).toEqual([`row-${two}`]);
  });

  it('배정이 없는 사람의 연봉 미입력은 회색 참고: 확인 필요에 세지 않고, 상태로는 찾을 수 있음 (D61)', async () => {
    const d = await load();
    const two = d.persons.find((p) => p.name === '가상두리')!.id;
    act(() => appStore.getState().replaceDataset({ ...d, assignments: d.assignments.filter((a) => a.personId !== two), externalParticipations: d.externalParticipations.filter((x) => x.personId !== two) }));
    render(<CalcPage />);
    expect(screen.getByTestId('check-count').textContent).toBe('0명');
    const chip = screen.getByRole('button', { name: '연봉 미입력 1' });
    expect(chip.className).toContain('text-slate-500');
    fireEvent.click(chip);
    expect(screen.getByTestId(`status-${two}`).textContent).toBe('배정 없음 · 연봉 미입력(참고)');
    const amount = within(screen.getByTestId(`person-total-${two}`)).getByText('연봉 미입력');
    expect(amount.className).toContain('text-slate-500');
    expect(screen.queryByText('오류·경고 없음')).toBeNull();
  });
});
