// Finds places in a world by name: buildings, the functions and classes
// inside them, and districts. Pure, so the HUD only has to render the hits.
import type { WorldModel } from "../graph/model";

export interface SearchHit {
  kind: "building" | "room" | "district";
  /** Building id, or district id for a district hit. */
  id: string;
  title: string;
  subtitle: string;
  score: number;
}

/** In-order character match, for typos-free abbreviations like "hdlr". */
function isSubsequence(needle: string, text: string): boolean {
  let i = 0;
  for (const ch of text) if (ch === needle[i]) i++;
  return i === needle.length;
}

function scoreName(name: string, query: string): number {
  const text = name.toLowerCase();
  if (text === query) return 100;
  if (text.startsWith(query)) return 80;
  const at = text.indexOf(query);
  if (at > 0) return /[^a-z0-9]/.test(text[at - 1]) ? 60 : 40;
  return query.length >= 3 && isSubsequence(query, text) ? 10 : 0;
}

export function searchWorld(model: WorldModel, rawQuery: string, limit = 8): SearchHit[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];
  const hits: SearchHit[] = [];

  for (const district of model.districts) {
    const score = scoreName(district.name, query);
    if (score > 0) {
      hits.push({
        kind: "district",
        id: district.id,
        title: district.name,
        subtitle: `district · ${district.buildingCount} buildings`,
        score: score + 5,
      });
    }
  }
  for (const building of model.buildings.values()) {
    const node = building.node;
    let score = scoreName(node.name, query);
    if (score === 0 && node.filePath?.toLowerCase().includes(query)) score = 20;
    if (score > 0) {
      hits.push({
        kind: "building",
        id: building.id,
        title: node.name,
        subtitle: node.filePath ?? node.type,
        score,
      });
    }
    for (const room of building.rooms) {
      const roomScore = scoreName(room.node.name, query);
      if (roomScore > 0) {
        hits.push({
          kind: "room",
          id: building.id,
          title: room.node.name,
          subtitle: `${room.node.type} in ${node.name}`,
          score: roomScore - 5,
        });
      }
    }
  }

  return hits
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.title.length - b.title.length ||
        a.title.localeCompare(b.title) ||
        a.id.localeCompare(b.id),
    )
    .slice(0, limit);
}
