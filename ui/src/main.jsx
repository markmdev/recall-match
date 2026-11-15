import "@atlaskit/css-reset";
import { view } from "@forge/bridge";
import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.jsx";
import "./page.css";

view.theme.enable();
createRoot(document.getElementById("root")).render(<App />);
