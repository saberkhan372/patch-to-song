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
