import { setUpThirdPartyTrackersInspector } from "../src/inspectors/third-party-trackers";
import { generateReport } from "../src/parser";
import { getDomain } from "tldts";
import {
  FIRST_PARTY,
  FIXTURE_URL,
  launchFixtureBrowser,
} from "./helpers/fixture-hosts";

// The fixture page loads Google Analytics and Hotjar (routed to the local test
// server) plus a first-party /matomo.js, so these exercise the real
// blocklists and @cliqz/adblocker without the internet. handler.ts checks the
// same page end to end (redirects included); this pins down the list details.

const visit = async (url: string) => {
  const browser = await launchFixtureBrowser();
  try {
    const page = (await browser.pages())[0];
    const rows = [];
    await setUpThirdPartyTrackersInspector(page, (e) =>
      rows.push({ message: e })
    );
    await page.goto(url, { waitUntil: "networkidle2" });
    return rows;
  } finally {
    await browser.close();
  }
};

const domainsOf = (urls: string[]) => new Set(urls.map((u) => getDomain(u)));

jest.setTimeout(30000);

it("reports easyprivacy matches and drops first-party analytics", async () => {
  const rows = await visit(FIXTURE_URL);

  // The inspector sees every blocklisted request, first-party /matomo.js included...
  expect(domainsOf(rows.map((r) => r.message.url))).toEqual(
    new Set([FIRST_PARTY, "google-analytics.com", "hotjar.com"])
  );
  // ...but the report keeps only the third-party ones.
  const output = generateReport("third_party_trackers", rows, null, FIRST_PARTY);
  expect(domainsOf(output.map((r) => r.url))).toEqual(
    new Set(["google-analytics.com", "hotjar.com"])
  );
  const ga = output.find((r) => getDomain(r.url) === "google-analytics.com");
  expect(ga.type).toBe("TrackingRequest");
  expect(ga.data.listName).toBe("easyprivacy.txt");
  expect(ga.data.filter).toContain("google-analytics.com");
});
