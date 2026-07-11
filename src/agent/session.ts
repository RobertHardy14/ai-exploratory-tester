import type { Driver } from "../browser/driver.js";
import type { Config } from "../config.js";
import type { Finding, RecordedFlow } from "../types.js";

/**
 * Shared, mutable state the agent's tools read and write. The explorer owns one
 * of these per run; tools close over it. Keeps all side effects in one place.
 */
export class Session {
  readonly flows: RecordedFlow[] = [];
  readonly findings: Finding[] = [];
  readonly visitedUrls = new Set<string>();

  finished = false;
  finishReason = "";
  steps = 0;

  constructor(
    readonly driver: Driver,
    readonly config: Config,
  ) {}

  recordFlow(flow: RecordedFlow): void {
    this.flows.push(flow);
  }

  recordFinding(finding: Finding): void {
    // De-dupe by title+url so the report isn't flooded by repeats.
    const key = `${finding.title}::${finding.url}`;
    if (!this.findings.some((f) => `${f.title}::${f.url}` === key)) {
      this.findings.push(finding);
    }
  }

  /** Pull anything the passive browser listeners saw into the findings list. */
  absorbPassive(): void {
    for (const f of this.driver.drainPassiveFindings()) this.recordFinding(f);
  }
}
