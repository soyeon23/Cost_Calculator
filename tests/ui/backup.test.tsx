// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CURRENT_DATASET_VERSION } from '../../src/domain/migrate';
import { serializeBackup } from '../../src/io/backup';
import { createSampleDataset } from '../../src/sample/sampleData';
import { appStore } from '../../src/store';
import { DB_NAME } from '../../src/store/storage';
import { App } from '../../src/ui/App';
import { ExportDialog } from '../../src/ui/components/ExportDialog';
import { navStore } from '../../src/ui/nav';
import { SettingsPage } from '../../src/ui/pages/SettingsPage';
import { ResultsPage } from '../../src/ui/pages/ResultsPage';
import v1 from '../fixtures/backup-v1.json';

const blobs: { name: string; blob: Blob }[] = [];
beforeEach(() => {
  blobs.length = 0;
  let last: Blob | undefined;
  URL.createObjectURL = vi.fn((b: Blob) => ((last = b), 'blob:x'));
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    blobs.push({ name: this.download, blob: last! });
  });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  act(() => appStore.getState().replaceDataset(createSampleDataset()));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const choose = (text: string, name = 'backup.json') => {
  const input = screen.getByLabelText('백업 파일 선택') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File([text], name, { type: 'application/json' })] } });
};

describe('JSON 백업/불러오기', () => {
  it('내려받기: 파일 이름 rnd-rate-backup-YYYYMMDD-HHmm.json, 내용 = 현재 데이터', async () => {
    render(<SettingsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'JSON 백업 내려받기' }));
    expect(blobs).toHaveLength(1);
    expect(blobs[0]!.name).toMatch(/^rnd-rate-backup-\d{8}-\d{4}\.json$/);
    expect(await blobs[0]!.blob.text()).toBe(serializeBackup(appStore.getState().dataset));
  });

  it('손상된 파일: 기존 데이터 그대로, 한국어 오류 목록, 확인창 없음', async () => {
    const before = appStore.getState().dataset;
    render(<SettingsPage />);
    choose('{"version": 4, "persons": [', 'broken.json');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain("'broken.json'을(를) 불러오지 못함 · 현재 데이터는 그대로");
    expect(alert.textContent).toContain('JSON 형식이 올바르지 않습니다');
    expect(window.confirm).not.toHaveBeenCalled();
    expect(appStore.getState().dataset).toBe(before);
  });

  it('형식 오류도 항목별 오류 목록', async () => {
    render(<SettingsPage />);
    choose(JSON.stringify({ ...createSampleDataset(), persons: [{ id: 'x' }] }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getAllByRole('listitem').length).toBeGreaterThan(1);
    expect(alert.textContent).toContain('백업 데이터 형식 오류');
  });

  it('성공: 덮어쓰기 확인 후 반영, 이전 버전이면 변환 안내', async () => {
    render(<SettingsPage />);
    choose(JSON.stringify(v1), 'old.json');
    await waitFor(() => expect(appStore.getState().dataset.persons.map((p) => p.name)).toEqual(['가상일', '가상이']));
    expect(vi.mocked(window.confirm).mock.calls[0]![0]).toMatch(/^현재 데이터를 덮어씁니다\./);
    expect(appStore.getState().dataset.version).toBe(CURRENT_DATASET_VERSION);
    expect(screen.getByRole('status').textContent).toContain(`이전 형식(version 1)을 최신 형식(version ${CURRENT_DATASET_VERSION})으로 변환`);
  });

  it('앱 이름을 바꾸기 전 이름의 백업(rnd-cost-backup-*.json)도 그대로 불러옴. 저장소 이름은 그대로 (D105)', async () => {
    const old = { ...createSampleDataset(), persons: createSampleDataset().persons.map((p, i) => (i ? p : { ...p, name: '가상옛이름' })) };
    render(<SettingsPage />);
    choose(serializeBackup(old), 'rnd-cost-backup-20261201-0900.json');
    await waitFor(() => expect(appStore.getState().dataset).toEqual(old));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(DB_NAME).toBe('rnd-cost-calculator');
  });

  it('확인창에서 취소하면 그대로', async () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    const before = appStore.getState().dataset;
    render(<SettingsPage />);
    choose(JSON.stringify(v1));
    expect((await screen.findByRole('status')).textContent).toContain('불러오기 취소');
    expect(appStore.getState().dataset).toBe(before);
  });
});

