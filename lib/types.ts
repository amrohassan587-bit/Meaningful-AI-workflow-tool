export type RiskTier = "low" | "moderate" | "high" | "critical";

export type FileStatus = "added" | "modified" | "deleted" | "renamed" | "binary";

export type FileFlag =
  | "test"
  | "lockfile"
  | "dependency"
  | "migration"
  | "infra"
  | "deploy"
  | "sensitive";

export interface FileChange {
  path: string;
  oldPath?: string;
  status: FileStatus;
  additions: number;
  deletions: number;
  language: string;
  flags: FileFlag[];
}

export type SignalCategory = "scope" | "security" | "ops" | "quality";

export interface RiskSignal {
  id: string;
  label: string;
  detail: string;
  weight: number;
  category: SignalCategory;
  files: string[];
}

export interface ChecklistItem {
  id: string;
  text: string;
  why: string;
  group: "must" | "should" | "nice";
}

export interface DiffStats {
  filesChanged: number;
  codeFiles: number;
  testFiles: number;
  additions: number;
  deletions: number;
  changedLines: number;
}

export interface AiHandoff {
  goodFor: string[];
  notFor: string[];
}

export interface AnalysisReport {
  engine: string;
  score: number;
  tier: RiskTier;
  headline: string;
  stats: DiffStats;
  signals: RiskSignal[];
  checklist: ChecklistItem[];
  testGaps: string[];
  files: FileChange[];
  aiHandoff: AiHandoff;
  meta: {
    diffBytes: number;
    parseWarnings: string[];
  };
}

export interface AiReview {
  summary: string;
  questions: string[];
  callouts: { file: string; note: string }[];
  confidence: "low" | "medium" | "high";
}
