# Claude · independent playback timing experiment

Read [the team brief](README.md). Work only in evaluation/remote-team/claude. Keep this experiment out of the Remote build. You own the timing harness and any experimental changes to your copy of engine.js. No networking, new UI or project schema.

Begin with [the existing clock test](../device-readiness/clocks.cjs). Two starts 80 ms apart at 120 BPM remain 80 ms apart. Measure time against an external audio frame counter because the tape counter can pause during silence.

1. Add an opt-in scheduled start at an agreed future beat for two SongEngine instances. Keep immediate Play and offline rendering identical when no schedule is supplied. Test cancellation, late messages and restart.
2. Simulate separate 44.1 and 48 kHz clocks, nonzero clock drift, variable delivery delay and one lost update. Report the assumed conditions and compare uncorrected timing with your experiment over five minutes of simulated time. Include median, 95th percentile and worst downbeat error, plus any skipped or doubled beats.
3. If needed, try gentle timing correction without moving sample pitch or restarting a bar. Clearly separate engine timing from unknown speaker latency. Run existing engine, FM, FX-step and Fill regressions.

Return a reproducible script, measurements and a recommendation on whether to try a physical two-speaker trial. Flag the smallest engine change needed. Do not integrate it into main.
