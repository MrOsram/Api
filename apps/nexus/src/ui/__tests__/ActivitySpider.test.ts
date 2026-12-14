import { describe, expect, it } from "vitest";
import { fleeTarget, solveLegJoint } from "../ActivitySpider";

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe("spider startle response", () => {
  it("flees away from a nearby pointer and stays within the viewport", () => {
    const flee = fleeTarget({ x: 120, y: 160 }, { x: 140, y: 160 }, 500, 400, 0);
    expect(flee.direction.x).toBeLessThan(0);
    expect(flee.target.x).toBeLessThan(120);
    expect(flee.target.y).toBeCloseTo(160);
    expect(flee.target.x).toBeGreaterThanOrEqual(30);
  });

  it("chooses the opposite heading if touched at the spider's center", () => {
    const flee = fleeTarget({ x: 120, y: 160 }, { x: 120, y: 160 }, 500, 400, 0);
    expect(flee.direction.x).toBeLessThan(0);
    expect(flee.target.x).toBeLessThan(120);
  });
});

describe("spider leg inverse kinematics", () => {
  it("keeps both articulated segment lengths stable for reachable foot placements", () => {
    const hip = { x: 0, y: 0 }, foot = { x: 16, y: 7 };
    const joint = solveLegJoint(hip, foot, 13.2, 12.2, 1);
    expect(distance(hip, joint)).toBeCloseTo(13.2, 5);
    expect(distance(joint, foot)).toBeCloseTo(12.2, 5);
  });

  it("keeps the knee on the opposite bend side for mirrored legs", () => {
    const hip = { x: 0, y: 0 }, foot = { x: 12, y: 4 };
    const a = solveLegJoint(hip, foot, 12, 12, 1);
    const b = solveLegJoint(hip, foot, 12, 12, -1);
    expect(a.y).not.toBeCloseTo(b.y);
    expect(distance(hip, a)).toBeCloseTo(12, 5);
    expect(distance(a, foot)).toBeCloseTo(12, 5);
    expect(distance(hip, b)).toBeCloseTo(12, 5);
    expect(distance(b, foot)).toBeCloseTo(12, 5);
  });
});
