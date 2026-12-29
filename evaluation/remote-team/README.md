> Archived assignments. For the current development branch, see [setup and status](../../CURRENT.md).

# Remote trial · three assignments

Start from main at 6d2da5c. Each agent has a separate snapshot under evaluation/remote-team. These folders are ordinary copies inside the parent repository. Keep edits inside your assigned folder. Leave the shared working tree and other agents’ files alone. Use synthetic projects only. No commits, pushes, publishing, external services or deployment. Return a short HANDOFF.md in your folder with changed files, commands, results and remaining device checks.

## First playable test

One Mac runs the loop and produces all audio. One phone or iPad can cue A–D, hold Fill and sweep Whole mix. The Mac player retains transport and can disconnect the controller. A queued pattern is visibly different from a playing one. No remote project data, song edits, mic, remote record or live drum triggers. The first trial tests playability and reconnects before two independent speakers are involved.

## Shared interface for Codex and Antigravity

Use a plain ES module. Antigravity exports `mountRemote(root, send)` from `remote-panel.mjs`. The return value has `update(state)` and `destroy()`. Codex supplies the connection, including pairing and status, and calls update. Antigravity can use a fake send function and state buttons in a separate test page.

| Phone gesture | Object sent |
|---|---|
| Cue a pattern | `{type:"cue", pattern:0}` with integer 0–3 |
| Press or release Fill | `{type:"fill", down:true}` or `{type:"fill", down:false}` |
| Touch or move Shape | `{type:"mix", down:true, x:0.75, y:0.3}` with normalized coordinates, y increases upward |
| Lift Shape | `{type:"mix", down:false}` |
| Cancel every held gesture | `{type:"release"}` |

Example host state is `{connected:true, playing:true, mode:"loop", bpm:100, current:0, queued:null, fill:false, mix:false}`. The host is authoritative. Current and queued use 0–3. Queued may be null. Enable controls only for a connected, running loop. On lost connection clear active contacts. Never replay queued gestures on reconnect. Codex owns the wire protocol and checks every event.

## Review order

1. Run the [editable-file test](../device-readiness/README.md) on real Apple hardware when available. Keep the existing .patchsong path independent of Remote.
2. Join the phone panel to the Mac adapter in a local two-browser test. Then check a physical phone and Mac on the intended Wi-Fi. Measure delays and missed bar changes, and verify release after a lost connection.
3. Review Claude’s separate timing evidence before attempting independent audio playback. A passing simulation cannot establish speaker alignment on real hardware.
