# Antigravity · phone and iPad controller

Read [the team brief and interface](README.md). Work only in evaluation/remote-team/antigravity. Build remote-panel.mjs with scoped styles, a standalone test page and browser tests. Leave engine.js, the main app, transport, pairing, storage and project files alone.

Use the existing Perform visual language. Give the left thumb A–D and momentary Fill, the right thumb Whole mix Shape. Distinguish the current pattern from a cue waiting for the next bar. Show connection and stopped states clearly. Use short contextual hints. A disconnected screen must never look playable.

Build against a fake host using the shared interface. Test a Fill hold during Shape movement, independent finger release, slide out, pointer cancellation, backgrounding, lost connection, reconnect and teardown. Keep controls usable at 320×568, 390×844, 667×375, 844×390 and iPad sizes. Include wide fonts. Check that Shape always releases and a pending cue never appears to be playing before host confirmation.

Deliver the panel, screenshots, event traces, tests and outstanding physical device checks. After integration, independently check the joint build on the intended network if hardware is available.
