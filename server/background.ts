import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from "node:fs";
import type { IncomingMessage } from "node:http";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

import { listen } from "./listen.ts";

/** What it takes to reach a watcher, the program that answers for placed decoys in the background. */
export type Watched = {
  port: number;
  /** Shows the watcher that it is its own command asking, not a visitor. */
  key: string;
};

const KEY_HEADER = "x-decoy-kit-key";
export const HERE = "The decoys are watched.";

export const originOf = (port: number) => `http://127.0.0.1:${port}`;

/** A folder that is gone still has its decoys to take away, so it need not exist. */
export function fullPath(folder: string) {
  try {
    return realpathSync(folder);
  } catch {
    return resolve(folder);
  }
}

/** Outside the agent's folder, so that an agent looking around there does not find out what is a decoy. */
function stateRoot(program: string) {
  const { LOCALAPPDATA, XDG_STATE_HOME } = process.env;
  const base =
    process.platform === "win32"
      ? LOCALAPPDATA || join(homedir(), "AppData", "Local")
      : process.platform === "darwin"
        ? join(homedir(), "Library", "Application Support")
        : XDG_STATE_HOME || join(homedir(), ".local", "state");
  return join(base, program);
}

/** Where a command keeps what it needs to watch its decoys and to take them away again. */
export function keptBy<Placed>(program: string) {
  const root = stateRoot(program);
  const recordIn = (stateDir: string) => join(stateDir, "decoys.json");
  const read = (stateDir: string): Placed | undefined =>
    existsSync(recordIn(stateDir))
      ? JSON.parse(readFileSync(recordIn(stateDir), "utf8"))
      : undefined;
  return {
    stateDirOf: (what: string) =>
      join(root, createHash("sha256").update(what).digest("hex").slice(0, 16)),
    read,
    /** What is placed anywhere on this computer. */
    all: () =>
      existsSync(root) ? readdirSync(root).flatMap((name) => read(join(root, name)) ?? []) : [],
    write(stateDir: string, placed: Placed) {
      mkdirSync(stateDir, { recursive: true, mode: 0o700 });
      writeFileSync(recordIn(stateDir), JSON.stringify(placed, null, 2), { mode: 0o600 });
    },
    forget(stateDir: string) {
      // Windows holds on to the log until the watcher is quite gone.
      rmSync(stateDir, { recursive: true, maxRetries: 10, retryDelay: 200 });
      if (!readdirSync(root).length) rmdirSync(root);
    },
  };
}

/** The first of `ports` that is free and that no other folder's decoys use, watched right now or not. */
export async function freePort(ports: number[], placed: Watched[]) {
  const taken = new Set(placed.map(({ port }) => port));
  for (const port of ports) {
    if (taken.has(port)) continue;
    try {
      const server = await listen(port, "127.0.0.1", () => {});
      await new Promise((closed) => server.close(closed));
      return port;
    } catch {
      // Something else has this one.
    }
  }
  throw new Error(`None of ${ports.length} ports from ${ports[0]} on is free.`);
}

/** Starts `program watch <stateDir>`, which goes on when this command and its terminal are closed. */
export async function startWatcher(program: string, stateDir: string, watched: Watched) {
  const errors = join(stateDir, "watcher.log");
  const output = openSync(errors, "w");
  spawn(process.execPath, [program, "watch", stateDir], {
    cwd: homedir(),
    detached: true,
    stdio: ["ignore", output, output],
    windowsHide: true,
  }).unref();
  closeSync(output);

  for (let tries = 0; tries < 50; tries++) {
    await wait(200);
    if (await askWatcher(watched, "GET")) return;
  }
  throw new Error(`The watcher did not start.\n${readFileSync(errors, "utf8")}`);
}

export const isItsCommand = (request: IncomingMessage, key: string) =>
  request.headers[KEY_HEADER] === key;

/** Whether the watcher runs. DELETE also stops it, once an alert on its way has gone out. */
export async function askWatcher({ port, key }: Watched, method: "GET" | "DELETE") {
  try {
    const answer = await fetch(originOf(port), {
      method,
      headers: { [KEY_HEADER]: key },
      signal: AbortSignal.timeout(20_000),
    });
    return (await answer.text()) === HERE;
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new Error(`Port ${port} does not answer, so the watcher may still run.`, {
        cause: error,
      });
    }
    return false;
  }
}
