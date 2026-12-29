import { test, expect, loadApp } from './app-fixture.mjs';
test.use({ channel: 'chrome' });

test('host pairs a local test window and revokes its port', async ({page, appURL}) => {
  await loadApp(page, appURL + '?remote');
  const opened = page.waitForEvent('popup');
  await page.getByText('Pair test controller').click();
  const controller = await opened;
  await expect(controller.getByText('Host is stopped')).toBeVisible();
  await page.click('#play');
  await expect(controller.locator('.rm-fill')).toBeEnabled();
  await controller.getByText('B', {exact:true}).click();
  await expect(controller.locator('.rm-cue.is-queued')).toBeVisible();
  await page.getByText('Disconnect remote').click();
  await expect(controller.getByText(/Disconnected/)).toBeVisible();
});

test('isolated controller cues the next bar without saving, lost link releases both gestures', async ({page:p, browser, appURL}) => {
  const phone = await browser.newPage({hasTouch:true,viewport:{width:390,height:844}});
  try {
    await phone.goto(appURL + 'controller.html');
    await p.route('**/app.js', async route => {
      const response = await route.fetch();
      const body = (await response.text()).replace('// Opt-in', `
        window.attachTestPort = (createHost, wire) => {
          remoteHost = createHost(performSurface.remote, () => {});
          remoteHost.pair(wire);
        };
        window.traceAudio = () => {
          const real = send;
          send = m => { events.push(m); real(m); };
        };
        // Opt-in`);
      await route.fulfill({response, body});
    });
    await loadApp(p, appURL);
    await p.click('#tPerform');
    await p.click('#play');
    await p.waitForFunction(() => app.ui.snap?.playing && app.ui.snap.step >= 4);
    const before = await p.evaluate(() => {
      window.events = []; window.writes = 0;
      traceAudio();
      const tx = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function(...args) {
        if (args[1] === 'readwrite') writes++;
        return tx.apply(this,args);
      };
      return JSON.stringify(app.S);
    });
    let online = true;
    const delays = [];
    await p.exposeFunction('toPhone', data => online && phone.evaluate(data => wire.onmessage?.({data}), data));
    await phone.exposeFunction('toHost', async (data, sent) => {
      if (!online) return;
      const received = await p.evaluate(data => {
        wire.onmessage?.({data});
        return performance.timeOrigin + performance.now();
      }, data);
      if (data.gesture) delays.push(received - sent);
    });
    await phone.evaluate(async () => {
      const {connect} = await import('./remote-client.mjs');
      window.wire = {postMessage:data => toHost(data, performance.timeOrigin + performance.now()),close(){}};
      const {mountRemote} = await import('./remote-panel.mjs');
      const root = document.querySelector('main');
      root.replaceChildren();
      connect(wire,root,(el,send) => {
        const panel = mountRemote(el,send);
        return {update:s => {window.state = s; panel.update(s);}, destroy:panel.destroy};
      });
    });
    await p.evaluate(async () => {
      const {createHost} = await import('./remote-host.mjs');
      window.wire = {postMessage:toPhone,close(){}};
      attachTestPort(createHost, wire);
    });
    await phone.waitForFunction(() => window.state?.playing);
    await p.waitForFunction(() => app.ui.snap.step % 16 < 4);
    const bar = await p.evaluate(() => app.ui.snap.bar);
    await phone.locator('.rm-cue').nth(1).tap();
    const cdp = await phone.context().newCDPSession(phone);
    const touch = touchPoints => cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints});
    const center = async (selector,id) => {
      const r = await phone.locator(selector).boundingBox();
      return {id,x:r.x+r.width/2,y:r.y+r.height/2};
    };
    const fill = await center('.rm-fill',1);
    await touch([fill]);
    const xy = await center('.rm-xy-wrap',2);
    await touch([fill,xy]);
    for (let i = 1; i <= 10; i++) {
      await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[fill,{...xy,x:xy.x+i*4}]});
    }
    await phone.waitForFunction(() => state.queued === 1 && state.current === 0 && state.fill && state.mix);
    await p.waitForFunction(() => app.ui.snap.bar > 0 && app.ui.snap.cur === 1, null, {timeout:5500});
    expect(await p.evaluate(() => app.ui.snap.bar)).toBe(bar + 1);
    await phone.waitForFunction(() => state.queued === null && state.current === 1);
    expect(await phone.evaluate(() => typeof window.app)).toBe('undefined');
    online = false;
    await p.waitForFunction(() => !wire.onmessage);
    const messages = await p.evaluate(() => events.filter(m => ['fill','perf'].includes(m.t)));
    expect(messages[0]).toEqual({t:'fill',on:true});
    const sweep = messages.slice(1,-2);
    expect(sweep.every(m => m.t === 'perf' && m.on && Number.isFinite(m.res))).toBe(true);
    expect(sweep.at(-1).cut).toBeGreaterThan(sweep[0].cut);
    expect(messages.slice(-2)).toEqual([{t:'fill',on:false},{t:'perf',on:false}]);
    delays.sort((a,b) => a-b);
    console.log('Fake bridge send to host ms',delays.map(n => +n.toFixed(1)));
    expect(await p.evaluate(() => JSON.stringify(app.S))).toBe(before);
    expect(await p.evaluate(() => writes)).toBe(0);
    expect(await p.pageErrors()).toEqual([]);
  } finally { await phone.close(); }
});

test('local Fill takes priority and survives remote disconnect', async ({page,appURL}) => {
  await loadApp(page,appURL + '?remote');
  await page.click('#tPerform');
  await page.click('#play');
  const opened = page.waitForEvent('popup');
  await page.getByText('Pair test controller').click();
  const controller = await opened;
  const remote = controller.locator('.rm-fill');
  await expect(remote).toBeEnabled();
  await remote.hover();
  await controller.mouse.down();
  const fill = page.locator('#perfFill');
  await expect(fill).toHaveAttribute('aria-pressed','true');
  await fill.hover();
  await page.mouse.down();
  await page.getByText('Disconnect remote').evaluate(b => b.click());
  await expect(fill).toHaveAttribute('aria-pressed','true');
  await page.mouse.up();
  await expect(fill).toHaveAttribute('aria-pressed','false');
});
