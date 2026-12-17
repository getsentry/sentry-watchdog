var express = require("express");
var app = express();
var path = require("path");

var TEST_PAGES = path.join(__dirname, "..", "__tests__/test-pages");

// Fixture support for the deterministic (no-internet) tests. Tests map every
// hostname to this server with Chromium's --host-resolver-rules, so the Host
// header decides which "site" a request belongs to. The fixture files
// themselves (watchdog-fixture.html, matomo.js, ...) are served statically.

// The fixture page also sets an HTTP cookie (exercises Cookie.HTTP capture).
app.use(function (req, res, next) {
  if (req.path === "/watchdog-fixture.html") {
    res.cookie("fp_http_cookie", "1", { path: "/" });
  }
  next();
});

// Cross-domain redirect: lands on www.watchdog-fixture.test.
app.get("/watchdog-redirect", function (req, res) {
  res.redirect(302, "http://www.watchdog-fixture.test:8125/watchdog-fixture.html");
});

app.use(express.static(TEST_PAGES));
// Loopback only: the fixtures need nothing else, so don't expose them on the network.
app.listen(8125, "127.0.0.1");
