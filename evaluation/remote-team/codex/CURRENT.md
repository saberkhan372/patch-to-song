# Codex Remote snapshot

Ordinary Remote uses localhost port 8043. The separate speaker trial on 8044 uses the same pairing UI and schedules low/high test clicks on two independent audio clocks. See WIRELESS.md and SPEAKERS.md. The offline measurement page still has manual playback controls. Use Start both in the new trial for shared scheduling.

Verified 45 browser and two protocol cases plus Claude's 191 Node tests. A synthetic 200 ppm relative drift check completed 150 bars per device with a worst scheduled difference of 4.59 ms. No simulated network delay in that check. Chrome pairing and start/stop were tested separately over loopback. No physical Wi-Fi, Safari, recording or speaker timing verified. Both trials use unencrypted private Wi-Fi. The release and experimental SongEngine remain separate.

Next, follow SPEAKERS.md on a Mac and iPad. Record only the trial signals for five minutes on a third device. Analyze the WAV locally and record offset, drift, p95 and gaps before considering instrument sync.
