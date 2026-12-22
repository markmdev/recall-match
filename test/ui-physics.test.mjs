import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import "../ui/dev/hooks.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const SIZES = [[1440, 900], [1280, 800], [960, 800], [390, 844]];
const TABS = ["Setup", "Recalls", "Model names", "Records", "Check a serial", "Accuracy"];
const SMALLEST = 28;

const found = (module) => import(module).catch((error) => (error.code === "ERR_MODULE_NOT_FOUND" ? null : Promise.reject(error)));
const playwright = await found(process.env.PLAYWRIGHT_PATH ? pathToFileURL(process.env.PLAYWRIGHT_PATH).href : "playwright");
const vite = await found(pathToFileURL(root + "ui/node_modules/vite/dist/node/index.js").href);
const missing = [!playwright && "Playwright (npm install --no-save playwright && npx playwright install chromium)", !vite && "the page's packages (cd ui && npm install)"].filter(Boolean);
// WHY: a lock that skips in CI locks nothing, so there a missing browser fails; on a laptop without one it skips.
const skip = missing.length && !process.env.CI ? `Skipped, the page's physics were not checked. Not installed: ${missing.join(", ")}.` : false;

const measure = (page, smallest) => page.evaluate((smallest) => {
  const broken = [], width = window.innerWidth;
  const over = document.documentElement.scrollWidth - width;
  if (over > 0) broken.push(`the page scrolls sideways by ${over} px`);
  for (const control of document.querySelectorAll("button, a, summary, select, input, textarea")) {
    if (control.type === "hidden" || !control.checkVisibility({ visibilityProperty: true })) continue;
    // WHY: a checkbox or radio is hit through its label, so the label is the target.
    const target = (["checkbox", "radio"].includes(control.type) && control.closest("label")) || control, box = target.getBoundingClientRect();
    if (!box.width && !box.height) continue;
    const name = `<${control.tagName.toLowerCase()}> "${(control.innerText || control.getAttribute("aria-label") || control.placeholder || control.name || "").trim().replace(/\s+/g, " ").slice(0, 40)}"`;
    if (box.right > width + 0.5) broken.push(`${name} ends ${Math.round(box.right - width)} px past the right edge`);
    if (box.left < -0.5) broken.push(`${name} starts ${Math.round(-box.left)} px past the left edge`);
    if (box.height < smallest) broken.push(`${name} is ${box.height} px tall, under ${smallest}`);
  }
  for (const el of document.querySelectorAll("main *")) {
    if (!el.clientWidth || el.scrollWidth <= el.clientWidth) continue;
    const ellipsis = !el.closest(".recalls tbody tr") && getComputedStyle(el).textOverflow === "ellipsis";
    if (ellipsis || el.matches("td, th, caption, figcaption, .the-line .head, .the-line .head > *, .table-wrap")) {
      broken.push(`<${el.localName}> "${el.innerText.slice(0, 40)}" needs ${el.scrollWidth} px in ${el.clientWidth} px`);
    }
  }
  // WHY: a box that cuts its text off, or scrolls with no bar in sight, hides recalled products. Text held to a few lines needs its button beside it.
  for (const el of document.querySelectorAll("main *")) {
    if (el.scrollHeight <= el.clientHeight + 1 || !el.clientHeight || getComputedStyle(el).overflowY === "visible" || el.matches("pre, select, textarea, input, thead, .found") || el.closest(".recalls, .whole")) continue;
    if (el.matches("h2[title]") || el.nextElementSibling?.matches(".toggle")) continue;
    broken.push(`<${el.localName} class="${el.className}"> hides ${el.scrollHeight - el.clientHeight} px of "${el.innerText.slice(0, 40)}"`);
  }
  for (const row of document.querySelectorAll(".record tbody tr")) {
    const columns = row.closest("table").tHead.rows[0].cells.length;
    const visible = [...row.cells].filter((cell) => {
      const box = cell.getBoundingClientRect();
      return cell.checkVisibility({ visibilityProperty: true }) && box.width && box.height && box.left >= -0.5 && box.right <= width + 0.5;
    });
    if (visible.length !== columns) broken.push(`only ${visible.length} of ${columns} record columns fit on screen`);
  }
  for (const table of document.querySelectorAll(".record table")) {
    const wide = table.getBoundingClientRect().width, room = table.closest(".table-wrap").clientWidth;
    if (wide > room + 0.5) broken.push(`the record's table is ${Math.round(wide)} px wide in ${room} px`);
    // WHY: on a phone the record is read as stacked blocks and its header row is kept for screen readers only.
    if (table.tHead.getBoundingClientRect().width <= 1) continue;
    for (const heading of table.tHead.rows[0].cells) {
      const box = heading.getBoundingClientRect();
      if (box.left < -0.5 || box.right > width + 0.5) broken.push(`the record's column "${heading.innerText}" runs ${Math.round(Math.max(-box.left, box.right - width))} px off screen`);
    }
  }
  return broken;
}, smallest);

