// One recall as the app keeps it, from the FDA's record (openFDA's device/recall): a line for the index, and its
// long texts apart.

const HEAD = 1000;            // the start of the lot and serial text is kept in the line: a model is often named only there

/** r: the FDA's record. recallClass: "I", "II", "III" or null, which the FDA publishes a week or two later. */
export function line(r, recallClass, more) {
  const code = r.code_info ?? "";
  return {
    number: r.product_res_number, event: r.res_event_number, class: recallClass ?? null, posted: r.event_date_posted, started: r.event_date_initiated, firm: r.recalling_firm ?? "",
    product: r.product_description ?? "", reason: r.reason_for_recall ?? "", quantity: r.product_quantity ?? "", where: r.distribution_pattern ?? "",
    id: r.cfres_id, head: code.slice(0, HEAD), chars: code.length, ...more,
  };
}

/** The class in the FDA's enforcement record, as the line keeps it. */
export const classOf = (enforcement) => enforcement?.classification?.replace("Class ", "") ?? null;
