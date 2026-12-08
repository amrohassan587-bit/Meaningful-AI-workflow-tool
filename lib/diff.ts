import type { FileChange, FileFlag } from "./types";

export interface ParsedFile extends FileChange {
  /** Added lines, capped. Used by the analyzer to scan content; never sent to the client. */
  addedLines: string[];
}

export interface ParseResult {
  files: ParsedFile[];
  warnings: string[];
}

const MAX_ADDED_LINES_PER_FILE = 4000;

const LANGUAGE_BY_EXT: Record<string, string> = {
  ts: "TypeScript",
  tsx: "TypeScript",
  mts: "TypeScript",
  cts: "TypeScript",
  js: "JavaScript",
  jsx: "JavaScript",
  mjs: "JavaScript",
  cjs: "JavaScript",
  py: "Python",
  rb: "Ruby",
  go: "Go",
  rs: "Rust",
  java: "Java",
  kt: "Kotlin",
  kts: "Kotlin",
  swift: "Swift",
  php: "PHP",
  cs: "C#",
  cpp: "C++",
  cc: "C++",
  cxx: "C++",
  c: "C",
  h: "C/C++",
  hpp: "C/C++",
  css: "CSS",
  scss: "SCSS",
  sass: "SCSS",
  less: "LESS",
  html: "HTML",
  htm: "HTML",
  md: "Markdown",
  mdx: "Markdown",
  rst: "Documentation",
  txt: "Documentation",
  adoc: "Documentation",
  sql: "SQL",
  json: "JSON",
  jsonc: "JSON",
  yml: "YAML",
  yaml: "YAML",
  toml: "TOML",
  ini: "Config",
  sh: "Shell",
  bash: "Shell",
  zsh: "Shell",
  ps1: "PowerShell",
  tf: "Terraform",
  tfvars: "Terraform",
  vue: "Vue",
  svelte: "Svelte",
  graphql: "GraphQL",
  gql: "GraphQL",
  prisma: "Prisma",
  proto: "Protobuf",
  lock: "Lockfile",
  ipynb: "Notebook",
  xml: "XML",
};

const LOCKFILES = new Set([
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lockb",
  "bun.lock",
  "poetry.lock",
  "cargo.lock",
  "go.sum",
  "gemfile.lock",
  "composer.lock",
  "uv.lock",
  "pipfile.lock",
]);

const DEPENDENCY_FILES = new Set([
  "package.json",
  "requirements.txt",
  "pyproject.toml",
  "pipfile",
  "go.mod",
  "cargo.toml",
  "gemfile",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "composer.json",
  "setup.py",
  "setup.cfg",
  "environment.yml",
]);

const TEST_PATH_RE =
  /(^|\/)(tests?|__tests__|spec|specs|e2e|cypress|playwright)\//i;
const TEST_FILE_RE = /\.(test|spec)\.[^/]+$/i;
const TEST_SUFFIX_RE = /_(test|spec)\.(go|py|rb|exs)$/i;
const TEST_CLASS_RE = /Test\.(java|kt|scala)$/;

const MIGRATION_RE = /(^|\/)(migrations?|alembic|db\/migrate|flyway)\//i;
const MIGRATION_EXT_RE = /\.sql$/i;

const SENSITIVE_RE =
  /(^|\/)(auth|authn|authz|security|middleware|session|sessions|oauth|jwt|crypto|payments?|billing|stripe|permissions?)\b/i;

const INFRA_RE =
  /(^|\/)(dockerfile|docker-compose[^/]*\.ya?ml|k8s\/|helm\/|terraform\/|infra\/|nginx[^/]*\.conf|\.github\/workflows\/)/i;
const INFRA_EXT_RE = /\.tf$/i;

const DEPLOY_RE =
  /(^|\/)\.github\/workflows\/|(^|\/)dockerfile$|docker-compose/i;

const BINARY_RE = /^Binary files .* differ$/m;

