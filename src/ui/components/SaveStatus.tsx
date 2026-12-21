import { useApp } from '../../store';

const hms = (t: number) => {
  const d = new Date(t);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
};

export function SaveStatus() {
  const save = useApp((s) => s.save);
  switch (save.kind) {
    case 'idle':
      return <span>자동저장 켜짐</span>;
    case 'saving':
      return <span>저장 중…</span>;
    case 'saved':
      return <span>자동저장됨 {hms(save.at)}</span>;
    case 'error':
      return <span className="text-red-700">저장 실패: {save.message}</span>;
    case 'off':
      return <span className="text-orange-700">자동저장 꺼짐 · 탭을 닫으면 입력 내용이 사라짐</span>;
    case 'blocked':
      return <span className="text-red-700">자동저장 중지 (저장 데이터 손상)</span>;
  }
}
