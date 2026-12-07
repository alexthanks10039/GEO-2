/**
 * Long work in short slices: the page answers to clicks and scrolling while the maquette is built or repainted.
 * A builder is a generator with a `yield` wherever it may pause.
 */

/** A slice ends at the first `yield` after this time, ms: well under the 50 ms that a person notices. */
const SLICE = 20;

/** The next task of the browser. A message comes at once; nested timers would add 4 ms to every slice. */
const breath = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

/** Runs the work to its end; an aborted signal stops it between two slices (the promise is rejected). */
export async function inSlices<T>(work: Generator<void, T>, signal: AbortSignal): Promise<T> {
  let started = performance.now();
  for (;;) {
    signal.throwIfAborted();
    const step = work.next();
    if (step.done) return step.value;
    if (performance.now() - started < SLICE) continue;
    await breath();
    started = performance.now();
  }
}
