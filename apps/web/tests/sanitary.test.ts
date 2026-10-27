/// <reference types="bun-types" />
import { describe, expect, it } from "bun:test";

describe("Sanity check", () => {
  it("should pass", () => {
    expect(1 + 1).toBe(2);
  });
});