import {test,expect} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {start} from '../wireless.mjs';
test.use({channel:'chrome'});
test.setTimeout(20000);

async function trial(browser,ms=60000) {
  const helper = await start({address:'127.0.0.1',port:0,inviteMs:ms});
  const mac = await browser.newPage();
  const phone = await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  const errors = [];
  for (const p of [mac,phone]) p.on('pageerror',e => errors.push(e.message));
  await mac.route('https://fonts.googleapis.com/**',route => route.abort());
  await mac.goto(helper.url);
  await mac.waitForFunction(() => window.app?.ui.ready);
  async function invite() {
    await mac.getByText('Pair phone',{exact:true}).click();
    await mac.getByText('Show QR code').click();
    const a = mac.getByText('Test in a second window');
    await expect(a).toBeVisible();
    await expect(mac.locator('dialog[open] canvas')).toBeVisible();
    return a.getAttribute('href');
  }
  async function close() {
    helper.close();
    await Promise.all([mac.close(),phone.close()]);
    expect(errors).toEqual([]);
  }
  return {mac,phone,invite,close};
}

test('single-use QR invitation, host approval, cue, dropped touch holds and fresh pairing',async ({browser,request}) => {
  const {mac,phone,invite,close} = await trial(browser);
  const other = await browser.newPage();
  try {
    await mac.evaluate(() => {
      window.effects = [];
      const post = MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage = function(m,...args) {
        if (m?.t === 'perf') effects.push(m.on);
        return post.call(this,m,...args);
      };
    });
    await mac.click('#tPerform');
    await mac.click('#play');
    const url = await invite();
    if (process.platform === 'darwin') {
      const input = await mac.locator('dialog[open] canvas').screenshot();
      const decoded = execFileSync('swift',['tests/read-qr.swift'],{input,encoding:'utf8'}).trim();
      expect(decoded === url).toBe(true);
    }
    expect((await request.get(new URL('/app.js',url).href)).status()).toBe(404);
    await phone.goto(url);
    await expect(phone.locator('.pp-code')).toBeVisible();
    const code = await phone.locator('.pp-code').innerText();
    await expect(phone.locator('.rm-fill')).toHaveCount(0);
    await other.goto(url);
    await expect(other.getByRole('heading',{name:'Disconnected from Mac'})).toBeVisible();
    await mac.getByText('Approve '+code).click();
    await expect(phone.locator('.rm-fill')).toBeEnabled();
    await mac.waitForFunction(() => app.ui.snap?.step % 16 < 5);
    const bar = await mac.evaluate(() => app.ui.snap.bar);
    await phone.locator('.rm-cue').nth(1).tap();
    await expect(phone.locator('.rm-cue.is-queued')).toContainText('B');
    await mac.waitForFunction(() => app.ui.snap.cur === 1);
    expect(await mac.evaluate(() => app.ui.snap.bar)).toBe(bar+1);
    const cdp = await phone.context().newCDPSession(phone);
    const points = [];
    for (const selector of ['.rm-fill','.rm-xy-wrap']) {
      const r = await phone.locator(selector).boundingBox();
      points.push({id:points.length+1,x:r.x+r.width/2,y:r.y+r.height/2});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points});
    }
    await expect(mac.locator('#perfFill')).toHaveAttribute('aria-pressed','true');
    await mac.waitForFunction(() => effects.at(-1) === true);
    await phone.close();
    await expect(mac.locator('#perfFill')).toHaveAttribute('aria-pressed','false');
    await mac.waitForFunction(() => effects.at(-1) === false);
    await expect(mac.getByText('Pair phone',{exact:true})).toBeVisible();
    await mac.getByText('Last link',{exact:true}).click();
    await expect(mac.getByText(/Next bar · 1 landed · 0 missed/)).toBeVisible();
    await expect(mac.getByText(/Round trip · median/)).toBeVisible();
    console.log(await mac.locator('dialog[open]').innerText());
    await mac.locator('dialog[open] button').click();
    const fresh = await invite();
    expect(new URL(fresh).hash).not.toBe(new URL(url).hash);
    await other.goto(fresh);
    await expect(other.locator('.pp-code')).toBeVisible();
    const next = await other.locator('.pp-code').innerText();
    await mac.getByText('Approve '+next).click();
    await expect(other.locator('.rm-fill')).toHaveAttribute('aria-pressed','false');
    await mac.getByText('Disconnect phone').click();
    await expect(other.getByRole('heading',{name:'Disconnected from Mac'})).toBeVisible();
  } finally {await other.close();await close();}
});

