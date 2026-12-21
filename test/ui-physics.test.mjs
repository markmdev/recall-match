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
  const { handler } = await import("../src/index.js");
  const ask = (name, payload = {}) => handler[name]({ payload, context: { accountId: "dev" } });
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
    const open = async (width, height) => {
      const context = await browser.newContext({ viewport: { width, height } }), page = await context.newPage(), errors = [];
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
      await page.goto(address);
      await page.locator("nav").waitFor({ timeout: 120000 });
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
        const title = await page.locator("main .recall-page .recall-top").getByRole("heading").allTextContents();
        if (!number || !title.some((text) => text.includes(number))) broken.add(`${where}: Enter on row ${index + 1} should open ${number}, got ${title.join(", ") || "no detail"}`);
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

    for (const [width, height] of SIZES) {
      await t.test(`${width}×${height}, before a list is loaded`, (t) => walked(t, width, height, async (page, broken) => {
        assert.equal(await landed(page), "Setup", "a fresh site lands on Setup");
        for (const name of await page.locator("nav button, nav a").allInnerTexts()) {
          await tab(page, name).click();
          await check(page, name, broken);
        }
      }));
    }

    for (const step of ["list", "project", "start"]) assert.equal((await ask("sample.step", { step })).problem, undefined);
    assert.equal((await ran()).failed, undefined, "the sample hospital loads");
    const recalls = await Promise.all((await ask("recalls.mine")).map((r) => ask("recall.page", { event: r.event })));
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
  } finally {
    await browser?.close();
    await server.close();
  }
});
