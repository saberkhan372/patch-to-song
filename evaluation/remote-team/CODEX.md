# Codex · Mac host, pairing and integration

Read [the team brief](README.md). Work in evaluation/remote-team/codex. Own the Mac-side adapter, connection and integration. Run the real file handoff checklist when hardware is available and record any issues separately.

1. Test the shared interface in two isolated browser contexts with a fake transport. Map cue to launchPat, Fill to the existing momentary Fill path and Shape to the live whole-mix filter. Keep local transport authoritative. Verify one audible engine, no state saved by remote sweeps and no accidental project writes.
2. Add explicit pairing for one controller, a visible disconnect action and expiry. Reject invalid, stale, duplicate or unpaired commands. Release only remote-held gestures on timeout, tab suspension, stop, mode change and disconnect. Local control wins. No audio or project contents travel over the connection.
3. Test the smallest viable phone-to-laptop connection on a trusted network with explicit host consent. Document any required local helper, secure origin or relay. A same-computer tab test does not establish a working network path. Avoid exposing a server beyond loopback without authorization.
4. Integrate the phone panel, measure event-to-host delay and missed bar changes, and report physical-device evidence separately. Leave Claude's clock experiment isolated for review.
