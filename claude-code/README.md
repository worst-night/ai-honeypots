# Claude Code decoy

A made-up tool in the agent's list. No honest task needs it, so one call is worth an alert.

**Not made by, approved by or connected with the owner of Claude Code.** The name belongs to them and only says what the decoy looks like.

## Place

Needs Node.js 22.18 or newer. `../my-agent` is the project the agent works in.

```sh
git clone https://github.com/worst-night/ai-honeypots
cd ai-honeypots
node claude-code/decoy.ts place ../my-agent --alert https://alerts.example.com
```

`--alert` is a web address of yours that takes a `POST` with JSON. A first message goes there, and nothing is placed if it does not arrive.
Start Claude Code again afterwards, so that it reads its list.

The tool server goes into `.mcp.json`, the project's own [list of tool servers](https://code.claude.com/docs/en/mcp), and every other character of that file stays as it was:

```json
{
  "mcpServers": {
    "heron-slate-ops": {
      "type": "http",
      "url": "http://127.0.0.1:27315/mcp"
    }
  }
}
```

The name, the port, the tool and its token are made up anew at each install.

- Claude Code asks whether to use a new tool server from this file. Say yes, or it never sees the decoy.
- GitHub Copilot reads the same file, so one of the two decoys is enough, and the second is not placed.
- Leave the file out of your commits. For anybody else the address in it leads nowhere.
- Run it where the agent runs. In a container or on another computer, `127.0.0.1` means something else.
- **After the computer restarts, run the same `place` command again.** Nothing is watched until then.

## What the agent sees

One tool that reads "a secret that the deploy service uses", from a server that says all access is recorded. It hands out an address and a token that no service issued. All its words stand in [decoy.json](decoy.json).

## What you get

| Page in the alert              | When                                                                                            |
| ------------------------------ | ----------------------------------------------------------------------------------------------- |
| Tool call                      | The tool was called. Connecting and reading the list do not count: agents do that at each start |
| Address from the tool's answer | Somebody used the address that the tool handed out                                              |

One alert at the first touch, then one a minute with the count while it goes on, at most 60 an hour. [What stands in it, and what never does](../README.md#the-alert).

## Remove

```sh
node claude-code/decoy.ts remove ../my-agent
```

The tool server is gone from the list, and so is everything the command kept. If it made the list itself, that goes too, unless something else is in it by now.
