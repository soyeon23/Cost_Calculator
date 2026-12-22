import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * index.html의 CSP 메타 태그는 빌드 결과물(dist)에 그대로 들어간다.
 * 개발 서버(npm run dev)에서만 제거한다: React Fast Refresh의 인라인 스크립트와
 * Vite가 주입하는 <style> 태그가 CSP에 막혀 개발 화면이 뜨지 않기 때문.
 * 실제 CSP 동작은 npm run build 후 npm run preview로 확인한다.
 */
function stripCspInDev(): Plugin {
  return {
    name: 'strip-csp-in-dev',
    apply: 'serve',
    transformIndexHtml(html) {
      return html.replace(/\s*<meta http-equiv="Content-Security-Policy"[^>]*>/, '');
    },
  };
}

export default defineConfig({
  // GitHub Pages 프로젝트 페이지 경로 (https://soyeon23.github.io/Cost_Calculator/, 저장소 이름과 대소문자까지 같아야 함). npm run preview도 이 경로로 열린다
  base: '/Cost_Calculator/',
  plugins: [react(), tailwindcss(), stripCspInDev()],
  build: {
    sourcemap: false,
  },
});
