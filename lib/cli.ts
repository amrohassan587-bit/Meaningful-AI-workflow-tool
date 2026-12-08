import type { AnalysisReport, RiskTier } from "./types";

export const TIERS: RiskTier[] = ["low", "moderate", "high", "critical"];

export function isTier(value: string): value is RiskTier {
  return (TIERS as string[]).includes(value);
}

/** True when the report's tier is at or above the failing threshold. */
export function shouldFail(report: AnalysisReport, failOn: RiskTier): boolean {
  return TIERS.indexOf(report.tier) >= TIERS.indexOf(failOn);
}

export function formatReport(
  report: AnalysisReport,
  options: { failOn: RiskTier; source: string },
): string {
  const { stats } = report;
  const lines: string[] = [
    `Jarvis · ${report.engine}`,
    `${report.tier.toUpperCase()} ${report.score}/100 — ${
      shouldFail(report, options.failOn)
        ? `fails the gate (--fail-on ${options.failOn})`
        : `passes the gate (--fail-on ${options.failOn})`
    }`,
    report.headline,
    `${stats.filesChanged} files · +${stats.additions} −${stats.deletions} · ${stats.codeFiles} source · ${stats.testFiles} test`,
  ];

  if (report.signals.length) {
    lines.push("", "Signals");
    for (const signal of report.signals) {
      lines.push(
        `  [${signal.category}] ${signal.label} (+${signal.weight}) — ${signal.detail}`,
      );
    }
  } else {
    lines.push("", "Signals", "  none");
  }

  const must = report.checklist.filter((item) => item.group === "must");
  if (must.length) {
    lines.push("", "Must check before merge");
    for (const item of must) lines.push(`  • ${item.text}`);
  }

  if (report.testGaps.length) {
    lines.push("", "Test gaps");
    for (const gap of report.testGaps) lines.push(`  - ${gap}`);
  }

  lines.push(
    "",
    `Source: ${options.source} · human decides; this is a review aid, not a verdict.`,
  );

  return lines.join("\n");
}