describe('자동저장 끄기 확인창', () => {
  it('JSON 백업 후 끄기: 백업 파일을 내려받고 끔', async () => {
    render(<SettingsPage />);
    fireEvent.click(screen.getByLabelText('입력 내용을 이 브라우저(IndexedDB)에 자동저장'));
    const dlg = screen.getByRole('dialog', { name: '자동저장을 끌까요?' });
    fireEvent.click(within(dlg).getByRole('button', { name: 'JSON 백업 후 끄기' }));
    expect(blobs.map((b) => b.name)).toEqual([expect.stringMatching(/^rnd-rate-backup-/)]);
    await waitFor(() => expect(appStore.getState().settings.autoSave).toBe(false));
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(() => appStore.getState().setAutoSave(true));
  });

  it('취소하면 켜진 그대로, 끄기는 백업 없이 끔', async () => {
    render(<SettingsPage />);
    const box = screen.getByLabelText('입력 내용을 이 브라우저(IndexedDB)에 자동저장');
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(appStore.getState().settings.autoSave).toBe(true);
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: '끄기' }));
    await waitFor(() => expect(appStore.getState().settings.autoSave).toBe(false));
    expect(blobs).toEqual([]);
    await act(() => appStore.getState().setAutoSave(true));
  });
});

describe('엑셀 내보내기', () => {
  afterEach(async () => {
    navStore.setState({ exportOpen: false, tab: 'sheet' });
    await appStore.getState().setSettlement(false);
  });
  const sheets = async (i: number) => {
    const XLSX = await import('xlsx');
    return XLSX.read(new Uint8Array(await blobs[i]!.blob.arrayBuffer()), { type: 'array' }).SheetNames;
  };

  it('참여율 현황의 버튼 → 연봉 포함 여부를 고르고 내려받기. 급여 정산을 끄면 기본 시트만', async () => {
    appStore.setState({ ready: true });
    navStore.setState({ tab: 'sheet' });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: '엑셀 내보내기' }));
    const dlg = within(screen.getByRole('dialog', { name: '엑셀 내보내기' }));
    expect((dlg.getByLabelText('연봉 포함') as HTMLInputElement).checked).toBe(true);
    expect(dlg.getByRole('list', { name: '들어갈 시트' }).textContent).not.toContain('계상표');
    expect(blobs).toEqual([]); // 고르기 전에는 만들지 않음
    fireEvent.click(dlg.getByLabelText(/^연봉 빼고 내보내기/));
    fireEvent.click(dlg.getByRole('button', { name: '내려받기' }));
    await dlg.findByText(/^내려받음: rnd-rate-/);
    expect((await sheets(0))[0]).toBe('참여율 현황');
    expect(await sheets(0)).not.toContain('계상표');
    const XLSX = await import('xlsx');
    const wb = XLSX.read(new Uint8Array(await blobs[0]!.blob.arrayBuffer()), { type: 'array' });
    expect(XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['참여율 현황']!, { header: 1 })[4]).not.toContain('연봉');
    fireEvent.click(dlg.getByRole('button', { name: '닫기' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it("열: 기본은 열 설정에서 켠 열, '모든 열'이면 전부, 연봉을 빼면 어느 쪽이든 빠짐. 전체 인원을 화면 정렬 순서로 (D94)", async () => {
    appStore.setState({ ready: true });
    const persons = appStore.getState().dataset.persons.map((p) => p.name);
    navStore.setState({ tab: 'sheet', showSecrets: false, sheet: { shown: ['hireDate', 'position'], sort: { key: 'name', desc: true }, filter: 'noSalary', projectId: appStore.getState().dataset.projects[0]!.id } });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: '엑셀 내보내기' }));
    const dlg = within(screen.getByRole('dialog', { name: '엑셀 내보내기' }));
    expect(dlg.getByText('열 설정에서 고른 열이 함께 내보내집니다')).toBeTruthy();
    expect((dlg.getByLabelText(/^화면에 보이는 열/) as HTMLInputElement).checked).toBe(true);
    expect(dlg.getByText('켠 열: 직급 · 입사일')).toBeTruthy();
    const XLSX = await import('xlsx');
    const table = async (i: number) => {
      fireEvent.click(dlg.getByRole('button', { name: '내려받기' }));
      await waitFor(() => expect(blobs.length).toBe(i + 1));
      await waitFor(() => expect(dlg.getByRole('status')).toBeTruthy());
      const wb = XLSX.read(new Uint8Array(await blobs[i]!.blob.arrayBuffer()), { type: 'array' });
      return XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['참여율 현황']!, { header: 1, defval: null });
    };
    const first = await table(0);
    expect(first[4]!.slice(0, 4)).toEqual(['이름', '직급', '입사일', '연봉']);
    expect(first[4]).not.toContain('퇴사일');
    expect(first.slice(6, 6 + persons.length).map((r) => r[0])).toEqual([...persons].sort((a, b) => b.localeCompare(a, 'ko')));
    fireEvent.click(dlg.getByLabelText(/^모든 열/));
    expect((await table(1))[4]!.slice(0, 6)).toEqual(['이름', '직급', '입사일', '연봉', '퇴사일', '지급구분']);
    fireEvent.click(dlg.getByLabelText(/^연봉 빼고 내보내기/));
    const none = (await table(2))[4]!;
    expect([none.includes('연봉'), none.includes('퇴사일')]).toEqual([false, true]);
    act(() => navStore.setState({ sheet: { shown: [] } }));
  });

  it('계상표: 과제 필터가 걸려 있어도 전체 과제로, 미완성이면 파일 이름에 _미완성', async () => {
    await act(() => appStore.getState().setSettlement(true));
    render(
      <>
        <ResultsPage />
        <ExportDialog />
      </>,
    );
    const d = appStore.getState().dataset;
    fireEvent.click(within(screen.getByRole('group', { name: '과제 필터' })).getByRole('button', { name: d.projects[0]!.name }));
    expect(screen.getByText(/과제 필터와 관계없이 항상 전체 과제/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '엑셀 내보내기' }));
    fireEvent.click(screen.getByRole('button', { name: '내려받기' }));
    await screen.findByText(/^내려받음: /);
    expect(blobs[0]!.name).toMatch(/^rnd-rate-cost-\d{8}-\d{4}_미완성\.xlsx$/);
    const XLSX = await import('xlsx');
    const wb = XLSX.read(new Uint8Array(await blobs[0]!.blob.arrayBuffer()), { type: 'array' });
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['계상표']!, { header: 1, defval: null });
    const codes = new Set(rows.slice(3).map((r) => r[1]).filter(Boolean));
    expect(codes).toEqual(new Set(d.projects.map((p) => p.code)));
  });
});

