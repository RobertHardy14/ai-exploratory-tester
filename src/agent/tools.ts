import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
// The SDK's betaZodTool targets Zod v4 internals; import the matching build.
import { z } from "zod/v4";
import type { Session } from "./session.js";
import type { Snapshot } from "../browser/driver.js";
import type { Severity } from "../types.js";

/** Verbs that, when SAFE_MODE is on, must not be submitted on a live site. */
const RISKY_SUBMIT =
  /(sign[\s-]?up|register|create account|delete|remove account|\bpay\b|purchase|place order|buy now|complete (your )?order|subscribe|confirm (and )?(pay|order))/i;

function renderSnapshot(snap: Snapshot): string {
  const lines = [
    `URL: ${snap.url}`,
    `TITLE: ${snap.title}`,
    "",
    "INTERACTIVE ELEMENTS (use the ref with click/type_text):",
    ...snap.interactive.map((n) => `  ${n.ref}  [${n.role}] "${n.name}"`),
    "",
    "PAGE OUTLINE:",
    snap.outline,
  ];
  return lines.join("\n");
}

/**
 * Build the tool set the model drives the browser with. Every tool closes over
 * the shared Session, enforces the budget, and (for click/type) re-perceives
 * the page so the model always gets fresh refs.
 */
export function buildTools(session: Session) {
  const budgetExceeded = (): boolean =>
    session.steps >= session.config.maxSteps || session.finished;

  const budgetNotice = (): string =>
    `Step budget reached (${session.config.maxSteps} steps). Call finish now.`;

  const getSnapshot = betaZodTool({
    name: "get_snapshot",
    description:
      "Return the current page as an accessibility snapshot: URL, title, the list of interactive elements (each with a ref id), and a text outline. Call this first, and again after any navigation or click to refresh element refs.",
    inputSchema: z.object({}),
    run: async () => {
      session.absorbPassive();
      const snap = await session.driver.snapshot();
      session.visitedUrls.add(snap.url);
      return renderSnapshot(snap);
    },
  });

  const navigate = betaZodTool({
    name: "navigate",
    description:
      "Navigate to a URL (absolute or relative to the target). Only same-origin URLs are allowed. Returns the new page snapshot.",
    inputSchema: z.object({
      url: z.string().describe("Absolute or site-relative URL to open."),
    }),
    run: async ({ url }) => {
      if (budgetExceeded()) return budgetNotice();
      session.steps++;
      if (!session.driver.isSameOrigin(url)) {
        return `Refused: "${url}" is outside the target origin ${session.config.targetOrigin}. Navigation is restricted to the target site.`;
      }
      await session.driver.navigate(url);
      session.absorbPassive();
      const snap = await session.driver.snapshot();
      session.visitedUrls.add(snap.url);
      return renderSnapshot(snap);
    },
  });

  const click = betaZodTool({
    name: "click",
    description:
      "Click an interactive element by its ref (from the latest snapshot). Returns the resulting page snapshot.",
    inputSchema: z.object({
      ref: z.string().describe("The ref id of the element, e.g. 'e3'."),
    }),
    run: async ({ ref }) => {
      if (budgetExceeded()) return budgetNotice();
      session.steps++;
      let target;
      try {
        target = session.driver.describeRef(ref);
      } catch (err) {
        return String(err instanceof Error ? err.message : err);
      }
      if (session.config.safeMode && RISKY_SUBMIT.test(target.name)) {
        return `Blocked by SAFE_MODE: refusing to click "${target.name}" — it looks like a signup / payment / account-deletion submit. Explore up to this point but do not submit. (Set SAFE_MODE=false only for a site you own.)`;
      }
      try {
        await session.driver.click(ref);
      } catch (err) {
        return `Click failed: ${err instanceof Error ? err.message : String(err)}`;
      }
      session.absorbPassive();
      const snap = await session.driver.snapshot();
      session.visitedUrls.add(snap.url);
      return renderSnapshot(snap);
    },
  });

  const typeText = betaZodTool({
    name: "type_text",
    description:
      "Type a value into a textbox/searchbox element by its ref. Returns the resulting page snapshot.",
    inputSchema: z.object({
      ref: z.string().describe("The ref id of the input element."),
      value: z.string().describe("The text to enter."),
    }),
    run: async ({ ref, value }) => {
      if (budgetExceeded()) return budgetNotice();
      session.steps++;
      try {
        await session.driver.type(ref, value);
      } catch (err) {
        return `Type failed: ${err instanceof Error ? err.message : String(err)}`;
      }
      session.absorbPassive();
      const snap = await session.driver.snapshot();
      return renderSnapshot(snap);
    },
  });

  const recordFlow = betaZodTool({
    name: "record_flow",
    description:
      "Record a completed, meaningful user journey worth a generated Playwright spec (e.g. 'login', 'add item to cart', 'checkout'). Describe each step by the element's role and accessible name so it can be replayed with getByRole/getByLabel.",
    inputSchema: z.object({
      name: z
        .string()
        .describe("Short kebab-or-space name, e.g. 'successful login'."),
      description: z.string().describe("One sentence on what the flow verifies."),
      steps: z
        .array(
          z.object({
            action: z.enum(["navigate", "click", "type"]),
            role: z.string().optional().describe("Element role for click/type."),
            name: z.string().optional().describe("Accessible name for click/type."),
            value: z.string().optional().describe("Value for type actions."),
            url: z.string().optional().describe("URL for navigate actions."),
          }),
        )
        .describe("Ordered steps of the journey."),
      expectations: z
        .array(z.string())
        .describe("Observable results that prove success, e.g. text or URL seen."),
    }),
    run: async (flow) => {
      session.recordFlow(flow);
      return `Recorded flow "${flow.name}" (${flow.steps.length} steps). Continue exploring other flows or call finish.`;
    },
  });

  const recordFinding = betaZodTool({
    name: "record_finding",
    description:
      "Log a bug, broken behavior, or notable anomaly you observed (e.g. wrong result, error message, broken link, accessibility gap).",
    inputSchema: z.object({
      severity: z.enum(["high", "medium", "low", "info"]),
      title: z.string().describe("Short summary of the issue."),
      detail: z.string().describe("What you saw, and how to reproduce it."),
    }),
    run: async ({ severity, title, detail }) => {
      session.recordFinding({
        severity: severity as Severity,
        title,
        detail,
        url: session.driver.currentUrl(),
        source: "agent",
      });
      return `Recorded ${severity} finding: "${title}".`;
    },
  });

  const finish = betaZodTool({
    name: "finish",
    description:
      "End the exploration. Call this once you have covered the main flows or when told the budget is exhausted.",
    inputSchema: z.object({
      reason: z.string().describe("Why you're stopping / what you covered."),
    }),
    run: async ({ reason }) => {
      session.finished = true;
      session.finishReason = reason;
      return "Exploration finished.";
    },
  });

  return [getSnapshot, navigate, click, typeText, recordFlow, recordFinding, finish];
}
