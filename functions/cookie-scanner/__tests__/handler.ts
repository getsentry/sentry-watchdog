/**
 * End-to-end test of the deployed entrypoint (`main` in src/index.ts).
 *
 * It feeds the handler a Pub/Sub push body shaped exactly like the one
 * sitemap-collector publishes, lets it scan real pages in a real browser
 * (served locally, see fixture-hosts.ts), aggregate the reports, and upload
 * the result. Only Google Cloud Storage is faked. This is the test that
 * should fail if a dependency bump breaks the production path: Puppeteer,
 * @sparticuz/chromium, the adblocker, tldts, tough-cookie, winston, the
 * Functions Framework, or the Sentry SDK.
 *
 * The uploaded JSON is the contract cookie-auditor reads
 * (functions/cookie-auditor/main.py: retrieve_reports_from_bucket), so its
 * shape is asserted here as well.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FIXTURE_COOKIES, FIXTURE_URL, HOST_RESOLVER_ARG, REDIRECT_URL, UNREACHABLE_URL } from './helpers/fixture-hosts';

type Upload = { bucket: string; path: string; data: string; options: any };

const uploads: Upload[] = [];
let tmpDir: string;
let handler: (req: any, res: any) => Promise<void>;

beforeAll(() => {
    // index.ts writes scan output under os.tmpdir(), and aggregateReports
    // reads every report there, so give each run its own directory. Mock
    // os.tmpdir() itself: setting process.env.TMPDIR only changes Jest's
    // per-file copy of the environment, not the one Node's os module reads.
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'watchdog-handler-'));
    jest.doMock('os', () => ({ ...jest.requireActual('os'), tmpdir: () => tmpDir }));
    process.env.AGGREGATE_REPORTS_BUCKET = 'test-bucket';
    delete process.env.LOG_DESTINATION;
    delete process.env.SENTRY_DSN;

    jest.doMock('@google-cloud/storage', () => ({
        Storage: jest.fn().mockImplementation(() => ({
            bucket: (bucket: string) => ({
                file: (filePath: string) => ({
                    save: jest.fn(async (data: string, options: any) => {
                        uploads.push({ bucket, path: filePath, data, options });
                    })
                })
            })
        }))
    }));

    // @sparticuz/chromium ships a Linux-only Chromium. CI (and production)
    // run Linux and use the real thing; on a developer Mac fall back to
    // Puppeteer's own Chrome so the test still runs locally.
    if (process.platform !== 'linux') {
        jest.doMock('@sparticuz/chromium', () => {
            const puppeteer = jest.requireActual('puppeteer');
            return {
                __esModule: true,
                default: {
                    args: [],
                    headless: true,
                    executablePath: async () => puppeteer.executablePath()
                }
            };
        });
    }

    require('../src/index');
    const { getFunction } = require('@google-cloud/functions-framework/testing');
    handler = getFunction('main');
});

afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
});

const pubsubBody = (payload: object) => ({
    message: {
        messageId: 'test-message-id',
        data: Buffer.from(JSON.stringify(payload)).toString('base64')
    }
});

const fakeResponse = () => {
    const res: any = { statusCode: undefined, body: undefined };
    res.status = (code: number) => {
        res.statusCode = code;
        return res;
    };
    res.json = (body: any) => {
        res.body = body;
        return res;
    };
    return res;
};

jest.setTimeout(180000);

it('scans a chunk, records failed pages, and uploads the aggregated report', async () => {
    // Same shape as sitemap-collector's published message (see its main.py).
    const payload = {
        title: 'Sentry Cookie Scanner',
        scanner: {
            headless: true,
            numPages: 0,
            captureHar: false,
            saveScreenshots: false,
            emulateDevice: {
                viewport: { height: 1920, width: 1080 },
                userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.3'
            },
            extraChromiumArgs: ['--disable-features=TrackingProtection3pcd', HOST_RESOLVER_ARG]
        },
        // Fewer workers than pages, so the queue has to keep draining after
        // the first scans finish.
        maxConcurrent: 2,
        chunkSize: 500,
        total_pages: 3,
        total_chunks: 1,
        chunk_no: 1,
        target: [FIXTURE_URL, REDIRECT_URL, UNREACHABLE_URL]
    };

    const res = fakeResponse();
    await handler({ body: pubsubBody(payload) }, res);

    expect(res.body?.error).toBeUndefined();
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.messageId).toBe('test-message-id');

    // Exactly one upload, to today's folder, named after the chunk number.
    expect(uploads).toHaveLength(1);
    const [upload] = uploads;
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    expect(upload.bucket).toBe('test-bucket');
    expect(upload.path).toBe(`${today}/1.json`);
    expect(upload.options.metadata.contentType).toBe('application/json');

    // Contract with cookie-auditor: metadata.total_chunks, failed_pages,
    // and `result` as a JSON *string* of category -> key -> [page urls].
    const uploaded = JSON.parse(upload.data);
    expect(uploaded.metadata).toEqual({
        title: 'Sentry Cookie Scanner',
        date: `${today}/`,
        chunk_no: 1,
        total_chunks: 1,
        total_pages: 3
    });
    expect(uploaded.failed_pages).toEqual([UNREACHABLE_URL]);
    expect(typeof uploaded.result).toBe('string');

    const result = JSON.parse(uploaded.result);
    expect(Object.keys(result).sort()).toEqual(['cookies', 'fb_pixel_events', 'key_logging', 'session_recorders', 'third_party_trackers']);
    expect(res.body.report).toBe(uploaded.result);

    // REDIRECT_URL lands on the same fixture page, so every finding is listed
    // for both scanned pages.
    const scannedPages = [FIXTURE_URL, REDIRECT_URL].sort();
    const sortedValues = (category: object) => Object.values(category).map(pages => [...pages].sort());

    // Both the JS-set and the HTTP Set-Cookie cookie are found, keyed name/domain.
    expect(Object.keys(result.cookies).sort()).toEqual(FIXTURE_COOKIES.map(name => `${name}/www.watchdog-fixture.test`).sort());
    expect(sortedValues(result.cookies)).toEqual([scannedPages, scannedPages]);

    // Third-party trackers are keyed by the blocklist filter that matched.
    // First-party analytics (/matomo.js) is excluded, including on the
    // redirected page, where collect() has to treat the post-redirect domain
    // as the first party.
    const filters = Object.keys(result.third_party_trackers);
    expect(filters).toEqual(expect.arrayContaining([expect.stringContaining('google-analytics.com'), expect.stringContaining('hotjar.com')]));
    expect(filters).not.toEqual(expect.arrayContaining([expect.stringContaining('matomo')]));
    for (const pages of sortedValues(result.third_party_trackers)) {
        expect(pages).toEqual(scannedPages);
    }
});
