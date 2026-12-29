# Five-minute Mac and iPad speaker trial

This measures how far apart two speakers sound, and whether the gap grows. It works offline. Nothing here records, uploads or listens for you.

**What it can tell you today:** how fast the two devices' audio clocks drift apart. **What it cannot:** whether synchronized playback works. The sounds are started by hand, so the starting gap is only how closely you pressed Play.

## Set up

1. On the Mac, open `trial/index.html`. Choose **Save follower.wav** and AirDrop it to the iPad. The Mac can play straight from the page.
2. Put both devices side by side, speakers facing the same way. Use built-in speakers, not Bluetooth.
3. Place a third device as the recorder, the same distance from both speakers. A difference of 34 cm adds 1 ms.
4. Turn off Auto-Lock on the iPad and notifications on both. Set similar, moderate volumes.

## Record

1. Start the recorder. In Voice Memos, use Lossless quality if offered.
2. Press **Play host (low)** on the Mac, then play follower.wav on the iPad **within half a second**. The bar is two seconds long, and the tool cannot tell a gap of one bar from none.
3. Leave everything still for five minutes at 120 BPM. Avoid talking near the recorder.
4. Stop the recording, then both sounds.

## Measure

AirDrop the recording to the Mac. If it is an .m4a, convert it:

```bash
afconvert -f WAVE -d LEI16 recording.m4a recording.wav
```

Choose the WAV in the page, or run this from the `claude` folder:

```bash
node trial/cli.cjs analyze recording.wav
```

## Read the result

| You see | It means |
|---|---|
| Flat line away from zero | A fixed offset: start time, speaker latency and distance together. It can be dialled out |
| Straight sloping line | Drift: the clocks run at different speeds. 6 ms a minute is 100 ppm |
| Flat line with small ripples | What working correction should look like |
| Sudden step, or "fell off the beat" | A device stalled or restarted. Repeat the trial |
| Inconclusive | Do not use the numbers. The reason is shown |

Positive means the follower is late. The remainder is how far 95% of beats sit from the line.

Repeat three times. Then swap the two devices' positions and repeat once: any change is distance or room, not timing.

## What still needs a live shared clock

- A common start. Until both devices agree on a start time, the fixed offset mixes your reaction time with speaker latency.
- Speaker latency on its own. Once both start from a shared clock, the fixed offset that remains is the latency difference, and it can become a saved setting.
- Proof of correction. Run this same trial with the `sync/` experiment connected. The slope should go to about zero, with the gap within 10 ms of its starting value.
