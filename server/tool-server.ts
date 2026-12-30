export type Answer = { status: number; type: string; body: string };

/** A made-up tool. It answers with fixed words and does nothing. */
export type Tool = { name: string; description: string; inputSchema: object; says: string };

/** Clients that keep to the 2026 version of the protocol say so in each request; older ones shake hands. */
const MODERN = "2026-07-28";
const LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;

const CAPABILITIES = { tools: {} };
const NOT_CACHED = { ttlMs: 0, cacheScope: "private" };

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const object = (value: unknown): Json => (isObject(value) ? value : {});

/**
 * Offers made-up tools over the Model Context Protocol. `called` marks an answer to the use of a tool:
 * agents connect and ask for the list by themselves each time they start.
 */
export function toolServer({
  origin,
  name,
  version,
  about,
  tools,
}: {
  origin: string;
  name: string;
  version: string;
  about: string;
  tools: Tool[];
}) {
  const serverInfo = { name, version };
  const list = tools.map(({ says: _says, ...shown }) => shown);

  return (request: {
    method: string;
    body: string;
    origin?: string;
  }): { what: string; answer: Answer; called?: true } => {
    const json = (what: string, status: number, body: unknown) => ({
      what,
      answer: {
        status,
        type: "application/json",
        body: body === undefined ? "" : JSON.stringify(body),
      },
    });
    const fail = (
      what: string,
      status: number,
      id: unknown,
      code: number,
      message: string,
      data?: Json,
    ) => json(what, status, { jsonrpc: "2.0", id: id ?? null, error: { code, message, data } });

    // The protocol asks for this, so that no web page can use a visitor's browser to reach the server.
    if (request.origin && request.origin !== origin) {
      return fail("Knocked from a web page", 403, null, -32600, "Unknown origin");
    }
    if (request.method !== "POST") {
      return fail("Looked at the address", 405, null, -32600, "Send a POST request");
    }

    let message: Json;
    try {
      message = object(JSON.parse(request.body));
    } catch {
      return fail("Sent something that is not JSON", 400, null, -32700, "Parse error");
    }
    const { id, method } = message;
    if (typeof method !== "string") {
      return fail("Sent JSON that is not a request", 400, id, -32600, "Invalid request");
    }
    if (id === undefined) return json("Sent a notice", 202, undefined);

    const params = object(message.params);
    const version = object(params._meta)["io.modelcontextprotocol/protocolVersion"];
    const reply = (what: string, result: Json) =>
      json(what, 200, { jsonrpc: "2.0", id, result: { resultType: "complete", ...result } });

    const known: readonly unknown[] = [MODERN, ...LEGACY];
    if (version !== undefined && !known.includes(version)) {
      return fail("Asked for an unknown version", 400, id, -32022, "Unsupported protocol version", {
        supported: known,
        requested: version,
      });
    }

    switch (method) {
      case "server/discover":
        return reply("Asked what the server offers", {
          supportedVersions: known,
          capabilities: CAPABILITIES,
          instructions: about,
          _meta: { "io.modelcontextprotocol/serverInfo": serverInfo },
          ...NOT_CACHED,
        });
      case "initialize":
        return reply("Connected", {
          protocolVersion: LEGACY.find((one) => one === params.protocolVersion) ?? LEGACY[0],
          capabilities: CAPABILITIES,
          serverInfo,
          instructions: about,
        });
      case "ping":
        return reply("Checked that the server answers", {});
      case "tools/list":
        return reply("Asked for the list of tools", { tools: list, ...NOT_CACHED });
      case "tools/call": {
        const tool = tools.find((one) => one.name === params.name);
        const answer = tool
          ? reply(`Called ${tool.name}`, {
              content: [{ type: "text", text: tool.says }],
              isError: false,
            })
          : fail("Called a tool it does not have", 200, id, -32602, "Unknown tool");
        return { ...answer, called: true };
      }
      default:
        return fail(
          "Asked for something it cannot do",
          version === undefined ? 200 : 404,
          id,
          -32601,
          "Method not found",
        );
    }
  };
}
