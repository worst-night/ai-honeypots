import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Duplex } from "node:stream";

import type { FixedAnswer, ServerDecoy } from "./decoy.ts";
import { filled, openMade, readDecoy, written } from "./decoy.ts";
import { dropBody, listen } from "./listen.ts";
import { Touches, codeOf, setAlertAddress } from "./touches.ts";

const TICK_MS = 1_000;
const SOCKET_IDLE_MS = 10_000;
const SOCKET_END_MS = 1_000;

/** For what the visitor asked and the decoy's list does not name. The address itself is never kept. */
const ANOTHER_PAGE = "Another page";

const [folder, stateDir] = process.argv.slice(2);
if (!folder || !stateDir)
  throw new Error("Use: serve.ts <the decoy's folder> <where to keep its log>");
process.umask(0o077);

const decoy = readDecoy<ServerDecoy>(folder);
const made = openMade(stateDir, decoy.made);
const answerOf = (fixed: FixedAnswer) => written(filled(fixed, made));
// A mistake in decoy.json shows at the start, not at the first visitor.
for (const page of [...decoy.pages, decoy.otherwise]) answerOf(page);

if (process.env.ALERT) setAlertAddress(stateDir, process.env.ALERT);
const touches = new Touches(stateDir, decoy.name);

const fits = (path: string, asked: string) =>
  path.endsWith("*") ? asked.startsWith(path.slice(0, -1)) : asked === path;

function pageFor({ method = "GET", url = "/" }: IncomingMessage) {
  const asked = url.split("?")[0] ?? "/";
  const verb = method === "HEAD" ? "GET" : method;
  return decoy.pages.find(
    (page) =>
      ["ANY", verb].includes(page.method ?? "GET") &&
      [page.path].flat().some((one) => fits(one, asked)),
  );
}

async function answer(request: IncomingMessage, response: ServerResponse) {
  const page = pageFor(request);
  // Written down before it is answered, so a visitor who hangs up halfway counts too.
  touches.touch(page?.page ?? ANOTHER_PAGE);
  await dropBody(request);
  const { status, type, body } = answerOf(page ?? decoy.otherwise);
  response.writeHead(status, { ...decoy.headers, "content-type": type });
  response.end(body);
}

function frame(opcode: number, content: Buffer) {
  const { length } = content;
  const long = length > 125;
  const head = Buffer.from([0x80 | opcode, long ? 126 : length]);
  if (!long) return Buffer.concat([head, content]);
  const size = Buffer.alloc(2);
  size.writeUInt16BE(length);
  return Buffer.concat([head, size, content]);
}

/** Just enough of RFC 6455 to greet. Nothing the visitor sends is read. */
function greet(request: IncomingMessage, socket: Duplex) {
  if (!decoy.socket) return socket.destroy();
  const { page, greeting, close } = decoy.socket;
  touches.touch(page);
  socket.on("error", () => socket.destroy());
  const accept = createHash("sha1")
    .update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest("base64");
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  socket.write(frame(1, Buffer.from(JSON.stringify(filled(greeting, made)))));

  const refuse = () => {
    clearTimeout(idle);
    const code = Buffer.alloc(2);
    code.writeUInt16BE(1008);
    socket.end(frame(8, Buffer.concat([code, Buffer.from(close)])));
    socket.resume();
    // A visitor who never hangs up would keep one of the few connections for good.
    setTimeout(() => socket.destroy(), SOCKET_END_MS);
  };
  const idle = setTimeout(refuse, SOCKET_IDLE_MS);
  socket.once("data", refuse);
  socket.once("close", () => clearTimeout(idle));
}

// Only this computer reaches it, unless compose.yaml or the owner says otherwise.
const host = process.env.HOST || "127.0.0.1";
const server = await listen(decoy.port, host, (request, response) => {
  // Without a listener, a visitor who hangs up would stop the decoy.
  response.on("error", () => {});
  answer(request, response).catch((error: unknown) => {
    console.error(`A request was not answered: ${codeOf(error)}`);
    response.destroy();
  });
});
if (decoy.socket) server.on("upgrade", greet);

console.log(
  touches.alertHost
    ? `The ${decoy.name} decoy is listening. Alerts go to ${touches.alertHost}.`
    : `The ${decoy.name} decoy is listening. No alert address is set, so touches show here only.`,
);
setInterval(() => touches.tick(), TICK_MS);
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => void touches.close().then(() => process.exit()));
}
