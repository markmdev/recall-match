# Recall Match

Recall Match checks the FDA's device recalls against your hospital's equipment list in Jira Service Management, down to the serial number. It checks the openFDA records it has, opens a service desk request for each unit a recall's list names, with the recall's own words, and routes unclear matches to a person for review.

Measured on 40 equipment recalls drawn at random from the past year (135 units, written the way a hospital's list holds them): of 62 units the recalls named, this version finds 55, sends 4 to a person and misses 3; 8 of the 55 are found only once a person confirms a model name. Of 55 units the recalls don't name, it calls none affected and sends 6 to a person. Of 18 units whose recall's words leave them to a person, it sends 11 to a person, calls 4 affected and clears 3. Its first run on that set, on 1 December 2026, found 57, sent 2 to a person and missed 3; two of the 57 are listed only under a software version, so a person now looks at them. Its first such measure, on 27 November 2026, on 40 other recalls: it found 52 of 59 named units, sent 3 to a person and missed 4, and called none of 56 affected.

Each task is a service desk request of type "Device recall", with a priority from the recall's class, a link to the unit in Assets, and the unit's department as its component where the space has one by that name. The FDA posts about 19 device recalls a week, about 60 product lines in all.

It is a Forge app for Jira. What it keeps stays in the Atlassian site it is installed on; what goes outside it, and to whom, is in [PRIVACY.md](PRIVACY.md).

## Set it up on your site

You need:

- **A Jira Cloud site with Jira Service Management on a Standard, Premium or Enterprise plan.** Assets comes with those plans, not with Free.
- **To install the app, a site admin** of that site (an organization admin can make you one).
- **To use it, a Jira admin:** the "Administer Jira" global permission. The app shows the hospital's units, results and records only to Jira admins, and makes the sample's equipment list in Assets as you. To check your own list instead, you also need to be an admin of the service space its requests go to.

No key and no account anywhere else. The steps below were walked on a new trial site on 11 December 2026; the two marked *(to verify on a fresh site)* were not.

1. **Check Jira Service Management and Assets.** The app switcher should list Jira Service Management, and Jira's top bar should have Assets. If not, add Jira Service Management from Atlassian Administration → Apps → Explore apps, on Standard or above: Assets is not in the Free plan. Open Assets once so the site has an Assets workspace: until then "Load a sample hospital" says "This site has no Assets workspace."
2. **Install,** as a site admin. Open the [installation link](https://developer.atlassian.com/console/install/eaf65dc3-ecd1-43cb-90dc-859198d9cfd9?signature=AYABeJdZGwHs4LtnkIUu%2BvI%2BqjkAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBLTg%2F8J%2B8rX%2BzgRiSqgFNiAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDI1lpHXTz%2BI1OY7lAQIBEIA7NW23%2BCuAe6bYc2UOFonJmp8l4AbSnduR7z%2B6CcVI6z%2Ffz2TDaqcte71XnKlr068pnWnBcU0WY%2FWuDewAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgG7emDe7Ij0eOtDNCm%2BxvzkAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMkDl9I0Sq%2BiUNuH1KAgEQgDtLajZI0z2hFtNskedd8sXxTqZZCgRE040atRUExtul9ax%2Bf%2FcitTo6VUPQDzE1SUI%2B1hdSu3ck23l3fwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAenKu10Tvp290d474KouICIAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxfVj%2FeCJ4jpjVNryICARCAO1ur5gtRLVLtodqPWzfpTXWz0weknDgiIJ1rZGOT0pdZW3V1OJTeSprQSZliYxWWRlL%2BwlxuE3pGorWZAgAAAAAMAAAQAAAAAAAAAAAAAAAAAIWTUP2mOv1RjCX6Ta4jNYL%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKNscmuepZ5w43wOum%2FgOG5OEWajX%2F2CWqioJyJOPqhP6yTPfypzG4gnLI5%2FNEIEWJipkIQp5ojdAqMk6T68lqVFxg%3D&product=jira) signed in to Atlassian as that admin (the list of sites shows only the sites the signed-in account administers), pick your site and press Install. The app asks to read and write Jira work items and service requests (to open a request for each unit a recall names, and move it to done when you record what was done), to manage Jira projects (to make the sample's service space and add its "Device recall" request type and components), to read and write Assets (to make the sample's equipment list and read yours; it never writes to a list it didn't make), and its own storage.
3. **Open it:** Jira → Apps → Recall Match. Right after installing, it can take a minute to appear there.
4. **Check a serial** before you load anything. It needs no setup: in the search box on the first screen, or under Check a serial, type a serial or lot to see which recalls list it, or pick any recall the app has, or one of the examples, type a model and serials of your own, and see the answer for each with the recall's own line.
5. **Load the sample hospital.** Under Setup, press "Load a sample hospital". As you, it makes an equipment list in Assets, "Sample hospital: clinical equipment", with 411 units, and a service space, "Device recalls (sample hospital)". Then it checks every unit and opens a "Device recall" request for each one a recall's list names. It takes about 3 minutes. Press "See recalls": from then on the app opens on Recalls.
6. **Confirm the model names.** Under Model names, answer "Same model" or "Not this one" for each name the list writes differently from a recall. Until a name is confirmed, its units aren't checked against that recall, and the Recalls page says how many wait. It also counts any unit whose model is too short to look for, which isn't checked against any recall.
7. **Work one recall.** Open a recall from the Recalls page. Close each unit's request with what was done: removed from use, corrected as the recall asks, returned to the maker, or looked at and the recall doesn't apply to it. The app moves the request to done in Jira first, and records nothing if Jira can't. A unit nobody can find gets "Not found yet" with where you looked, and its request stays open in Jira: if someone already moved it to done, the app moves it back, or, when Jira offers it no way back, asks you to reopen it first. When every unit has an answer and Jira says each request is done, close the recall: its record goes under Records. The app reads Jira again whenever it shows a recall, so a request someone reopens, or deletes, in Jira puts the recall back to open, and its old record stays as history.
8. **See the warning on the ward.** Open the help center of "Device recalls (sample hospital)", raise "Get IT help" with BME-20367 in the summary (a ventilator whose model a Class I recall names), and open the request. Under Apps, open Recall Match: the panel shows the recall's public FDA text and Clinical Engineering's advice; it shows the same before and after your team works the unit.
9. **The weekly check** runs by itself; "Run check now" on the Recalls page runs it at once, and Setup shows how the last one went. You need no AI key: the app's maker pays for the few readings it needs, up to $2 a site, and when that is spent, or the maker's ledger can't be reached, those units go to a person instead.

### Removing the sample

"Delete the sample and go on" (or "Remove the sample hospital", under Setup) takes its recalls out of the Teamwork Graph, then deletes the sample's equipment list in Assets and its service space, with every request in it. If Atlassian refuses to delete a recall's document, Remove says so and changes nothing else, and pressing it again deletes them. The records of recalls you closed on it stay under Records, labelled "Sample hospital". You can then point the app at your own list in Assets: it reads that list and never changes it, and its requests go to a service space you pick.

### Who can do what

| | Who |
|---|---|
| Check a serial | Anyone who can open the app |
| See the units, recalls and records, and which list the app checks; close a unit's request; ask the Rovo agent or the MCP tools about units | A Jira admin |
| Load or remove the sample, pick a list, confirm a model name, run the weekly check, close a recall's record | A Jira admin |
| See the warning on the ward: the recall's public text and Clinical Engineering's advice, nothing about the unit's work | Anyone who can see the request in the help center, with or without a Jira licence |

### If the service space is unusable

The sample reuses a space named "Device recalls (sample hospital)" if one is there. If loading stops on that space (someone changed its request types, its "Task" work type or your role in it), press Remove, then delete the space for good: Jira → Settings → Spaces, move it to the trash, and delete it from the trash too, since a space in the trash keeps its name *(to verify on a fresh site)*. Then load the sample again. With your own list, the app names what's wrong with the space you pick (no "Task" work type, a required field it can't fill, the app not allowed to create requests, you not an admin of the space) and what to change, or pick another.

### Rovo and MCP

- **The agent:** in Rovo, switch agent and pick Recall Match. Ask "Which of our units are under a Class I recall?" or "Is serial ASSH-0234 on recall Z-2207-2026? Show me the line."
- **MCP tools for outside AI clients:** a site admin switches them on in Atlassian Administration → Apps → Sites → your site → Connected apps → Recall Match. An outside client then connects to `https://mcp.atlassian.com/forge/eaf65dc3-ecd1-43cb-90dc-859198d9cfd9` and signs in as a person on the site. It gets the two tools, "units-under-recall" and "serial-on-recall". For a Jira admin they answer about the hospital's units; for anyone else, "serial-on-recall" checks a model and serial they give against a recall's public text, as Check a serial does, and "units-under-recall" refuses *(to verify on a fresh site)*.

### Teamwork Graph

An organization admin adds the connector once: Atlassian Administration → Connectors → Add connector → Recall Match → Connect. The next check sends one document for each recall that names a model on your list: the FDA's public record of the recall, with no link to your requests, since the Teamwork Graph can't limit a document to the people who may see them. Setup counts what Atlassian accepted, lists any it refused (they are sent again on the next check), and asks Atlassian about one of them: whether it holds it, and whether its search has indexed it, hasn't yet, or didn't say.

## What it does

- **Three answers for each unit**: Affected (the recall's list names it), Look at this unit (the recall names the model, but its list can't decide the unit, or names it only under a condition the equipment list doesn't show, such as a software version), Not affected (the recall's list doesn't name this unit; it is not a clinical clearance). Each comes with the recall's own line and the unit's serial marked in it; a Not affected answer shows the nearest serial the list does name, labelled as such. A recall that lists no lot or serial at all says so, with its product line.
- **Check a serial**: a serial or lot on its own finds the recalls that list it, with each one's answer; or any recall the app has, a model and serials of your own, and the answer for each. A maker or product typed beside a serial keeps the answers to that maker's recalls, and says when other recalls list the serial. A search that finds nothing says so, gives the date its recalls run to, and says it doesn't clear a device.
- **Load a sample hospital**: 411 units with real model names go into Assets as a list of their own, and their tasks into a service space of their own. Some serials were placed on real recalls' lists, some just off them, and the Accuracy page shows what the check made of each group, with the ones it got differently.
- **Check your own list**: pick the list you keep in Assets, say which of its fields hold the serial, the model and the maker, and choose the service space for the tasks. The app reads the list and changes nothing in it. Stop it and check the same list again later, and each unit keeps the task it had, with what was done.
- **Model names**: where the hospital's list writes a model differently from the FDA, a person says once whether it is the same model. Until then those units aren't checked against that recall, and the Recalls page says how many wait, beside the units whose model is too short to check against any recall.
- **One page for each recall**: its units, each request closed with what was done once Jira has moved it to done, and when every unit has an answer, the recall's record: each unit, what was done, by whom and when, with the recall's line. Records stay, under Records, when the app stops checking a list.
- **The weekly check**: the recalls the FDA posted since, the classes it gave since, the list read again from Assets, and a task for each new unit a recall names. When a unit's answer changes between Affected and Look at this unit while its request is open, the request gets a comment in Jira saying so, and why; its summary and description are never changed after it is opened. A request done in Jira gets no comment, and the recall's page says so.
- **A warning on the ward**: when someone raises a request in the help center that names a unit (its asset tag or serial in the words, or the unit picked in an Assets field) whose model a Class I recall names, the request shows, beside it: "A Class I FDA recall, the most serious kind, names this unit's model. Call Clinical Engineering before you use it.", with the recall and what the maker asks for, from the FDA's public text. It says nothing about the unit's answer or its work, so it reads the same however that goes. It shows to customers without a Jira licence too.
- **Rovo**: an agent, Recall Match, with two actions: which of your units recalls of a class name, and whether one serial is on one recall, each with the recall's own line. They answer about your units for Jira admins only. The same two are tools for outside AI clients through Atlassian's MCP server, once a site admin switches that on under Connected apps.
- **Teamwork Graph**: each recall that names a model the hospital owns goes in as a document holding the FDA's public record, with no link to your requests. Setup counts only what Atlassian accepted.

## How it is laid out

| Folder | What is in it |
|---|---|
| `src/matcher/` | Reads a recall's lot and serial text and answers for one unit. No Forge in it. |
| `src/check/` | Links a list's models to recalls and asks the matcher about every unit. |
| `src/recalls/` | The copy of the last 12 months of recalls that ships with the app, and how it is read. |
| `src/app/` | The Forge side: Assets, Jira, Forge SQL, the weekly check, the Teamwork Graph, and what each screen reads. |
| `src/index.js` | What the page may ask for, the queue's consumer and the weekly trigger. |
| `ui/` | The page: React with Atlassian's components, built by Vite into `ui/dist`. |
| `recalls/` | 3,111 recall lines (984 recalls) from openFDA, packed: everything posted from 15 November 2025, asked for on 15 November 2026. The first was posted 17 November 2025, the last 5 November 2026. |
| `sample/` | The sample hospital and the script that makes it. |
| `data/` | How `recalls/` is made from the FDA's public data (openFDA), and the command that refreshes it. |
| `measure/` | Hand-labelled devices on real recalls, and the script that counts what the matcher gets right. |
| `walk/` | A script that walks the whole path on a real site. |
| `ledger/` | The ledger that keeps every site's AI spending under $19 together. |

Where code can't read a recall's text (about 1 in 4 of the lines), a language model read it ahead of time and code checked every serial it returned against the text. Those readings ship in `recalls/`. A recall that arrives later with such a text, and names a model on the hospital's list (by the FDA's own name, or one a person confirmed), is read by the model Atlassian hosts for Forge apps (Forge LLMs), and code checks its serials the same way. The app's maker pays for those readings, so the app counts what it has used on a site and stops at $2, and every site together stops before $19: before each reading the app holds the most it could cost on a ledger of the maker's own (`ledger/`, a Cloudflare Worker at recall-match-ledger.markmorgan-dev.workers.dev), and settles what it did cost after. When the ledger says no, or can't be reached, the app doesn't call the model. From then on such a recall sends its model's units to a person, as does any the model could not read.

## The numbers

```
npm run measure
```

runs the matcher on three hand-labelled sets of devices placed on real 2025 recalls and prints, for each set, how many named units it found, sent to a person or missed, and how many unnamed units it left alone, sent to a person or flagged wrongly. The matcher was changed after its first run on each of those three.

It also runs the whole check, linking included, on two fresh sets, twice each: once with each model name the list writes differently from the FDA answered as the set's labels say a person would answer it under Model names, and once with no name confirmed, where such a unit has no answer yet ("waiting for a name"). It writes this build's runs to `measure/latest.json`, which the Accuracy page shows beside the first runs. Each is 40 equipment recalls of the shipped year drawn at random, with units written as a hospital's equipment list holds them (the maker's brand name, the model as its label shows it), labelled from the recalls' own words by a reader who never saw the matcher, before the matcher ever ran on them. Each set's first run is kept in `measure/<set>-result.json`, which the Accuracy page shows; a later run prints its numbers and leaves those files as they are. The first runs with no name confirmed were replayed on 10 December 2026, each on the commit of its own first run, and are kept beside them in `measure/<set>-unconfirmed.json`, which names that commit.

