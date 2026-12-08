#!/usr/bin/env node
import { readFileSync } from "node:fs";

import { analyzeDiff, AnalysisError } from "../lib/analyze";
import { formatReport, isTier, shouldFail, TIERS } from "../lib/cli";
import type { RiskTier } from "../lib/types";

const USAGE = `Usage: jarvis review [--file <path>] [--fail-on <tier>] [--json]

Reads a unified/git diff from stdin unless --file is given.

  --fail-on low|moderate|high|critical  exit 1 at or above this tier (default: high)
  --json                               print the full report as JSON
  --file <path>                        read the diff from a file instead of stdin

Exit codes: 0 pass · 1 risk threshold met · 2 bad input.`;

interface Options {
  file?: string;
  failOn: RiskTier;
  json: boolean;
}

function parseArgs(argv: string[]): Options | null {
  const options: Options = { failOn: "high", json: false };
  let index = 0;
  if (argv[0] === "review") index = 1;
  for (; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") return null;
    if (arg === "--json") {
      options.json = true;
    } else if (arg === "--fail-on") {
      const value = argv[index + 1] ?? "";
      if (!isTier(value)) {
        throw new Error(`--fail-on must be one of: ${TIERS.join(", ")}`);
      }
      options.failOn = value;
      index += 1;
    } else if (arg === "--file") {
      const value = argv[index + 1];
      if (!value) throw new Error("--file needs a path");
      options.file = value;
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

function readStdin(): string {
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

function main(argv: string[]): number {
  let options: Options | null;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error((error as Error).message);
    console.error(USAGE);
    return 2;
  }
  if (!options) {
    console.log(USAGE);
    return 0;
  }

  const source = options.file ? options.file : "stdin";
  const diff = options.file ? readFileSync(options.file, "utf8") : readStdin();
  if (!diff.trim()) {
    console.error("No diff on input. Pipe `git diff` or pass --file.");
    return 2;
  }

  try {
    const report = analyzeDiff(diff);
    console.log(
      options.json
        ? JSON.stringify(report, null, 2)
        : formatReport(report, { failOn: options.failOn, source }),
    );
    return shouldFail(report, options.failOn) ? 1 : 0;
  } catch (error) {
    if (error instanceof AnalysisError) {
      console.error(`Cannot analyze this diff: ${error.message}`);
      return 2;
    }
    throw error;
  }
}

process.exitCode = main(process.argv.slice(2));
