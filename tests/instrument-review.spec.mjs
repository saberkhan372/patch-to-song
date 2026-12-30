import { test, expect } from './app-fixture.mjs';
import { mkdir, writeFile } from 'node:fs/promises';

test.use({launchOptions:{executablePath:process.env.CHROMIUM_PATH}});
const output = process.env.INSTRUMENT_REVIEW_DIR;
const views = [
  ['Patch', 'tPatch', '#mods'], ['Pattern', 'tPads', '#grid'],
  ['Song', 'tSong', '#lanes'], ['Perform', 'tPerform', '#playGrid'],
];
for (const [device,width,height,touch] of [
  ['Laptop',1366,768,false], ['iPad',820,1180,true], ['Phone',390,844,true],
]) {
  test.describe(device, () => {
    test.use({ viewport:{width,height}, hasTouch:touch, isMobile:touch });
    for (const [view,id,surface] of views) {
      test(view, async ({ page }, info) => {
        const press = selector => page.locator(selector)[touch ? 'tap' : 'click']();
        await press('#' + id);
        await expect(page.locator(surface)).toBeVisible();
        await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        });
        const report = await page.evaluate(() => {
          const overflow = [], clipped = [], covered = [];
          for (const el of document.querySelectorAll('header,#rail,#perfBar,#patTools,#right,#stage,#viewSeg,#deck,#handBar,#perfMode,#beatRuler,#grid,.perfHead')) {
            if (el.clientWidth && el.scrollWidth > el.clientWidth + 1)
              overflow.push([el.id || el.className, el.scrollWidth - el.clientWidth]);
          }
          for (const el of document.querySelectorAll('header button,#rail button,#perfBar button,#patTools button,#song>.row button,#capture,#fxBtn,#handMode button')) {
            if (!el.offsetWidth || el.disabled || el.closest('details:not([open])')) continue;
            const r = el.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
            const key = el.id || el.textContent.trim();
            if (el.scrollWidth > el.clientWidth+2) clipped.push(key);
            if (!el.contains(document.elementFromPoint(x,y))) covered.push(key);
          }
          return { overflow, clipped, covered };
        });
        const folder = output || info.outputDir;
        await mkdir(folder, {recursive:true});
        const path = folder + '/' + device + '-' + view;
        await page.screenshot({path:path+'.png',animations:'disabled'});
        await writeFile(path+'.json', JSON.stringify(report,null,2));
        await expect(page.locator('#'+id)).toHaveAttribute('aria-pressed','true');
        for (const stop of await page.locator('#viewSeg button').all()) {
          await expect(stop).toBeInViewport({ratio:.99});
        }
        if (view === 'Patch') {
          if (device !== 'Phone') await expect.soft(page.locator('#grid .rname').last()).toBeInViewport({ratio:.98});
          await press('#wireModeBtn');
          await expect(page.locator('#mods')).toHaveClass(/track-mode/);
          await press('#play');
          await page.waitForFunction(() => window.app.ui.snap?.playing && window.app.ui.snap.step >= 1);
          await press('#play');
          await expect(page.locator('#play')).toHaveAttribute('aria-pressed','false');
        } else if (view === 'Pattern') {
          await expect.soft(page.locator('#grid .rname').last()).toBeInViewport({ratio:.98});
          const step = '#grid [data-r="0"][data-s="1"]';
          const before = await page.locator(step).getAttribute('aria-pressed');
          await press(step);
          await expect(page.locator(step)).toHaveAttribute('aria-pressed', String(before !== 'true'));
          if (device === 'Phone') {
            await press('#soundJump');
            await expect(page.locator('#edit')).toBeInViewport({ratio:.98});
            await press('#tPads');
            await expect(page.locator('#patTools')).toBeInViewport({ratio:.98});
          }
        } else if (view === 'Song') {
          await expect.soft(page.locator('.lanePad').last()).toBeInViewport({ratio:.98});
          await expect.soft(page.locator('#appMenu summary')).toBeInViewport({ratio:.98});
          await press('#szJourney');
          await press('.lanePad[data-track="02"]');
          await press('#tPads');
          await expect(page.locator('.rname.sel')).toHaveAttribute('data-track','02');
        } else {
          await press('#playPads');
          await expect(page.locator('#playGrid')).toHaveClass(/padMode/);
          await press('#pmSong');
          await expect(page.locator('#play')).toHaveText('Play song');
        }
        expect(report).toEqual({overflow:[],clipped:[],covered:[]});
      });
    }
  });
}
