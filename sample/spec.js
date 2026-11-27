// The sample hospital: a made-up US community hospital's clinical engineering list. The model names are real, and so
// are the recalls. The units, their places and their serials are ours.
//
// `recalled` are the models we placed against real recalls posted from February 2026 on, so they stay inside the
// last 12 months through judging. For each, `on` units get serials taken from the recall's own list (at fixed places
// in it, picked without running the matcher), and `off` units get serials that are nowhere in it. `expect` is what a
// person reading the recall would say of each unit; the app's answers are compared with it on the first screen.
//
// `others` are the rest of the list: models that none of the shipped recalls names, which sample/make.js checks, or
// that one names under another name, given with that recall and what a person would say of each unit.

export const recalled = [
  {
    type: "Infusion pump, point-of-care unit", maker: "BD", model: "8015", owner: "Nursing", recall: "Z-1645-2026", serial: /^\d{8}$/,
    on: ["ICU, bed 4", "ICU, bed 9", "Emergency, bay 2", "4 East, room 412", "5 West, room 507", "Oncology infusion, chair 6"],
    off: ["ICU, bed 1", "ICU, bed 2", "ICU, bed 6", "ICU, bed 11", "Emergency, bay 5", "Emergency, bay 8", "4 East, room 403", "4 East, room 408", "4 East, room 415",
      "5 West, room 502", "5 West, room 511", "5 West, room 516", "Oncology infusion, chair 2", "PACU, bay 3", "PACU, bay 7", "Labor and Delivery, room 3", "Cardiology, room 2", "Equipment pool"],
  },
  { type: "Anesthesia workstation", maker: "Draeger", model: "Atlan A350", owner: "Anesthesia", recall: "Z-2207-2026", serial: /^AS[A-Z]{2}-\d{4}$/, on: ["OR 1", "OR 3"], off: ["OR 2", "OR 4"], write: { "OR 3": "no hyphen" } },
  { type: "Anesthesia workstation", maker: "Draeger", model: "Atlan 350 XL", owner: "Anesthesia", recall: "Z-2208-2026", serial: /^AS[A-Z]{2}-\d{4}$/, on: ["OR 5", "OR 7"], off: ["OR 6"] },
  {
    type: "Defibrillator, public access", maker: "HeartSine", model: "SAM 350P", owner: "Facilities", recall: "Z-3120-2026", serial: /^\d\d[A-Z]\d{8}[A-Z]\d\d$/, within: [5, 1648],
    on: ["Main entrance, lobby", "Cafeteria", "Parking garage, level 1"], off: ["Outpatient clinic, front desk", "Staff gym", "Administration, 2nd floor"],
  },
  {
    type: "Infant incubator and warmer", maker: "GE Healthcare", model: "Giraffe OmniBed", owner: "NICU", recall: "Z-2475-2026", serial: /^HDG[A-Z]\d{5}$/,
    on: ["NICU, bay 2", "NICU, bay 5", "NICU, bay 8"], off: ["NICU, bay 1", "NICU, bay 4", "NICU, bay 7"], write: { "NICU, bay 5": "lower case" },
  },
  { type: "Fetal monitor", maker: "Philips", model: "Avalon FM20", owner: "Labor and Delivery", recall: "Z-2522-2026", serial: /^DE\d{8}$/, on: ["Labor and Delivery, room 2", "Labor and Delivery, room 6"], off: ["Labor and Delivery, room 1", "Labor and Delivery, room 4", "Labor and Delivery, triage"] },
  { type: "Hemodialysis machine", maker: "Fresenius Medical Care", model: "2008T BlueStar", owner: "Dialysis", recall: "Z-3017-2026", serial: /^\dT0S\d{6}$/, on: ["Dialysis, station 3", "Dialysis, station 6"], off: ["Dialysis, station 1", "Dialysis, station 2", "Dialysis, station 4", "Dialysis, station 5"] },
  {
    type: "Patient monitor module", maker: "Spacelabs", model: "91496", owner: "Nursing", recall: "Z-2052-2026", serial: /^1496-\d{6}$/,
    on: ["ICU, bed 3", "ICU, bed 7"], off: ["ICU, bed 5", "ICU, bed 8", "ICU, bed 10", "ICU, bed 12", "PACU, bay 1", "PACU, bay 4"], write: { "ICU, bed 7": "no hyphen" },
  },
  { type: "Patient monitor module", maker: "Spacelabs", model: "91496", owner: "Nursing", recall: "Z-1793-2026", serial: /^1496-\d{6}$/, on: ["Cardiology, room 1", "Cardiology, room 4", "Emergency, bay 1"], off: [] },
  // No list in these two: the recall covers every serial of the model that runs certain software versions, so each
  // unit needs a look.
  { type: "Ventilator", maker: "Philips Respironics", model: "Trilogy Evo", owner: "Respiratory Therapy", recall: "Z-1614-2026", look: ["ICU, bed 2", "ICU, bed 9", "5 West, room 503", "Respiratory Therapy, store"], format: "TV{9d}" },
  { type: "Glucose meter", maker: "Nova Biomedical", model: "StatStrip", owner: "Laboratory", recall: "Z-3128-2026", look: ["ICU, nurses' station", "Emergency, nurses' station", "4 East, nurses' station", "5 West, nurses' station", "NICU, nurses' station"], format: "{12d}" },
  // A rule, not a list: "Serial numbers < 22241440282".
  { type: "Ventilator", maker: "ResMed", model: "Astral 150", owner: "Respiratory Therapy", recall: "Z-2735-2026", under: { "Emergency, bay 4": "22231107455", "Respiratory Therapy, store": "22240913302" }, over: { "ICU, bed 6": "22251620118" } },
];

