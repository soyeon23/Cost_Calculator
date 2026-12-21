import { defineConfig } from 'vitest/config';

export default defineConfig({
  // 검증 테스트가 예상값 엑셀(tests/verification/*.xlsx)을 ?inline(base64)으로 읽는다. 테스트 전용 설정
  assetsInclude: ['**/*.xlsx'],
  test: {
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    environment: 'node',
  },
});
