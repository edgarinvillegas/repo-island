import { describe, expect, it } from "vitest";
import type { Role } from "../src/graph/role";
import type { Complexity } from "../src/graph/types";
import { buildingParts } from "../src/world/buildings";
import type { Lot } from "../src/world/layout";
import { noteSlipPlacement, NOTE_SLIP_COLOR } from "../src/world/noteSlips";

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

  it("is bright yellow", () => {
    expect(NOTE_SLIP_COLOR).toBe("#ffe600");
  });

  for (const role of roles) {
    for (const complexity of complexities) {
      it(`sits on a street-facing wall of a ${complexity} ${role} building, within reach of the ground`, () => {
        const l = lot();
        const slip = noteSlipPlacement(l, complexity, role);
        const faces = buildingParts(l, complexity, role).filter(
          (p) => Math.abs(p.cz - p.d / 2 - (slip.z + 0)) < 0.5 && slip.x >= p.cx - p.w / 2 && slip.x <= p.cx + p.w / 2,
        );
        expect(faces.length).toBeGreaterThan(0);
        const part = faces[0];
        expect(slip.y - slip.h / 2).toBeGreaterThanOrEqual(part.y - 1e-6);
        expect(slip.y + slip.h / 2).toBeLessThanOrEqual(part.y + part.h + 1e-6);
        expect(slip.y).toBeLessThanOrEqual(6);
        expect(slip.z).toBeLessThan(l.z + l.d / 2);
        expect(slip.w).toBeGreaterThan(0);
      });
    }
  }

  it("stays inside a tiny lot", () => {
    const l = lot({ w: 3, d: 3, h: 4 });
    const slip = noteSlipPlacement(l, "simple", "code");
    expect(slip.x - slip.w / 2).toBeGreaterThanOrEqual(l.x);
    expect(slip.x + slip.w / 2).toBeLessThanOrEqual(l.x + l.w);
    expect(slip.y + slip.h / 2).toBeLessThanOrEqual(l.h + 1e-6);
  });
});
