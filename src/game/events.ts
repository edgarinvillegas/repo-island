// Typed event bus. The world emits; future game mechanics (quests,
// collectibles, tour campaign) subscribe without the world knowing them.

export interface GameEvents {
  "entered-district": { districtId: string };
  "entered-building": { buildingId: string };
  /** A building or room the player has now seen up close. */
  "visited-node": { nodeId: string; buildingId: string };
}

type Handler<K extends keyof GameEvents> = (payload: GameEvents[K]) => void;

export class EventBus {
  private handlers: { [K in keyof GameEvents]?: Set<Handler<K>> } = {};

  /** Subscribes and returns the unsubscribe function. */
  on<K extends keyof GameEvents>(event: K, handler: Handler<K>): () => void {
    const set = (this.handlers[event] ??= new Set() as never) as Set<Handler<K>>;
    set.add(handler);
    return () => set.delete(handler);
  }

  emit<K extends keyof GameEvents>(event: K, payload: GameEvents[K]): void {
    (this.handlers[event] as Set<Handler<K>> | undefined)?.forEach((h) => h(payload));
  }
}

export const bus = new EventBus();