### The first run on the second set: 1 December 2026

`measure/fresh-2.json`: 135 units on 40 recalls, drawn with seed 20261201, leaving out every recall event of the first fresh set's draw. The matcher was not changed for it. Its first run:

- Of 62 units a recall names, it found 57, sent 2 to a person and missed 3. With no model name confirmed, the same run found 49, sent 2 to a person and missed 3, and 8 waited for a person to confirm their model's name. All three misses are list rows that never reached their recall: a LinkBio CORE Workstation written as maker Link Bio and its product code 87-9136, an Arjo Carevo, and a Natus MADSEN AccuScreen probe written with its part number. The two sent to a person: a Leksell Gamma Knife Icon serial the recall lists under the Icon, and an Abbott serial typed without the zero after SCM.
- Of 55 units no recall names, it called none affected: it left 49 alone and sent 6 to a person. With no name confirmed, it left 37 alone, sent 5 to a person, and 13 waited for a name.
- Of 18 units the recall's words leave to a person, it sent 10 to a person, called 5 affected and cleared 3. The 5 called affected: a serial inside a three-part range that covers only 46 units, two serials the recall lists under a sibling model (Ingenia 1.5T for a 1.5T CX, Allura Xper FD10F for an FD10C), a da Vinci 5 whose serial the recall lists for its camera, and a CORE Shoulder System when the recall names only its workstation. The 3 cleared: two rows that never reached their recall (a Brainlab AIRO, whose pendants the recall lists, and a Natus MADSEN AccuScreen, whose probe it lists), and a Kico ARVIS serial missing the C3 the recall's serial carries.
- Of the 114 list rows that should reach their recall, 88 did by name, 18 once a person confirmed the name and 8 never did. Of the 21 that shouldn't, 14 never did, 6 were offered to a person to confirm, and 1 reached it by name: a plain Trilogy Evo, on a recall of the Trilogy Evo Universal; its unit went to a person.

