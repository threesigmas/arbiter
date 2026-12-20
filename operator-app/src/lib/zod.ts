import { z } from 'zod';

/*
  zod v4 compiles object parsers with `new Function` unless told not to. The
  Tauri CSP has no 'unsafe-eval', so turn the JIT off before any schema runs.
  Imported first thing in src/main.tsx (and the test setup).
*/
z.config({ jitless: true });
