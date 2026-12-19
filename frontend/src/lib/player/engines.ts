/**
 * @file engines.ts
 * @description The engine registry: which engine plays which kind. api.ts re-exports `registerEngine` from here; the controller looks engines up. `loadIntent` tells an engine that loads asynchronously (the voice) whether the player means to play it at once or only to have it ready, paused.
 * Used by: lib/player/api, lib/player/controller, the engines.
 */
import type { PlayerEngine, PlayerKind } from './types';

const engines = new Map<PlayerKind, PlayerEngine>();

/** Set by the controller right before `engine.load`: true when playback follows at once. */
export const loadIntent = { autoplay: true };

/** An engine makes itself known; the returned function takes it away again. */
export function registerEngine(engine: PlayerEngine): () => void {
  engines.set(engine.kind, engine);
  return () => {
    if (engines.get(engine.kind) === engine) engines.delete(engine.kind);
  };
}

export function getEngine(kind: PlayerKind | null | undefined): PlayerEngine | undefined {
  return kind ? engines.get(kind) : undefined;
}

/** Stops every engine but `keep`'s ("starting one kind stops the others"). */
export function stopOthers(keep: PlayerKind | null): void {
  for (const engine of engines.values()) {
    if (engine.kind !== keep) engine.stop();
  }
}
