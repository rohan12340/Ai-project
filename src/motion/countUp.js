// Count-up for numbers rendered by React. Writes only the text node's nodeValue and stops
// for good the moment anything else changes that text, so React's value always wins.
const NUM = /^([^0-9]*?)([0-9][0-9,]*(?:\.[0-9]+)?)(.*)$/s;

export function formatCount(value, decimals, grouped) {
  return value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouped });
}

/** Parses "$1,234.5k" style text. Returns null unless formatting the parsed value gives back the exact text. */
export function parseCount(text) {
  const m = NUM.exec(text);
  if (!m) return null;
  const [, prefix, num, suffix] = m;
  const target = Number(num.replaceAll(",", ""));
  if (!Number.isFinite(target) || target === 0) return null;
  const decimals = num.includes(".") ? num.split(".")[1].length : 0;
  const grouped = num.includes(",");
  if (`${prefix}${formatCount(target, decimals, grouped)}${suffix}` !== text) return null;
  return { prefix, suffix, target, decimals, grouped };
}

/**
 * Counts `el` up from 0 to its current text. Animates only an element whose only child is
 * one text node and writes that node's nodeValue only. The first change it did not make
 * (React re-rendering the number, or replacing the node) stops it for good, and cancel()
 * restores the final text only when no such change happened, so the element always ends
 * on the value the app renders. `raf`, `now` and `MutationObserver` can be injected (tests).
 * Returns { cancel() }, or null when the element is not animatable.
 */
export function animateCount(el, {
  raf = (cb) => globalThis.requestAnimationFrame(cb),
  now = () => globalThis.performance.now(),
  duration = 900,
  MutationObserver: MO = globalThis.MutationObserver,
} = {}) {
  if (!MO || el.childNodes.length !== 1 || el.firstChild.nodeType !== 3) return null;
  const node = el.firstChild;
  const finalText = node.nodeValue;
  const spec = parseCount(finalText);
  if (!spec) return null;
  let lastWritten = finalText; // what the node holds if nobody else touched it
  let unseen = 0;              // own writes the observer has not reported yet
  let done = false;

  // True when the records (or the node itself) show a change this animation did not make.
  const foreign = (records) => {
    for (const r of records) {
      if (r.type === "characterData" && unseen > 0) unseen -= 1;
      else return true;
    }
    return node.nodeValue !== lastWritten || el.firstChild !== node || el.childNodes.length !== 1;
  };
  const finish = () => { done = true; mo.disconnect(); };
  const mo = new MO((records) => { if (!done && foreign(records)) finish(); });
  mo.observe(el, { characterData: true, childList: true, subtree: true });
  // Synchronous check before every write, including records not delivered yet.
  const untouched = () => !foreign(typeof mo.takeRecords === "function" ? mo.takeRecords() : []);
  const write = (text) => {
    lastWritten = text;
    if (node.nodeValue === text) return; // no-op writes may not produce a record
    unseen += 1;
    node.nodeValue = text;
  };
  const format = (value) => `${spec.prefix}${formatCount(value, spec.decimals, spec.grouped)}${spec.suffix}`;

  const start = now();
  const tick = () => {
    if (done) return;
    if (el.isConnected === false || !untouched()) { finish(); return; }
    const t = Math.min(1, (now() - start) / duration);
    if (t >= 1) { write(finalText); finish(); return; }
    write(format(spec.target * (1 - Math.pow(1 - t, 4))));
    raf(tick);
  };
  write(format(0));
  raf(tick);
  return {
    cancel() {
      if (done) return;
      if (untouched()) write(finalText);
      finish();
    },
  };
}
