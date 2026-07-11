import { chromium, type Browser, type Page } from "playwright";
import type { Config } from "../config.js";
import type { Finding } from "../types.js";

/** One interactive node in the snapshot the agent perceives. */
export interface SnapshotNode {
  ref: string;
  role: string;
  name: string;
}

export interface Snapshot {
  url: string;
  title: string;
  /** Interactive, agent-addressable elements (buttons, links, inputs, ...). */
  interactive: SnapshotNode[];
  /** A compact text outline of the page for context. */
  outline: string;
}

const INTERACTIVE_ROLES = new Set([
  "button",
  "link",
  "textbox",
  "checkbox",
  "radio",
  "combobox",
  "menuitem",
  "tab",
  "switch",
  "searchbox",
  "option",
  "slider",
  "spinbutton",
]);

/**
 * Thin Playwright wrapper. It exposes exactly the operations the agent's tools
 * need, keeps a stable ref→locator map per page, and passively records browser
 * errors so bugs surface even when the model doesn't notice them.
 */
export class Driver {
  private browser!: Browser;
  private page!: Page;
  private refMap = new Map<string, { role: string; name: string }>();
  private passiveFindings: Finding[] = [];

  constructor(private config: Config) {}

  async launch(): Promise<void> {
    this.browser = await chromium.launch({ headless: true });
    const context = await this.browser.newContext({ baseURL: this.config.targetUrl });
    this.page = await context.newPage();
    this.wireListeners();
  }

  private wireListeners(): void {
    this.page.on("console", (msg) => {
      if (msg.type() === "error") {
        this.passiveFindings.push({
          severity: "medium",
          title: "Console error",
          detail: msg.text().slice(0, 500),
          url: this.page.url(),
          source: "console",
        });
      }
    });

    this.page.on("pageerror", (err) => {
      this.passiveFindings.push({
        severity: "high",
        title: "Uncaught page error",
        detail: `${err.name}: ${err.message}`.slice(0, 500),
        url: this.page.url(),
        source: "pageerror",
      });
    });

    this.page.on("response", (res) => {
      const status = res.status();
      // Only flag failures from the target itself — third-party telemetry/CDN
      // errors are noise, not bugs in the app under test.
      if (status >= 400 && this.isSameOrigin(res.url())) {
        this.passiveFindings.push({
          severity: status >= 500 ? "high" : "low",
          title: `HTTP ${status} response`,
          detail: `${res.request().method()} ${res.url()}`.slice(0, 500),
          url: this.page.url(),
          source: "network",
        });
      }
    });
  }

  /** Drain findings collected by passive listeners since the last call. */
  drainPassiveFindings(): Finding[] {
    const drained = this.passiveFindings;
    this.passiveFindings = [];
    return drained;
  }

  currentUrl(): string {
    return this.page.url();
  }

  isSameOrigin(url: string): boolean {
    try {
      return new URL(url, this.config.targetUrl).origin === this.config.targetOrigin;
    } catch {
      return false;
    }
  }

  async navigate(url: string): Promise<void> {
    const absolute = new URL(url, this.config.targetUrl).toString();
    await this.page.goto(absolute, { waitUntil: "domcontentloaded" });
  }

  /**
   * Build the accessibility snapshot via Playwright's `ariaSnapshot` (the modern
   * replacement for the removed `page.accessibility` API). Each interactive line
   * gets a stable `ref` (role + accessible name) the agent's tools resolve back
   * to a locator via getByRole — the same role/name basis the generated specs use.
   */
  async snapshot(): Promise<Snapshot> {
    await this.page
      .waitForLoadState("networkidle", { timeout: 3000 })
      .catch(() => {
        /* best-effort settle */
      });

    // YAML aria tree, e.g. lines like: `- button "Login"` / `- textbox "Username"`.
    const yaml = await this.page.locator("body").ariaSnapshot();
    this.refMap.clear();
    const interactive: SnapshotNode[] = [];
    const outlineLines: string[] = [];

    // Match `<indent>- <role> "<name>"` (name optional). Attributes like
    // `[level=1]` or a trailing `:` value are ignored for interactivity.
    const lineRe = /^(\s*)-\s+([a-zA-Z]+)(?:\s+"((?:[^"\\]|\\.)*)")?/;
    let counter = 0;

    for (const raw of yaml.split("\n")) {
      const m = lineRe.exec(raw);
      if (!m) continue;
      const [, indent, role, rawName] = m;
      const name = (rawName ?? "").replace(/\\"/g, '"').trim();

      if (name) {
        outlineLines.push(`${"  ".repeat(Math.min(indent.length / 2, 6))}${role}: ${name}`);
      }
      if (INTERACTIVE_ROLES.has(role) && name) {
        const ref = `e${counter++}`;
        this.refMap.set(ref, { role, name });
        interactive.push({ ref, role, name });
      }
    }

    return {
      url: this.page.url(),
      title: await this.page.title(),
      interactive,
      outline: outlineLines.slice(0, 120).join("\n"),
    };
  }

  private resolve(ref: string) {
    const target = this.refMap.get(ref);
    if (!target) {
      throw new Error(`Unknown element ref "${ref}". Call get_snapshot to refresh refs.`);
    }
    // Role-based locator, matched by accessible name — resilient and
    // exactly what the generated specs will use.
    return this.page.getByRole(target.role as Parameters<Page["getByRole"]>[0], {
      name: target.name,
      exact: true,
    });
  }

  describeRef(ref: string): { role: string; name: string } {
    const target = this.refMap.get(ref);
    if (!target) throw new Error(`Unknown element ref "${ref}".`);
    return target;
  }

  async click(ref: string): Promise<void> {
    await this.resolve(ref).first().click({ timeout: 5000 });
  }

  async type(ref: string, value: string): Promise<void> {
    await this.resolve(ref).first().fill(value, { timeout: 5000 });
  }

  async close(): Promise<void> {
    await this.browser?.close();
  }
}
