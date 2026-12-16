var express = require("express");
var app = express();
var path = require("path");

var TEST_PAGES = path.join(__dirname, "..", "__tests__/test-pages");

// Fixture routes for the deterministic (no-internet) tests. Tests map every
// hostname to this server with Chromium's --host-resolver-rules, so the Host
// header decides which "site" a request belongs to.

// First-party page that also sets an HTTP cookie (exercises Cookie.HTTP capture).
app.get("/watchdog-fixture", function (req, res) {
  res.cookie("fp_http_cookie", "1", { path: "/" });
  res.sendFile(path.join(TEST_PAGES, "watchdog-fixture.html"));
});

// First-party analytics script name that easyprivacy matches (`/matomo.js`).
app.get("/matomo.js", function (req, res) {
  res.sendFile(path.join(TEST_PAGES, "watchdog-noop.js"));
});

// Cross-domain redirect: lands on www.watchdog-fixture.test.
app.get("/watchdog-redirect", function (req, res) {
  res.redirect(302, "http://www.watchdog-fixture.test:8125/watchdog-fixture");
});

app.use(express.static(TEST_PAGES));
app.listen(8125);