function cleanPath(value: string): string {
  const withoutTab = value.split("\t")[0].trim();
  if (!withoutTab || withoutTab === "/dev/null") return "";
  const unquoted = withoutTab.replace(/^"(.*)"$/, "$1");
  return unquoted.replace(/^(a|b)\//, "");
}

function basename(path: string): string {
  const parts = path.split("/");
  return parts[parts.length - 1] ?? path;
}

function languageFor(path: string): string {
  const base = basename(path);
  const ext = base.includes(".") ? base.split(".").pop()?.toLowerCase() ?? "" : "";
  if (ext && LANGUAGE_BY_EXT[ext]) return LANGUAGE_BY_EXT[ext];
  if (base.toLowerCase() === "dockerfile") return "Docker";
  if (base.toLowerCase() === "makefile") return "Makefile";
  if (ext) return ext.toUpperCase();
  return "Text";
}

function isTestPath(path: string): boolean {
  return (
    TEST_PATH_RE.test(path) ||
    TEST_FILE_RE.test(path) ||
    TEST_SUFFIX_RE.test(path) ||
    TEST_CLASS_RE.test(path)
  );
}

export function isDocFile(file: Pick<FileChange, "path" | "language">): boolean {
  if (file.language === "Markdown" || file.language === "Documentation") return true;
  return /(^|\/)(docs?|documentation)\//i.test(file.path);
}

export function flagsFor(path: string): FileFlag[] {
  const flags: FileFlag[] = [];
  const base = basename(path).toLowerCase();
  if (isTestPath(path)) flags.push("test");
  if (LOCKFILES.has(base)) flags.push("lockfile");
  if (DEPENDENCY_FILES.has(base)) flags.push("dependency");
  if (MIGRATION_RE.test(path) || MIGRATION_EXT_RE.test(path)) flags.push("migration");
  if (INFRA_RE.test(path) || INFRA_EXT_RE.test(path)) flags.push("infra");
  if (DEPLOY_RE.test(path)) flags.push("deploy");
  if (SENSITIVE_RE.test(path)) flags.push("sensitive");
  return flags;
}

function splitIntoBlocks(text: string): string[][] {
  const lines = text.split(/\r?\n/);
  const starts: number[] = [];
  lines.forEach((line, index) => {
    if (line.startsWith("diff --git ")) starts.push(index);
  });

  if (starts.length > 0) {
    return starts.map((start, index) =>
      lines.slice(start, index + 1 < starts.length ? starts[index + 1] : lines.length),
    );
  }

  // Plain unified diff without `diff --git` headers: group on `--- ` / `+++ ` pairs.
  const blocks: string[][] = [];
  let current: string[] | null = null;
  for (let i = 0; i < lines.length; i += 1) {
    if (
      lines[i].startsWith("--- ") &&
      i + 1 < lines.length &&
      lines[i + 1].startsWith("+++ ")
    ) {
      if (current) blocks.push(current);
      current = [lines[i], lines[i + 1]];
      i += 1;
      continue;
    }
    if (current) current.push(lines[i]);
  }
  if (current) blocks.push(current);
  return blocks;
}

function parseHeaderPaths(header: string): { oldPath: string; newPath: string } {
  const rest = header.slice("diff --git ".length);
  const marker = " b/";
  const splitAt = rest.lastIndexOf(marker);
  if (splitAt <= 0) {
    const single = cleanPath(rest);
    return { oldPath: single, newPath: single };
  }
  return {
    oldPath: cleanPath(rest.slice(0, splitAt)),
    newPath: cleanPath(rest.slice(splitAt + 1)),
  };
}

export function parseDiff(raw: string): ParseResult {
  const warnings: string[] = [];
  const files: ParsedFile[] = [];

  for (const block of splitIntoBlocks(raw)) {
    if (!block.length) continue;

    const header = block.find((line) => line.startsWith("diff --git "));
    const plusHeader = block.find((line) => line.startsWith("+++ "));
    const minusHeader = block.find((line) => line.startsWith("--- "));

    let oldPath = "";
    let newPath = "";

    if (header) {
      const paths = parseHeaderPaths(header);
      oldPath = paths.oldPath;
      newPath = paths.newPath;
    }

    const plusPath = plusHeader ? cleanPath(plusHeader.slice(4)) : "";
    const minusPath = minusHeader ? cleanPath(minusHeader.slice(4)) : "";

    if (plusPath) newPath = plusPath;
    if (minusPath) oldPath = minusPath;

    const renameFrom = block.find((line) => line.startsWith("rename from "));
    const renameTo = block.find((line) => line.startsWith("rename to "));
    if (renameFrom && renameTo) {
      oldPath = renameFrom.slice("rename from ".length).trim();
      newPath = renameTo.slice("rename to ".length).trim();
    }

    const isBinary = BINARY_RE.test(block.join("\n")) || block.includes("GIT binary patch");

    // Deleted files have no `+++` target; added files have no `---` source.
    if (!newPath && oldPath) newPath = oldPath;
    if (!newPath) {
      warnings.push("Skipped a diff block with no resolvable file path.");
      continue;
    }

    let status: FileChange["status"] = "modified";
    if (isBinary) status = "binary";
    else if (block.some((line) => line.startsWith("new file mode"))) status = "added";
    else if (block.some((line) => line.startsWith("deleted file mode"))) status = "deleted";
    else if (renameFrom && renameTo) status = "renamed";

    if (plusPath === "" && minusPath !== "") status = "deleted";
    if (minusPath === "" && plusPath !== "" && status !== "binary") status = "added";

    let additions = 0;
    let deletions = 0;
    const addedLines: string[] = [];
    let inHunk = false;

    for (const line of block) {
      if (line.startsWith("@@")) {
        inHunk = true;
        continue;
      }
      if (!inHunk) continue;
      if (line.startsWith("+++") || line.startsWith("---")) continue;
      if (line.startsWith("+")) {
        additions += 1;
        if (addedLines.length < MAX_ADDED_LINES_PER_FILE) {
          addedLines.push(line.slice(1));
        }
      } else if (line.startsWith("-")) {
        deletions += 1;
      }
    }

    const changedPath = newPath || oldPath;
    files.push({
      path: changedPath,
      oldPath: oldPath && oldPath !== newPath ? oldPath : undefined,
      status,
      additions,
      deletions,
      language: languageFor(changedPath),
      flags: flagsFor(changedPath),
      addedLines,
    });
  }

  if (!files.length && raw.trim()) {
    warnings.push(
      "No file changes were recognised. Jarvis expects a git diff or a unified diff with @@ hunks.",
    );
  }

  return { files, warnings };
}
