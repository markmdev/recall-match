import React, { useState } from "react";
import { useCall } from "./api.js";
import { CatchOut } from "./CatchOut.jsx";
import { count, date } from "./parts.jsx";

const PAGES = [["start", "Start"], ["catch", "Try to catch it out"]];

export function App() {
  const [page, setPage] = useState("start");
  const [home, error] = useCall("home");
  return (
    <div className="app">
      <header>
        <h1>Recall Match</h1>
        <nav>{PAGES.map(([key, title]) => <button key={key} className={page === key ? "on" : ""} onClick={() => setPage(key)}>{title}</button>)}</nav>
      </header>
      <main>
        {error && <p className="problem">The app could not load: {error}</p>}
        {page === "start" && home && (
          <section>
            <h2>Find every unit a recall names</h2>
            <p>{count(home.events, "FDA device recall")} ({count(home.lines, "product line")}) from {date(home.from)} to {date(home.to)} are read and ready.</p>
            <p><button className="way" onClick={() => setPage("catch")}>Try to catch it out</button></p>
          </section>
        )}
        {page === "catch" && <CatchOut />}
      </main>
    </div>
  );
}
