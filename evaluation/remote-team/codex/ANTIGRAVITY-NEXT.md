# Antigravity · pairing and recovery interface

Work only in evaluation/remote-team/antigravity. Read ../README.md and your HANDOFF.md. Inspect ../codex/pair.mjs, phone.html and phone.mjs read-only. Use synthetic states. Leave the finished performance panel, networking, engine, main and other copies unchanged. No external services, commits, publishing or real pairing tokens.

Create pairing-panel.mjs exporting mountPairing(root, { role, onAction }) returning { update(state), destroy() }. Roles are "host" and "phone". State is { phase, rows?, secondsLeft?, code?, reason? }. Phases are idle, opening, invite, confirm, connected, expired, disconnected and error. rows is an array of binary strings for the QR matrix. code is a six-digit string. onAction takes one string from start, approve, cancel, disconnect, retry. Codex owns transport, validation, expiry and all actual codes.

Host should explain trusted private Wi-Fi and unencrypted controls before start, show the QR with four white modules of margin and countdown, replace it with matching digits, require explicit approval and keep Disconnect visible without covering Play. Phone should show the matching digits, wait for approval, then give the full screen to the existing mountRemote panel. Expired or lost connections require a fresh scan. No automatic reconnect or gesture replay. Cover wrong code, blocked network, host busy, backgrounding and cancelled approval. Do not display a fake connected state while waiting.

Build a standalone mock and Playwright tests for keyboard and touch, narrow phones, landscape, iPad, laptop, large text, focus restoration, stale code removal and teardown. Return screenshots, integration examples and HANDOFF-2.md with commands and remaining hardware checks.
