/** Run Foundry's forge inside contracts/, finding it on PATH or in ~/.foundry/bin. */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const local = join(homedir(), ".foundry", "bin", process.platform === "win32" ? "forge.exe" : "forge");
const bin = existsSync(local) ? local : "forge";
const r = spawnSync(bin, process.argv.slice(2), { cwd: "contracts", stdio: "inherit" });
if (r.error) {
  console.error("Could not run forge. Install Foundry (docs/SETUP.md step 1).");
  process.exit(1);
}
process.exit(r.status ?? 1);
