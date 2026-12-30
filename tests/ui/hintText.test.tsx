// @vitest-environment jsdom
/** 설명 말풍선이 남아 있지 않게 (D107) */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HintText } from '../../src/ui/components/HintTag';

beforeEach(() => void render(<><HintText hint="이유">83%</HintText><p>다른 곳</p></>));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const tag = () => screen.getByRole('button', { name: '83%' });
const shown = () => screen.queryByRole('tooltip') !== null;
/** 실제 브라우저의 순서: 누름 → 포커스 → 클릭 */
const press = () => {
  fireEvent.mouseEnter(tag());
  fireEvent.pointerDown(tag());
  fireEvent.mouseDown(tag());
  act(() => tag().focus());
  fireEvent.click(tag());
};

describe('설명 말풍선', () => {
  it('누른 뒤 마우스가 벗어나면 포커스가 남아 있어도 닫힘', () => {
    press();
    expect(shown()).toBe(true);
    fireEvent.mouseLeave(tag());
    expect([document.activeElement === tag(), shown()]).toEqual([true, false]);
  });

  it('마우스로 연 설명은 스크롤하면 닫히고, 다른 곳을 눌러도 닫힘', () => {
    press();
    fireEvent.scroll(window);
    expect(shown()).toBe(false);
    press();
    fireEvent.pointerDown(screen.getByText('다른 곳'));
    expect(shown()).toBe(false);
  });

  it('누른 뒤 다른 창에 다녀와 포커스가 돌아와도 다시 열리지 않음', () => {
    press();
    const has = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    act(() => tag().blur());
    has.mockReturnValue(true);
    act(() => tag().focus());
    expect(shown()).toBe(false);
  });

  it('키보드로 온 포커스는 스크롤하거나 마우스가 지나가도 유지, Esc·벗어나면 닫힘', () => {
    act(() => tag().focus());
    fireEvent.scroll(window);
    fireEvent.mouseEnter(tag());
    fireEvent.mouseLeave(tag());
    expect(shown()).toBe(true);
    fireEvent.keyDown(tag(), { key: 'Escape' });
    expect(shown()).toBe(false);
    act(() => tag().blur());
    act(() => tag().focus());
    expect(shown()).toBe(true);
    act(() => tag().blur());
    expect(shown()).toBe(false);
  });

  it('마우스로 누른 뒤 자리를 떠났다가 키보드로 돌아오면 다시 열림', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    press();
    act(() => tag().blur());
    act(() => tag().focus());
    expect(shown()).toBe(true);
  });
});
