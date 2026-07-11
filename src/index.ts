import { loadConfig } from "./config.js";
import { explore } from "./agent/explorer.js";
import { writeSpecs } from "./generate/spec-writer.js";
import { writeReport } from "./generate/reporter.js";

async function main(): Promise<void> {
  const config = loadConfig();

  console.log("AI Exploratory Tester");
  console.log(`  target:   ${config.targetUrl}`);
  console.log(`  model:    ${config.model}`);
  console.log(`  budget:   ${config.maxSteps} steps / ${config.maxMinutes} min`);
  console.log(`  safeMode: ${config.safeMode}`);
  console.log("");

  const session = await explore(config);

  console.log("\n--- Exploration complete ---");
  if (session.finishReason) console.log(`reason: ${session.finishReason}`);
  console.log(`steps taken: ${session.steps}`);
  console.log(`flows: ${session.flows.length}  findings: ${session.findings.length}`);

  const specs = await writeSpecs(session.flows, config);
  const report = await writeReport(
    session.findings,
    session.flows,
    session.visitedUrls,
    config,
  );

  console.log("\nGenerated:");
  for (const s of specs) console.log(`  spec: ${s.file}`);
  console.log(`  report: ${report}`);
  console.log("\nRun the generated suite with:  npm test");
}

main().catch((err) => {
  console.error("\nFatal:", err instanceof Error ? err.message : err);
  process.exit(1);
});
