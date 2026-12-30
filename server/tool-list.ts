import { existsSync, mkdirSync, readFileSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";

/** What went into an agent's list of tool servers, as far as it takes to get it out again. */
export type InList = { path: string; made: boolean; madeFolder?: boolean; added: string };

type Entry = Record<string, string>;
type List = Record<string, unknown> & { mcpServers?: Record<string, unknown> };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isList = (value: unknown): value is List =>
  isObject(value) && (value.mcpServers === undefined || isObject(value.mcpServers));

const isToml = (path: string) => path.endsWith(".toml");
const emptyList = (path: string) => (isToml(path) ? "" : '{\n  "mcpServers": {}\n}\n');

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function addedToJson(path: string, before: string, name: string, entry: Entry, mayStart: boolean) {
  const list = parsed(before);
  if (!isList(list)) throw new Error(`${path} is not a JSON file that can hold tool servers.`);
  if (!list.mcpServers && !mayStart) throw new Error(`${path} has no "mcpServers" in it.`);
  if (name in (list.mcpServers ?? {})) {
    throw new Error(`${path} already names a tool server ${name}.`);
  }

  const opening = (list.mcpServers ? /"mcpServers"\s*:\s*\{/ : /\{/).exec(before);
  const at = opening ? opening.index + opening[0].length : 0;
  const gap = /^\s*/.exec(before.slice(at))?.[0] ?? "";
  const isLast = before[at + gap.length] === "}";
  const tool = `"${name}": ${JSON.stringify(entry)}`;
  const added = `${gap}${list.mcpServers ? tool : `"mcpServers": { ${tool} }`}${isLast ? "" : ","}`;
  const text = before.slice(0, at) + added + before.slice(at);

  const wanted = { ...list, mcpServers: { ...list.mcpServers, [name]: entry } };
  if (!isDeepStrictEqual(parsed(text), wanted)) {
    throw new Error(`${path} is written in a way no tool can be added to.`);
  }
  return { added, text };
}

const linesOf = (text: string) => text.split(/(?<=\n)/);

const isHeader = (name: string) => (line: string) =>
  line.replace(/#.*/, "").replace(/["'\s]/g, "") === `[mcp_servers.${name}]`;

const opensTable = (text: string, name: string) => linesOf(text).some(isHeader(name));

/** A table of its own at the end, so that nothing before it changes its meaning. */
function addedToToml(path: string, before: string, name: string, entry: Entry) {
  // TOML allows no table to be added to one that is written on a single line.
  if (/^\s*mcp_servers\s*=/m.test(before) || opensTable(before, name)) {
    throw new Error(`${path} is written in a way no tool can be added to.`);
  }
  const gap = before && (before.endsWith("\n") ? "\n" : "\n\n");
  const lines = Object.entries(entry).map(([key, value]) => `${key} = ${JSON.stringify(value)}\n`);
  const added = `${gap}[mcp_servers.${name}]\n${lines.join("")}`;
  return { added, text: before + added };
}

/**
 * The list with one more tool server in it. Every other character stays as it was. Writes nothing.
 * `mayStart` is for a file that is known to be an agent's settings: it may be TOML, or name no tool server yet.
 */
export function withTool(path: string, name: string, entry: Entry, { mayStart = false } = {}) {
  if (isToml(path) && !mayStart) {
    throw new Error(`${path} is not a JSON file that can hold tool servers.`);
  }
  const made = !existsSync(path);
  const before = made ? emptyList(path) : readFileSync(path, "utf8");
  const add = isToml(path) ? addedToToml : addedToJson;
  return {
    made,
    madeFolder: !existsSync(dirname(path)),
    ...add(path, before, name, entry, mayStart),
  };
}

export function writeList({ path, madeFolder }: InList, text: string) {
  if (madeFolder) mkdirSync(dirname(path));
  writeFileSync(path, text);
}

/** Whether an agent that reads the list still finds the tool server there. */
export function isInList({ path }: InList, name: string) {
  if (!existsSync(path)) return false;
  const now = readFileSync(path, "utf8");
  if (isToml(path)) return opensTable(now, name);
  const list = parsed(now);
  return isList(list) ? name in (list.mcpServers ?? {}) : now.includes(name);
}

/** A setting that ends on its own line. After one that goes on, a line of its value could pass for a table. */
const WHOLE_SETTING =
  /^\s*[\w."'-]+\s*=\s*("([^"\\]|\\.)*"|'[^']*'|[\w.:+-]+|\[[^[\]]*\]|\{[^{}]*\})\s*(#.*)?$/;

/** Cuts the whole table, because a setting left behind would become one of the table before it. */
function cutTable(now: string, name: string, added: string) {
  const lines = linesOf(now);
  const start = lines.findIndex(isHeader(name));
  if (start < 0) return now;

  // Blank lines and comments after the last setting may belong to what follows, so they stay.
  let end = start + 1;
  for (const [at, line] of lines.entries()) {
    if (at <= start) continue;
    if (/^\s*\[/.test(line)) break;
    if (WHOLE_SETTING.test(line)) end = at + 1;
    else if (!/^\s*(#|$)/.test(line)) return undefined;
  }

  const gap = /^\n*/.exec(added)?.[0].length ?? 0;
  const before = lines
    .slice(0, start)
    .join("")
    .replace(new RegExp(`(\\r?\\n){0,${gap}}$`), "");
  const after = lines.slice(end).join("");
  const glued = before && !before.endsWith("\n") && after && !/^\r?\n/.test(after);
  return `${before}${glued ? "\n" : ""}${after}`;
}

/** The list without the tool server, or undefined when only a person can tell what to cut. */
function cutFrom(path: string, now: string, name: string, added: string) {
  if (isToml(path)) {
    const cut = cutTable(now, name, added);
    return cut?.includes(name) ? undefined : cut;
  }

  const cut = now.replace(added, () => "");
  const list = parsed(now);
  if (!isList(list)) return now.includes(name) ? undefined : now;
  if (!list.mcpServers || !(name in list.mcpServers)) return now;
  const { [name]: _tool, ...others } = list.mcpServers;
  const { mcpServers: _servers, ...rest } = list;
  const wasThere = !added.includes('"mcpServers"') || Object.keys(others).length;
  const wanted = wasThere ? { ...list, mcpServers: others } : rest;
  return isDeepStrictEqual(parsed(cut), wanted) ? cut : `${JSON.stringify(wanted, null, 2)}\n`;
}

/** Takes only that tool server out, whatever else has changed in the list. Returns what could not be done. */
export function takeOutTool({ path, made, madeFolder, added }: InList, name: string) {
  if (existsSync(path)) {
    const now = readFileSync(path, "utf8");
    const left = cutFrom(path, now, name, added);
    if (left === undefined) return `${path} was changed. Take ${name} out by hand.`;
    if (made && left === emptyList(path)) rmSync(path);
    else if (left !== now) writeFileSync(path, left);
  }
  if (madeFolder) {
    try {
      rmdirSync(dirname(path));
    } catch {
      // Somebody keeps something else in it by now, or it is gone.
    }
  }
}
