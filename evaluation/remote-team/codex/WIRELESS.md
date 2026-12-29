# Private wireless trial

[Open the Mac host](http://127.0.0.1:8043/?remote=wifi) while the helper is running. To restart it, double-click Start Remote.command in this folder or run `node wireless.mjs` here. On a new computer install Node.js 22 or 24 and run `npm ci` in `evaluation/` first. The WebSocket and QR dependencies are restored from the lockfile. No cloud relay is required.

1. Join the Mac and phone to the same trusted private Wi-Fi. Use a synthetic loop. This test uses HTTP and WebSocket without encryption. Do not use it on public or school networks. Other devices on the network can request the controller assets while the listener is open. The Mac app and its project storage stay on localhost.
2. On the Mac, click **Pair phone** then **Show QR code**. This opens one temporary port on the private IPv4 address for en0. The QR contains a single-use invitation. Finish approval within 60 seconds. If your Wi-Fi interface differs, restart with `node wireless.mjs en1` using its actual name.
3. Scan with Camera and open the link on the phone. Compare all six digits. Approve on the Mac only if they match. Otherwise cancel and start again. The digits require local approval and do not secure the network against interception.
4. Keep both windows visible. Press **Play loop** on the Mac. Cue B on the phone and watch it change from Next to Playing on the following bar. Hold Fill while dragging Whole mix. Lift one finger at a time. Only the Mac should sound.
5. Hold both again and lock the phone. Verify Fill and the filter release and the Mac keeps playing. Re-pair with a new QR and verify nothing replays. Use **Disconnect phone** to finish. Hiding the Mac tab also ends pairing. Closing the serving Terminal or pressing Control-C stops the helper. If started by Codex, use Disconnect phone and ask Codex to stop the localhost helper when finished.

If the phone cannot open the link, check that both are on the same private network with device-to-device traffic allowed. The Mac firewall or access point may block inbound connections. Cancel the invitation instead of disabling protections. Restart after changing networks.

## Verification

Run from this folder.

~~~sh
node --test tests/remote-host.test.mjs
CAPTURE_ARTIFACTS=1 CHROMIUM_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' ../../node_modules/.bin/playwright test tests/wireless.spec.mjs tests/remote.spec.mjs tests/remote-panel.spec.mjs tests/fill.spec.mjs tests/perform.spec.mjs --workers=2 --reporter=list
~~~

The wireless suite uses actual WebSockets over loopback and isolated Chrome clients. On macOS, Core Image reads a screenshot of the QR. Physical Apple devices, network delays, speaker alignment, screen lock and firewall behavior require a separate trial. Record the device models, OS versions, whether pairing worked and missed cues out of 10. Do not save invitation URLs or screenshots of active codes.

## Reading Link stats

After approval, use **Link stats** on the Mac. If the phone drops, use **Last link** before approving another session. The Mac keeps the last 600 accepted heartbeat replies in memory. Median and 95th percentile measure round trip including browser scheduling. They exclude expired messages and cannot predict touch-to-speaker delay. Expired messages count stale or unknown tickets. Counts reset when a new phone pairs.

Try ten deliberate changes between A and B, waiting for each change before the next tap. Landed and missed compare the latest accepted change to the next bar message received by the host. Tapping the playing pattern cancels the pending cue. Replaced cues, local overrides and interrupted playback are excluded. If the total is less than ten, record that separately. The host cannot count a tap it never received. No device names, project data or invitation tokens are saved in the report.

After expiry choose **Show new QR code**. If screen lock closes the connection, pair again from the Mac. Keep the Mac window visible throughout.
