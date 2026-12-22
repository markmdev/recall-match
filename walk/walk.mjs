// Walks a new admin's path through the app on a real site, and says what it saw at each step.
//
// It needs a browser tab that is signed in to the site as a Jira admin, with Playwright-style locators:
//
//   const { walk } = await import("<this file>");
//   await walk(tab.playwright, "https://<site>.atlassian.net/jira/apps/<app id>/<environment id>", console.log, (url) => tab.goto(url));
//
// It removes the sample hospital if one is loaded, loads it again and leaves it loaded, with one recall closed.
// It throws at the first step that doesn't show what it should.

const pause = (page, ms) => page.waitForTimeout(ms);

export async function walk(page, address, say, goto) {
  const app = page.frameLocator('iframe[data-testid="hosted-resources-iframe"]');
  const button = (name, exact = false) => app.getByRole("button", { name, exact });
  const text = (selector = "main") => app.locator(selector).innerText({ timeoutMs: 20000 });
  const until = async (what, test, seconds) => {
    for (let waited = 0; waited < seconds; waited += 2) {
      const now = await text().catch(() => "");
      if (test(now)) return now;
      await pause(page, 2000);
    }
    throw new Error(`Waited ${seconds} s for ${what}. The page says: ${(await text().catch(() => "nothing")).slice(0, 600)}`);
  };
  const expect = (what, seen, pattern) => {
    const found = pattern.exec(seen);
    if (!found) throw new Error(`${what}: expected ${pattern}, and the page says: ${seen.slice(0, 600)}`);
    say(`ok  ${what}: ${found[0].replace(/\s+/g, " ").slice(0, 160)}`);
    return found;
  };

  await goto(address);
  await button("Setup", true).click({ timeoutMs: 60000 });
  let seen = await until("the Setup page", (t) => /Load a sample hospital|The sample hospital is loaded/.test(t), 60);
  if (/The sample hospital is loaded/.test(seen)) {
    await button("Remove the sample hospital").click({});
    await button("Delete both").click({});
    await until("the sample to be removed", (t) => /Load a sample hospital/.test(t), 90);
    say("ok  removed the sample hospital that was loaded");
  }

  await button("Check a serial", true).first().click({});
  await button(/^A range/).click({ timeoutMs: 30000 });
  seen = await until("the range example's answers", (t) => /A305BP8848[\s\S]*Not affected/.test(t), 40);
  expect("check a serial, a serial inside the range", seen, /A305BP8847\s+Affected[^\n]*\n[^\n]*\n[^\n]*/);
  expect("check a serial, a serial just outside it", seen, /A305BP8848\s+Not affected[^\n]*/);

  await button("Setup", true).click({});
  const started = Date.now();
  await button("Load a sample hospital").click({ timeoutMs: 30000 });
  seen = await until("the sample hospital to load", (t) => /The sample hospital is loaded|The check stopped|Only a Jira admin|answered \d+/.test(t), 240);
  expect("load a sample hospital", seen, /The sample hospital is loaded\. \d+ units are in Assets[^\n]*/);
  say(`    it took ${Math.round((Date.now() - started) / 1000)} s`);

  await button("See recalls").click({});
  seen = await until("the recalls", (t) => /on a recall's list/.test(t) && /names? a model you own/.test(t), 40);
  expect("what the check found", seen, /\d+ of your units (is|are) on a recall's list\.\s+\d+ more needs? a look\./);
  expect("the check's reach", seen, /Checked [A-Z][a-z]+ \d+, \d+ · [\d,]+ FDA recalls? through [^\n]+/);
  expect("names waiting", seen, /\d+ units? waits? on a model name\./);
  expect("the recalls that name a model", seen, /\d+ recalls? names? a model you own/);
  expect("the most urgent recall first", await app.locator("table.recalls tbody tr").first().innerText({ timeoutMs: 20000 }), /Class I(?!I)\s*Z-\d{4}-\d{4}/);
  expect("a unit's line in its recall", seen, /is line [\d,]+ of a [\d,]+-line recall\./);
  expect("the question for Rovo", seen, /Ask Rovo:\s*[^\n]+/);

  await button("Model names", true).click({});
  await until("the model names", (t) => /Your list writes these names differently/.test(t) && /A350XL/.test(t), 40);
  const name = (spelled) => app.locator(`.names-recall[data-spelled="${spelled}"]`);
  await name("A350XL").getByRole("button", { name: "Same model" }).click({});
  seen = await until("the confirmed name's units", (t) => /checked against Z-2208-2026/.test(t), 60);
  expect("confirm a model name", seen, /\d+ units checked against Z-2208-2026:[^\n]*/);
  await name("A350").getByRole("button", { name: "Not this one" }).click({});
  for (let waited = 0; (await app.locator('.names-recall[data-spelled="A350"][data-state="rejected"]').count()) === 0; waited += 2) {
    if (waited >= 40) throw new Error("The refused name still waits for an answer: " + (await text(".problem").catch(() => "no reason shown")));
    await pause(page, 2000);
  }
  say("ok  refused the name that is another model");
  await name("FM20").getByRole("button", { name: "Same model" }).click({});
  seen = await until("the second confirmed name", (t) => /checked against Z-2522-2026/.test(t), 60);
  expect("confirm the second name", seen, /\d+ units checked against Z-2522-2026:[^\n]*/);

  await button("Accuracy", true).click({});
  seen = await until("the accuracy page", (t) => /We placed \d+ of the sample's units/.test(t), 40);
  expect("this build's measure", seen, /\d+ found, \d+ sent to a person, \d+ missed of \d+ recalled units\.\s+\d+ of \d+ clear units called affected\./);
  expect("the sample, names confirmed", seen, /We placed \d+ of the sample's units on recalls' lists\. The check found \d+[^\n]*/);
  if (/Where the check and the sample differ/.test(seen)) {
    await app.locator(".tested summary").filter({ hasText: "Where the check and the sample differ" }).click({});
    seen = await until("the differences opened", (t) => /We placed it as "/.test(t), 20);
    expect("the explained difference", seen, /Where the check and the sample differ[\s\S]{0,400}?We placed it as "[^"]+"[^\n]*/);
  }

  await button("Recalls", true).click({});
  await until("the recalls", (t) => /names? a model you own/.test(t), 40);
  await app.locator("table.recalls tbody tr").filter({ hasText: "Z-2207-2026" }).click({});
  seen = await until("the recall's page", (t) => /units? to deal with/.test(t), 40);
  expect("a request with the recall's line", seen, /Serial \S+ is on the recall's list:\s+[^\n]+/);
  for (let left = await app.locator(".close select").count(); left > 0; left = await app.locator(".close select").count()) {
    const row = app.locator(".close").first();
    await row.locator("select").selectOption(left % 2 ? "removed" : "corrected", {});
    await row.locator("input").fill(left % 2 ? "Tagged out of service, waiting for the maker's fix." : "The maker's service engineer replaced the ventilator motor.", {});
    await row.getByRole("button", { name: "Close the request" }).click({});
    for (let waited = 0; waited < 60 && (await app.locator(".close select").count()) === left; waited += 2) await pause(page, 2000);
    if ((await app.locator(".close select").count()) === left) throw new Error("A request did not close: " + (await text(".problem").catch(() => "no reason shown")));
  }
  seen = await text();
  expect("every request closed", seen, /\d+ units to deal with: [^\n]*/);
  await button("Close this recall").click({});
  seen = await until("the recall's record", (t) => /Recall record:/.test(t), 60);
  expect("the close and its record", seen, /Recall record: [^\n]*[\s\S]{0,600}?Closed here on [^\n]*/);

  await button("Records", true).click({});
  await until("the records", (t) => /A printable record of each closed recall/.test(t) && /Z-2207-2026/.test(t), 40);
  await app.locator("table.recalls tbody tr").filter({ hasText: "Z-2207-2026" }).first().click({});
  seen = await until("the kept record", (t) => /Recall record: [^\n]*Z-2207-2026/.test(t), 40);
  expect("the record kept under Records", seen, /Recall record: [^\n]*/);

  await button("Recalls", true).click({});
  await until("the recalls once more", (t) => /FDA recalls? through/.test(t), 40);
  await button("Run check now").click({});
  seen = await until("the weekly check", (t) => /No new FDA recalls since the last check\.|[\d,]+ new FDA recalls?\./.test(t), 240);
  expect("this week's check", seen, /No new FDA recalls since the last check\.|[\d,]+ new FDA recalls?\.[^\n]*/);

  await button("Setup", true).click({});
  seen = await until("the weekly check and the Teamwork Graph under Setup", (t) => /Last run [A-Z][a-z]+ \d+, \d+\./.test(t) && /Atlassian accepted|Connected\. No recall names|Not connected yet/.test(t), 60);
  expect("the last weekly check", seen, /Last run [^\n]*/);
  expect("the Teamwork Graph", seen, /(Atlassian accepted \d+ recall documents?|Connected\. No recall names a model you own|Not connected yet)[^\n]{0,80}/);
  say("ok  walked the whole path");
}
