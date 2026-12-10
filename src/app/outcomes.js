// What was done with a unit, as the close of a task records it. A unit nobody could find is not among them: its
// task stays open, with the search noted, until someone says what became of the unit.
export const OUTCOMES = { removed: "Removed from use", corrected: "Corrected as the recall asks", returned: "Returned to the maker", clear: "Looked at: the recall doesn't apply to it" };

// A record made before "Not found" left the task open says it in these words.
export const RECORDED = { ...OUTCOMES, missing: "Not found, not resolved" };
