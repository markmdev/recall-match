#!/usr/bin/env python3
"""Fetches every medical device recall the FDA posted in a span of days, whole, into data/raw/.

    data/fetch.py [END [START]]     END: the last day, today when left out; START: the first, a year before END when
                                    left out. A refresh keeps the shipped copy's first day, so no recall a site has
                                    tasks for drops out of it.

Two openFDA datasets, both free and public: device/recall has each recall's full lot and serial text;
device/enforcement cuts long texts short but has the recall's class. They are joined on the recall's number.
"""
import datetime, json, pathlib, sys, time, urllib.parse, urllib.request

RAW = pathlib.Path(__file__).parent / "raw"
end = datetime.date.fromisoformat(sys.argv[1]) if len(sys.argv) > 1 else datetime.date.today()
start = datetime.date.fromisoformat(sys.argv[2]) if len(sys.argv) > 2 else end.replace(year=end.year - 1)


def pull(dataset, field):
    """Every record whose date field is in the 12 months, a month at a time: openFDA won't skip past 25,000."""
    rows, day = [], start
    while day <= end:
        last = min((day.replace(day=28) + datetime.timedelta(days=4)).replace(day=1) - datetime.timedelta(days=1), end)
        search, skip = f"{field}:[{day:%Y%m%d} TO {last:%Y%m%d}]", 0
        while True:
            url = f"https://api.fda.gov/device/{dataset}.json?search={urllib.parse.quote(search)}&limit=1000&skip={skip}"
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "recall-data/1.0"}), timeout=120) as r:
                    page = json.load(r)
            except urllib.error.HTTPError as e:
                if e.code == 404: break                     # no recall in that month
                raise
            rows += page["results"]
            skip += 1000
            if skip >= page["meta"]["results"]["total"]: break
            time.sleep(0.5)
        print(f"{dataset} {day:%Y-%m}: {len(rows)} so far", flush=True)
        day = last + datetime.timedelta(days=1)
        time.sleep(0.5)
    return rows


RAW.mkdir(exist_ok=True)
whole = pull("recall", "event_date_posted")
classes = pull("enforcement", "report_date")
json.dump({"from": str(start), "to": str(end), "recall": whole, "enforcement": classes}, open(RAW / "openfda.json", "w"))
print(f"{len(whole)} recalls posted from {start} to {end}; {len(classes)} enforcement records")
