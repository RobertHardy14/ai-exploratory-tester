/** A single recorded step within a user flow, mapped to a Playwright action. */
export interface FlowStep {
  action: "navigate" | "click" | "type";
  /** Role of the target element, e.g. "button", "textbox", "link". */
  role?: string;
  /** Accessible name/label of the target element. */
  name?: string;
  /** Value typed (for `type` actions). Redacted in specs if it looks secret. */
  value?: string;
  /** URL (for `navigate` actions). */
  url?: string;
}

/** A completed user journey the agent judged worth a generated spec. */
export interface RecordedFlow {
  name: string;
  description: string;
  steps: FlowStep[];
  /** Optional assertion hints the agent noticed (e.g. text expected on success). */
  expectations: string[];
}

export type Severity = "high" | "medium" | "low" | "info";

/** A bug / anomaly the agent or the passive listeners observed. */
export interface Finding {
  severity: Severity;
  title: string;
  detail: string;
  url: string;
  /** Where this came from: the model, or a passive browser listener. */
  source: "agent" | "console" | "network" | "pageerror";
}
