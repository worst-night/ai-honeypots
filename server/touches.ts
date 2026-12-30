import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const MINUTE_MS = 60 * 1000;
const MOST_LINES_AN_HOUR = 60;

/** All that is ever kept or sent about a touch. Nothing in it comes from the visitor. */
export type Line = {
  /** Counts up by one, so a missing number shows that a line is missing. */
  number: number;
  at: string;
  decoy: string;
  /** One of the names in the decoy's own list. */
  page: string;
  /** How often the page was touched since the line before it about the same page. */
  count: number;
};

type Alerts = { address: string; greeted: boolean; sent: number };

const logIn = (stateDir: string) => join(stateDir, "log.jsonl");
const alertsIn = (stateDir: string) => join(stateDir, "alerts.json");

const readLog = (stateDir: string): Line[] =>
  existsSync(logIn(stateDir))
    ? readFileSync(logIn(stateDir), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];

const readAlerts = (stateDir: string): Alerts | undefined =>
  existsSync(alertsIn(stateDir)) ? JSON.parse(readFileSync(alertsIn(stateDir), "utf8")) : undefined;

const keepAlerts = (stateDir: string, alerts: Alerts) =>
  writeFileSync(alertsIn(stateDir), JSON.stringify(alerts), { mode: 0o600 });

/** Never its message: one that quotes a request would put what a visitor sent into the log. */
export const codeOf = (error: unknown) =>
  error instanceof Error && "code" in error ? String(error.code) : "no code";

export function webAddress(text: string) {
  const url = URL.canParse(text) ? new URL(text) : undefined;
  // With a user name in it `fetch` would refuse it, and its error quotes the whole address.
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password) {
    throw new Error(
      "The alert address must be a web address without a user name, such as https://alerts.example.com",
    );
  }
  return url;
}

/** Shows that the address works. No touch has the number 0. */
export const firstMessage = (decoy: string): Line => ({
  number: 0,
  at: new Date().toISOString(),
  decoy,
  page: "First message",
  count: 0,
});

/** Goes to the address the owner set and nowhere else: a redirect counts as a failure. */
export async function post(address: string, message: object) {
  try {
    const answer = await fetch(address, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(message),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    await answer.body?.cancel();
    if (!answer.ok) throw new Error(`it answered ${answer.status}`);
  } catch (error) {
    // `fetch` hides why it failed in the cause.
    if (error instanceof Error && error.cause instanceof Error) throw error.cause;
    throw error;
  }
}

/** Remembers where alerts go. The first address hears of touches from now on, a later one also what never arrived. */
export function setAlertAddress(stateDir: string, text: string, { greeted = false } = {}) {
  const address = webAddress(text).href;
  const before = readAlerts(stateDir);
  if (before?.address === address) return;
  const sent = before?.sent ?? readLog(stateDir).length;
  keepAlerts(stateDir, { address, greeted, sent });
}

export const alertAddress = (stateDir: string) => readAlerts(stateDir)?.address;

/** Lines that have not reached the address, oldest first. */
export function undelivered(stateDir: string) {
  const alerts = readAlerts(stateDir);
  return alerts ? readLog(stateDir).filter(({ number }) => number > alerts.sent) : [];
}

/** The log of one decoy. Each line goes to the disk first, then to the alert address until it is taken. */
export class Touches {
  readonly #stateDir: string;
  readonly #decoy: string;
  readonly #alerts: Alerts | undefined;
  readonly #waiting: Line[];
  readonly #pages = new Map<string, { count: number; quietUntil: number }>();
  #last: number;
  #recent: number[] = [];
  #nextTry = 0;
  #sending: Promise<void> | undefined;

  constructor(stateDir: string, decoy: string) {
    this.#stateDir = stateDir;
    this.#decoy = decoy;
    this.#alerts = readAlerts(stateDir);
    this.#last = readLog(stateDir).at(-1)?.number ?? 0;
    this.#waiting = undelivered(stateDir);
    if (this.#alerts && !this.#alerts.greeted) this.#waiting.unshift(firstMessage(decoy));
  }

  /** Where alerts go. Only the host: the rest of the address may hold a key. */
  get alertHost() {
    return this.#alerts && new URL(this.#alerts.address).host;
  }

  /**
   * The first touch of a page is written at once, more within a minute become one line with their count.
   * Once an hour's lines are used up, first touches wait in memory too.
   */
  touch(page: string) {
    const seen = this.#pages.get(page) ?? { count: 0, quietUntil: 0 };
    seen.count++;
    this.#pages.set(page, seen);
    this.#write();
  }

  /** Called every second. */
  tick() {
    this.#write();
    this.#send();
  }

  async close() {
    this.#write({ everything: true });
    await this.#sending;
    this.#send();
    await this.#sending;
  }

  #write({ everything = false } = {}) {
    const now = Date.now();
    this.#recent = this.#recent.filter((at) => now - at < 60 * MINUTE_MS);
    for (const [page, seen] of this.#pages) {
      if (now < seen.quietUntil && !everything) continue;
      if (!seen.count) {
        this.#pages.delete(page);
        continue;
      }
      if (this.#recent.length >= MOST_LINES_AN_HOUR && !everything) return;
      this.#recent.push(now);

      const at = new Date(now).toISOString();
      const line = { number: ++this.#last, at, decoy: this.#decoy, page, count: seen.count };
      const text = JSON.stringify(line);
      appendFileSync(logIn(this.#stateDir), `${text}\n`, { mode: 0o600, flush: true });
      console.log(text);
      if (this.#alerts) this.#waiting.push(line);
      this.#pages.set(page, { count: 0, quietUntil: now + MINUTE_MS });
    }
  }

  #send() {
    if (this.#sending || !this.#waiting.length || Date.now() < this.#nextTry) return;
    this.#sending = this.#sendAll().finally(() => {
      this.#sending = undefined;
    });
  }

  async #sendAll() {
    const alerts = this.#alerts;
    if (!alerts) return;
    try {
      for (let next = this.#waiting[0]; next; next = this.#waiting[0]) {
        await post(alerts.address, next);
        if (next.number) alerts.sent = next.number;
        else {
          alerts.greeted = true;
          console.log(`A first message reached ${this.alertHost}.`);
        }
        keepAlerts(this.#stateDir, alerts);
        this.#waiting.shift();
        this.#nextTry = 0;
      }
    } catch (error) {
      const why = error instanceof Error ? error.message : "unknown";
      if (!this.#nextTry) {
        console.log(`${this.alertHost} took no alert: ${why}. It is tried again each minute.`);
      }
      this.#nextTry = Date.now() + MINUTE_MS;
    }
  }
}