test("the page holds its shape, answers the keyboard and lands on the work, at every width", { skip }, async (t) => {
  assert.deepEqual(missing, [], "CI must install what this test needs");
  process.chdir(root);
  const { handler, portal } = await import("../src/index.js");
  const ask = (name, payload = {}) => (name === "ward" ? portal.ward({ payload: {}, context: { accountId: "dev", extension: { request: { key: payload.request } } } }) : handler[name]({ payload, context: { accountId: "dev" } }));
  const ran = async () => {
    for (;;) {
      const run = await ask("run.status");
      if (run?.done || run?.failed) return run;
      await new Promise((done) => setTimeout(done, 100));
    }
  };

  const server = await vite.createServer({ root: root + "ui", configFile: root + "ui/vite.config.js", logLevel: "error", server: { host: "127.0.0.1", port: 0, strictPort: false } });
  let browser;
  try {
    await server.listen();
    const address = `http://127.0.0.1:${server.httpServer.address().port}/`;
    browser = await playwright.chromium.launch();

    let calls = 0;
    const open = async (width, height, ward, timezoneId) => {
      const context = await browser.newContext({ viewport: { width, height }, timezoneId }), page = await context.newPage(), errors = [];
      page.on("console", (message) => { if (message.type() === "error") errors.push(`console: ${message.text().slice(0, 300)}`); });
      page.on("pageerror", (error) => errors.push(`uncaught: ${String(error.message ?? error).slice(0, 300)}`));
      await page.route("**/favicon.ico", (route) => route.fulfill({ status: 204 }));
      await page.route("**/invoke", async (route) => {
        const { name, payload } = route.request().postDataJSON();
        calls++;
        const answer = await ask(name, payload ?? {}).then((data) => ({ json: data ?? null }), (error) => ({ status: 500, contentType: "text/plain", body: String(error.message ?? error) }));
        calls--;
        await route.fulfill(answer).catch(() => {});
      });
      await page.goto(ward ? `${address}?ward=${ward}` : address);
      await page.locator(ward ? ".ward" : "nav").waitFor({ timeout: 120000 });
      await still(page);
      return { context, page, errors };
    };
    const still = async (page) => {
      let last = "", same = 0;
      for (let tries = 0; same < 3; tries++) {
        if (tries > 300) throw new Error("The page never came to rest.");
        await page.waitForTimeout(100);
        const now = calls ? "" : await page.evaluate(() => `${document.body.innerHTML.length} ${document.documentElement.scrollHeight}`);
        same = now && now === last ? same + 1 : 0;
        last = now;
      }
    };
    const tab = (page, name) => page.locator("nav").getByText(name, { exact: true });
    const landed = (page) => page.locator('nav [aria-current="page"]').innerText();
    const check = async (page, where, broken) => {
      await still(page);
      for (const b of await measure(page, SMALLEST)) broken.add(`${where}: ${b}`);
      if (!(await page.locator("main details:not([open])").count())) return;
      await page.evaluate(() => { for (const d of document.querySelectorAll("main details")) d.open = true; });
      await still(page);
      for (const b of await measure(page, SMALLEST)) broken.add(`${where}, disclosures open: ${b}`);
    };
    const rows = async (page, where, broken) => {
      const list = page.locator("main tbody tr");
      assert.ok(await list.count() >= 2, `${where}: need two different recalls for keyboard activation`);
      const reachable = await list.evaluateAll((all) => all.map((row) => row.tabIndex >= 0 || Boolean(row.querySelector("a[href], button:not([disabled])"))));
      if (reachable.includes(false)) broken.add(`${where}: ${reachable.filter((r) => !r).length} of ${reachable.length} rows can't be reached by keyboard`);
      for (const index of [0, 1]) {
        if (index) {
          await tab(page, where).click();
          await still(page);
        }
        const row = list.nth(index);
        const number = (await row.locator("td:first-child b").innerText()).split(" ")[0];
        const focus = (await row.evaluate((tr) => tr.tabIndex >= 0)) ? row : row.locator("a[href], button:not([disabled])").first();
        await focus.focus();
        await page.keyboard.press("Enter");
        await still(page);
        const top = await page.locator("main .recall-page .recall-top").innerText();
        if (!number || !top.includes(number)) broken.add(`${where}: Enter on row ${index + 1} should open ${number}, got ${top || "no detail"}`);
      }
    };
    const walked = async (t, width, height, steps) => {
      const { context, page, errors } = await open(width, height), broken = new Set();
      try {
        await steps(page, broken);
      } finally {
        await context.close();
      }
      assert.deepEqual([...broken, ...new Set(errors)], [], `at ${width}×${height}`);
    };

    await (await open(1440, 900)).context.close();

    await t.test("FDA calendar dates stay put in Auckland while timestamps use local time", async () => {
      const { context, page, errors } = await open(1280, 800, null, "Pacific/Auckland");
      try {
        const dates = await page.evaluate(async () => {
          const { date } = await import("/src/parts.jsx");
          return ["2026-11-15", "2026-12-22", "2026-12-22T12:00:00Z"].map(date);
        });
        assert.deepEqual(dates, ["Nov 15, 2026", "Dec 22, 2026", "Dec 23, 2026"]);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    });

    await t.test("a new serial immediately removes stale verdicts and actions, including during the request", (t) => walked(t, 1280, 800, async (page) => {
      await tab(page, "Check a serial").click();
      const box = page.getByLabel("Recall number, maker, product, or serial");
      await box.fill("A305BP8847");
      await page.locator(".listed article").getByText("Affected", { exact: true }).first().waitFor();
      const release = Promise.withResolvers();
      await page.route("**/invoke", async (route) => {
        if (route.request().postDataJSON().name === "recalls.search") await release.promise;
        await route.fallback();
      });
      const sent = page.waitForRequest((req) => req.url().endsWith("/invoke") && req.postDataJSON().name === "recalls.search");
      const pending = async () => ({
        results: await page.locator(".search, .listed button").count(),
        looking: await page.getByText("Looking through the recalls…", { exact: true }).isVisible(),
      });
      await box.fill("A305BP8848");
      const immediate = await pending();
      await sent;
      const inflight = await pending();
      release.resolve();
      await page.locator(".search").waitFor();
      assert.deepEqual(immediate, { results: 0, looking: true });
      assert.deepEqual(inflight, immediate);
    }));

    await t.test("a failed check can only retry the model and serials still on screen", async () => {
      const { context, page } = await open(1280, 800);
      const sent = [], number = "Z-2170-2026";
      try {
        await page.route("**/invoke", (route) => {
          const { name, payload } = route.request().postDataJSON();
          if (name === "catch.ask") {
            sent.push(payload);
            if (sent.length <= 2) return route.fulfill({ status: 500, body: "connect ECONNREFUSED" });
          }
          return route.fallback();
        });
        await page.getByLabel("Recall number, maker, product, or serial").fill(number);
        await page.locator(".found button", { hasText: number }).click();
        const chip = (name) => page.getByRole("button", { name, exact: true });
        const serials = page.getByLabel("Serial or lot numbers, one on a line"), retry = chip("Try again");
        await chip("722221").click();
        await serials.fill("181");
        await chip("Check").click();
        await retry.waitFor();
        assert.doesNotMatch(await page.locator("main").innerText(), /ECONNREFUSED/);
        await chip("722222").click();
        assert.equal(await retry.count(), 0, "editing the question retires its failed attempt");
        await chip("Check").click();
        await retry.click();
        await page.locator(".answers article").waitFor();
        assert.deepEqual(sent, ["722221", "722222", "722222"].map((model) => ({ number, model, serials: ["181"] })));
        assert.match(await page.locator(".answers").innerText(), /Look at this unit/i);
        await serials.fill("358");
        assert.equal(await page.locator(".answers").count(), 0);
        await chip("Check").click();
        await page.locator(".answers").getByText("Affected", { exact: true }).waitFor();
        await page.locator(".asked input").fill("722221");
        assert.equal(await page.locator(".answers").count(), 0);
        const release = Promise.withResolvers();
        await page.route("**/invoke", async (route) => {
          if (route.request().postDataJSON().name === "catch.ask") await release.promise;
          await route.fallback();
        });
        const checking = (req) => req.url().endsWith("/invoke") && req.postDataJSON().name === "catch.ask";
        const pending = page.waitForRequest(checking), finished = page.waitForEvent("requestfinished", checking);
        await serials.fill("181");
        await chip("Check").click();
        await pending;
        await serials.fill("22");
        release.resolve();
        await finished;
        await still(page);
        assert.equal(await page.locator(".answers").count(), 0, "a late answer for 181 cannot reappear after editing the serial");
      } finally {
        await context.close();
      }
    });

    await t.test("an unlisted serial shows the product recall without a verdict", (t) => walked(t, 390, 844, async (page, broken) => {
      await page.getByLabel("Recall number, maker, product, or serial").fill("Draeger Atlan A350 ASSH-0999");
      const results = page.locator(".search");
      const status = await results.getByRole("status").innerText();
      assert.match(status, /ASSH-0999.*serial.*Draeger Atlan A350/);
      assert.match(status, /FDA recalls through [A-Z][a-z]+ \d+, \d{4}.*doesn't clear a device/);
      assert.doesNotMatch(await results.innerText(), /Affected|Not affected|No recall matched directly/i);
      const recall = results.getByRole("button", { name: /Z-2207-2026/ });
      assert.match(await recall.innerText(), /Class I/i);
      await check(page, "a model with an unlisted serial", broken);
      await recall.click();
      await page.locator(".asked h3", { hasText: "Z-2207-2026" }).waitFor();
    }));

    await t.test("a product miss names the search and keeps the coverage warning", (t) => walked(t, 1280, 800, async (page) => {
      await page.getByLabel("Recall number, maker, product, or serial").fill("ResMed AirSense");
      const status = await page.locator(".search [role=status]").innerText();
      assert.match(status, /No recall mentions “ResMed AirSense”/);
      assert.doesNotMatch(status, /search by recall number|search its maker/i);
      await page.getByLabel("Recall number, maker, product, or serial").fill("ResMed AirSense 12345678");
      assert.match(await page.locator(".search [role=status]").innerText(), /12345678 isn't listed by serial\. No recall mentions “ResMed AirSense”/);
      assert.match(status, /FDA recalls through [A-Z][a-z]+ \d+, \d{4}.*doesn't clear a device/);
    }));

    await t.test("unresolved IDs are named even if none in a batch matched", (t) => walked(t, 390, 844, async (page, broken) => {
      await tab(page, "Check a serial").click();
      const box = page.getByLabel("Recall number, maker, product, or serial");
      await box.fill("ZZZ99999X, ZQ9");
      const status = page.locator(".search [role=status]");
      await status.waitFor();
      assert.match(await status.innerText(), /ZZZ99999X, ZQ9/);
      await box.fill("Q7");
      await status.waitFor();
      assert.match(await status.innerText(), /Q7/);
      await check(page, "a short ID with no match", broken);
    }));

    await t.test("a product's name leads to its own recall, above anything read as a serial", (t) => walked(t, 390, 844, async (page, broken) => {
      const box = page.getByLabel("Recall number, maker, product, or serial");
      await box.fill("LIFEPAK 15");
      const results = page.locator(".search");
      await results.waitFor();
      assert.match(await results.innerText(), /^Z-2065-2026/);
      assert.doesNotMatch(await results.innerText(), /Affected|Azurion/);
      await check(page, "a product's name searched on Setup", broken);
      await box.fill("Servo-i 12345");
      await page.getByText("No recall that mentions “Servo-i” lists 12345, but 2 other recalls may cover it.").waitFor();
      assert.equal(await page.locator(".listed").count(), 0);
      assert.match(await results.innerText(), /FDA recalls through [A-Z][a-z]+ \d+, \d{4}, and finding nothing doesn't clear a device/);
      await check(page, "a serial only other recalls list", broken);
      await page.getByRole("button", { name: "Check 12345 on its own" }).click();
      await page.locator(".listed article", { hasText: "Z-2625-2026" }).getByText("Affected", { exact: true }).waitFor();
      assert.equal(await box.inputValue(), "12345");
      await box.fill("draeger 1234 ZZQ77");
      assert.match(await results.getByRole("status").innerText(), /ZZQ77/);
      await check(page, "words, a short number and an unknown serial", broken);
    }));

    await t.test("a slow start says it is loading, and a failed call says so in words with a way to try again", async () => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } }), page = await context.newPage();
      const release = Promise.withResolvers(), down = new Set(["home"]);
      await page.route("**/invoke", async (route) => {
        const { name, payload } = route.request().postDataJSON();
        if (name === "home") await release.promise;
        if (down.has(name)) return route.fulfill({ status: 500, contentType: "text/plain", body: "connect ECONNREFUSED 10.0.0.1:443" });
        return route.fulfill({ json: (await ask(name, payload ?? {})) ?? null });
      });
      const refused = async (says) => {
        await page.getByText(says, { exact: true }).waitFor();
        assert.doesNotMatch(await page.locator("main").innerText(), /500|ECONNREFUSED/);
      };
      const again = () => page.getByRole("button", { name: "Try again" }).click();
      try {
        await page.goto(address);
        await page.getByText("Loading Recall Match…").waitFor();
        release.resolve();
        await refused("Recall Match couldn't be loaded.");
        down.clear();
        await again();
        const box = page.getByLabel("Recall number, maker, product, or serial");
        await box.waitFor();
        down.add("recalls.search");
        await box.fill("ASSH-0234");
        await refused("The results couldn't be loaded.");
        down.clear();
        await again();
        await page.locator(".listed article", { hasText: "Z-2207-2026" }).waitFor();
      } finally {
        await context.close();
      }
    });

    for (const [width, height] of SIZES) {
      await t.test(`${width}×${height}, before a list is loaded`, (t) => walked(t, width, height, async (page, broken) => {
        assert.equal(await landed(page), "Setup", "a fresh site lands on Setup");
        const search = await page.getByLabel("Recall number, maker, product, or serial").boundingBox(), own = await page.getByRole("button", { name: "Check your own list" }).boundingBox();
        if (own.y + own.height > height || search.y > own.y) broken.add(`the search at ${Math.round(search.y)} px and the list's button at ${Math.round(own.y)} px of ${height}`);
        const first = await page.locator("main").innerText();
        assert.match(first, /The sample hospital is a 411-unit example list you can remove at any time\./);
        assert.match(first, /FDA recalls through [A-Z][a-z]+ \d+, \d{4}[\s\S]*Check your own list[\s\S]*How accurate is it\?[\s\S]*What leaves your site/);
        assert.doesNotMatch(first, /missed|openFDA|Weekly FDA check|Teamwork Graph/, "nothing of the app's own workings before a list is loaded");
        for (const name of await page.locator("nav button, nav a").allInnerTexts()) {
          await tab(page, name).click();
          await check(page, name, broken);
        }
      }));
    }

    await t.test("a serial typed alone shows its recall's verdict, and a search with no match never reads as clear", (t) => walked(t, 390, 844, async (page, broken) => {
      await tab(page, "Check a serial").click();
      const box = page.getByLabel("Recall number, maker, product, or serial");
      await box.fill("23D98124865J23");
      const hit = page.locator(".listed article", { hasText: "Z-3120-2026" });
      await hit.waitFor();
      assert.match(await hit.innerText(), /Affected[\s\S]*23D98124865J23 is on the recall's list/);
      await check(page, "a serial looked up", broken);
      await box.fill("ZZZ99999X");
      const status = await page.locator(".search [role=status]").innerText();
      assert.match(status, /No recall lists ZZZ99999X\. Search its maker or model too\./);
      assert.match(status, /FDA recalls through [A-Z][a-z]+ \d+, \d{4}.*doesn't clear a device/);
      assert.doesNotMatch(await page.locator(".search").innerText(), /Affected|Not affected/);
      await box.fill("23D98124865J23");
      await hit.getByRole("button").click();
      await page.locator(".answers article", { hasText: "23D98124865J23" }).getByText("Affected").waitFor();
      await box.fill("386, 2025013200139, ZQ9");
      assert.equal(await page.locator(".answers, .asked").count(), 0, "a prior targeted answer and its form leave with the old question");
      await page.locator(".listed article", { hasText: "Z-2212-2026" }).getByText("Affected").waitFor();
      await page.locator(".listed article", { hasText: "Z-0918-2026" }).getByText("Affected").waitFor();
      assert.match(await page.locator(".search [role=status]").innerText(), /ZQ9/);
      await check(page, "mixed serials with many hits", broken);
    }));

    for (const step of ["list", "project", "start"]) assert.equal((await ask("sample.step", { step })).problem, undefined);
    assert.equal((await ran()).failed, undefined, "the sample hospital loads");
    await t.test("one press checks the serial behind a loaded asset tag", (t) => walked(t, 390, 844, async (page, broken) => {
      await tab(page, "Check a serial").click();
      await page.getByLabel("Recall number, maker, product, or serial").fill("BME-20001");
      const results = page.locator(".search");
      assert.match(await results.innerText(), /asset tag.*ASSH-0234/i);
      assert.doesNotMatch(await results.innerText(), /No recall/);
      await check(page, "an asset tag", broken);
      await results.getByRole("button", { name: /ASSH-0234/ }).click();
      await results.locator(".listed article", { hasText: "Z-2207-2026" }).getByText("Affected", { exact: true }).waitFor();
      await page.getByLabel("Recall number, maker, product, or serial").fill("BME-20367");
      await results.getByRole("button", { name: /Check serial/ }).click();
      await results.getByRole("button", { name: /Z-1646-2026/ }).waitFor();
    }));

    await t.test("one Try again recovers both the headline and the recall list", async () => {
      const { context, page } = await open(1280, 800);
      try {
        await tab(page, "Check a serial").click();
        const failOnce = new Set(["results", "recalls.mine"]);
        await page.route("**/invoke", (route) => failOnce.delete(route.request().postDataJSON().name)
          ? route.fulfill({ status: 500, body: "Offline" }) : route.fallback());
        await tab(page, "Recalls").click();
        await page.getByText("Your recalls couldn't be loaded.").waitFor();
        await still(page);
        assert.equal(failOnce.size, 0);
        await page.getByRole("button", { name: "Try again" }).click();
        await page.locator(".headline").waitFor();
        await still(page);
        assert.equal(await page.getByRole("alert").count(), 0);
        assert.ok(await page.locator(".queue tbody tr").count() > 0);
      } finally {
        await context.close();
      }
    });

    const recalls = await Promise.all((await ask("recalls.mine")).map((r) => ask("recall.page", { event: r.event })));
    const strip = recalls.find((r) => r.lines.some((l) => l.number === "Z-3132-2026"));
    for (const [width, height] of SIZES) {
      await t.test(`${width}×${height}, a recall of five lines and five units, and a ward's panel`, (t) => walked(t, width, height, async (page, broken) => {
        assert.match(await page.locator(".status-strip").innerText(), /^Checked [A-Z][a-z]+ \d+, \d{4} · [\d,]+ FDA recalls through [A-Z][a-z]+ \d+, \d{4}/);
        await page.getByText("Some units are on more than one recall.").waitFor();
        await page.locator("main tbody tr", { hasText: strip.lines[0].number }).click();
        await still(page);
        for (const { number } of strip.lines) assert.ok(await page.locator(".lines").getByText(number).isVisible(), `${number} is on the page`);
        const units = page.locator(".unit-row"), quotes = await page.locator(".quote").count();
        if (await units.count() !== strip.units.length || quotes !== 1) broken.add(`${strip.units.length} units with one line show ${quotes} quotes`);
        const { y } = await units.first().boundingBox();
        if (width >= 1280 && y + 40 > height) broken.add(`the first unit starts at ${Math.round(y)} px of ${height}`);
        const more = page.locator(".notice .toggle", { hasText: "Show more" });
        while (await more.count()) await more.first().click();
        await check(page, "a recall's texts shown whole", broken);

        const { context, page: panel, errors } = await open(width, height, "BME-20066 BME-20001");
        const text = await panel.locator(".ward").innerText();
        await context.close();
        assert.deepEqual(errors, []);
        assert.match(text, /only using the device under permanent supervision/);
        assert.equal(text.split("What the maker asks for").length - 1, 2, "one notice for each unit's recall event");
      }));
    }

    const waiting = (r) => r.units.filter((u) => u.task && !u.task.outcome);
    const longestName = (r) => Math.max(...r.units.map((u) => `${u.unit.type}, ${u.unit.where}`.length));
    // WHY: a record's table is tightest for the recall whose units have the longest names, so that recall is the one closed and measured.
    const [widest, ...rest] = recalls.filter((r) => waiting(r).length).sort((a, b) => longestName(b) - longestName(a));
    const [busiest, ...others] = rest.sort((a, b) => waiting(b).length - waiting(a).length);
    const records = [];
    for (const r of [widest, ...others]) {
      for (const u of waiting(r)) assert.equal((await ask("task.close", { unit: u.unit.id, event: r.event, outcome: "removed", note: "Tagged out of service, waiting for the maker's fix." })).problem, undefined);
      const result = await ask("recall.close", { event: r.event });
      if (result.closed) records.push(result);
      if (records.length === 2) break;
    }
    assert.equal(records.length, 2, "two different recalls close");
    const [closed] = records;
    assert.equal(closed.lines[0].number, widest.lines[0].number, "the recall with the longest unit names closes, and its record is the one measured");

    await t.test("closed recalls sit below the open ones, and a recall that can't be read keeps its way back", async () => {
      const { context, page } = await open(1280, 800);
      try {
        const order = await page.locator("main tbody tr").evaluateAll((all) => all.map((row) => row.innerText.includes("Closed ")));
        assert.equal(order.filter(Boolean).length, 2);
        assert.deepEqual(order, [...order].sort(), "no open recall comes after a closed one");
        assert.equal(await page.locator(".closed-recalls tbody tr").count(), 2);
        const { first } = await ask("results");
        assert.match(await page.locator(".headline").innerText(), new RegExp(`^${first.open.yes} of your units`));

        await page.route("**/invoke", (route) => (route.request().postDataJSON().name === "recall.page" ? route.fulfill({ status: 500, contentType: "text/plain", body: "connect ECONNREFUSED" }) : route.fallback()));
        await page.getByRole("button", { name: "Open this recall" }).click();
        await page.getByText("This recall couldn't be loaded.").waitFor();
        assert.doesNotMatch(await page.locator("main").innerText(), /500|ECONNREFUSED/);
        await page.unroute("**/invoke");
        await page.route("**/invoke", async (route) => { const { name, payload } = route.request().postDataJSON(); await route.fulfill({ json: (await ask(name, payload ?? {})) ?? null }); });
        await page.getByRole("button", { name: "Try again" }).click();
        await page.locator(".recall-top").getByText(first.around.recall).waitFor();
        await page.getByRole("button", { name: "← All recalls" }).click();
        await page.locator(".closed-recalls").waitFor();
      } finally {
        await context.close();
      }
    });

    await t.test("a delayed or refused weekly check never polls another job", (t) => walked(t, 1280, 800, async (page) => {
      const reply = Promise.withResolvers();
      const problem = "Another check is already running. Wait for it to finish before starting a weekly check.";
      let polls = 0, starts = 0;
      await page.clock.install();
      await page.route("**/invoke", async (route) => {
        const { name } = route.request().postDataJSON();
        if (name === "week.run") return route.fulfill({ json: ++starts === 1 ? await reply.promise : { done: true } });
        if (name === "run.status") {
          polls++;
          return route.fulfill({ json: { kind: "check", done: new Date().toISOString() } });
        }
        return route.fallback();
      });
      const sent = page.waitForRequest((req) => req.url().endsWith("/invoke") && req.postDataJSON().name === "week.run");
      const start = page.getByRole("button", { name: "Run check now" });
      await start.click();
      await sent;
      try {
        await still(page);
        await page.clock.fastForward(3100);
        await still(page);
        assert.equal(polls, 0, "the previous job is still in run.status until week.run answers");
      } finally {
        reply.resolve({ busy: true, kind: "check", problem });
      }
      await page.getByText(problem, { exact: true }).waitFor();
      await page.clock.fastForward(3100);
      await still(page);
      assert.equal(polls, 0, "a busy reply started no weekly job");
      assert.ok(await page.getByText(problem, { exact: true }).isVisible(), "the refusal stays visible");

      await start.click();
      await still(page);
      await page.clock.fastForward(3100);
      await still(page);
      assert.ok(polls > 0, "a retry accepted by the bridge starts polling");
      assert.ok(await page.locator(".status-strip .problem").isVisible(), "the completion of a different job cannot count as weekly success");
    }));

    for (const [width, height] of SIZES) {
      await t.test(`${width}×${height}, with the sample hospital loaded`, (t) => walked(t, width, height, async (page, broken) => {
        assert.equal(await landed(page), "Recalls", "a site with a list lands on Recalls");
        assert.ok(await page.locator(".the-line .head").isVisible(), "the sample shows the FDA line caption for measurement");
        for (const name of TABS) {
          await tab(page, name).click();
          await check(page, name, broken);
        }

        await tab(page, "Check a serial").click();
        await still(page);
        await page.locator("main .examples button").first().click();
        await page.locator("main textarea").first().waitFor();
        await check(page, "Check a serial, an example answered", broken);

        await tab(page, "Recalls").click();
        await still(page);
        await rows(page, "Recalls", broken);
        await check(page, "a recall opened with Enter", broken);

        await tab(page, "Recalls").click();
        await still(page);
        await page.locator("main tbody tr", { hasText: busiest.lines[0].number }).click();
        await check(page, `the open recall ${busiest.lines[0].number}`, broken);
        const heading = await page.locator(".recall-top h2").innerText();
        if (/Z-\d{4}/.test(heading) || !busiest.product.includes(heading.slice(0, 12))) broken.add(`the open recall is titled "${heading}", not its device`);
        const closeOuts = await page.locator("main .close select").count();
        if (closeOuts !== waiting(busiest).length) broken.add(`the open recall: ${closeOuts} close-out rows for ${waiting(busiest).length} units still to deal with`);

        await tab(page, "Recalls").click();
        await still(page);
        await page.locator("main tbody tr", { hasText: closed.lines[0].number }).click();
        await check(page, `the closed recall ${closed.lines[0].number}`, broken);
        const recorded = await page.locator("main .record tbody tr").count(), working = await page.locator("main .unit-row").count();
        if (recorded !== closed.units.length || working) broken.add(`the closed recall: its ${closed.units.length} units show ${recorded} times in the record and ${working} times above it`);

        await tab(page, "Records").click();
        await still(page);
        await rows(page, "Records", broken);
        await check(page, "a kept record opened with Enter", broken);
      }));
    }

    await t.test("the last open Class I request stays reachable after its unit leaves Assets", async (t) => {
      const { site, ownUnits } = await import("../ui/dev/forge/site.js");
      const { runCheck } = await import("../src/app/run.js");
      assert.equal((await ask("setup.remove")).problem, undefined);
      const [unit, ...others] = ownUnits();
      site.gone = new Set(others.map((u) => u.id));
      const [schema] = await ask("own.lists"), [type] = await ask("own.types", { schemaId: schema.id }), [project] = await ask("own.projects");
      const fields = { serial: "serial", maker: "maker", model: "model" };
      assert.equal((await ask("own.use", { schema, type, fields, project })).problem, undefined);
      assert.equal((await ran()).failed, undefined);
      const [{ event, class: severity, number }] = await ask("recalls.mine");
      assert.equal(severity, "I");
      const searched = await ask("task.notFound", { event, unit: unit.id, note: "Checked the ward." });
      const key = searched.units[0].task.key;
      site.gone.add(unit.id);
      await runCheck(async () => {});
      const result = await ask("results");
      assert.deepEqual([result.recalls, result.tasks.open], [0, 1]);
      await walked(t, 1280, 800, async (page) => {
        assert.equal(await landed(page), "Recalls");
        const row = page.locator("main tbody tr", { hasText: number });
        assert.ok(await row.isVisible(), `the open recall ${number} is in the queue with no current answers`);
        await row.click();
        await page.locator(".recall-page .unit-row", { hasText: key }).waitFor();
      });
    });

    await t.test("an open request still needs an outcome when a corrected serial no longer matches", async (t) => {
      const { site, ownUnits } = await import("../ui/dev/forge/site.js");
      const { runCheck } = await import("../src/app/run.js");
      assert.equal((await ask("setup.remove")).problem, undefined);
      site.gone.clear();
      const [schema] = await ask("own.lists"), [, type] = await ask("own.types", { schemaId: schema.id }), [project] = await ask("own.projects");
      const fields = { serial: "serial", maker: "maker", model: "model" };
      assert.equal((await ask("own.use", { schema, type, fields, project })).problem, undefined);
      assert.equal((await ran()).failed, undefined);
      const { first } = await ask("results");
      const [pending, ...rest] = first.list.flatMap((e) => e.units.map((u) => ({ event: e.event, unit: u.unit.id })));
      assert.equal(rest.length, 6);
      for (const task of rest) assert.equal((await ask("task.close", { ...task, outcome: "removed", note: "" })).problem, undefined);
      site.gone.add(pending.unit);
      site.added.push({ ...ownUnits().find((u) => u.id === pending.unit), serial: "ZZZ99999X" });
      await runCheck(async () => {});
      const result = await ask("results");
      assert.deepEqual(result.first.open, { yes: 0, check: 0 });
      assert.deepEqual(result.tasks, { open: 1, closed: 6 });
      assert.equal((await ask("recall.close", { event: pending.event })).problem, "1 unit still needs an outcome recorded.");
      await walked(t, 1280, 800, async (page) => {
        assert.ok(await page.getByRole("button", { name: "View 1 open request" }).isVisible());
        assert.equal(await page.locator(".headline").innerText(), "1 open request still needs an outcome recorded.");
        assert.equal((await ask("task.close", { ...pending, outcome: "clear", note: "The serial was corrected in Assets." })).problem, undefined);
        await page.reload();
        assert.equal(await page.locator(".headline").innerText(), "Every unit on a recall is dealt with.");
        site.issues.get(result.first.list[0].units[0].task.key).done = false;
        await page.reload();
        assert.equal(await page.locator(".headline").innerText(), "1 recall still needs a review.");
      });
    });
  } finally {
    await browser?.close();
    await server.close();
  }
});
