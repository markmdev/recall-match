# Recall Match

Recall Match holds each FDA device recall against your hospital's equipment list in Jira Service Management, down to the serial number. It opens a service desk task for each unit it finds, with the recall's own words, and asks a person wherever the recall's list can't decide.

Measured on 1 December 2026, on 40 equipment recalls drawn at random from the past year (135 units, written the way a hospital's list holds them), on its first run: of 62 units the recalls named, it found 57, sent 2 to a person and missed 3; 8 of the 57 were found only once a person confirmed a model name. Of 55 units the recalls didn't name, it called none affected and sent 6 to a person. Of 18 units whose recall's words leave them to a person, it sent 10 to a person, called 5 affected and cleared 3. Its first such measure, on 27 November 2026, on 40 other recalls: it found 52 of 59 named units, sent 3 to a person and missed 4, and called none of 56 affected.

Each task is a service desk request of type "Device recall", with a priority from the recall's class, a link to the unit in Assets, and the unit's department as its component where the space has one by that name. The FDA posts about 19 device recalls a week, about 60 product lines in all.

It is a Forge app for Jira. Everything it keeps stays in the Atlassian site it is installed on.

## What it does

- **Three answers for each unit**: Affected (the recall's list names it), Look at this unit (the recall names the model, but its list can't decide the unit, or names it only under a condition the equipment list doesn't show, such as a software version), Not affected (the recall's list doesn't name this unit; it is not a clinical clearance). Each comes with the recall's own line and the unit's serial marked in it; a Not affected answer shows the nearest serial the list does name, labelled as such. A recall that lists no lot or serial at all says so, with its product line.
- **Try to catch it out**: any recall of the last 12 months, or one the weekly check brought since, a model and serials of your own, and the answer for each.
- **Load a sample hospital**: 411 units with real model names go into Assets as a list of their own, and their tasks into a service space of their own. Some serials were placed on real recalls' lists, some just off them, and the result page shows what the check made of each group, with the ones it got differently.
- **Check your own list**: pick the list you keep in Assets, say which of its fields hold the serial, the model and the maker, and choose the service space for the tasks. The app reads the list and changes nothing in it. Stop it and check the same list again later, and each unit keeps the task it had, with what was done.
- **Model names**: where the hospital's list writes a model differently from the FDA, a person says once whether it is the same model.
- **One page for each recall**: its units, each task closed with what was done, and when every unit has an answer, the recall's record: each unit, what was done, by whom and when, with the recall's line. Records stay, under Records, when the app stops checking a list.
- **The weekly check**: the recalls the FDA posted since, the classes it gave since, the list read again from Assets, and a task for each new unit a recall names.
- **A warning on the ward**: when someone raises a request in the help center that names a unit (its asset tag or serial in the words, or the unit picked in an Assets field) and the unit is under a Class I recall whose task is still open, the request shows, beside it: "This unit is under a Class I recall, the most serious kind. Call Clinical Engineering before you use it.", with the recall and what the maker asks for. It shows to customers without a Jira licence too.
- **Rovo**: an agent, Recall Match, with two actions: which of your units recalls of a class name, and whether one serial is on one recall, each with the recall's own line. The same two are tools for outside AI clients through Atlassian's MCP server, once a site admin switches that on under Connected apps.
- **Teamwork Graph**: each recall that names a model the hospital owns goes in as a document tied to its tasks, so Atlassian's search and Rovo find it.

## How it is laid out

| Folder | What is in it |
|---|---|
| `src/matcher/` | Reads a recall's lot and serial text and answers for one unit. No Forge in it. |
| `src/check/` | Links a list's models to recalls and asks the matcher about every unit. |
| `src/recalls/` | The copy of the last 12 months of recalls that ships with the app, and how it is read. |
| `src/app/` | The Forge side: Assets, Jira, Forge SQL, the weekly check, the Teamwork Graph, and what each screen reads. |
| `src/index.js` | What the page may ask for, the queue's consumer and the weekly trigger. |
| `ui/` | The page: React with Atlassian's components, built by Vite into `ui/dist`. |
| `recalls/` | 3,111 recall lines the FDA posted from 15 November 2025 to 15 November 2026, packed. |
| `sample/` | The sample hospital and the script that makes it. |
| `data/` | How `recalls/` was made from the FDA's public data (openFDA). |
| `measure/` | Hand-labelled devices on real recalls, and the script that counts what the matcher gets right. |
| `walk/` | A script that walks the whole path on a real site. |
| `ledger/` | The ledger that keeps every site's AI spending under $19 together. |

Where code can't read a recall's text (about 1 in 4 of the lines), a language model read it ahead of time and code checked every serial it returned against the text. Those readings ship in `recalls/`. A recall that arrives later with such a text is read by the model Atlassian hosts for Forge apps (Forge LLMs), and code checks its serials the same way. The app's maker pays for those readings, so the app counts what it has used on a site and stops at $2, and every site together stops before $19: before each reading the app holds the most it could cost on a ledger of the maker's own (`ledger/`, a Cloudflare Worker at recall-match-ledger.markmorgan-dev.workers.dev), and settles what it did cost after. When the ledger says no, or can't be reached, the app doesn't call the model. From then on such a recall sends its model's units to a person, as does any the model could not read.

## The numbers

```
npm run measure
```

runs the matcher on three hand-labelled sets of devices placed on real 2025 recalls and prints, for each set, how many named units it found, sent to a person or missed, and how many unnamed units it left alone, sent to a person or flagged wrongly. The matcher was changed after its first run on each of those three.

It also runs the whole check, linking included, on two fresh sets, twice each: once with each model name the list writes differently from the FDA answered as the set's labels say a person would answer it under Model names, and once with no name confirmed, where such a unit has no answer yet ("waiting for a name"). It writes this build's runs to `measure/latest.json`, which the result page shows beside the first runs. Each is 40 equipment recalls of the shipped year drawn at random, with units written as a hospital's equipment list holds them (the maker's brand name, the model as its label shows it), labelled from the recalls' own words by a reader who never saw the matcher, before the matcher ever ran on them. Each set's first run is kept in `measure/<set>-result.json`, which the result page shows; a later run prints its numbers and leaves those files as they are. The first runs with no name confirmed were replayed on 10 December 2026, each on the commit of its own first run, and are kept beside them in `measure/<set>-unconfirmed.json`, which names that commit.

### The current measure: 1 December 2026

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

### This build, on the same sets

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

## On a site

```
cd ui && npx vite build && cd ..
forge deploy -e production
forge install --site <your site>.atlassian.net --product jira -e production
```

The app calls Atlassian's model only through the ledger, once per app, not per site. To run your own copy, deploy `ledger/` to your own Cloudflare account (`npx wrangler deploy`, then `npx wrangler secret put APP_KEY` and `ADMIN_KEY`), point `LEDGER` in `src/app/reader.js` and the `external.fetch` address in `manifest.yml` at it, and give the app its key with `forge variables set --encrypt -e production LEDGER_KEY <APP_KEY>`. The ledger holds only recall numbers and dollar amounts. `GET /total` with the admin key gives the total, `POST /off` stops every site, `POST /on` starts them again, and `POST /start` with `{"usd": n}` sets what was spent before the ledger.

The person who presses "Load a sample hospital" must be a Jira admin: the app makes the Assets list and the service space as that person. Only a Jira admin can also say which list the app checks, confirm a model name, run the weekly check or close a recall's record.

To see the warning on the ward with the sample loaded, open the help center of the space "Device recalls (sample hospital)", raise "Get IT help" with a unit's asset tag in the summary, such as BME-20367 (a ventilator whose model a Class I recall names), and open the request.

For the Teamwork Graph, an organisation admin adds the connector once: Atlassian Administration, Connectors, Add connector, Recall Match, Connect. The documents are the FDA's public records and nothing else.

`walk/walk.mjs` walks the path on a real site, in a browser tab signed in as a Jira admin: it removes a loaded sample, tries a recall, loads the sample, confirms the model names, closes one recall with its record and runs the weekly check, and it stops at the first step that doesn't show what it should.

## What it does not do

- It reads the FDA's recalls, so it is for hospitals in the United States.
- It answers for equipment with a serial or lot number on the list. Supplies tracked only by lot on a shelf are not in an equipment list.
- A rule such as "serial numbers below 22241440282" goes to a person, with the arithmetic done: the answer says whether the unit's serial is below or above the limit. Serials are not always in order, so the app does not decide it. Only the limit itself, where the words include it ("or equal to", "including"), is Affected.
- A serial the recall lists under a software version or another condition the equipment list doesn't hold is a unit to look at, with the condition marked: the app doesn't know which software the unit runs.
- The due dates and priorities on tasks are the app's own: 7 days and Critical for a Class I recall; 30 days for the others, High for Class II or not classed yet, Medium for Class III. The FDA sets none.
