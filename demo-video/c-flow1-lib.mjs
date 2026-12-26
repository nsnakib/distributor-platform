// flow1 helpers on top of ./lib.mjs (which is not modified).
import { execSync } from 'node:child_process';
export * from './lib.mjs';

/** Newest 6-digit login code the SMS sink received for a phone (handles both key orders of the sink's JSON). */
export function readSmsCode(phone, notBefore = []) {
  for (let i = 0; i < 40; i++) {
    const log = execSync('docker logs --tail 600 distributor-sms-sink-1 2>&1', { maxBuffer: 1 << 24 }).toString();
    const re = /"text":\s*"[^"]*?code is (\d{6})[^"]*",\s*"to":\s*"([^"]+)"|"to":\s*"([^"]+)",\s*"text":\s*"[^"]*?code is (\d{6})/g;
    let m, last = null;
    while ((m = re.exec(log))) {
      const [code, to] = m[1] ? [m[1], m[2]] : [m[4], m[3]];
      if (to === phone) last = code;
    }
    if (last && !notBefore.includes(last)) return last;
    execSync('sleep 0.5');
  }
  throw new Error('no SMS code found for ' + phone);
}
