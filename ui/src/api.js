import { invoke } from "@forge/bridge";
import { useCallback, useEffect, useRef, useState } from "react";

export const call = (name, payload) => invoke(name, payload);

/** What a resolver returns, with a way to ask again: [data, error, reload]. data is undefined while it loads. */
export function useCall(name, payload) {
  const [state, setState] = useState({});
  const key = JSON.stringify(payload ?? null), asked = useRef(0);
  const reload = useCallback(() => {
    const mine = ++asked.current;       // only the newest answer counts
    return call(name, payload).then((data) => mine === asked.current && setState({ data }), (error) => mine === asked.current && setState({ error: String(error?.message ?? error) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, key]);
  useEffect(() => { reload(); }, [reload]);
  return [state.data, state.error, reload];
}
