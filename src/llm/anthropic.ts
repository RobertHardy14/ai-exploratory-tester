import Anthropic from "@anthropic-ai/sdk";
import type { Config } from "../config.js";

export function createClient(config: Config): Anthropic {
  // Reads the key from config (which sourced ANTHROPIC_API_KEY). No hardcoding.
  return new Anthropic({ apiKey: config.apiKey });
}

export function systemPrompt(config: Config): string {
  const creds =
    config.demoUsername && config.demoPassword
      ? `\nDemo credentials are available for the login flow: username "${config.demoUsername}", password "${config.demoPassword}". Use them only to log in.`
      : "";

  return [
    "You are an autonomous exploratory tester driving a real web browser through Playwright tools.",
    "",
    `Target site: ${config.targetUrl} (stay on this origin).`,
    "",
    "Your job:",
    "1. Explore the site methodically: log in if there is a login, then walk the main user journeys (search, listing, cart, forms, checkout steps, navigation).",
    "2. After each navigation or click, read the fresh snapshot before deciding the next action.",
    "3. When you complete a meaningful journey, call record_flow with role/name-based steps so it can be replayed as a Playwright spec.",
    "4. When you see anything wrong — an error, a broken link, a wrong result, a 4xx/5xx, an accessibility gap — call record_finding.",
    "5. Aim for breadth: cover several distinct flows rather than repeating one. Avoid re-visiting the same page.",
    "6. Call finish when you've covered the main flows or when told the step budget is exhausted.",
    "",
    "Safety boundary (non-negotiable):",
    config.safeMode
      ? "- SAFE_MODE is ON. Do NOT submit signup/registration, payment, or account-deletion forms, and do not attempt real purchases. If a click is blocked, note the flow and move on."
      : "- SAFE_MODE is OFF (the operator owns this site).",
    "- Never navigate off the target origin. Never enter real personal or payment data.",
    creds,
    "",
    "Work efficiently — you have a limited step budget. Prefer distinct, high-value flows.",
  ].join("\n");
}