test('unclaimed invitation expires and closes its listener',async ({browser,request}) => {
  const {mac,invite,close} = await trial(browser,1000);
  try {
    const url = await invite();
    await expect(mac.getByText(/Invitation expired/)).toBeVisible();
    await expect(request.get(url,{timeout:1500})).rejects.toThrow();
  } finally {await close();}
});

test('wrong invitation cannot claim the slot and cancel revokes pending approval',async ({browser}) => {
  const {mac,phone,invite,close} = await trial(browser);
  try {
    const url = await invite();
    await phone.goto(new URL('/#wrong',url).href);
    await expect(phone.getByRole('heading',{name:'Disconnected from Mac'})).toBeVisible();
    await phone.goto('about:blank');
    await phone.goto(url);
    await expect(phone.locator('.pp-code')).toBeVisible();
    await mac.getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(phone.getByRole('heading',{name:'Disconnected from Mac'})).toBeVisible();
    await expect(mac.getByText('Pair phone',{exact:true})).toBeVisible();
  } finally {await close();}
});

test('paired iPad defaults to Lead Console, plays keys and reversible Synth XY without mutating patch, and releases on disconnect',async ({browser}) => {
  const helper = await start({address:'127.0.0.1',port:0,inviteMs:60000});
  const mac = await browser.newPage();
  const ipad = await browser.newPage({viewport:{width:1024,height:768},hasTouch:true});
  const errors = [];
  for (const p of [mac,ipad]) p.on('pageerror',e => errors.push(e.message));
  try {
    await mac.route('https://fonts.googleapis.com/**',route => route.abort());
    await mac.goto(helper.url);
    await mac.waitForFunction(() => window.app?.ui.ready);
    await mac.evaluate(() => {
      window.engineMsgs = [];
      const post = MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage = function(m,...args) {
        if (m?.t === 'key' || m?.t === 'patch') window.engineMsgs.push(m);
        return post.call(this,m,...args);
      };
    });
    const baseCut = await mac.evaluate(() => window.app.S.patch.p.filtCut);
    await mac.click('#play');
    await mac.getByText('Pair phone',{exact:true}).click();
    await mac.getByText('Show QR code').click();
    const link = mac.getByText('Test in a second window');
    await expect(link).toBeVisible();
    const url = await link.getAttribute('href');
    await ipad.goto(url);
    await expect(ipad.locator('.pp-code')).toBeVisible();
    const code = await ipad.locator('.pp-code').innerText();
    await mac.getByText('Approve '+code).click();

    await expect(ipad.locator('.p2s-remote')).toHaveAttribute('data-panel-mode','lead');
    await expect(ipad.locator('.rm-key')).toHaveCount(8);
    await expect(ipad.locator('.rm-key').first()).toBeEnabled();

    const cdp = await ipad.context().newCDPSession(ipad);
    const k2 = await ipad.locator('.rm-key[data-key="2"]').boundingBox();
    const sx = await ipad.locator('.rm-synth-xy').boundingBox();
    const pts = [
      {id:1,x:k2.x+k2.width/2,y:k2.y+k2.height/2},
      {id:2,x:sx.x+sx.width*0.8,y:sx.y+sx.height*0.2}
    ];
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pts[0]]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:pts});

    await mac.waitForFunction(() => window.engineMsgs.some(m => m.t === 'key' && m.deg === 2));
    await mac.waitForFunction((orig) => window.engineMsgs.some(m => m.t === 'patch' && m.patch?.p?.filtCut !== orig), baseCut);
    expect(await mac.evaluate(() => window.app.S.patch.p.filtCut)).toBe(baseCut);

    await ipad.close();
    await mac.waitForFunction(() => window.engineMsgs.filter(m => m.t === 'key').at(-1)?.deg === null);
    await mac.waitForFunction((orig) => window.engineMsgs.filter(m => m.t === 'patch').at(-1)?.patch?.p?.filtCut === orig, baseCut);
    expect(errors).toEqual([]);
  } finally {
    helper.close();
    await Promise.all([mac.close(),ipad.close().catch(() => {})]);
  }
});

