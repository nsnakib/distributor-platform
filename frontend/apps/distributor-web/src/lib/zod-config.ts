import { config } from 'zod';

/**
 * Zod 4 probes `new Function('')` to compile faster parsers. Under our Content-Security-Policy
 * (no 'unsafe-eval') the probe throws, zod falls back, but the browser reports a
 * `securitypolicyviolation` and Lighthouse logs a CSP issue. Declare the choice up front (FE-9.02).
 */
config({ jitless: true });
