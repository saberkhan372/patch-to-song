# Antigravity Handoff 2 · Pairing & Recovery Interface

Built strictly inside `evaluation/remote-team/antigravity` against `main` (`6d2da5c`). The finished performance controller (`remote-panel.mjs`), `engine.js`, main app files, shared working tree, and other agents' folders are untouched. No commits, pushes, publishing, external services, or real pairing tokens were used.

## Deliverables

- [`pairing-panel.mjs`](pairing-panel.mjs) — Standalone ES module exporting `mountPairing(root, { role, onAction }) -> { update(state), destroy() }` with reference-counted scoped CSS (`.p2s-pair`), supporting `role: "host" | "phone"`, all 8 phases (`idle`, `opening`, `invite`, `confirm`, `connected`, `expired`, `disconnected`, `error`), all 5 actions (`start`, `approve`, `cancel`, `disconnect`, `retry`), exact 4-module white QR quiet zone, stale QR & stale code removal, Escape cancel, focus restoration, and clean teardown.
- [`pairing-test.html`](pairing-test.html) — Standalone mock exercising both `host` (with a simulated Mac `#mockPlay` transport bar that stays uncovered) and `phone` (handing 100% of the viewport to the existing `mountRemote` panel on `connected`, and tearing it down cleanly on `disconnected` / `expired` / `error`).
- [`tests/pairing-panel.spec.mjs`](tests/pairing-panel.spec.mjs) — 17-test Playwright suite verifying host & phone flows, QR quiet-zone pixels, explicit approval without fake connected state, all recovery reasons (`wrong-code`, `blocked-network`, `host-busy`, `backgrounded`, `cancelled`, `expired`), keyboard/touch/Escape/focus restoration, stale code removal, teardown, and 12 viewport + large-text (`135%`) checks.
- [`artifacts/pairing/`](artifacts/pairing/) — Visual screenshots (synthetic QR & synthetic digits only):
  - [`host-1280x800-invite.png`](artifacts/pairing/host-1280x800-invite.png) — Host QR with 4-module white margin, countdown, and uncovered `Play loop`.
  - [`host-1280x800-confirm.png`](artifacts/pairing/host-1280x800-confirm.png) — Host confirm phase replacing QR with matching 6 digits and explicit `Approve`.
  - [`host-1280x800-connected.png`](artifacts/pairing/host-1280x800-connected.png) — Compact host connected bar keeping `Disconnect phone` visible without covering `Play loop`.
  - [`phone-390x844-confirm.png`](artifacts/pairing/phone-390x844-confirm.png) — Phone matching 6-digit code waiting for Mac approval.
  - [`phone-390x844-blocked.png`](artifacts/pairing/phone-390x844-blocked.png) — Blocked-network recovery explaining private Wi-Fi and fresh QR scan.
  - [`phone-320x568-confirm-largetext.png`](artifacts/pairing/phone-320x568-confirm-largetext.png) — Narrow 320×568 phone under 135% large text.

## Integration Examples for Codex

### 1. Mac Host (`pair.mjs`)

Mount `mountPairing` in a non-blocking slot below the Mac header (or inside a dock strip) so `#play` stays uncovered across all phases — especially `connected`:

```js
import { mountPairing } from './pairing-panel.mjs';

const pairing = mountPairing(hostSlot, {
  role: 'host',
  onAction(action) {
    if (action === 'start' || action === 'retry') openInvitation();
    else if (action === 'approve') sendApproval();
    else if (action === 'cancel') cancelInvitation();
    else if (action === 'disconnect') disconnectPhone();
  },
});

// Drive strictly from authoritative transport events:
pairing.update({ phase: 'idle' });
pairing.update({ phase: 'opening' });
pairing.update({ phase: 'invite', rows, secondsLeft: 60 });
pairing.update({ phase: 'confirm', code: '482913', secondsLeft: 42 });
pairing.update({ phase: 'connected' }); // collapses to compact Disconnect strip
pairing.update({ phase: 'disconnected', reason: 'backgrounded' });
```

### 2. Phone / iPad (`phone.mjs`)

Put a pairing container and a remote container in `<main>`. When `phase === 'connected'`, `mountPairing` automatically purges any stale code and sets `hidden = true`, yielding 100% of the screen to `mountRemote`:

```js
import { mountPairing } from './pairing-panel.mjs';
import { mountRemote } from './remote-panel.mjs';

const pairing = mountPairing(pairSlot, {
  role: 'phone',
  onAction(action) {
    if (action === 'cancel') closeSocket('cancelled');
    else if (action === 'retry') pairing.update({ phase: 'idle' });
  },
});

// On WebSocket events:
pairing.update({ phase: 'opening' });
pairing.update({ phase: 'confirm', code: msg.code, secondsLeft: msg.secondsLeft });

// On msg.paired === true:
pairing.update({ phase: 'connected' }); // hides pairing panel & clears code
closeRemote = connect(socketPort(ws), remoteSlot, mountRemote);

// On ws.onclose / error / backgrounding:
closeRemote?.();
closeRemote = null;
pairing.update({ phase: 'disconnected', reason }); // un-hides recovery screen
```

## Commands & Results

```sh
node --check evaluation/remote-team/antigravity/pairing-panel.mjs
node --check evaluation/remote-team/antigravity/remote-panel.mjs
# Exit 0

# Staged into /tmp/p2s-pair-run with Playwright symlinked from evaluation/pencil-review/node_modules:
CAPTURE_ARTIFACTS=1 CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  ./node_modules/.bin/playwright test tests/pairing-panel.spec.mjs tests/remote-panel.spec.mjs \
  --workers=1 --retries=0 --reporter=list
# 35 passed (24.0s) — 17/17 pairing-panel.spec.mjs + 18/18 remote-panel.spec.mjs
```

## Remaining Physical Device Checks

- **iPhone / iPad Camera QR scan:** Verify iOS Camera reliably recognizes the rendered 4-module quiet-zone QR off a MacBook screen at normal desk distance across macOS display scaling (`1×` / `2×` Retina) and ambient lighting.
- **Dynamic Type & Safari safe areas:** Verify real iOS Safari Dynamic Type (`Larger Text`) and landscape notch/home-indicator safe areas on `confirm` and recovery screens.
- **Real wireless recovery flows:** Test phone screen lock / app switch mid-confirm and mid-performance, Mac tab switch (`visibilitychange`), wrong-code cancel, blocked-Wi-Fi firewall error, and host-busy rejection on real Mac + iPhone/iPad over private Wi-Fi.
