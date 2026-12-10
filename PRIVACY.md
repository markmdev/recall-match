# Privacy

Recall Match is a Forge app. It runs on Atlassian's servers, inside the Atlassian site you install it on. A few things go outside the site, and each is listed here with what it carries.

## What it reads

- Your equipment list in Assets: each unit's tag, type, maker, model, serial or lot number, location and owner.
- The service requests it opened in Jira, to see which are done.
- The name and time zone of the person who confirms a model name or records what was done with a unit, as Jira shows them, and whether the person using the app is a Jira admin.

## What it keeps, and where

It keeps a copy of those units, its answer for each, the requests it opened, and who recorded what was done and when, in Forge's own storage for your site. That storage is Atlassian's. Atlassian deletes it after the app is uninstalled.

## Who sees your units

- **In the app, and through the Rovo agent:** Jira admins only. Anyone else who opens the app can try recalls against devices they type themselves, and sees nothing of your list: no units, results, records, or which list the app checks.
- **On the help center:** when a request names a unit whose model a Class I recall names, the request shows the asset tag or serial its own words name (or "the unit picked in this request"), the FDA's public text of that recall, and Clinical Engineering's general advice to call before using it. It shows nothing that changes with what your team found or did: not the unit's answer, not whether its request is open or done. Nothing else from your list either: no type, model, ward or serial the request didn't name. Anyone who can see the request sees it, with or without a Jira licence.
- **An outside AI client, through Atlassian's MCP server:** only if a site admin switches Recall Match's tools on under Connected apps, and only for a person who is a Jira admin. A client that person connects then gets what the app shows them: units, their wards and serials, answers, request keys and due dates. Anyone else gets only what Try to catch it out gives: a recall's public text checked against a model and serial they type. What the client does with it is between that person and the client's maker, not this app.

## What leaves the site

- **openFDA (api.fda.gov), the FDA's public server.** Once a week, and when someone presses "Run this week's check now", the app asks for the device recalls posted in a range of dates. The request carries those dates and nothing else: no unit, no serial, no name, no site.
- **Atlassian's hosted AI (Forge LLMs).** Some recalls list their lots and serials in a way code can't read. When the weekly check brings one that names a model on your list, the app gives that recall's text, as the FDA published it, to the language model Atlassian hosts for Forge apps. The request carries the FDA's public text and nothing else: no unit, no serial of yours, no name, no site.
- **The app maker's spending ledger** (recall-match-ledger.markmorgan-dev.workers.dev, a Cloudflare Worker). Before each such reading the app asks it whether the reading still fits under the $19 the app may spend on AI across every site. The request carries the recall's number and the most the reading could cost in dollars, and afterwards what it did cost. The ledger keeps those recall numbers and amounts. Nothing else: no site, no unit, no name. Cloudflare runs it, and sees those requests as they pass.

## The Teamwork Graph

If an organisation admin connects it, the app puts each recall that names a model on your list into Atlassian's Teamwork Graph as a document. A document holds only the FDA's public record of the recall: no unit, no request key, no link to your requests. The Teamwork Graph can't limit a document to the people who may see your requests, so none is linked to them. Which recalls are sent still shows which recalls name a model your hospital owns, to anyone who can search the site's Teamwork Graph; connect it only if that is fine. Your units stay in Assets and your requests in Jira, under their own permissions. Removing the list, or the sample hospital, takes the documents out; if Atlassian refuses a deletion, the app keeps track of those documents and deletes them on the next try.

## Nobody else

No analytics, no advertising, no other service.

## Questions

Open an issue at https://github.com/markmdev/recall-match/issues.
