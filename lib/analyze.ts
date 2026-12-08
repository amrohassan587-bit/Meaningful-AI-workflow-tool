import { isDocFile, parseDiff, type ParsedFile } from "./diff";
import type {
  AnalysisReport,
  ChecklistItem,
  FileChange,
  RiskSignal,
  RiskTier,
} from "./types";

export const ENGINE_VERSION = "jarvis-rules/1.0";

export class AnalysisError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status = 422) {
    super(message);
    this.name = "AnalysisError";
    this.code = code;
    this.status = status;
  }
}

const SOURCE_LANGUAGES = new Set([
  "TypeScript",
  "JavaScript",
  "Python",
  "Ruby",
  "Go",
  "Rust",
  "Java",
  "Kotlin",
  "Swift",
  "PHP",
  "C#",
  "C++",
  "C",
  "C/C++",
  "Vue",
  "Svelte",
  "CSS",
  "SCSS",
  "LESS",
  "HTML",
  "SQL",
  "Docker",
  "Shell",
  "Prisma",
  "GraphQL",
  "Protobuf",
]);

interface Signature {
  label: string;
  re: RegExp;
}

/**
 * Detections name the *kind* of problem. Matched text is deliberately never
 * stored or returned: a report must not reproduce a credential.
 */
const SECRET_PATTERNS: Signature[] = [
  { label: "private key block", re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/ },
  { label: "AWS access key id", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: "GitHub token", re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { label: "API secret key", re: /\bsk[-_][A-Za-z0-9_-]{20,}\b/ },
  {
    label: "assigned secret literal",
    re: /\b(?:api[_-]?key|apikey|secret|passwd|password|access[_-]?token|auth[_-]?token)\b\s*[:=]\s*["'][^"'\s]{8,}["']/i,
  },
  {
    label: "connection string with credentials",
    re: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^:\s/]+:[^@\s/]+@/i,
  },
];

