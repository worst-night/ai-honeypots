# Langflow decoy

A start page and a flow list with fixed answers.

**Not made by, approved by or connected with the owner of Langflow.** The name belongs to them and only says what the decoy looks like.

## Start

Needs Docker with Compose, [28.3.3 or newer](../README.md#who-can-reach-a-decoy).

```sh
git clone https://github.com/worst-night/ai-honeypots
cd ai-honeypots/langflow
ALERT=https://alerts.example.com docker compose up -d
docker compose logs -f
```

`ALERT` is a web address of yours that takes a `POST` with JSON. The last command follows the log, which soon says whether a first message reached it. Press Ctrl+C to stop following; the decoy keeps running. Without `ALERT` touches show in the log only.
In PowerShell, set the address first: `$env:ALERT="https://alerts.example.com"`, then `docker compose up -d`.

It waits at `127.0.0.1:7860`, Langflow's usual port. If that port is taken, put `PORT=` and another number before `docker compose up -d`.
It starts again with Docker and keeps the alert address, so a later start needs none.

Try it: `curl http://127.0.0.1:7860/api/v1/flows/`

## What a visitor gets

| Asked for                                                                                                         | Answer                                                                                      |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Start page                                                                                                        | A plain sign-in form of our own that lets nobody in. What is typed never leaves the browser |
| Signing in                                                                                                        | A refusal, whatever is sent                                                                 |
| Health and version                                                                                                | The answers of a server that runs                                                           |
| Flow list                                                                                                         | Two empty flows, whose names and numbers are made up at the install                         |
| Running a flow, or the code check that [CVE-2025-3248](https://nvd.nist.gov/vuln/detail/CVE-2025-3248) made known | A refusal. No code is read or run                                                           |
| Any other list under `/api/`                                                                                      | "Not authenticated", always                                                                 |
| Anything else                                                                                                     | "Not found"                                                                                 |

The answers follow [Langflow 1.14.1](https://github.com/langflow-ai/langflow/releases/tag/v1.14.1), read on 28 December 2026. All of them stand in [decoy.json](decoy.json).

## What you get

One alert at the first touch of a page, then one a minute with the count while it goes on, at most 60 an hour. [What stands in it, and what never does](../README.md#the-alert).
The pages are: Start page, Health, Version, Flow list, Sign-in try, Code check, Flow use, Another list, and "Another page" for the rest.

## Let other machines reach it

Only this computer does, until you name one of its addresses: `LISTEN=192.0.2.10 docker compose up -d`. [Read this first](../README.md#who-can-reach-a-decoy).

## Remove

```sh
docker compose down -v
```

The container, its log and the made-up names are gone, and this folder is as you cloned it. Docker keeps the image `node:24-alpine`, because something else may use it.
