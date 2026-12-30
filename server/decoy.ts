import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** `words`, `uuid`, `hex 64`, `token 24` (bytes), `date 200` (days back), `number 1 9`, or a list to pick from. */
type Recipe = string | string[];
type Made = Record<string, string | number>;

export type FixedAnswer = {
  status?: number;
  json?: unknown;
  text?: string;
  form?: { title: string; to: string; error: string };
};

export type ServerDecoy = {
  name: string;
  port: number;
  headers?: Record<string, string>;
  made: Record<string, Recipe>;
  /**
   * The first page that fits a request answers it. A path that ends with `*` fits everything below it.
   * The method is GET unless it is named, and `ANY` fits all.
   */
  pages: (FixedAnswer & { page: string; method?: string; path: string | string[] })[];
  otherwise: FixedAnswer;
  /** What a WebSocket gets: one greeting, then the line is closed at the first thing it sends. */
  socket?: { page: string; greeting: unknown; close: string };
};

export type AgentDecoy = {
  name: string;
  /** Where the agent keeps its list of tool servers, and how an entry looks there. */
  list: { path: string; entry: Record<string, string> };
  made: Record<string, Recipe>;
  server: { name: string; version: string; about: string };
  tool: { name: string; description: string; inputSchema: object; says: string };
  api: FixedAnswer;
};

export const readDecoy = <Decoy>(folder: string): Decoy =>
  JSON.parse(readFileSync(join(folder, "decoy.json"), "utf8"));

const WORDS =
  "alder amber birch brook cedar clay clover coral dune ember fern flint harbor hazel heron juniper lark linden maple marsh meadow mica moss oak orchard pebble pine quartz raven reed river robin sage slate sparrow spruce thistle tide willow wren".split(
    " ",
  );
const DAY_MS = 24 * 60 * 60 * 1000;
const word = () => WORDS[randomInt(WORDS.length)] ?? "";

function make(recipe: Recipe) {
  if (Array.isArray(recipe)) return recipe[randomInt(recipe.length)] ?? "";
  const [kind, first = 0, second = 0] = recipe.split(" ").map((part, at) => (at ? +part : part));
  const [from, to] = [Number(first), Number(second)];
  if (kind === "words") return `${word()}-${word()}`;
  if (kind === "uuid") return randomUUID();
  if (kind === "hex") return randomBytes(from / 2).toString("hex");
  if (kind === "token") return randomBytes(from).toString("base64url");
  if (kind === "date") return new Date(Date.now() - randomInt(from * DAY_MS)).toISOString();
  if (kind === "number") return randomInt(from, to);
  throw new Error(`decoy.json has no such recipe: ${recipe}`);
}

/**
 * Made at the first start and kept beside the log, so that no two installs show a visitor the same names.
 * What decoy.json has gained since then is made too, and the rest keeps its names.
 */
export function openMade(stateDir: string, recipes: Record<string, Recipe>): Made {
  const path = join(stateDir, "made.json");
  const made: Made = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  const missing = Object.entries(recipes).filter(([name]) => !Object.hasOwn(made, name));
  if (!missing.length) return made;
  for (const [name, recipe] of missing) made[name] = make(recipe);
  writeFileSync(path, JSON.stringify(made, null, 2), { mode: 0o600 });
  return made;
}

/** Made for each answer, because the real tools do that too. */
const NOW: Record<string, () => string | number> = {
  nonce: randomUUID,
  milliseconds: Date.now,
  seconds: () => Math.floor(Date.now() / 1000),
};

/** Puts what was made in the place of each `{{name}}`. A text that is only a `{{name}}` can become a number. */
export function filled<Value>(value: Value, made: Made): Value;
export function filled(value: unknown, made: Made): unknown {
  const one = (name: string) => {
    const found = made[name] ?? NOW[name]?.();
    if (found === undefined) throw new Error(`decoy.json does not say how to make ${name}.`);
    return found;
  };
  if (typeof value === "string") {
    const whole = /^\{\{(\w+)\}\}$/.exec(value)?.[1];
    return whole ? one(whole) : value.replace(/\{\{(\w+)\}\}/g, (_, name) => String(one(name)));
  }
  if (Array.isArray(value)) return value.map((item) => filled(item, made));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, filled(item, made)]));
}

/** The fields have no names and the button sends none of them, so what somebody types never leaves the browser. */
const formPage = ({ title, to, error }: NonNullable<FixedAnswer["form"]>) => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${title}</title>
<link rel="icon" href="data:,">
<style>
body { font: 16px system-ui, sans-serif; display: grid; place-items: center; min-height: 90vh }
form { display: grid; gap: 12px; width: 280px }
input, button { box-sizing: border-box; font: inherit; padding: 8px; width: 100% }
</style>
<form>
<h1>${title}</h1>
<label>Email or user name <input autocomplete="off"></label>
<label>Password <input type="password" autocomplete="off"></label>
<button>Sign in</button>
<p role="alert"></p>
</form>
<script>
document.forms[0].onsubmit = async (event) => {
  event.preventDefault();
  await fetch(${JSON.stringify(to)}, { method: "POST" });
  document.querySelector("[role=alert]").textContent = ${JSON.stringify(error)};
};
</script>
</html>
`;

export function written({ status = 200, json, text, form }: FixedAnswer) {
  if (form) return { status, type: "text/html; charset=utf-8", body: formPage(form) };
  if (json !== undefined) return { status, type: "application/json", body: JSON.stringify(json) };
  return { status, type: "text/plain; charset=utf-8", body: text ?? "" };
}
