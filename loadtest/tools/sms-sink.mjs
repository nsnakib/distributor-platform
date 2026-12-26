#!/usr/bin/env node
// Staging-only SMS gateway stand-in for load tests. Point the API's app.sms.primary-url and
// fallback-url (SMS_PRIMARY_URL / SMS_FALLBACK_URL) at it. It never sends anything.
//   POST /sms/primary | /sms/fallback   {to, text, messageId}  -> 200 {ok:true}
//   GET  /last?to=+8801...                                    -> the latest text sent to that number (404 if none)
//   GET  /count                                               -> number of messages received
// Usage: node loadtest/tools/sms-sink.mjs [port]   (default 8081; keep it off the public internet)
import http from 'node:http';

const port = Number(process.argv[2] || process.env.PORT || 8081);
const last = new Map();
let count = 0;

http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'POST' && url.pathname.startsWith('/sms/')) {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        try {
          const m = JSON.parse(raw);
          last.set(m.to, m.text);
          count++;
          if (last.size > 100000) last.delete(last.keys().next().value);
        } catch (e) {
          /* ignore malformed bodies */
        }
        res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
      });
    } else if (req.method === 'GET' && url.pathname === '/last') {
      const text = last.get(url.searchParams.get('to'));
      if (text === undefined) res.writeHead(404).end();
      else res.writeHead(200, { 'content-type': 'text/plain' }).end(text);
    } else if (req.method === 'GET' && url.pathname === '/count') {
      res.writeHead(200, { 'content-type': 'text/plain' }).end(String(count));
    } else {
      res.writeHead(404).end();
    }
  })
  .listen(port, () => console.log(`sms-sink listening on :${port}`));
