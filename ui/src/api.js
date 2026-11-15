import { invoke } from "@forge/bridge";
import { useCallback, useEffect, useState } from "react";

export const call = (name, payload) => invoke(name, payload);

/** What a resolver returns, with a way to ask again: [data, error, reload]. data is undefined while it loads. */
export function useCall(name, payload) {
  const [state, setState] = useState({});
  const key = JSON.stringify(payload ?? null);
  const load = useCallback(() => {
    let live = true;
    call(name, payload).then((data) => live && setState({ data }), (error) => live && setState({ error: String(error?.message ?? error) }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, key]);
  useEffect(load, [load]);
  return [state.data, state.error, load];
}
