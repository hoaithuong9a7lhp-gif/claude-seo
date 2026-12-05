/**
 * Generates fresh random secrets for CELIE SOCIAL HUB.
 *
 *   npm run keys:generate            # print KEY=value lines
 *   npm run keys:generate -- --write # create .dev.vars from .dev.vars.example (never overwrites)
 *   npm run keys:generate -- --json  # machine-readable output
 *
 * Each key is 32 random bytes, base64-encoded. Use a different set per environment, and set production
 * values with `wrangler secret put <NAME> --env production` instead of writing them to a file.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const NAMES = ["DATA_ENCRYPTION_KEY", "BLIND_INDEX_KEY", "MEDIA_URL_SIGNING_KEY", "BOOTSTRAP_TOKEN"] as const;

const keys = Object.fromEntries(NAMES.map((name) => [name, randomBytes(32).toString("base64")])) as Record<(typeof NAMES)[number], string>;
const args = new Set(process.argv.slice(2));

if (args.has("--json")) {
  process.stdout.write(`${JSON.stringify(keys, null, 2)}\n`);
} else if (args.has("--write")) {
  const target = join(ROOT, ".dev.vars");
  if (existsSync(target)) {
    console.error(".dev.vars already exists; refusing to overwrite it. Delete it first or paste the printed values yourself.");
    process.exit(1);
  }
  let text = readFileSync(join(ROOT, ".dev.vars.example"), "utf8");
  for (const name of NAMES) text = text.replace(new RegExp(`^${name}=.*$`, "m"), `${name}=${keys[name]}`);
  writeFileSync(target, text, { mode: 0o600 });
  console.log("Wrote .dev.vars with fresh keys (file mode 600). It is git-ignored; keep it out of version control.");
} else {
  for (const name of NAMES) console.log(`${name}=${keys[name]}`);
  console.error("\nProduction: wrangler secret put <NAME> --env production (paste each value when asked).");
}