describe('설정: 근거 조항 (C14)', () => {
  it('프리셋 항목마다 근거, 과제마다 정하는 값의 근거, 모든 데이터 삭제 = 처음 화면', () => {
    render(<SettingsPage />);
    const text = document.body.textContent!;
    expect(text).toContain('근거: 연구개발비 사용 기준 제65조⑦');
    expect(text).toContain('근거: 3책5공 · 국가연구개발혁신법 시행령');
    expect(text).toContain('근거: 연구개발비 사용 기준 제26조①');
    expect(screen.getByTestId('basis-notes').textContent).toContain('현금 최소 비율 · 신규채용 인정 시작(기본 공고일 6개월 전): 사업별 공고');
    expect(text).toContain('처음 화면으로 돌아갑니다');
  });

  it('카드 순서, 규정 참고값은 접힘, 전체 삭제는 맨 아래 빨간 테두리 (D83)', () => {
    render(<SettingsPage />);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['회사 정보', '화면 표시', '기본값', '데이터', '규정 참고값 (읽기 전용)', '모든 데이터 삭제']);
    expect(screen.getByTestId('basis-notes').closest('details')!.open).toBe(false);
    expect(screen.getByRole('region', { name: '모든 데이터 삭제' }).className).toContain('border-red');
  });

  it('회사명: 넣으면 저장, 비우면 항목 삭제 (D41)', () => {
    render(<SettingsPage />);
    fireEvent.change(screen.getByLabelText('회사명'), { target: { value: '주식회사 가상' } });
    expect(appStore.getState().dataset.company.name).toBe('주식회사 가상');
    fireEvent.change(screen.getByLabelText('회사명'), { target: { value: '' } });
    expect(appStore.getState().dataset.company).not.toHaveProperty('name');
  });
});
