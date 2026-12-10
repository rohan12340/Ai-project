import { useSyncExternalStore } from "react";
import { readPrefs, subscribePrefs, serverPrefs } from "./prefs.js";

const subscribe = (cb) => subscribePrefs(window, cb);
const snapshot = () => readPrefs(window);

/** { reduced, fine } — re-renders within a frame when the user changes either setting. */
export function usePrefs() {
  return useSyncExternalStore(subscribe, snapshot, serverPrefs);
}
