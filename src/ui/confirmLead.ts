/** 연구책임자를 바꾸기 전 확인 (D91). 과제 화면·인력 정보·참여율 현황 메뉴·배정 창이 함께 씀 */

/** 이미 다른 책임자가 있으면 바꿀지 물음. 없으면 묻지 않고 true */
export function confirmLead(project: string, others: readonly string[], next: string): boolean {
  if (others.length === 0) return true;
  const now = others.map((n) => n || '(이름 없음)').join(', ');
  return window.confirm(`'${project}'의 연구책임자를 바꿀까요?\n\n- 지금: ${now} → 참여연구원으로 바뀜\n- 새 연구책임자: ${next || '(이름 없음)'}\n- 연구책임자는 과제당 1명`);
}