const DANGER_PATTERNS: Signature[] = [
  { label: "eval() or new Function()", re: /\b(?:eval|new Function)\s*\(/ },
  { label: "raw HTML injection", re: /dangerouslySetInnerHTML/ },
  { label: "shell execution", re: /\b(?:exec|execSync|spawnSync)\s*\(/ },
  { label: "string-built SQL", re: /(?:SELECT|INSERT|UPDATE|DELETE)\b[^;\n]*\$\{/i },
  { label: "unsafe deserialization", re: /\b(?:pickle\.loads|yaml\.load)\s*\(/ },
  {
    label: "disabled TLS verification",
    re: /(?:rejectUnauthorized\s*:\s*false|verify\s*=\s*False|InsecureSkipVerify\s*:\s*true)/,
  },
];

const TODO_RE = /\b(?:TODO|FIXME|HACK|XXX)\b/;

export function tierFor(score: number): RiskTier {
  if (score >= 75) return "critical";
  if (score >= 50) return "high";
  if (score >= 25) return "moderate";
  return "low";
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function listFiles(files: string[], max = 4): string {
  if (!files.length) return "";
  const shown = files.slice(0, max).join(", ");
  return files.length > max ? `${shown} and ${files.length - max} more` : shown;
}

function scan(files: ParsedFile[], patterns: Signature[]): { labels: Set<string>; files: Set<string> } {
  const labels = new Set<string>();
  const hitFiles = new Set<string>();
  for (const file of files) {
    for (const line of file.addedLines) {
      for (const pattern of patterns) {
        if (pattern.re.test(line)) {
          labels.add(pattern.label);
          hitFiles.add(file.path);
        }
      }
    }
  }
  return { labels, files: hitFiles };
}

function testExtensionFor(path: string): string {
  const base = path.split("/").pop() ?? "";
  const ext = base.includes(".") ? base.split(".").pop() ?? "ts" : "ts";
  return ext;
}

function buildHeadline(
  ids: Set<string>,
  docsOnly: boolean,
  stats: AnalysisReport["stats"],
): string {
  if (ids.has("secret-exposure")) {
    return "A credential appears to be committed — rotate it before anything else.";
  }
  if (ids.has("deleted-tests")) {
    return "Tests were deleted in this change; treat the lost coverage as a regression risk.";
  }
  if (ids.has("sensitive-path") && ids.has("missing-tests")) {
    return "Authentication surface changed without a test change — walk the session path by hand.";
  }
  if (ids.has("db-migration")) {
    return "Schema migration in scope: rehearse the rollback before merging.";
  }
  if (ids.has("infra-config") || ids.has("deploy-pipeline")) {
    return "Deployment surface changed; dry-run it on a branch first.";
  }
  if (ids.has("dangerous-exec")) {
    return "New dynamic-execution site in the diff — trace every input that reaches it.";
  }
  if (ids.has("missing-tests")) {
    return `Behaviour changed across ${plural(stats.codeFiles, "source file")} with no matching tests.`;
  }
  if (docsOnly) {
    return "Documentation-only change: the risk is in stale instructions, not code.";
  }
  if (stats.changedLines === 0) {
    return "No line changes to review — check renames and file modes instead.";
  }
  return "Small, contained change — a focused read is probably enough.";
}

function buildChecklist(ids: Set<string>, docsOnly: boolean): ChecklistItem[] {
  const items: ChecklistItem[] = [
    {
      id: "base-read",
      text: "Read the diff before the summary: the report ranks risk, a human judges correctness.",
      why: "Static rules cannot see intent, product context or runtime behaviour.",
      group: "must",
    },
  ];

  if (ids.has("secret-exposure")) {
    items.push({
      id: "secret-rotate",
      text: "Rotate the credential and scrub it from history — deleting the line is not enough.",
      why: "Anything pushed to a remote should be treated as public, even in a private repo.",
      group: "must",
    });
  }
  if (ids.has("sensitive-path")) {
    items.push({
      id: "sensitive-paths",
      text: "Walk the authentication path end to end: signed out, expired, tampered and revoked.",
      why: "Small edits in auth or middleware change who can reach everything else.",
      group: "must",
    });
  }
  if (ids.has("db-migration")) {
    items.push({
      id: "migration-rollback",
      text: "Confirm the migration is reversible and safe while the previous version is still live.",
      why: "A deploy that needs a manual fix during an incident is a much larger outage.",
      group: "must",
    });
  }
  if (ids.has("dangerous-exec")) {
    items.push({
      id: "dynamic-exec",
      text: "Trace every new dynamic-execution site back to an untrusted input.",
      why: "eval, shell calls and string-built SQL turn a small bug into remote code execution.",
      group: "must",
    });
  }
  if (ids.has("deleted-tests")) {
    items.push({
      id: "deleted-tests",
      text: "Ask why the deleted tests existed and which behaviour now has no guard.",
      why: "Test deletion is often a shortcut around a failure the author did not want to fix.",
      group: "must",
    });
  }
  if (ids.has("missing-tests")) {
    items.push({
      id: "add-test",
      text: "Add one test that fails before this change and passes after it.",
      why: "The cheapest durable proof that the change does what the author says.",
      group: "should",
    });
  }
  if (ids.has("infra-config") || ids.has("deploy-pipeline")) {
    items.push({
      id: "dry-run",
      text: "Dry-run the pipeline or container build on a throwaway branch.",
      why: "Deployment config failures surface after merge, when the rollback is also broken.",
      group: "should",
    });
  }
  if (ids.has("dependency-change")) {
    items.push({
      id: "supply-chain",
      text: "Check the new dependency's maintainers, licence and install scripts.",
      why: "Dependencies run arbitrary code at install and build time.",
      group: "should",
    });
  }
  if (ids.has("large-change") || ids.has("broad-surface")) {
    items.push({
      id: "review-order",
      text: "Review by concern, not by file order: data model first, then callers, then tests.",
      why: "Large diffs hide the one consequential line among hundreds of routine ones.",
      group: "nice",
    });
  }
  if (ids.has("unfinished-work")) {
    items.push({
      id: "todos",
      text: "Confirm each new TODO has an owner and a follow-up, or resolve it now.",
      why: "Unattributed TODOs become permanent once the branch merges.",
      group: "nice",
    });
  }
  if (docsOnly) {
    items.push({
      id: "docs-verify",
      text: "Run the commands and open the links the documentation changed.",
      why: "Docs only hurt when the instructions no longer work.",
      group: "should",
    });
  }

  return items;
}

function buildTestGaps(
  files: ParsedFile[],
  codeFiles: ParsedFile[],
  testFiles: ParsedFile[],
  deletedTests: ParsedFile[],
): string[] {
  const gaps: string[] = [];

  if (deletedTests.length) {
    gaps.push(
      `Deleted test coverage: ${listFiles(deletedTests.map((f) => f.path))}. Nothing in this diff replaces it.`,
    );
  }

  if (codeFiles.length > 0 && testFiles.length === 0) {
    gaps.push(
      "No test file changed while production code did. Every behaviour change here rests on manual review.",
    );
  } else if (testFiles.length > 0 && codeFiles.length > testFiles.length * 2) {
    gaps.push(
      `${plural(testFiles.length, "test file")} for ${plural(codeFiles.length, "source files")} — coverage is likely partial.`,
    );
  }

  for (const file of codeFiles.slice(0, 6)) {
    const base = (file.path.split("/").pop() ?? file.path).replace(/\.[^.]+$/, "").toLowerCase();
    if (!base) continue;
    const covered = testFiles.some(
      (test) =>
        test.status !== "deleted" && test.path.toLowerCase().includes(base),
    );
    if (!covered) {
      gaps.push(
        `No matching test change for ${file.path} (for example tests/${base}.test.${testExtensionFor(file.path)}).`,
      );
    }
  }

  if (
    files.length > 0 &&
    files.every((f) => f.flags.includes("test")) &&
    !deletedTests.length
  ) {
    gaps.push("Test-only diff: no production code changed, so no test gaps were inferred.");
  }

  return gaps;
}

function asFileChange(file: ParsedFile): FileChange {
  return {
    path: file.path,
    oldPath: file.oldPath,
    status: file.status,
    additions: file.additions,
    deletions: file.deletions,
    language: file.language,
    flags: file.flags,
  };
}

export function analyzeDiff(raw: string): AnalysisReport {
  const { files, warnings } = parseDiff(raw);

  if (!files.length) {
    throw new AnalysisError(
      "no_changes",
      "No file changes were recognised. Paste a git diff or unified diff with @@ hunks.",
    );
  }

  const additions = files.reduce((sum, f) => sum + f.additions, 0);
  const deletions = files.reduce((sum, f) => sum + f.deletions, 0);
  const changedLines = additions + deletions;

  const codeFiles = files.filter(
    (f) =>
      SOURCE_LANGUAGES.has(f.language) &&
      !f.flags.includes("test") &&
      !f.flags.includes("lockfile") &&
      !isDocFile(f),
  );
  const testFiles = files.filter((f) => f.flags.includes("test"));
  const deletedTests = testFiles.filter((f) => f.status === "deleted");
  const activeTestFiles = testFiles.filter((f) => f.status !== "deleted");

  const stats: AnalysisReport["stats"] = {
    filesChanged: files.length,
    codeFiles: codeFiles.length,
    testFiles: activeTestFiles.length,
    additions,
    deletions,
    changedLines,
  };

  const docsOnly =
    files.length > 0 &&
    files.every((f) => isDocFile(f) || f.flags.includes("lockfile")) &&
    files.some((f) => isDocFile(f));

  const signals: RiskSignal[] = [];
  const add = (signal: RiskSignal) => signals.push(signal);

  const secretScan = scan(files, SECRET_PATTERNS);
  if (secretScan.labels.size) {
    add({
      id: "secret-exposure",
      label: "Possible credential in the diff",
      detail: `Added lines match credential signatures: ${[...secretScan.labels].join(", ")}. The matched text is not reproduced here.`,
      weight: 34,
      category: "security",
      files: [...secretScan.files],
    });
  }

  const dangerScan = scan(files, DANGER_PATTERNS);
  if (dangerScan.labels.size) {
    add({
      id: "dangerous-exec",
      label: "Dynamic execution surface",
      detail: `New code uses ${[...dangerScan.labels].join(", ")}.`,
      weight: 14,
      category: "security",
      files: [...dangerScan.files],
    });
  }

  const sensitiveFiles = files.filter((f) => f.flags.includes("sensitive"));
  if (sensitiveFiles.length) {
    add({
      id: "sensitive-path",
      label: "Authentication or payment boundary",
      detail: `Touches ${listFiles(sensitiveFiles.map((f) => f.path))}. A defect here affects every user, not one screen.`,
      weight: 24,
      category: "security",
      files: sensitiveFiles.map((f) => f.path),
    });
  }

  const migrationFiles = files.filter((f) => f.flags.includes("migration"));
  if (migrationFiles.length) {
    add({
      id: "db-migration",
      label: "Schema migration",
      detail: `Includes ${listFiles(migrationFiles.map((f) => f.path))}. Migrations are the hardest part of a deploy to undo.`,
      weight: 18,
      category: "ops",
      files: migrationFiles.map((f) => f.path),
    });
  }

  const infraFiles = files.filter((f) => f.flags.includes("infra"));
  if (infraFiles.length) {
    add({
      id: "infra-config",
      label: "Infrastructure or container config",
      detail: `Changes ${listFiles(infraFiles.map((f) => f.path))}. This shapes how the app is built and run, not just what it does.`,
      weight: 20,
      category: "ops",
      files: infraFiles.map((f) => f.path),
    });
  }

  const deployFiles = files.filter((f) => f.flags.includes("deploy"));
  if (deployFiles.length) {
    add({
      id: "deploy-pipeline",
      label: "Deployment pipeline touched",
      detail: `Edits ${listFiles(deployFiles.map((f) => f.path))}. Pipeline mistakes reach production without passing tests.`,
      weight: 12,
      category: "ops",
      files: deployFiles.map((f) => f.path),
    });
  }

  const dependencyFiles = files.filter((f) => f.flags.includes("dependency"));
  if (dependencyFiles.length) {
    add({
      id: "dependency-change",
      label: "Dependency manifest changed",
      detail: `Edits ${listFiles(dependencyFiles.map((f) => f.path))}. New packages execute code during install and build.`,
      weight: 12,
      category: "ops",
      files: dependencyFiles.map((f) => f.path),
    });
  }

  const lockfiles = files.filter((f) => f.flags.includes("lockfile"));
  if (lockfiles.length) {
    add({
      id: "lockfile-churn",
      label: "Lockfile churn",
      detail: `Updates ${listFiles(lockfiles.map((f) => f.path))}. Skim for version jumps that were not intentional.`,
      weight: 6,
      category: "ops",
      files: lockfiles.map((f) => f.path),
    });
  }

  const binaryFiles = files.filter((f) => f.status === "binary");
  if (binaryFiles.length) {
    add({
      id: "binary-asset",
      label: "Binary asset changed",
      detail: `Adds or replaces ${listFiles(binaryFiles.map((f) => f.path))}. Binary diffs cannot be reviewed line by line.`,
      weight: 8,
      category: "quality",
      files: binaryFiles.map((f) => f.path),
    });
  }

  if (changedLines >= 1200) {
    add({
      id: "large-change",
      label: "Very large diff",
      detail: `${changedLines} changed lines across ${plural(files.length, "file")}. Review quality drops sharply past a few hundred lines.`,
      weight: 18,
      category: "scope",
      files: [],
    });
  } else if (changedLines >= 400) {
    add({
      id: "large-change",
      label: "Large diff",
      detail: `${changedLines} changed lines across ${plural(files.length, "file")}. Plan a second review pass.`,
      weight: 14,
      category: "scope",
      files: [],
    });
  }

  if (files.length >= 20) {
    add({
      id: "broad-surface",
      label: "Very broad surface",
      detail: `${files.length} files touched. Hard to hold in one reviewer's head.`,
      weight: 12,
      category: "scope",
      files: [],
    });
  }

  if (codeFiles.length > 0 && activeTestFiles.length === 0) {
    add({
      id: "missing-tests",
      label: "No test change",
      detail: `${plural(codeFiles.length, "source file")} changed and no test file did.`,
      weight: 14,
      category: "quality",
      files: codeFiles.map((f) => f.path),
    });
  }

  if (deletedTests.length) {
    add({
      id: "deleted-tests",
      label: "Tests deleted",
      detail: `Removes ${listFiles(deletedTests.map((f) => f.path))}.`,
      weight: 22,
      category: "quality",
      files: deletedTests.map((f) => f.path),
    });
  }

  const todoFiles = new Set<string>();
  for (const file of files) {
    if (file.addedLines.some((line) => TODO_RE.test(line))) todoFiles.add(file.path);
  }
  if (todoFiles.size) {
    add({
      id: "unfinished-work",
      label: "New unfinished-work markers",
      detail: `Adds TODO/FIXME/HACK in ${listFiles([...todoFiles])}.`,
      weight: 4,
      category: "quality",
      files: [...todoFiles],
    });
  }

  const score = Math.min(
    100,
    signals.reduce((sum, signal) => sum + signal.weight, 0),
  );
  const ids = new Set(signals.map((s) => s.id));

  const report: AnalysisReport = {
    engine: ENGINE_VERSION,
    score,
    tier: tierFor(score),
    headline: buildHeadline(ids, docsOnly, stats),
    stats,
    signals,
    checklist: buildChecklist(ids, docsOnly),
    testGaps: buildTestGaps(files, codeFiles, activeTestFiles, deletedTests),
    files: files.map(asFileChange),
    aiHandoff: {
      goodFor: [
        "Turning a long diff into reviewer-sized chunks",
        "Drafting the questions a reviewer should ask",
        "Pointing at files whose changes look inconsistent",
        "Explaining unfamiliar code paths in plain language",
      ],
      notFor: [
        "Deciding whether the code is correct",
        "Approving or blocking a merge",
        "Certifying security or performance",
        "Replacing a regression test",
        "Knowing runtime behaviour it cannot observe",
      ],
    },
    meta: {
      diffBytes: raw.length,
      parseWarnings: warnings,
    },
  };

  return report;
}
