import { build } from 'esbuild';
await build({ stdin: {
  contents: "import { handleRecruitmentWrite } from './server/_lib/feishu-recruitment-edge.ts'; Deno.serve(request => handleRecruitmentWrite(request, Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')));",
  resolveDir: process.cwd(), loader: 'ts',
}, bundle: true, format: 'esm', platform: 'browser', target: 'es2022', outfile: 'node_modules/.recruitment-sync/index.js' });
