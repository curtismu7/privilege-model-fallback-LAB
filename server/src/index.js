import { installNetguard } from './netguard.js';
import { startHttpServer, createApp } from './app.js';
import { allPassed, runChecks } from './doctor.js';
import { loadCustomerConfig, logCustomerWarnings } from './customer.js';
import { allowedExtraHosts, assertBindAllowed, bindHost, resolvePort } from './safety.js';

const TAG = '[privilege-model-fallback-lab]';
const netguard = installNetguard(); // Mock makes zero outbound calls; a request-scoped Real origin is the only exception.

// A bad LAB_ALLOWED_HOSTS is a start-up error with a message, not a 421 on every request.
try { allowedExtraHosts(process.env); } catch (e) { console.error(`${TAG} refusing to start: ${e.message}`); process.exit(1); }

const checks = runChecks();
if (!allPassed(checks)) {
  for (const c of checks.filter((x) => x.level === 'fail')) console.error(`${TAG} refusing to start: ${c.id}: ${c.detail}`);
  process.exit(1);
}
const customer = loadCustomerConfig({ env: process.env });
logCustomerWarnings(customer, console.warn, TAG); // a bad customer.config.json field falls back to its default, and says so here and on the Limits page
const host = assertBindAllowed(bindHost(), process.env);
const { url } = await startHttpServer({ port: resolvePort(), host, app: createApp({ customer, netguard }) });
console.log(`${TAG} lab at ${url} (Mock always available; Real requires explicit configuration; bound to ${host})`);
console.log(`${TAG} health: ${url}api/health`);
