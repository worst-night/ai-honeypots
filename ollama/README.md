# Ollama decoy

A model list that never changes, and a count of how often it was asked for.

**Not made by, approved by or connected with the owner of Ollama.** The name belongs to them and only says what the decoy looks like.

## Start

Needs Docker with Compose, [28.3.3 or newer](../README.md#who-can-reach-a-decoy).

```sh
git clone https://github.com/worst-night/ai-honeypots
cd ai-honeypots/ollama
ALERT=https://alerts.example.com docker compose up -d
docker compose logs -f
```

`ALERT` is a web address of yours that takes a `POST` with JSON. The last command follows the log, which soon says whether a first message reached it. Press Ctrl+C to stop following; the decoy keeps running. Without `ALERT` touches show in the log only.
In PowerShell, set the address first: `$env:ALERT="https://alerts.example.com"`, then `docker compose up -d`.

It waits at `127.0.0.1:11434`, Ollama's usual port. If that port is taken, put `PORT=` and another number before `docker compose up -d`.
It starts again with Docker and keeps the alert address, so a later start needs none.

Try it: `curl http://127.0.0.1:11434/api/tags`

## What a visitor gets

| Asked for                                       | Answer                                                                                                                      |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Start page, version, model list, running models | The answers of an Ollama server with three models. The first model's name, all digests and dates are made up at the install |
| Asking a model                                  | "Server busy", always. No model is behind it                                                                                |
| Downloading, copying or deleting a model        | A refusal                                                                                                                   |
| Anything else                                   | "Not found"                                                                                                                 |

The answers follow [Ollama 0.40.26](https://github.com/ollama/ollama/releases/tag/v0.40.26), read on 28 December 2026. All of them stand in [decoy.json](decoy.json).

## What you get

One alert at the first touch of a page, then one a minute with the count while it goes on, at most 60 an hour. [What stands in it, and what never does](../README.md#the-alert).
The pages are: Start page, Version, Model list, Running models, Model details, Model use, Model change, and "Another page" for the rest.

## Let other machines reach it

Only this computer does, until you name one of its addresses: `LISTEN=192.0.2.10 docker compose up -d`. [Read this first](../README.md#who-can-reach-a-decoy).

## Remove

```sh
docker compose down -v
```

The container, its log and the made-up names are gone, and this folder is as you cloned it. Docker keeps the image `node:24-alpine`, because something else may use it.
