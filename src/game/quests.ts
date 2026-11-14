// Shapes of the mechanics planned for the gamification phase. Types only:
// nothing here runs yet. They exist so the world exposes what quests need.

/** "Find the building that validates session tokens": clue from a node summary. */
export interface FindPlaceQuest {
  kind: "find-place";
  id: string;
  clue: string;
  targetNodeId: string;
}

/** Visit every room of a building, or every building of a district. */
export interface DiscoveryQuest {
  kind: "discovery";
  id: string;
  scope: { districtId: string } | { buildingId: string };
}

/** One step of the understand-anything tour, played as a story mission. */
export interface TourQuest {
  kind: "tour";
  id: string;
  order: number;
  title: string;
  description: string;
  nodeIds: string[];
}

export type Quest = FindPlaceQuest | DiscoveryQuest | TourQuest;
