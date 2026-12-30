// Local prototype. Only the controller assets are available on the private interface.
import {createServer} from 'node:http';
import {randomBytes, randomInt} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {networkInterfaces} from 'node:os';
import {createRequire} from 'node:module';
import {WebSocketServer} from 'ws';
import {pathToFileURL} from 'node:url';

const require = createRequire(import.meta.url);
const QRCode = require('qrcode-terminal/vendor/QRCode');
const hostFiles = new Set(['index.html','theme.css','app.js','drum-voices.js','live-wire.mjs','train-rows.mjs','perform-yard.mjs','engine.js','project-file.js','remote-host.mjs','pair.mjs','pairing-panel.mjs',
  'instrument.svg','apple-touch-icon.png','manifest.webmanifest','stage.html','stage.mjs','track-diagram.mjs','marey-score.mjs','movement.mjs','movement-ribbon.mjs']);
const phoneFiles = new Set(['phone.html','theme.css','phone.mjs','pairing-panel.mjs','remote-client.mjs','remote-panel.mjs','port.mjs']);
hostFiles.add('port.mjs');
const codexDir = new URL('./', import.meta.url);
const repoRoot = new URL('../../../', import.meta.url);
const mime = {html:'text/html',css:'text/css',js:'text/javascript',mjs:'text/javascript',svg:'image/svg+xml',png:'image/png',webmanifest:'application/manifest+json'};
const send = (ws, data) => { if (ws.readyState === 1) ws.send(JSON.stringify(data)); };

async function endpoint(address, port, files, accept, home, dirs) {
  const sockets = new WebSocketServer({noServer:true, maxPayload:2048, perMessageDeflate:false});
  let authority;
  const server = createServer(async (req,res) => {
    const file = req.url.split('?')[0].slice(1) || home;
    if (req.headers.host !== authority || req.method !== 'GET' || !files.has(file)) return res.writeHead(404).end();
    let body;
    for (const dir of dirs) {
      try { body = await readFile(new URL(file, dir)); break; } catch {}
    }
    if (!body) return res.writeHead(404).end();
    res.writeHead(200,{'Content-Type':mime[file.split('.').pop()], 'Cache-Control':'no-store',
      'Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff'}).end(body);
  });
  server.on('upgrade',(req,socket,head) => {
    if (req.url !== '/link' || req.headers.host !== authority || req.headers.origin !== 'http://' + authority ||
        sockets.clients.size >= 6) return socket.destroy();
    sockets.handleUpgrade(req,socket,head,ws => {
      ws.on('error',() => ws.terminate());
      accept(ws);
    });
  });
  await new Promise((resolve,reject) => {
    server.once('error',reject);
    server.listen(port,address,resolve);
  });
  authority = address + ':' + server.address().port;
  return {
    origin:'http://' + authority,
    close() {
      server.close();
      server.closeAllConnections();
      for (const ws of sockets.clients) ws.terminate();
      sockets.close();
    }
  };
}

function listen(ws, receive) {
  ws.on('message',(bytes,binary) => {
    if (binary) return ws.terminate();
    let msg;
    try { msg = JSON.parse(bytes.toString()); } catch { return ws.terminate(); }
    if (!msg || typeof msg !== 'object') return ws.terminate();
    receive(msg);
  });
}

export async function start({address,port=8043,inviteMs=60000,speakers=false} = {}) {
  const shared = ['trial.js','clock.mjs','speaker.mjs','pairing-panel.mjs','port.mjs'];
  const localFiles = speakers ? new Set([...shared,'speaker.html','measure.html','pair.mjs','remote-host.mjs']) : hostFiles;
  const clientFiles = speakers ? new Set([...shared,'speaker-phone.html','phone.mjs','remote-panel.mjs','remote-client.mjs']) : phoneFiles;
  const dirs = speakers ? [codexDir, repoRoot] : [repoRoot];
  const maxSlots = speakers ? 1 : 2;
  const slots = new Set();
  const local = await endpoint('127.0.0.1',port,localFiles,async mac => {
    if (slots.size >= maxSlots || !address) {
      send(mac,{error:slots.size >= maxSlots
        ? (maxSlots > 1 ? 'Two companion devices are already active.' : 'Another window is pairing.')
        : 'Join a private Wi-Fi network and restart the helper.'});
      return mac.close();
    }
    let remote, phone, approved = false, ended = false, code;
    let token = randomBytes(24).toString('base64url');
    function end() {
      if (ended) return;
      ended = true;
      clearTimeout(expiry);
      clearTimeout(watch);
      remote?.close();
      mac.close();
      slots.delete(end);
    }
    slots.add(end);
    const deadlineAt = Date.now() + inviteMs;
    const expiry = setTimeout(() => { send(mac,{expired:true}); end(); },inviteMs);
    let watch;
    function refresh() {
      clearTimeout(watch);
      watch = setTimeout(end,3500);
    }
    mac.on('close',end);
    listen(mac,m => {
      if (ended || !phone) return;
      if (!approved) {
        if (!code || m.approve !== code) return end();
        approved = true;
        clearTimeout(expiry);
        refresh();
        send(phone,{paired:true});
        send(mac,{paired:true});
      } else if (m.frame) {
        refresh();
        send(phone,{frame:m.frame});
      }
    });
    try {
      remote = await endpoint(address,0,clientFiles,ws => {
        if (phone || ended) return ws.close();
        const deadline = setTimeout(() => ws.terminate(),5000);
        ws.on('close',() => {
          clearTimeout(deadline);
          if (ws === phone) end();
        });
        listen(ws,m => {
          if (ws !== phone) {
            if (phone || !token || m.join !== token) return ws.close();
            token = null;
            phone = ws;
            clearTimeout(deadline);
            code = String(randomInt(100000,1000000));
            send(mac,{code});
            send(phone,{code,remaining:deadlineAt-Date.now()});
          } else if (approved && m.frame) send(mac,{frame:m.frame});
        });
      },speakers ? 'speaker-phone.html' : 'phone.html', dirs);
      if (ended) return remote.close();
      const url = remote.origin + '/#' + token;
      const qr = new QRCode(-1,0);
      qr.addData(url);
      qr.make();
      // Send QR rows separately from musical traffic, only to the loopback host.
      send(mac,{url,remaining:deadlineAt-Date.now(),rows:qr.modules.map(row => row.map(Number).join(''))});
    } catch {
      send(mac,{error:'Could not open Wi-Fi. Check the network and restart the helper.'});
      end();
    }
  },speakers ? 'speaker.html' : 'index.html', dirs);
  return {url:local.origin+(speakers ? '/' : '/?remote=wifi'),close() {
    for (const end of [...slots]) end();
    local.close();
  }};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const iface = process.argv.slice(2).find(arg => arg !== '--speakers') || 'en0';
  const address = networkInterfaces()[iface]?.find(a => a.family === 'IPv4' && !a.internal &&
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address))?.address;
  if (!address) throw Error('No private IPv4 address on '+iface+'. Join private Wi-Fi or specify the interface.');
  const speakers = process.argv.includes('--speakers');
  const helper = await start({address,speakers,port:speakers?8044:8043});
  console.log('Open',helper.url,'on the Mac. Show QR code opens a temporary listener on',iface);
}
