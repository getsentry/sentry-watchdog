import puppeteer from 'puppeteer';
import { defaultPuppeteerBrowserOptions } from '../../src/pptr-utils/default';

// Route every hostname Chromium resolves to the local test server, so tests
// can load "third-party" hosts (google-analytics.com, static.hotjar.com, ...)
// without touching the internet. Fixture URLs keep the test server's port.
// The routes behind these URLs live in config/test-server.js.
export const HOST_RESOLVER_ARG = '--host-resolver-rules=MAP * 127.0.0.1, EXCLUDE localhost';

export const FIRST_PARTY = 'watchdog-fixture.test';
export const FIXTURE_URL = `http://www.${FIRST_PARTY}:8125/watchdog-fixture.html`;
export const REDIRECT_URL = 'http://redirect-source.test:8125/watchdog-redirect';
// Chromium refuses port 1 outright (net::ERR_UNSAFE_PORT), so this fails fast
// and deterministically, exercising the handler's retry + failed_pages path.
export const UNREACHABLE_URL = `http://unreachable.${FIRST_PARTY}:1/`;

// Cookies the fixture page sets: one from JavaScript, one via Set-Cookie.
export const FIXTURE_COOKIES = ['fp_js_cookie', 'fp_http_cookie'];

/** Launch the default browser with fixture host routing turned on. */
export const launchFixtureBrowser = () =>
    puppeteer.launch({
        ...defaultPuppeteerBrowserOptions,
        args: [...defaultPuppeteerBrowserOptions.args, HOST_RESOLVER_ARG],
        headless: true
    });
