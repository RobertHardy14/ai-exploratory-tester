import * as dotenv from "dotenv";

dotenv.config();

export interface Config {
  apiKey: string;
  model: string;
  targetUrl: string;
  targetOrigin: string;
  maxSteps: number;
  maxMinutes: number;
  safeMode: boolean;
  demoUsername: string | undefined;
  demoPassword: string | undefined;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `Missing required environment variable ${name}. Copy .env.example to .env and fill it in.`,
    );
  }
  return value;
}

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (Number.isNaN(parsed)) {
    throw new Error(`Environment variable ${name} must be a number, got "${raw}".`);
  }
  return parsed;
}

export function loadConfig(): Config {
  const targetUrl = process.env.TARGET_URL ?? "https://www.saucedemo.com";

  let targetOrigin: string;
  try {
    targetOrigin = new URL(targetUrl).origin;
  } catch {
    throw new Error(`TARGET_URL is not a valid URL: "${targetUrl}"`);
  }

  return {
    apiKey: required("ANTHROPIC_API_KEY"),
    model: process.env.MODEL ?? "claude-opus-4-8",
    targetUrl,
    targetOrigin,
    maxSteps: num("MAX_STEPS", 40),
    maxMinutes: num("MAX_MINUTES", 8),
    // Defaults ON — only disabled by an explicit SAFE_MODE=false.
    safeMode: (process.env.SAFE_MODE ?? "true").toLowerCase() !== "false",
    demoUsername: process.env.DEMO_USERNAME,
    demoPassword: process.env.DEMO_PASSWORD,
  };
}
