import { describe, expect, it } from "vitest";
import templates from "../src/lib/templates.json";
import {
  buildEvidenceJson,
  explainError,
  isHttpUrl,
  isValidAddress,
  parseRequirementLines,
  publicSlotsLeft,
  sameAddress,
  shortAddress,
  validateEvidence,
  validateRequirements,
  versionBadge,
} from "../src/lib/helpers";

const reqs = [
  { id: "r1", text: "Has a security contact" },
  { id: "r3", text: "Signs releases" },
];

describe("requirements", () => {
  it("parses one per line and strips list markers", () => {
    expect(parseRequirementLines("- First\n2) Second\n\n  * Third  ")).toEqual(["First", "Second", "Third"]);
  });
  it("validates count and length", () => {
    expect(validateRequirements([])).toMatch(/at least one/i);
    expect(validateRequirements(Array(13).fill("x"))).toMatch(/at most/i);
    expect(validateRequirements(["x".repeat(401)])).toMatch(/400/);
    expect(validateRequirements(["ok"])).toBeNull();
  });
});

describe("evidence", () => {
  it("accepts only http(s) links", () => {
    expect(isHttpUrl("https://a.example/x")).toBe(true);
    expect(isHttpUrl("ftp://a.example")).toBe(false);
    expect(isHttpUrl("https://a b")).toBe(false);
  });
  it("reports the first missing or bad link", () => {
    expect(validateEvidence(reqs, { r1: "https://a.example" })).toMatch(/Signs releases/);
    expect(validateEvidence(reqs, { r1: "nope", r3: "https://b.example" })).toMatch(/http/);
    expect(validateEvidence(reqs, { r1: "https://a.example", r3: "https://b.example" })).toBeNull();
  });
  it("builds JSON keyed by requirement id, in order", () => {
    expect(buildEvidenceJson(reqs, { r1: " https://a.example ", r3: "https://b.example" })).toBe(
      '{"r1":"https://a.example","r3":"https://b.example"}',
    );
  });
});

describe("display", () => {
  it("shortens addresses", () => {
    expect(shortAddress("0x1234567890abcdef1234567890abcdef12345678")).toBe("0x1234…5678");
  });
  it("labels current and outdated versions", () => {
    expect(versionBadge(2, 2)).toBe("v2, current");
    expect(versionBadge(1, 3)).toBe("v1, now at v3");
  });
});

describe("starter templates", () => {
  it("has at least one template with a unique id", () => {
    expect(templates.length > 0).toBe(true);
    expect(new Set(templates.map((t) => t.id)).size).toBe(templates.length);
  });
  it("only ships templates the contract will accept", () => {
    for (const t of templates) {
      expect(t.title.length > 0 && t.title.length <= 100).toBe(true);
      expect(t.description.length <= 500).toBe(true);
      expect(validateRequirements(t.requirements)).toBeNull();
    }
  });
  it("round-trips through the requirement parser", () => {
    for (const t of templates) {
      expect(parseRequirementLines(t.requirements.join("\n"))).toEqual(t.requirements);
    }
  });
});

describe("access helpers", () => {
  it("compares addresses without caring about case", () => {
    expect(sameAddress("0xAbC", "0xabc")).toBe(true);
    expect(sameAddress("0xabc", "0xabd")).toBe(false);
    expect(sameAddress("", "0xabc")).toBe(false);
  });
  it("counts the requirement slots left for outside accounts", () => {
    expect(publicSlotsLeft(2)).toBe(8);
    expect(publicSlotsLeft(10)).toBe(0);
    expect(publicSlotsLeft(12)).toBe(0);
  });
  it("accepts only full wallet addresses", () => {
    expect(isValidAddress("0x" + "a".repeat(40))).toBe(true);
    expect(isValidAddress("0x1234")).toBe(false);
    expect(isValidAddress("a".repeat(42))).toBe(false);
  });
});

describe("explainError", () => {
  it("translates common failures", () => {
    expect(explainError(new Error("User rejected the request"))).toMatch(/cancelled/);
    expect(explainError(new Error("No account set"))).toMatch(/Connect your wallet/);
    expect(explainError(new Error("BudgetTooLow"))).toMatch(/fee/);
    expect(explainError(new Error("insufficient funds for gas"))).toMatch(/test GEN/);
    expect(explainError(new Error("InvalidChainId"))).toMatch(/different network/);
    expect(explainError(new Error("nonce too low"))).toMatch(/earlier transaction/);
    expect(explainError(new Error("Exception: Missing evidence URL for r2\nat ..."))).toBe(
      "Missing evidence URL for r2",
    );
  });
});