### The first measure: 27 November 2026

`measure/fresh.json`: 126 units on 40 other recalls. Its first run, and the matcher was not changed for it:

- Of 59 units a recall names, it found 52, sent 3 to a person and missed 4 (with no model name confirmed: 41 found, 3 to a person, 11 waiting for a name, 4 missed): two because the list's maker is not the name the FDA files (Werfen for Instrumentation Laboratory; Spectral Instruments Imaging for Spectral Instruments), one because the list's model is not the FDA's (a rotor the list calls SW 40 Ti and the FDA ROTOR ASSY-SW40), and one serial typed with the package's P the recall says may be there.
- Of 56 units no recall names, it called none affected: it left 50 alone and sent 6 to a person.
- Of 11 units the recall's words leave to a person, it sent 3 to a person, called 5 affected and cleared 3 it never linked.
- Of the 100 list rows that should reach their recall, 79 did by name, 14 once a person confirmed the name and 7 never did. Of the 26 that shouldn't, 22 never did and 4 were offered to a person to confirm.

The matcher was then changed, among other things to fix those misses (`test/fresh-misses.test.js`), so this set no longer measures it fresh: it now finds 53 of the 59 and sends 6 to a person.

### This version, on the same sets

The matcher changed again on 10 December 2026 (`test/caught.test.js`): a serial the recall lists only under a software version or a sale date, or one between the ends of a range of multi-part serials ("131-2-00580 through 262-3-20277"), is now a unit to look at, not Affected; a lot the recall lists under another catalog heading of the same notice is looked at, not Affected; a limit the recall's words include ("greater than or equal to 8104548") decides its own serial, read only inside that product's own lot or serial clause and only when nothing else there limits it; a barcode typed into the serial field is read for its serial (21), matched only against the recall's serials, and its lot (10), matched only against its lots, and a barcode whose product code (01) the recall gives another product is looked at. On the set of 1 December it now finds 55 of the 62 named units, sends 4 to a person and misses 3 (with no name confirmed: 47, 4, 8 waiting, 3); of the 55 unnamed it calls none affected and sends 6 to a person; of the 18 left to a person it sends 11 to a person, calls 4 affected and clears 3. The two named units it no longer finds are an Alinity serial listed under "Software versions 3.6.1 and lower" and a Philips serial listed for "SW version R11.1 and R12.1": the labels call both Affected, and the check now asks a person to confirm the software. That costs two found on purpose: the check can't see a unit's software, and a confident Affected that turns out wrong costs more than a person's look. The unit it now sends to a person instead of calling it affected is the InnerCool serial inside "131-2-00580 through 262-3-20277".

