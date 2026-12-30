import type { IncomingMessage, RequestListener } from "node:http";
import { createServer } from "node:http";

const MAX_KEPT_BYTES = 64 * 1024;
const MAX_READ_BYTES = 1024 * 1024;

/** Fails when the port is taken, which also keeps two processes from writing one log. */
export async function listen(port: number, host: string | undefined, answer: RequestListener) {
  const server = createServer(answer);
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  server.maxConnections = 128;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve());
  });
  return server;
}

/** Lets a request finish without keeping any of it. Past 1 MB the line is cut. */
export async function dropBody(request: IncomingMessage) {
  let size = 0;
  try {
    for await (const chunk of request) {
      size += chunk.length;
      if (size > MAX_READ_BYTES) break;
    }
  } catch {
    // A visitor who hangs up halfway needs no answer.
  }
}

/** Held in memory only. What is read past the first 64 KB is thrown away, and past 1 MB the line is cut. */
export async function readBody(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of request) {
      size += chunk.length;
      if (size <= MAX_KEPT_BYTES) chunks.push(chunk);
      if (size > MAX_READ_BYTES) break;
    }
  } catch {
    // A visitor who hangs up halfway has still touched a decoy, so the caller goes on with what came.
  }
  return Buffer.concat(chunks).toString("utf8");
}
