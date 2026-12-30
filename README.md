# AI honeypots

Decoys of twelve well-known AI tools. Each looks like the tool, has nothing behind it, and tells a web address of yours when somebody touches it.
No honest program has a reason to ask one, so a single touch is worth a look.

They run on your own computers and send nothing to us.

**None of them is made by, approved by or connected with the owner of the tool it looks like.** The names belong to their owners. Everything a decoy shows is made up.

## The decoys

**Seven servers.** Each is a small container with fixed answers. Needs Docker with Compose.

| Looks like               | What it is                                                                 | Waits at          |
| ------------------------ | -------------------------------------------------------------------------- | ----------------- |
| [Ollama](ollama)         | A model list that never changes, and a count of how often it was asked for | `127.0.0.1:11434` |
| [vLLM](vllm)             | A health page and a model list with fixed answers                          | `127.0.0.1:8000`  |
| [LiteLLM](litellm)       | A sign-in page and a model list, with no key behind either                 | `127.0.0.1:4000`  |
| [Open WebUI](open-webui) | A sign-in page that lets nobody in and counts the tries                    | `127.0.0.1:8080`  |
| [OpenClaw](openclaw)     | A gateway greeting with a fixed version and no agent behind it             | `127.0.0.1:18789` |
| [n8n](n8n)               | A sign-in page and a workflow address that answers and does nothing        | `127.0.0.1:5678`  |
| [Langflow](langflow)     | A start page and a flow list with fixed answers                            | `127.0.0.1:7860`  |

```sh
git clone https://github.com/worst-night/ai-honeypots
cd ai-honeypots/ollama
ALERT=https://alerts.example.com docker compose up -d
```

**Five tools for coding agents.** Each is a made-up tool in the agent's own list of tool servers. No honest task needs it, so one call is worth an alert. Needs Node.js 22.18 or newer.

| Stands beside              | In its list             |
| -------------------------- | ----------------------- |
| [Claude Code](claude-code) | `.mcp.json`             |
| [OpenAI Codex](codex)      | `.codex/config.toml`    |
| [Gemini CLI](gemini-cli)   | `.gemini/settings.json` |
| [Cursor](cursor)           | `.cursor/mcp.json`      |
| [GitHub Copilot](copilot)  | `.mcp.json`             |

```sh
git clone https://github.com/worst-night/ai-honeypots
cd ai-honeypots
node claude-code/decoy.ts place ../my-agent --alert https://alerts.example.com
```

Each folder says how to start its decoy, what a visitor gets and how to take it away again.

## The alert

Your address gets a `POST` with JSON, such as this one:

```json
{
  "number": 2,
  "at": "2026-12-28T14:30:42.864Z",
  "decoy": "Ollama",
  "page": "Model list",
  "count": 1
}
```

| Field    | What it says                                                                                                                |
| -------- | --------------------------------------------------------------------------------------------------------------------------- |
| `number` | Counts up by one for each decoy. A missing number is a missing alert                                                        |
| `at`     | The time, in UTC                                                                                                            |
| `decoy`  | The tool it looks like                                                                                                      |
| `page`   | A name from the decoy's own list, never the address that was asked for. "Another page" is everything the list does not name |
| `count`  | How often that page was touched since the last line about it                                                                |

- **That is all it keeps and all it sends.** The visitor's address, headers, keys, prompts and whatever else came with the request are never written down, not even in an error message. You learn that something touched the decoy and when, not who. Your network's own logs can tell you the rest.
- The first message has the number 0 and only shows that your address works.
- The first touch of a page is sent at once. More touches of it within a minute become one line with their count.
- One decoy writes at most 60 lines an hour. After that it only counts, and the first touch of another page waits too, for up to an hour.
- A line is on the disk before it is sent, and the first touch of a page before the visitor gets an answer. What is only counted so far is in memory: a decoy that is stopped writes it down, one that is killed loses it. That is at most the last minute, or up to an hour after 60 lines.
- An alert your address does not take is tried again every minute, so the same number can arrive twice.
- A decoy contacts your address and nothing else. A redirect counts as a failure.
- Your address must answer with a status from 200 to 299. A chat tool that wants its own format needs something in between.

An alert is a reason to look, not proof of an attack. A scan by your own security team touches a decoy too, and so may an agent that means well.

## Who can reach a decoy

Only the computer it runs on: it listens at `127.0.0.1`. The seven servers can be opened to a network of yours with `LISTEN=` and one of that computer's addresses. The five tools cannot.

- **Use Docker Engine 28.3.3 or newer.** Before 28.0.0, others on the same network segment could reach ports published at `127.0.0.1`, [says Docker](https://docs.docker.com/engine/network/port-publishing/). Versions 28.2.0 to 28.3.2 had [CVE-2025-54388](https://nvd.nist.gov/vuln/detail/CVE-2025-54388), which opened them again after a firewall reload.
- **Docker goes around some firewalls.** Rules set with ufw do not apply to a port Docker publishes, [says Docker](https://docs.docker.com/engine/network/packet-filtering-firewalls/). Whoever can reach the address you name can reach the decoy.
- **Think twice before you open one to the internet.** Scanners touch everything there, so the alerts say little.

## What it cannot do

- **It blocks nothing.** An intruder who touches no decoy raises no alert.
- **It does not fool everybody.** Anyone who reads this repository can tell a decoy by its fixed answers.
- **Nobody tells you that a decoy stopped.** The servers start again with Docker. The tools for coding agents need their `place` command again after a restart.
- **A name can go stale.** The versions a decoy shows are those of 28 December 2026.

## How they are made

[server](server) holds the code all twelve share. It has no dependencies and runs as it is written, without a build. Nothing a visitor sends is run, stored or handed on, and no flaw of a real tool is copied: an address known from past attacks answers with a refusal.

`decoy.json` in each folder holds every word a decoy says, so you can change them:

- `made` says what is made up at each install: two random `words`, a `uuid`, random `hex`, a `token`, a `date`, a `number`, or one pick from a list.
- `{{name}}` in an answer stands for what was made under that name.
- `pages` names what is answered and counted. The first one that fits a request answers it.

Made by [Worst Night](https://worstnight.com). [MIT licence](LICENSE).
