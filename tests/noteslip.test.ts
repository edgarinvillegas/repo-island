import { describe, expect, it } from "vitest";
import type { Role } from "../src/graph/role";
import type { Complexity } from "../src/graph/types";
import { buildingParts } from "../src/world/buildings";
import type { Lot } from "../src/world/layout";
import { interiorNoteSlipPlacement, noteSlipPlacement } from "../src/world/NoteSlips";
import { INTERIOR } from "../src/world/interiorPlan";

const lot = (over: Partial<Lot> = {}): Lot => ({
  buildingId: "file:a.ts",
  districtId: "d",
  blockId: "b",
  x: 10,
  z: 20,
  w: 16,
  d: 12,
  h: 40,
  landmark: false,
  seed: 0.5,
  ...over,
});

describe("noteSlipPlacement", () => {
  const roles: Role[] = ["code", "entry", "api", "data", "test", "docs", "config", "infra"];
  const complexities: Complexity[] = ["simple", "moderate", "complex"];

  for (const role of roles) {
    for (const complexity of complexities) {
      it(`sits on a street-facing wall of a ${complexity} ${role} building, within reach of the ground`, () => {
        const l = lot();
        const slip = noteSlipPlacement(l, complexity, role);
        // Some piece of the building has the slip on its street-facing wall, within reach of that wall's foot.
        const onWall = buildingParts(l, complexity, role).some(
          (p) =>
            Math.abs(p.cz - p.d / 2 - slip.z) < 0.5 &&
            slip.x >= p.cx - p.w / 2 &&
            slip.x <= p.cx + p.w / 2 &&
            slip.y - slip.h / 2 >= p.y - 1e-6 &&
            slip.y + slip.h / 2 <= p.y + p.h + 1e-6 &&
            slip.y <= p.y + 3,
        );
        expect(onWall).toBe(true);
        expect(slip.z).toBeLessThan(l.z + l.d / 2);
        expect(slip.w).toBeGreaterThan(0);
      });
    }
  }

  it("sits at street level on the slab of a tall gate", () => {
    const slip = noteSlipPlacement(lot({ h: 200 }), "simple", "api");
    expect(slip.y).toBeLessThanOrEqual(6);
  });

  it("sits on a pillar, not the thin slab, of a short gate", () => {
    const slip = noteSlipPlacement(lot({ h: 10 }), "simple", "api");
    expect(slip.y).toBeGreaterThan(0.7 + slip.h / 2 - 1e-6);
  });

  it("stays inside a tiny lot", () => {
    const l = lot({ w: 3, d: 3, h: 4 });
    const slip = noteSlipPlacement(l, "simple", "code");
    expect(slip.x - slip.w / 2).toBeGreaterThanOrEqual(l.x);
    expect(slip.x + slip.w / 2).toBeLessThanOrEqual(l.x + l.w);
    expect(slip.y + slip.h / 2).toBeLessThanOrEqual(l.h + 1e-6);
  });
});

describe("interiorNoteSlipPlacement", () => {
  const rect = { x: -10, z: 4, w: 20, d: 30 };
  it("sits on the inner face of the left side wall, within reach and inside the wall's height", () => {
    const slip = interiorNoteSlipPlacement({ rect, height: INTERIOR.height });
    expect(slip.x).toBeGreaterThan(rect.x);
    expect(slip.x - rect.x).toBeLessThan(0.5);
    expect(slip.z).toBeGreaterThan(rect.z);
    // Clear of the sunny hall's plants and benches, which start filePadAt - 2 in from the door wall.
    expect(slip.z + slip.w / 2).toBeLessThan(rect.z + INTERIOR.filePadAt - 2);
    expect(slip.y - slip.h / 2).toBeGreaterThanOrEqual(0);
    expect(slip.y + slip.h / 2).toBeLessThanOrEqual(INTERIOR.height);
  });
});
