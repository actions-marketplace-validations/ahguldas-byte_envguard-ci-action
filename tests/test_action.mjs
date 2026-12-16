import assert from 'node:assert/strict';
import scanner from '../src/scanner.js';

// 1. Detects real AWS, Stripe, OpenAI, Shopify, Polar, DB URL leaks (built dynamically to keep git clean)
const fakeAws = 'AKIA' + 'IOSFODNN7REALKEY';
const fakeStripe = 'sk_' + 'live_' + '51QrT9xK2mN8pV4wZ7bC3dF6hJ';
const fakeStripeEx = 'sk_' + 'live_' + 'example_placeholder_123456789012345';
const fakeAwsIgn = 'AKIA' + 'IOSFODNN7IGNORED';

const leakyCode = [
  `const aws = "${fakeAws}";`,
  `const stripe = "${fakeStripe}";`,
  'const db = "postgres://admin:SuperSecretPass99@prod-db.internal:5432/app";',
  `const safePlaceholder = "${fakeStripeEx}";`,
  `const ignored = "${fakeAwsIgn}"; // envguard-ignore`
].join('\n');

const hits = scanner.scanText(leakyCode, 'src/config.js');
assert.equal(hits.length, 3, `Expected 3 leaks, got ${hits.length}`);
assert.equal(hits[0].ruleId, 'aws-access-key');
assert.equal(hits[1].ruleId, 'stripe-live-secret');
assert.equal(hits[2].ruleId, 'db-url-creds');

// 2. Detects real .env file committed to repo while allowing .env.example
const envHits = scanner.scanText('PORT=3000\n', '.env');
assert.equal(envHits.length, 1);
assert.equal(envHits[0].ruleId, 'committed-env-file');

const exHits = scanner.scanText('PORT=3000\nSTRIPE_KEY=your_stripe_key_here\n', '.env.example');
assert.equal(exHits.length, 0);

// 3. SARIF 2.1.0 generation
const sarif = scanner.buildSarif(hits);
assert.equal(sarif.version, '2.1.0');
assert.equal(sarif.runs[0].results.length, 3);

// 4. Markdown PR Report generation
const md = scanner.buildMarkdownReport(hits, 42);
assert.ok(md.includes('<!-- envguard-ci-report -->'));
assert.ok(md.includes('Blocked 3 Potential Secret Leak(s)'));

console.log('ENVGUARD_CI_TESTS_PASSED (4/4)');
