import React, { useState } from "react";
import { useCall } from "./api.js";
import { CatchOut } from "./CatchOut.jsx";
import { Names } from "./Names.jsx";
import { RecallPage } from "./RecallPage.jsx";
import { Recalls } from "./Recalls.jsx";
import { KeptRecord, Records } from "./Records.jsx";
import { Results } from "./Results.jsx";
import { Start } from "./Start.jsx";

export function App() {
  const [page, setPage] = useState("start");
  const [home, error, reload] = useCall("home");
  const loaded = Boolean(home?.setup?.ready);
  const pages = [["start", "Start"], ...(loaded ? [["results", "Result"], ["names", "Model names"], ["recalls", "Recalls"]] : []), ...(loaded || home?.records > 0 ? [["records", "Records"]] : []), ["catch", "Try to catch it out"]];
  const go = (to) => { setPage(to); window.scrollTo(0, 0); };
  return (
    <div className="app">
      <header>
        <h1>Recall Match</h1>
        <nav>{pages.map(([key, title]) => <button key={key} className={page.split(":")[0] === key || (key === "recalls" && page.startsWith("recall:")) || (key === "records" && page.startsWith("record:")) ? "on" : ""} onClick={() => go(key)}>{title}</button>)}</nav>
      </header>
      <main>
        {error && <p className="problem">The app could not load: {error}</p>}
        {page === "start" && home && <Start home={home} reload={reload} go={go} />}
        {page === "results" && <Results go={go} />}
        {page === "names" && <Names go={go} />}
        {page === "recalls" && <Recalls go={go} />}
        {page.startsWith("recall:") && <RecallPage event={page.slice(7)} go={go} />}
        {page === "records" && <Records go={go} />}
        {page.startsWith("record:") && <KeptRecord event={page.slice(7).split("|")[0]} at={page.slice(7).split("|")[1]} go={go} />}
        {page === "catch" && <CatchOut />}
      </main>
    </div>
  );
}
