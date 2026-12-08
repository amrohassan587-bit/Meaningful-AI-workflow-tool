import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

function git(args: string[]): string | null {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

const inGitCheckout = git(["rev-parse", "--is-inside-work-tree"]) === "true";

test(
  "no dotenv file with secrets is tracked",
  { skip: inGitCheckout ? false : "not a git checkout" },
  () => {
    const tracked = (git(["ls-files"]) ?? "").split("\n").filter(Boolean);
    const offenders = tracked.filter(
      (path) => /(^|\/)\.env(\.|$)/.test(path) && !path.endsWith(".env.example"),
    );
    assert.deepEqual(
      offenders,
      [],
      "commit .env.example only; a real .env is ignored on purpose and must never be tracked",
    );
  },
);
