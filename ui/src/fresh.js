import fresh from "../../measure/fresh-result.json";

export { fresh };

/** How many of the fresh set's units labelled `label` the check answered `answer`. */
export const tally = (label, answer) => fresh.tally[`${label} ${answer}`] ?? 0;

/** How many of the fresh set's units carry the label. */
export const labelled = (label) => tally(label, "yes") + tally(label, "check") + tally(label, "no");
