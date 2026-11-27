import "@atlaskit/css-reset";
import { view } from "@forge/bridge";
import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.jsx";
import { Ward } from "./Ward.jsx";
import "./page.css";

view.theme.enable();
view.getContext().then((context) => createRoot(document.getElementById("root")).render(context.extension?.type?.startsWith("jiraServiceManagement:") ? <Ward /> : <App />));
