# Two-speaker clock trial

This isolated prototype plays five minutes of synthetic clicks at 120 BPM. The Mac plays a low chirp and the follower plays a high chirp. A double click marks each bar. It does not sync projects or provide a two-instrument jam. Regular Remote still uses only the Mac speaker.

## Run the trial

1. Open [the trial on the Mac](http://127.0.0.1:8044/). If the helper has stopped, double-click Start Speaker Trial.command or run `node wireless.mjs --speakers` from this directory. It uses the same local dependencies as WIRELESS.md. Keep the Mac tab visible.
2. Use the same trusted private Wi-Fi. Timing messages are unencrypted. Choose Pair phone and Show QR code. Scan with the phone or iPad camera. Compare all six digits before approving on the Mac. Cancel and retry with a fresh QR if they differ.
3. Put the two devices side by side. Use built-in speakers at moderate volume and keep both screens awake. Tap Enable sound on each. Wait for Start both to become available. Each device creates its own test signal. Nothing listens to the microphone.
4. For measurement, place a third recorder equidistant from the speakers. Record only the test clicks, with no conversation. Start recording first, then click Start both on the Mac. There is a three-second lead-in. Let all 150 bars finish. Stop both on either device to cancel early. Disconnect phone ends the wireless session.
5. Open [Measure a WAV](http://127.0.0.1:8044/measure.html) on the Mac after playback. Select the recording. Analysis runs locally. For .m4a use `afconvert -f WAVE -d LEI16 recording.m4a recording.wav` in the recording's folder. For this scheduled trial use the file analysis section only. The standalone Play buttons start manually.

## Adjust the follower

After enabling sound on both devices, read **Audio latency** in either trial card. It shows each browser's reported `outputLatency` in milliseconds, with `baseLatency` as a fallback and 0 ms when neither estimate is available. Estimates are capped at 250 ms. For example, **Mac 12 ms · Follower 28 ms (comp −16 ms)** means the follower schedules its clicks 16 ms earlier to account for the reported difference.

After measuring the WAV, adjust **Follower manual trim** by the opposite of the measured offset. For example, if the follower arrived 12 ms late at 0 ms trim, set trim to −12 ms. Positive trim plays later and negative trim plays earlier. Use the slider or the −1 ms and +1 ms buttons to adjust in 1 ms steps from −100 to +100 ms. **Reset 0 ms** clears the manual adjustment. Trim applies to the next bar that has yet to be scheduled. Record and measure another run to check the new alignment.

## Interpret the recording

Positive offset means the follower arrived late. Its magnitude includes clock estimation error, device audio delays and sound travel. Drift in milliseconds per minute describes whether the gap grows. The repeating two-second pattern cannot distinguish an exact whole-bar offset. Confirm that both devices start on the same bar by ear. Treat an inconclusive result as a failed measurement.

Report device models, browsers, offset, drift, residual p95 and any gaps. Do not share invitation URLs, matching digits or private audio. No hardware result has been collected yet.

## Implementation notes

The follower fits Claude's clock estimate to recent round trips. Scheduling uses each browser's AudioContext time and a new local buffer for each bar. Automatic timing corrections move the next bar by at most 10 ms once playback is underway, while manual trim applies in full. This is separate from the experimental SongEngine worklet. Both clients stop if a scheduling deadline is missed, the tab is hidden or the link times out. Current test runs cover Chrome on one computer and synthetic clocks only. Safari lock behavior and speaker alignment require real hardware.
