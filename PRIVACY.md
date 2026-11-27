# Privacy

Recall Match is a Forge app. It runs on Atlassian's servers, inside the Atlassian site you install it on.

## What it reads

- Your equipment list in Assets: each unit's tag, type, maker, model, serial or lot number, location and owner.
- The tasks it opened in Jira, to see which are done.
- The name of the person who confirms a model name or closes a task, as Jira shows it.

## What it keeps, and where

It keeps a copy of those units, its answer for each, the tasks it opened and who closed them, in Forge's own storage for your site. That storage is Atlassian's. Nothing of it is kept anywhere else, and Atlassian deletes it after the app is uninstalled.

## What leaves Atlassian

Nothing of yours.

Once a week, and when you press "Run this week's check now", the app asks the FDA's public server (api.fda.gov) for the device recalls posted in a range of dates. The request carries those dates and nothing else: no unit, no serial, no name, no site.

## Atlassian's AI

Some recalls list their lots and serials in a way code can't read. When the weekly check brings one, the app gives that recall's text, as the FDA published it, to the language model Atlassian hosts for Forge apps. The request carries the FDA's public text and nothing else: no unit, no serial of yours, no name, no site.

Before each such reading the app asks its maker's ledger (recall-match-ledger.markmorgan-dev.workers.dev, on Cloudflare) whether the reading still fits under the $19 the app may spend on AI across every site. The request carries the recall's number and the most the reading could cost in dollars, and afterwards what it did cost. Nothing else: no site, no unit, no name.

## The Teamwork Graph

If an organisation admin connects it, the app puts each recall that names a model you own into Atlassian's Teamwork Graph as a document. A document holds the FDA's public record of the recall and the keys of its tasks. Your units stay in Assets and your tasks in Jira, under their own permissions.

## Nobody else

No analytics, no advertising, no other service.

## Questions

Open an issue on this repository.
