import React, { useRef, useState } from "react";
import { Accuracy } from "./Accuracy.jsx";
import { useCall } from "./api.js";
import { BrandMark } from "./BrandMark.jsx";
import { CatchOut } from "./CatchOut.jsx";
import { Names } from "./Names.jsx";
import { Failed, Loading } from "./parts.jsx";
import { RecallPage } from "./RecallPage.jsx";
import { KeptRecord, Records } from "./Records.jsx";
import { Results } from "./Results.jsx";
import { Start } from "./Start.jsx";

export function App() {
  const [page, setPage] = useState("");
  const [home, error, reload] = useCall("home");
  const loaded = Boolean(home?.setup?.ready);
  if (page === "" && home) setPage(loaded ? "recalls" : "setup");
  const pages = !home ? [] : loaded
    ? [["recalls", "Recalls"], ["names", "Model names"], ["records", "Records"], ["catch", "Check a serial"], ["accuracy", "Accuracy"], ["setup", "Setup"]]
    : [["setup", "Setup"], ["catch", "Check a serial"], ...(home?.records > 0 ? [["records", "Records"]] : []), ["accuracy", "Accuracy"]];
  const on = (key) => page === key || (key === "recalls" && page.startsWith("recall:")) || (key === "records" && page.startsWith("record:")) || (key === "names" && page.startsWith("names:"));
  // WHY: a list opened into one of its rows comes back where it was, on that row, so the place in it isn't lost.
  const place = useRef(null);
  const go = (to) => {
    const returns = place.current?.list === to && place.current.row === page;
    if (/^(recall|record):/.test(to)) place.current = { list: page, row: to, y: window.scrollY };
    else if (!returns) place.current = null;
    setPage(to);
    if (!returns) window.scrollTo(0, 0);
  };
  return (
    <div className="app">
      <header className="app-bar">
        <div className="brand">
          <BrandMark />
          <span className="brand-name">Recall Match</span>
          <span className="brand-sub">FDA device recalls, checked to the serial</span>
        </div>
        <nav aria-label="Recall Match">{pages.map(([key, title]) => <button key={key} className={on(key) ? "on" : ""} aria-current={on(key) ? "page" : undefined} onClick={() => go(key)}>{title}</button>)}</nav>
      </header>
      <main>
        {error ? <Failed what="Recall Match" error={error} again={reload} /> : !home && <Loading>Loading Recall Match…</Loading>}
        {page === "recalls" && <Results reloadHome={reload} go={go} back={place.current} />}
        {page === "setup" && home && <Start home={home} reload={reload} go={go} />}
        {(page === "names" || page.startsWith("names:")) && <Names go={go} focus={page.startsWith("names:") ? page.slice(6) : ""} />}
        {page.startsWith("recall:") && <RecallPage event={page.slice(7)} go={go} />}
        {page === "records" && <Records go={go} back={place.current} />}
        {page.startsWith("record:") && <KeptRecord event={page.slice(7).split("|")[0]} at={page.slice(7).split("|")[1]} go={go} />}
        {page === "catch" && home && <CatchOut to={home.to} />}
        {page === "accuracy" && <Accuracy home={home} go={go} />}
      </main>
    </div>
  );
}
