import { invoke } from "@forge/bridge";
import { useCallback, useEffect, useRef, useState } from "react";

export const LOST = "Recall Match didn't get an answer. Check your connection, then try again.";

// WHY: a failed call rejects with the network's or Forge's own words ("500: connect ECONNREFUSED"), which tell a clinician nothing. What the app itself has to say comes back as { problem }.
export const call = (name, payload) => invoke(name, payload).catch((error) => {
  console.error(name, error);
  throw new Error(LOST);
});

/** What a resolver returns, with a way to ask again: [data, error, reload]. data is undefined while it loads. */
export function useCall(name, payload) {
  const [state, setState] = useState({});
  const key = JSON.stringify(payload ?? null), asked = useRef(0);
  const reload = useCallback(() => {
    const mine = ++asked.current;       // only the newest answer counts
    // A page the person may not see answers with a problem in words, shown in the page's place.
    return call(name, payload).then((data) => mine === asked.current && setState(data?.problem ? { error: data.problem } : { data }), (error) => mine === asked.current && setState((was) => ({ data: was.data, error: error.message })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, key]);
  useEffect(() => { reload(); }, [reload]);
  return [state.data, state.error, reload];
}
