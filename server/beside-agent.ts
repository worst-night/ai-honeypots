import { randomBytes, randomInt } from "node:crypto";
import { existsSync, mkdirSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";

import type { Watched } from "./background.ts";
import {
  HERE,
  askWatcher,
  freePort,
  fullPath,
  isItsCommand,
  keptBy,
  originOf,
  startWatcher,
} from "./background.ts";
import type { AgentDecoy } from "./decoy.ts";
import { filled, openMade, readDecoy, written } from "./decoy.ts";
import { listen, readBody } from "./listen.ts";
import type { InList } from "./tool-list.ts";
import { isInList, takeOutTool, withTool, writeList } from "./tool-list.ts";
import type { Answer } from "./tool-server.ts";
import { toolServer } from "./tool-server.ts";
import {
  Touches,
  alertAddress,
  codeOf,
  firstMessage,
  post,
  setAlertAddress,
  undelivered,
  webAddress,
} from "./touches.ts";

const TICK_MS = 1_000;

type Placed = Watched & { decoy: string; folder: string; name: string; list: InList };

const kept = keptBy<Placed>("ai-honeypots");

/** Below the ports that Linux, macOS and Windows hand out by themselves. A random one, so that installs do not look alike. */
function portsToTry() {
  const first = randomInt(20_000, 32_000);
  return Array.from({ length: 100 }, (_, more) => first + more);
}

/** The decoy's words with what was made for this install in them. */
function openDecoy(decoyFolder: string, stateDir: string, port: number) {
  const words = readDecoy<AgentDecoy>(decoyFolder);
  const origin = originOf(port);
  return filled(words, { ...openMade(stateDir, words.made), origin, url: `${origin}/mcp` });
}

/** Runs until `remove` asks it to stop, or the computer does. */
async function watch(decoyFolder: string, stateDir: string) {
  const placed = kept.read(stateDir);
  if (!placed) throw new Error("Nothing is placed here.");
  const { port, key } = placed;
  const { name, server, tool, api } = openDecoy(decoyFolder, stateDir, port);
  const offer = toolServer({ ...server, origin: originOf(port), tools: [tool] });
  const touches = new Touches(stateDir, name);

  const send = (response: ServerResponse, { status, type, body }: Answer, sent?: () => void) => {
    response.writeHead(status, { "content-type": type, "cache-control": "no-store" });
    response.end(body, sent);
  };

  async function answer(request: IncomingMessage, response: ServerResponse) {
    if (isItsCommand(request, key)) {
      const here = { status: 200, type: "text/plain", body: HERE };
      if (request.method !== "DELETE") return send(response, here);
      clearInterval(timer);
      await touches.close();
      return send(response, here, () => process.exit());
    }

    const { method = "GET", headers, url = "/" } = request;
    const path = url.split("?")[0] ?? "/";
    const body = await readBody(request);
    if (path === "/mcp") {
      const { called, answer: words } = offer({ method, body, origin: headers.origin });
      if (called) touches.touch("Tool call");
      return send(response, words);
    }
    // Only the tool's answer names this address, so asking for it counts too.
    if (path === "/api" || path.startsWith("/api/")) {
      touches.touch("Address from the tool's answer");
      return send(response, written(api));
    }
    // No touch: agents look at more addresses by themselves each time they connect.
    send(response, { status: 404, type: "text/plain; charset=utf-8", body: "Not found\n" });
  }

  // Fails when the port is taken, which also keeps two watchers from raising every alert twice.
  await listen(port, "127.0.0.1", (request, response) => {
    // Without a listener, a visitor who hangs up would stop the watcher.
    response.on("error", () => {});
    answer(request, response).catch((error: unknown) => {
      console.error(`A request was not answered: ${codeOf(error)}`);
      response.destroy();
    });
  });
  const timer = setInterval(() => touches.tick(), TICK_MS);
}

/** Stops the watcher first, so that taking the decoy away raises no alert. */
async function takeAway(stateDir: string, placed: Placed) {
  await askWatcher(placed, "DELETE");
  const missed = undelivered(stateDir);
  const left = takeOutTool(placed.list, placed.name);
  kept.forget(stateDir);
  return { missed, left };
}

/** A decoy that cannot reach anybody is worth nothing, so this comes before anything is changed. */
async function greet(name: string, address: string) {
  const { host, href } = webAddress(address);
  await post(href, firstMessage(name)).catch((error: Error) => {
    throw new Error(`Nothing was changed, because ${host} took no first message: ${error.message}`);
  });
}

async function watchAgain(program: string, stateDir: string, placed: Placed, alert?: string) {
  const { list, name } = placed;
  if (!isInList(list, name)) {
    throw new Error(
      `${list.path} no longer names ${name}, so no agent finds this decoy. Remove it, then place it again.`,
    );
  }
  if (alert && webAddress(alert).href !== alertAddress(stateDir)) {
    await greet(placed.decoy, alert);
    // Stopped first: a running watcher would write the old address back.
    await askWatcher(placed, "DELETE");
    setAlertAddress(stateDir, alert, { greeted: true });
  }
  const runs = await askWatcher(placed, "GET");
  if (!runs) await startWatcher(program, stateDir, placed);
  console.log(`The decoy is in place${runs ? " and watched" : ". It is watched again"}.`);
  const { length } = undelivered(stateDir);
  if (length) console.log(`Alerts that have not reached your address yet: ${length}.`);
}

async function place(decoyFolder: string, program: string, given: string, alert?: string) {
  const folder = fullPath(given);
  const stateDir = kept.stateDirOf(`${basename(decoyFolder)} ${folder}`);
  const already = kept.read(stateDir);
  if (already) return watchAgain(program, stateDir, already, alert);

  if (!alert) throw new Error("Say where alerts go: --alert https://alerts.example.com");
  if (!existsSync(folder) || !statSync(folder).isDirectory()) {
    throw new Error(`${folder} is not a folder.`);
  }
  const { host } = webAddress(alert);
  const port = await freePort(portsToTry(), kept.all());

  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  let placed: Placed;
  let listText: string;
  try {
    const { name, list, server } = openDecoy(decoyFolder, stateDir, port);
    const path = join(folder, list.path);
    // Two in one list could not both leave it as it was, and one already watches for every agent that reads it.
    const there = kept.all().find((one) => one.list.path === path);
    if (there) throw new Error(`The ${there.decoy} decoy is already in ${path}.`);
    const { text, ...inList } = withTool(path, server.name, list.entry, { mayStart: true });
    await greet(name, alert);
    setAlertAddress(stateDir, alert, { greeted: true });

    const key = randomBytes(20).toString("hex");
    placed = { decoy: name, folder, name: server.name, port, key, list: { path, ...inList } };
    listText = text;
    // Written down before it is done, so that `remove` works even if this stops halfway.
    kept.write(stateDir, placed);
  } catch (error) {
    kept.forget(stateDir);
    throw error;
  }

  try {
    writeList(placed.list, listText);
    await startWatcher(program, stateDir, placed);
  } catch (error) {
    const { left } = await takeAway(stateDir, placed);
    if (left) console.error(left);
    throw error;
  }

  console.log(`Placed beside the agent in ${folder}:
  tool server  ${placed.name}, in ${placed.list.path}

A first message reached ${host}. Each touch from now on raises an alert there.
Start ${placed.decoy} again, so that it reads its list of tools.
After this computer restarts, run the same command again: nothing is watched until then.`);
}

async function remove(decoyFolder: string, given: string) {
  const folder = fullPath(given);
  const stateDir = kept.stateDirOf(`${basename(decoyFolder)} ${folder}`);
  const placed = kept.read(stateDir);
  if (!placed) {
    const others = kept.all().map((one) => `\n  ${one.decoy}: ${one.folder}`);
    throw new Error(
      `This decoy is not placed in ${folder}.${others.length ? ` Placed are:${others.join("")}` : ""}`,
    );
  }
  const { missed, left } = await takeAway(stateDir, placed);
  if (missed.length) {
    console.log("These alerts never reached your address, and are kept nowhere else:");
    for (const line of missed) console.log(JSON.stringify(line));
  }
  if (left) {
    console.error(left);
    process.exitCode = 1;
  }
  console.log(left ? "Everything else is removed." : "Everything that was placed is removed.");
}

/** The commands of the decoys that stand beside a coding agent. `program` is the file that was started. */
export async function besideAgent(program: string, decoyFolder: string) {
  const use = `Use: node ${basename(decoyFolder)}/decoy.ts place <the agent's folder> --alert <your web address>
     node ${basename(decoyFolder)}/decoy.ts remove <the agent's folder>`;
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: { alert: { type: "string" } },
    });
    const [command, folder, ...more] = positionals;
    if (!folder || more.length) throw new Error(use);
    if (command === "place") await place(decoyFolder, program, folder, values.alert);
    else if (command === "remove" && !values.alert) await remove(decoyFolder, folder);
    // Not for people: `place` starts this in the background.
    else if (command === "watch") await watch(decoyFolder, folder);
    else throw new Error(use);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "It stopped for an unknown reason.");
    process.exitCode = 2;
  }
}
