import type { Config } from "../config.js";
import { Driver } from "../browser/driver.js";
import { createClient, systemPrompt } from "../llm/anthropic.js";
import { buildTools } from "./tools.js";
import { Session } from "./session.js";

/**
 * Runs one exploration: drives the Claude tool-runner over the Playwright tools
 * until the model finishes or the step/time budget is exhausted, then returns
 * the accumulated session (flows + findings) for the generators.
 */
export async function explore(config: Config): Promise<Session> {
  const driver = new Driver(config);
  await driver.launch();

  const session = new Session(driver, config);
  const client = createClient(config);
  const tools = buildTools(session);

  const deadline = Date.now() + config.maxMinutes * 60_000;

  try {
    // Land on the target and hand the model the first snapshot up front.
    await driver.navigate(config.targetUrl);
    session.absorbPassive();
    const first = await driver.snapshot();
    session.visitedUrls.add(first.url);

    // Adaptive thinking + high effort are valid for opus-4-8 at the API, but this
    // SDK build's types predate both fields — pass them via a spread so the
    // excess-property check doesn't reject them (they serialize into the body).
    const tuning = {
      thinking: { type: "adaptive" },
      output_config: { effort: "high" },
    } as Record<string, unknown>;

    const runner = client.beta.messages.toolRunner({
      model: config.model,
      max_tokens: 16000,
      ...tuning,
      system: systemPrompt(config),
      tools,
      messages: [
        {
          role: "user",
          content: [
            "Begin exploring. Here is the initial page:",
            "",
            `URL: ${first.url}`,
            `TITLE: ${first.title}`,
            "",
            "INTERACTIVE ELEMENTS:",
            ...first.interactive.map((n) => `  ${n.ref}  [${n.role}] "${n.name}"`),
            "",
            "PAGE OUTLINE:",
            first.outline,
          ].join("\n"),
        },
      ],
    });

    for await (const message of runner) {
      // Surface the model's narration as it works.
      for (const block of message.content) {
        if (block.type === "text" && block.text.trim()) {
          console.log(`\n[agent] ${block.text.trim()}`);
        }
      }

      if (session.finished) break;
      if (session.steps >= config.maxSteps) {
        console.log(`\n[explorer] step budget (${config.maxSteps}) reached — stopping.`);
        break;
      }
      if (Date.now() > deadline) {
        console.log(`\n[explorer] time budget (${config.maxMinutes}m) reached — stopping.`);
        break;
      }
    }

    // Fold in anything the passive listeners caught at the very end.
    session.absorbPassive();
  } finally {
    await driver.close();
  }

  return session;
}
