// setup() shared by the scripts: validate config, sign in, discover tenant data, optional restock.
import { requireConfig, tenantList, hostsOption, num } from '../lib/config.js';
import { mintSessions } from '../lib/sessions.js';
import { staffLogin } from '../lib/auth.js';
import { discoverAll, restock } from '../lib/fixtures.js';

export function baseOptions(extra = {}) {
  return Object.assign(
    {
      hosts: hostsOption(tenantList()),
      setupTimeout: __ENV.SETUP_TIMEOUT || '2h', // paced sign-ins can take a while (login limits)
      summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
    },
    extra,
  );
}

export function prepare({ portal = true } = {}) {
  requireConfig();
  const slugs = tenantList();
  const pool = mintSessions(slugs, { portal });
  // One Owner session per tenant for discovery and restock (per-vu mode signs in once here).
  const owners = {};
  for (const slug of slugs) owners[slug] = (pool.staff[slug] || [])[0] || staffLogin(slug);
  const fx = discoverAll(owners, slugs);
  const qty = num('RESTOCK_QUANTITY', 100000); // units of each product's first unit; 0 disables
  if (qty > 0) for (const slug of slugs) restock(owners[slug], fx[slug], qty);
  return { slugs, pool, fx, owners };
}
