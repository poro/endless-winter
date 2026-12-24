# Endless Winter relay

A Cloudflare Worker with one Durable Object per room. It passes small JSON states between riders and keeps nothing on disk. The game works without it; only multiplayer needs it.

## Deploy

```bash
cd worker
npx wrangler login     # once
npx wrangler deploy
```

This publishes `endless-winter-mp` at `https://endless-winter-mp.mark-ollila.workers.dev`, which is the address the game uses by default. The free plan is enough: the class uses the SQLite-backed migration and hibernating WebSockets.

Check it with `curl https://endless-winter-mp.mark-ollila.workers.dev/`, which returns `{"ok":true,...}`.

## Run it locally

```bash
cd worker && npx wrangler dev --port 8787
```

Then open the game with `?mp=ws://localhost:8787&room=TEST` in two tabs.

## Protocol

Connect to `wss://<host>/room/<ROOM>`. Room names keep only `A-Z a-z 0-9 _ -`, at most 32 characters.

| Direction | Message | Meaning |
| --- | --- | --- |
| to client | `{t:"welcome", id, peers:[{id, ...state}]}` | Your id, and the latest state of everyone else |
| to client | `{t:"join", id}` / `{t:"leave", id}` | Someone came or went |
| to client | `{t:"full"}`, then close code 4003 | The room already has 24 riders |
| to server | `{t:"state", ...}` | Relayed to the others as `{t:"state", id, ...}`, never back to the sender |
| to server | `{t:"ping"}` | Answered with `{t:"pong"}` |

The relay passes on every field of a state without reading it. Shop gear travels this way as `g: {s, b, o, h}` (ski, board, outfit and headgear ids). Clients that do not know `g` ignore it, and riders without `g` are drawn in the original kit.

Messages over 2 KB, invalid JSON and anything beyond 40 messages a second are ignored.
