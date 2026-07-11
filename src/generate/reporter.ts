import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Config } from "../config.js";
import type { Finding, RecordedFlow, Severity } from "../types.js";

const OUT = path.resolve("generated/bug-report.md");

const ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2, info: 3 };
const ICON: Record<Severity, string> = {
  high: "🔴",
  medium: "🟠",
  low: "🟡",
  info: "🔵",
};

export async function writeReport(
  findings: Finding[],
  flows: RecordedFlow[],
  visited: Set<string>,
  config: Config,
): Promise<string> {
  await mkdir(path.dirname(OUT), { recursive: true });

  const sorted = [...findings].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  const counts = sorted.reduce<Record<string, number>>((acc, f) => {
    acc[f.severity] = (acc[f.severity] ?? 0) + 1;
    return acc;
  }, {});

  const lines: string[] = [
    "# Exploratory Test Report",
    "",
    `- **Target:** ${config.targetUrl}`,
    `- **Generated:** ${new Date().toISOString()}`,
    `- **Model:** ${config.model}`,
    `- **Pages visited:** ${visited.size}`,
    `- **Flows captured:** ${flows.length}`,
    `- **Findings:** ${sorted.length} (` +
      (["high", "medium", "low", "info"] as Severity[])
        .filter((s) => counts[s])
        .map((s) => `${counts[s]} ${s}`)
        .join(", ") +
      ")",
    "",
    "## Findings",
    "",
  ];

  if (sorted.length === 0) {
    lines.push("_No issues recorded during this exploration._", "");
  } else {
    for (const f of sorted) {
      lines.push(
        `### ${ICON[f.severity]} ${f.severity.toUpperCase()} — ${f.title}`,
        "",
        `- **URL:** ${f.url}`,
        `- **Source:** ${f.source}`,
        "",
        f.detail,
        "",
      );
    }
  }

  lines.push("## Flows captured", "");
  if (flows.length === 0) {
    lines.push("_No flows recorded._", "");
  } else {
    for (const flow of flows) {
      lines.push(`- **${flow.name}** — ${flow.description} (${flow.steps.length} steps)`);
    }
    lines.push("");
  }

  lines.push("## Pages visited", "");
  for (const url of visited) lines.push(`- ${url}`);
  lines.push("");

  const content = lines.join("\n");
  await writeFile(OUT, content, "utf8");
  return OUT;
}
