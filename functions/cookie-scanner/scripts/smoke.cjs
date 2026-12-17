// Load the committed, compiled entrypoint exactly as Cloud Run functions
// does (plain `require` of package.json "main", no Jest, no mocks) and check
// that `main` is registered with the Functions Framework.
//
// Jest replaces the ESM-only @themarkup/puppeteer-har with a CommonJS stub,
// so the test suite can't catch a dependency that stops being loadable via
// require(esm) on the Node runtime. This does.
const path = require('path');

const pkg = require('../package.json');
require(path.join(__dirname, '..', pkg.main));

const { getFunction } = require('@google-cloud/functions-framework/testing');
if (typeof getFunction('main') !== 'function') {
    console.error(`smoke: ${pkg.main} loaded but did not register a "main" function`);
    process.exit(1);
}

// collector.js already required it above; also check the API it relies on.
const har = require('@themarkup/puppeteer-har');
if (typeof har.captureNetwork !== 'function') {
    console.error('smoke: @themarkup/puppeteer-har no longer exports captureNetwork');
    process.exit(1);
}

console.log(`smoke: ${pkg.main} loads on Node ${process.version} and registers "main"`);
process.exit(0);
