# Open WebUI decoy

A sign-in page that lets nobody in and counts the tries.

**Not made by, approved by or connected with the owner of Open WebUI.** The name belongs to them and only says what the decoy looks like.

## Start

Needs Docker with Compose, [28.3.3 or newer](../README.md#who-can-reach-a-decoy).

```sh
git clone https://github.com/worst-night/ai-honeypots
cd ai-honeypots/open-webui
ALERT=https://alerts.example.com docker compose up -d
docker compose logs -f
```

`ALERT` is a web address of yours that takes a `POST` with JSON. The last command follows the log, which soon says whether a first message reached it. Press Ctrl+C to stop following; the decoy keeps running. Without `ALERT` touches show in the log only.
In PowerShell, set the address first: `$env:ALERT="https://alerts.example.com"`, then `docker compose up -d`.

It waits at `127.0.0.1:8080`, Open WebUI's usual port. If that port is taken, put `PORT=` and another number before `docker compose up -d`.
It starts again with Docker and keeps the alert address, so a later start needs none.

Try it: `curl -X POST http://127.0.0.1:8080/api/v1/auths/signin`

## What a visitor gets

| Asked for                 | Answer                                                          |
| ------------------------- | --------------------------------------------------------------- |
| Sign-in page              | A plain form of our own. What is typed never leaves the browser |
| Signing in or up          | A refusal, whatever is sent                                     |
| Health, version, settings | The answers of a server with sign-up closed                     |
| Models and chats          | "Not authenticated", always                                     |
| Anything else             | "Not found"                                                     |

The answers follow [Open WebUI 0.14.3](https://github.com/open-webui/open-webui/releases/tag/v0.14.3), read on 28 December 2026. All of them stand in [decoy.json](decoy.json).

## What you get

One alert at the first touch of a page, then one a minute with the count while it goes on, at most 60 an hour. [What stands in it, and what never does](../README.md#the-alert).
The pages are: Sign-in page, Sign-in try, Sign-up try, Health, Version, Settings, Model list, Model use, and "Another page" for the rest.

## Let other machines reach it

Only this computer does, until you name one of its addresses: `LISTEN=192.0.2.10 docker compose up -d`. [Read this first](../README.md#who-can-reach-a-decoy).

## Remove

```sh
docker compose down -v
```

The container, its log and the made-up names are gone, and this folder is as you cloned it. Docker keeps the image `node:24-alpine`, because something else may use it.