// type, maker, model, owner, how many, the shape of a serial ({6d} six digits, {2L} two letters), and where they are
export const others = [
  ["Infusion pump", "ICU Medical", "Plum 360", "Nursing", 46, "{8d}", "beds"],
  ["Syringe pump module", "BD", "8110", "Nursing", 10, "{8d}", "beds"],
  ["Syringe pump", "Smiths Medical", "Medfusion 4000", "NICU", 8, "M{6d}", "nicu"],
  ["Enteral feeding pump", "Cardinal Health", "Kangaroo ePump", "Nursing", 12, "D{8d}", "beds"],
  ["Patient monitor", "Spacelabs", "91393", "Nursing", 22, "1393-{6d}", "beds"],
  ["Patient monitor", "GE Healthcare", "CARESCAPE B450", "Nursing", 14, "SK{L}{8d}HA", "beds"],
  ["Telemetry transmitter", "Philips", "IntelliVue MX40", "Cardiology", 16, "US{8d}", "cardiology"],
  ["Vital signs monitor", "Welch Allyn", "Connex 6700", "Nursing", 24, "1000{8d}", "beds"],
  ["Pulse oximeter", "Masimo", "Rad-97", "Respiratory Therapy", 8, "{10d}", "beds"],
  ["Defibrillator", "ZOLL", "R Series", "Nursing", 12, "AF{2d}{L}{6d}", "carts"],
  ["Electrocardiograph", "GE Healthcare", "MAC 5500 HD", "Cardiology", 5, "SCD{8d}PA", "cardiology"],
  ["Ventilator", "Hamilton Medical", "C6", "Respiratory Therapy", 8, "{5d}", "icu"],
  ["Ventilator", "Medtronic", "Puritan Bennett 980", "Respiratory Therapy", 6, "35B{7d}", "icu"],
  ["High-flow oxygen therapy unit", "Fisher & Paykel", "Airvo 2", "Respiratory Therapy", 8, "{6d}{6d}", "beds"],
  ["Hospital bed", "Hill-Rom", "Centrella", "Facilities", 40, "{L}{3d}{2L}{4d}", "rooms"],
  ["Stretcher", "Stryker", "Prime 1105", "Facilities", 12, "{10d}", "emergency"],
  ["Sequential compression device", "Cardinal Health", "Kendall SCD 700", "Nursing", 18, "V{8d}", "beds"],
  ["Patient warming unit", "3M", "Bair Hugger 775", "Anesthesia", 8, "{5d}", "or"],
  ["Blood and fluid warmer", "3M", "Ranger 245", "Anesthesia", 5, "{5d}", "or"],
  ["Electrosurgical generator", "Covidien", "Valleylab FT10", "Surgery", 7, "T{2d}{L}{5d}EX", "or"],
  ["Tourniquet system", "Zimmer", "ATS 4000", "Surgery", 4, "{8d}", "or"],
  ["Surgical light", "Steris", "Harmony LED585", "Surgery", 7, "{10d}", "or"],
  ["Steam sterilizer", "Steris", "AMSCO 400", "Sterile Processing", 3, "{10d}", "sterile"],
  ["Mobile C-arm", "GE Healthcare", "OEC 9900 Elite", "Imaging", 2, "E{L}-{4d}", "imaging"],
  ["Ultrasound system", "Fujifilm Sonosite", "X-Porte", "Emergency", 3, "{6L}", "emergency"],
  ["Bladder scanner", "Verathon", "BladderScan Prime Plus", "Nursing", 6, "B{7d}", "beds"],
  ["Infant radiant warmer", "GE Healthcare", "Panda iRes", "NICU", 4, "HDJ{L}{5d}", "nicu", { recall: "Z-2358-2026", expect: "check", how: "the recall lists the serials of a part fitted to it, not its own" }],
  ["Phototherapy light", "Natus", "neoBLUE", "NICU", 4, "{6d}", "nicu"],
  ["Suction regulator", "Ohio Medical", "Push-To-Set", "Respiratory Therapy", 12, "{2L}{6d}", "beds"],
];

export const places = {
  beds: ["ICU, bed {1-12}", "4 East, room {401-418}", "5 West, room {501-518}", "Emergency, bay {1-10}", "PACU, bay {1-8}", "Oncology infusion, chair {1-8}"],
  rooms: ["4 East, room {401-418}", "5 West, room {501-518}", "ICU, bed {1-12}", "Labor and Delivery, room {1-6}"],
  icu: ["ICU, bed {1-12}", "Respiratory Therapy, store"],
  nicu: ["NICU, bay {1-8}"],
  or: ["OR {1-8}"],
  carts: ["ICU, crash cart", "Emergency, crash cart", "4 East, crash cart", "5 West, crash cart", "PACU, crash cart", "OR corridor, crash cart", "Labor and Delivery, crash cart", "Cardiology, crash cart", "Imaging, crash cart", "Dialysis, crash cart", "NICU, crash cart", "Oncology infusion, crash cart"],
  cardiology: ["Cardiology, room {1-4}", "5 West, room {501-518}"],
  emergency: ["Emergency, bay {1-10}", "Emergency, trauma room"],
  imaging: ["Imaging, room {1-3}", "OR {1-8}"],
  sterile: ["Sterile Processing"],
};
