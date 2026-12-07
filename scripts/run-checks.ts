// 命令行自检入口：npx tsx scripts/run-checks.ts
import { runSelfChecks } from '../src/sculpture/model/checks';

const results = runSelfChecks();
let pass = 0;
for (const r of results) {
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}`);
  console.log(`       ${r.detail}`);
  if (r.pass) pass++;
}
console.log(`\n${pass}/${results.length} 项自检通过`);
process.exit(pass === results.length ? 0 : 1);
