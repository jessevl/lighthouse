/**
 * @file effects.ts
 * @description The Web Audio graph on the episode engine's one element: source -> analyser -> compressor -> gain -> speakers. Voice boost squeezes the loud and lifts the quiet (a compressor and a gain); trim silence reads the analyser's level every 50 ms and hurries quiet stretches (lib/player/silence). The graph is only built for a source the page may read: a downloaded copy, the same origin, or a host that answers CORS; a cross-origin stream without CORS would come out silent, so the engine plays it plainly instead. A media element can only be wired once, so the engine drops the element (and this graph) before it loads a source that is not readable.
 * Used by: lib/player/audioEngine.
 */
import { MAX_RATE, rmsOf, stepTrim, TRIM_START, type TrimState } from './silence';
import { addSaved } from './soundStore';

export interface Effects {
  trim: boolean;
  boost: boolean;
}

interface Graph {
  ctx: AudioContext;
  analyser: AnalyserNode;
  compressor: DynamicsCompressorNode;
  gain: GainNode;
  el: HTMLAudioElement;
  buffer: Float32Array<ArrayBuffer>;
}

let graph: Graph | null = null;
/** One audio context for the page's life: a browser allows only a few. */
let sharedCtx: AudioContext | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let trim: TrimState = TRIM_START;
let lastTick = 0;
let chosenRate: () => number = () => 1;

const TICK_MS = 50;

export function graphAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.AudioContext === 'function';
}

export function hasGraph(): boolean {
  return graph !== null;
}

/** Wires the element through the graph (once per element). False when the browser refuses. */
export function attach(el: HTMLAudioElement): boolean {
  if (graph?.el === el) return true;
  if (!graphAvailable()) return false;
  try {
    const ctx = sharedCtx ?? (sharedCtx = new AudioContext());
    const source = ctx.createMediaElementSource(el);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    const compressor = ctx.createDynamicsCompressor();
    const gain = ctx.createGain();
    source.connect(analyser);
    analyser.connect(compressor);
    compressor.connect(gain);
    gain.connect(ctx.destination);
    graph = { ctx, analyser, compressor, gain, el, buffer: new Float32Array(analyser.fftSize) };
    void ctx.resume();
    return true;
  } catch {
    graph = null;
    return false;
  }
}

/** Drops the graph (the element it wired is let go).  */
export function detach(): void {
  stopLoop();
  if (graph) {
    try {
      graph.analyser.disconnect();
      graph.compressor.disconnect();
      graph.gain.disconnect();
    } catch {
      /* already apart */
    }
    graph = null;
  }
}

/** Whether the audio context is running (a suspended one would play nothing through the graph). */
export async function running(): Promise<boolean> {
  if (!graph) return false;
  try {
    await graph.ctx.resume();
  } catch {
    return false;
  }
  return graph.ctx.state === 'running';
}

function stopLoop(): void {
  if (timer) clearInterval(timer);
  timer = null;
  trim = TRIM_START;
}

/** Voice boost on or off, and trim silence on or off. `rate` reads the speed the listener chose. */
export function configure(fx: Effects, rate: () => number): void {
  chosenRate = rate;
  if (!graph) return;
  const { compressor, gain, ctx } = graph;
  const t = ctx.currentTime;
  if (fx.boost) {
    compressor.threshold.setTargetAtTime(-34, t, 0.05);
    compressor.knee.setTargetAtTime(24, t, 0.05);
    compressor.ratio.setTargetAtTime(5, t, 0.05);
    compressor.attack.setTargetAtTime(0.004, t, 0.05);
    compressor.release.setTargetAtTime(0.25, t, 0.05);
    gain.gain.setTargetAtTime(1.9, t, 0.05);
  } else {
    compressor.threshold.setTargetAtTime(0, t, 0.05);
    compressor.ratio.setTargetAtTime(1, t, 0.05);
    gain.gain.setTargetAtTime(1, t, 0.05);
  }
  if (!fx.trim) {
    const wasFast = trim.fast;
    stopLoop();
    if (wasFast) graph.el.playbackRate = chosenRate();
    return;
  }
  if (timer) return;
  lastTick = performance.now();
  timer = setInterval(tick, TICK_MS);
}

function tick(): void {
  const g = graph;
  if (!g) return stopLoop();
  const now = performance.now();
  const dt = Math.min(500, now - lastTick);
  lastTick = now;
  const base = chosenRate();
  if (g.el.paused || g.el.seeking) {
    if (trim.fast) g.el.playbackRate = base;
    trim = TRIM_START;
    return;
  }
  g.analyser.getFloatTimeDomainData(g.buffer);
  const step = stepTrim(trim, rmsOf(g.buffer), dt, base);
  trim = step.state;
  const rate = Math.min(MAX_RATE, step.rate);
  if (Math.abs(g.el.playbackRate - rate) > 0.01) g.el.playbackRate = rate;
  if (step.saved > 0) addSaved(step.saved);
}
