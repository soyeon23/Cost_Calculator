// CSP(eval 금지) 환경: Zod가 new Function 사용 가능 여부를 검사하지 않도록 한다.
// 검사 시 브라우저 콘솔에 CSP 위반 로그가 남는다. 검증 결과는 동일.
// 다른 모듈이 스키마를 쓰기 전에 실행되도록 main.tsx에서 가장 먼저 import한다.
import { z } from 'zod';

z.config({ jitless: true });