```
npm test
```

## Working on it

Node 22 or newer.

```
npm install
cd ui && npm install
node dev/server.mjs &     # the app's own code, with Jira, Assets and Forge's storage stood in for
npm run dev               # the page, on http://127.0.0.1:5199
```

The stand-ins are in `ui/dev/forge/`. The weekly check there asks the FDA's real server.

`npm test` also opens the page in a browser, on the same stand-ins, when Playwright is installed (`npm install --no-save playwright && npx playwright install chromium`): at four widths, on every tab, nothing runs off the side, every control is at least 28 px tall, the rows of Recalls and Records open from the keyboard, and nothing logs an error. Without Playwright that one test is skipped and says so.

## Refreshing `recalls/`

```
npm run recalls -- --dry-run
ANTHROPIC_KEY_FILE=<file holding an Anthropic API key> npm run recalls -- --budget <dollars>
```

fetches the FDA's device recalls from openFDA, from the first day `recalls/` already has to today (`--until` sets another day), so no recall a site has requests for drops out. It then buys a reading for each recall code can't read that has none yet: one request to the Messages API on Claude Sonnet 5.5 (unless `--model` names another priced in `data/budget.js`), never retried or continued, and packs `recalls/` again.

`--budget` is the most spent in all, across every run: each run reads `data/spend.json` first and adds to it. Before a reading starts, its worst case (every byte of its prompt as an input token at twice the list price, plus 64,000 output tokens) is charged there; when it ends, that is replaced by the cost of the usage the API reports, unless the request ended without one (refused, cut off or unreadable), when the worst case stays. A reading whose worst case is above `--each` ($1 unless set) is skipped, and a run with less left than one worst case starts nothing. A reported cost above the worst case is counted and stops the run. Keep `data/spend.json` (it isn't committed) for as long as the budget stands. The dry run fetches and counts the readings it would buy, and changes nothing. Readings already in `data/readings/` are never bought twice, so a run cut short can be run again. `data/build.js` refuses to write a copy that drops a recall the last one had. Then run `npm test` and `npm run measure`, and update the count above.

## Deploying your own copy

```
cd ui && npx vite build && cd ..
forge deploy -e production
forge install --site <your site>.atlassian.net --product jira -e production
```

The app calls Atlassian's model only through the ledger, once per app, not per site. To run your own copy, deploy `ledger/` to your own Cloudflare account (`npx wrangler deploy`, then `npx wrangler secret put APP_KEY` and `ADMIN_KEY`), point `LEDGER` in `src/app/reader.js` and the `external.fetch` address in `manifest.yml` at it, and give the app its key with `forge variables set --encrypt -e production LEDGER_KEY <APP_KEY>`. The ledger holds only recall numbers and dollar amounts. `GET /total` with the admin key gives the total, `POST /off` stops every site, `POST /on` starts them again, and `POST /start` with `{"usd": n}` sets what was spent before the ledger.

`walk/walk.mjs` walks the path on a real site, in a browser tab signed in as a Jira admin: it removes a loaded sample, checks a serial, loads the sample, confirms the model names, closes one recall with its record and runs the weekly check, and it stops at the first step that doesn't show what it should.

## What it does not do

- It reads the FDA's recalls, so it is for hospitals in the United States.
- It answers for equipment with a serial or lot number on the list. Supplies tracked only by lot on a shelf are not in an equipment list.
- A rule such as "serial numbers below 22241440282" goes to a person, with the arithmetic done: the answer says whether the unit's serial is below or above the limit. Serials are not always in order, so the app does not decide it. Only the limit itself, where the words include it ("or equal to", "including"), is Affected.
- A serial the recall lists under a software version or another condition the equipment list doesn't hold is a unit to look at, with the condition marked: the app doesn't know which software the unit runs.
- The due dates and priorities on tasks are the app's own: 7 days and Critical for a Class I recall; 30 days for the others, High for Class II or not classed yet, Medium for Class III. The FDA sets none.
