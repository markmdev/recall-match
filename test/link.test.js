import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { link, unplaced } from "../src/check/check.js";

const { recalls } = JSON.parse(readFileSync(new URL("../recalls/index.json", import.meta.url)));
const linked = (maker, model) => link([{ maker, model }], recalls).map((l) => l.recall);

test("the sample's four Panda warmers come up under the Class I recalls the FDA files under Datex-Ohmeda", () => {
  const { units } = JSON.parse(readFileSync(new URL("../sample/hospital.json", import.meta.url)));
  const pandas = units.filter((u) => u.model === "Panda iRes");
  assert.equal(pandas.length, 4);
  const found = link(pandas, recalls).map((l) => l.recall);
  assert.ok(found.includes("Z-2358-2026"));
  assert.ok(found.includes("Z-2359-2026"));
});

test("a maker with a hyphen links when the list writes it as the FDA does", () => {
  assert.ok(linked("Physio-Control", "LIFEPAK 15").includes("Z-2065-2026"));
  assert.ok(linked("Datex-Ohmeda", "Aisys CS2").includes("Z-3190-2026"));
  assert.ok(linked("Hill-Rom", "Likorall 242 ES").includes("Z-0151-2027"));
});

test("a maker links under the name a hospital knows it by", () => {
  assert.ok(linked("GE Healthcare", "Aisys").includes("Z-3189-2026"));
  assert.ok(linked("Stryker", "LIFEPAK 15").includes("Z-2065-2026"));
  assert.ok(linked("Getinge", "Cardiosave Hybrid").includes("Z-0916-2026"));
  assert.ok(linked("Maquet", "Cardiosave Hybrid").includes("Z-0916-2026"));
  assert.ok(linked("Becton Dickinson", "Alaris 8100").includes("Z-0430-2026"));
  assert.ok(linked("Dräger", "Atlan A350").includes("Z-2207-2026"));
  assert.ok(linked("Drager", "Atlan A350").includes("Z-2207-2026"));
  assert.ok(linked("Liko", "Likorall 242 ES").includes("Z-0151-2027"));
});

test("a maker no recall names, or a name too short to link on, is listed and never dropped", () => {
  const few = [{ number: "Z-1", firm: "Datex-Ohmeda, Inc.", product: "Panda Freestanding Warmer" }, { number: "Z-2", firm: "Nova Biomedical Corp.", product: "StatStrip Glucose" }];
  const units = [
    { maker: "Verathon", model: "BladderScan Prime Plus" }, { maker: "Verathon", model: "BladderScan Prime Plus" },
    { maker: "GE Healthcare", model: "Panda iRes" },
    { maker: "Datex-Ohmeda", model: "X" },
    { maker: "Nova Biomedical", model: "Coffee Maker" },
  ];
  assert.deepEqual(unplaced(units, few), [
    { maker: "Verathon", model: "BladderScan Prime Plus", units: 2, why: "maker" },
    { maker: "Datex-Ohmeda", model: "X", units: 1, why: "short" },
  ]);
});
