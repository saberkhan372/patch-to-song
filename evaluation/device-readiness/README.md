# Device handoff check

The snapshot is main at 6d2da5c. The four live runtime files in live/ matched the checkout when checked. The Chrome test uses locally served copies and separate browser storage. It does not touch personal projects.

## Repeat on real hardware

1. In [Patch to song](https://saberkhan372.github.io/patch-to-song/), open ⋯ → My projects → New song. In Perform choose Keys and Tine keys, change Shape and tap Keep. Play a loop for a full bar. Catch patch, switch to Pads and Catch mix. Stop playback.
2. Open My projects, name the test song, then Export file. Record whether a share sheet or a download appears and how the .patchsong file arrives on iPad.
3. Open the app on iPad. Use My projects → Import file. Confirm both catches sound right. In Pattern select FX step and mark beat four on the snare. Export a second file under another name.
4. Import that file on a Mac. Reload and check the FX step. Select the first caught pad, choose Open its patch and check the FM amount. Press Done before opening My projects. Reopen the previous Mac song.
5. Record devices, OS, browser or Home Screen, and any greyed out picker entries. A pass requires both sounds, the editable patch, the FX step and the previous Mac project. Share song link skips the full mix.

## Local evidence

Run `../node_modules/.bin/playwright test transfer.spec.mjs` here with local Chrome. See verified.log. Browser automation uses file input and download, bypassing native sharing. The test compares sample lengths and checksums across the two transfers. It also checks that editing the tablet copy leaves the phone copy unchanged.

Run `node clocks.cjs` to check transport timing. Two offline engines at 44.1 and 48 kHz advance against an external frame counter. The second start is delayed by 80 ms on purpose. The nine bar boundaries from 0 to 16 seconds retain that offset. This is a controlled timing test. It measures neither network nor device latency.
