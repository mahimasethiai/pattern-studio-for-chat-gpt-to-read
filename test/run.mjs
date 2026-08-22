/* Runs every *.test.mjs in this directory, in-process order, and exits
   non-zero if any of them do. No framework — the repo has none and these need
   none; each suite is a plain script that prints PASS/FAIL and sets an exit
   code. `npm test` runs the node suites; `npm run test:browser` adds the
   browser one, which needs a built dist/ and puppeteer. */
import { readdirSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { spawnSync } from "child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const wantBrowser = process.argv.includes("--browser");

const suites = readdirSync(HERE)
  .filter(f => f.endsWith(".test.mjs"))
  .filter(f => wantBrowser || f !== "browser.test.mjs")
  .sort();

let failed = 0;
for (const s of suites) {
  const r = spawnSync(process.execPath, [join(HERE, s)], { stdio: "inherit" });
  if (r.status !== 0) failed++;
  console.log("");
}

console.log(failed ? `${failed} of ${suites.length} suites FAILED` : `${suites.length} suites passed`);
process.exit(failed ? 1 : 0);
