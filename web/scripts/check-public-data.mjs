import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const paths = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
const failures = [];
let inspected = 0;
const report = (path, rule, text = "", offset = 0) => failures.push({ path, rule, line: text.slice(0, offset).split("\n").length });
const allowedEmailDomain = (domain) => ["example.com", "example.org", "example.net"].includes(domain)
  || domain.endsWith(".example") || domain.endsWith(".invalid");

for (const path of paths) {
  const filename = resolve(root, path);
  if (!existsSync(filename)) continue;
  const name = basename(path);
  if ((name.startsWith(".env") && name !== ".env.example")
    || /\.(?:pem|key|p12|pfx|keystore|sqlite3?|db|dump)$/i.test(name)
    || /(?:^|\/)(?:uploads|private-audit|backups)\//i.test(path)) {
    report(path, "private-file");
  }
  const bytes = readFileSync(filename);
  if (bytes.includes(0)) continue;
  inspected += 1;
  const text = bytes.toString("utf8");
  for (const match of text.matchAll(/[\w.+-]+@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g)) {
    if (!allowedEmailDomain(match[1].toLowerCase())) report(path, "non-example-email", text, match.index);
  }
  for (const match of text.matchAll(/["'`]((?:\+212|00212|0[5-7])[\d ().+-]{7,22})["'`]/g)) {
    report(path, "realistic-phone-literal", text, match.index);
  }
  for (const match of text.matchAll(/-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----|(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{30,}|sb_secret_[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16}|AIza[A-Za-z0-9_-]{30,})|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g)) {
    report(path, "credential-shaped-literal", text, match.index);
  }
  if (path === "web/src/lib/demo-store.ts") {
    for (const match of text.matchAll(/(?:full_name|company_name)\s*:\s*["']([^"']+)["']/g)) {
      if (!match[1].startsWith("Demo ")) report(path, "non-generic-demo-identity", text, match.index);
    }
  }
}

if (failures.length) {
  // Never print the matched contact detail or secret to a terminal or CI log.
  for (const finding of failures) console.error(`${finding.path}:${finding.line}: ${finding.rule}`);
  process.exitCode = 1;
} else {
  console.log(`Public-data checks passed (${inspected} tracked text files).`);
}