test('three-device jam: Mac pairs iPhone (Groove) and iPad (Pads + Pad FX) concurrently with isolated disconnect',async ({browser}) => {
  const helper = await start({address:'127.0.0.1',port:0,inviteMs:60000});
  const mac = await browser.newPage();
  const iphone = await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  const ipad = await browser.newPage({viewport:{width:1024,height:768},hasTouch:true});
  const errors = [];
  for (const p of [mac,iphone,ipad]) p.on('pageerror',e => errors.push(e.message));
  try {
    await mac.route('https://fonts.googleapis.com/**',route => route.abort());
    await mac.goto(helper.url);
    await mac.waitForFunction(() => window.app?.ui.ready);
    await mac.evaluate(() => {
      window.jamMsgs = [];
      const post = MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage = function(m,...args) {
        if (m?.t === 'pad' || (m?.t === 'set' && m.v?.fx)) window.jamMsgs.push(m);
        return post.call(this,m,...args);
      };
    });
    const baseFxWet = await mac.evaluate(() => window.app.S.fx.wet);
    await mac.click('#tPerform');
    await mac.click('#play');

    async function pairDevice(btnText, devPage) {
      await mac.getByText(btnText,{exact:true}).click();
      await mac.getByText('Show QR code').click();
      const link = mac.getByText('Test in a second window');
      await expect(link).toBeVisible();
      await devPage.goto(await link.getAttribute('href'));
      await expect(devPage.locator('.pp-code')).toBeVisible();
      const code = await devPage.locator('.pp-code').innerText();
      await mac.getByText('Approve '+code).click();
    }

    await pairDevice('Pair phone', iphone);
    await expect(mac.locator('#remoteBar')).toContainText('1 device connected');
    await expect(iphone.locator('.p2s-remote')).toHaveAttribute('data-panel-mode','groove');

    await pairDevice('Add 2nd device', ipad);
    await expect(mac.locator('#remoteBar')).toContainText('2 devices connected');
    await expect(iphone.locator('.rm-peer-pill')).toHaveText('P1');
    await expect(ipad.locator('.rm-peer-pill')).toHaveText('P2');
    await expect(ipad.locator('.p2s-remote')).toHaveAttribute('data-panel-mode','pads');

    // iPhone holds Fill; iPad checking Groove sees Fill marked In use · P1, then switches back to Pads
    const phoneCdp = await iphone.context().newCDPSession(iphone);
    const fillBox = await iphone.locator('.rm-fill').boundingBox();
    await phoneCdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:1,x:fillBox.x+fillBox.width/2,y:fillBox.y+fillBox.height/2}]});
    await expect(mac.locator('#perfFill')).toHaveAttribute('aria-pressed','true');

    await ipad.locator('.rm-mode-btn[data-mode="groove"]').click();
    await expect(ipad.locator('.rm-fill')).toHaveClass(/is-busy/);
    await expect(ipad.locator('.rm-fill')).toContainText('In use · P1');
    await ipad.locator('.rm-mode-btn[data-mode="pads"]').click();
    await expect(ipad.locator('.p2s-remote')).toHaveAttribute('data-panel-mode','pads');
    const pad0 = await ipad.locator('.rm-pad[data-pad="0"]').boundingBox();
    const fxBox = await ipad.locator('.rm-padfx-xy').boundingBox();
    const ipadCdp = await ipad.context().newCDPSession(ipad);
    await ipadCdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:1,x:pad0.x+pad0.width/2,y:pad0.y+pad0.height/2}]});
    await ipadCdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:2,x:fxBox.x+fxBox.width*0.8,y:fxBox.y+fxBox.height*0.15}]});

    await mac.waitForFunction(() => window.jamMsgs.some(m => m.t === 'pad' && m.i === 0));
    await mac.waitForFunction((orig) => window.jamMsgs.some(m => m.t === 'set' && m.v?.fx && m.v.fx.wet !== orig), baseFxWet);
    expect(await mac.evaluate(() => window.app.S.fx.wet)).toBe(baseFxWet);

    // Closing iPad restores Pad FX cleanly WITHOUT dropping iPhone's active Fill!
    await ipad.close();
    await expect(mac.locator('#remoteBar')).toContainText('1 device connected');
    await mac.waitForFunction((orig) => window.jamMsgs.filter(m => m.t === 'set' && m.v?.fx).at(-1)?.v.fx.wet === orig, baseFxWet);
    await expect(mac.locator('#perfFill')).toHaveAttribute('aria-pressed','true');

    // Disconnecting iPhone releases Fill cleanly
    await mac.getByText('Disconnect phone',{exact:true}).click();
    await expect(mac.locator('#perfFill')).toHaveAttribute('aria-pressed','false');
    expect(errors).toEqual([]);
  } finally {
    helper.close();
    await Promise.all([mac.close(),iphone.close().catch(() => {}),ipad.close().catch(() => {})]);
  }
});
