import { KnownDevices } from "puppeteer";
import { setupSessionRecordingInspector } from "../src/inspectors/session-recording";
import { autoScroll } from "../src/pptr-utils/interaction-utils";
import { SessionRecordingEvent } from "../src/types";
import { FIXTURE_URL, launchFixtureBrowser } from "./helpers/fixture-hosts";

// handler.ts doesn't cover this: aggregateReports drops session_recorders
// (the report is an object, not an array), so this is the only check.
jest.setTimeout(30000);
it("checks network requests for known session recorders", async () => {
  const browser = await launchFixtureBrowser();

  try {
    const page = (await browser.pages())[0];
    await page.emulate(KnownDevices["iPhone 13 Mini"]);
    const rows: SessionRecordingEvent[] = [];
    await setupSessionRecordingInspector(page, (e) =>
      rows.push(e as SessionRecordingEvent)
    );
    await page.goto(FIXTURE_URL, { waitUntil: "networkidle2" });
    await autoScroll(page);

    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].type).toBe("SessionRecording");
    expect(rows.map((r) => r.matches).flat()).toContain("static.hotjar.com");
    expect(rows[0].url).toBe("static.hotjar.com/watchdog-noop.js");
  } finally {
    await browser.close();
  }
});
