// Typed event bus. The world emits; future game mechanics (quests,
// collectibles, tour campaign) subscribe without the world knowing them.

export interface GameEvents {
  "entered-district": { districtId: string };
  /** The player is now standing at (or on) this building. */
  "entered-building": { buildingId: string };
  /** The player inspected a building: its details are open and its connections lit. */
  "inspected-building": { buildingId: string };
  "rode-stream": { sourceId: string; targetId: string; type: string };
  /** A building or room the player has now seen up close. */
  "visited-node": { nodeId: string; buildingId: string };
  /** The player opened a building's code or diagram: its lights are fully on. */
  "understood-building": { buildingId: string };
  /** The player went through the door of a building, or came back out. */
  "entered-interior": { buildingId: string };
  "left-interior": { buildingId: string };
  /** The guided tour moved to a stop. `buildingId` is null for a step without places. */
  "tour-step": { step: number; stop: number; title: string; buildingId: string | null };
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
