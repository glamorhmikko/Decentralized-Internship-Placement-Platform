import { describe, it, expect, beforeEach } from "vitest";
import { uintCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_CANDIDATE = 101;
const ERR_INVALID_INTERNSHIP = 102;
const ERR_UNVERIFIED_QUAL = 103;
const ERR_NO_MATCH = 104;
const ERR_PLACEMENT_EXISTS = 105;
const ERR_PLACEMENT_NOT_FOUND = 106;
const ERR_INVALID_STATUS = 107;
const ERR_INVALID_THRESHOLD = 108;
const ERR_AUTHORITY_NOT_SET = 110;
const ERR_INVALID_MATCH_SCORE = 111;
const ERR_INVALID_EMPLOYER = 112;
const ERR_MAX_PLACEMENTS_EXCEEDED = 114;
const ERR_INVALID_GRACE_PERIOD = 115;
const ERR_INVALID_LOCATION = 116;
const ERR_INVALID_CURRENCY = 117;
const ERR_INVALID_DURATION = 118;

interface Placement {
  candidate: string;
  internshipId: number;
  status: string;
  matchScore: number;
  timestamp: number;
  employer: string;
  location: string;
  currency: string;
  duration: number;
}

interface PlacementUpdate {
  updateStatus: string;
  updateScore: number;
  updateTimestamp: number;
  updater: string;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class PlacementManagerMock {
  state: {
    nextPlacementId: number;
    maxPlacements: number;
    placementFee: number;
    authorityContract: string | null;
    matchThreshold: number;
    gracePeriod: number;
    placements: Map<number, Placement>;
    placementUpdates: Map<number, PlacementUpdate>;
    placementsByCandidate: Map<string, number[]>;
  } = {
    nextPlacementId: 0,
    maxPlacements: 1000,
    placementFee: 500,
    authorityContract: null,
    matchThreshold: 80,
    gracePeriod: 7,
    placements: new Map(),
    placementUpdates: new Map(),
    placementsByCandidate: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  stxTransfers: Array<{ amount: number; from: string; to: string | null }> = [];
  verifiedQuals: Set<string> = new Set();

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextPlacementId: 0,
      maxPlacements: 1000,
      placementFee: 500,
      authorityContract: null,
      matchThreshold: 80,
      gracePeriod: 7,
      placements: new Map(),
      placementUpdates: new Map(),
      placementsByCandidate: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.stxTransfers = [];
    this.verifiedQuals = new Set();
  }

  setAuthorityContract(contractPrincipal: string): Result<boolean> {
    if (contractPrincipal === "SP000000000000000000002Q6VF78") {
      return { ok: false, value: false };
    }
    if (this.state.authorityContract !== null) {
      return { ok: false, value: false };
    }
    this.state.authorityContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setMatchThreshold(newThreshold: number): Result<boolean> {
    if (newThreshold <= 0 || newThreshold > 100) return { ok: false, value: false };
    if (!this.state.authorityContract) return { ok: false, value: false };
    this.state.matchThreshold = newThreshold;
    return { ok: true, value: true };
  }

  setGracePeriod(newPeriod: number): Result<boolean> {
    if (newPeriod > 30) return { ok: false, value: false };
    if (!this.state.authorityContract) return { ok: false, value: false };
    this.state.gracePeriod = newPeriod;
    return { ok: true, value: true };
  }

  processApplication(
    candidate: string,
    internshipId: number,
    qualHash: string,
    reqSkills: string[],
    location: string,
    currency: string,
    duration: number
  ): Result<number> {
    if (this.state.nextPlacementId >= this.state.maxPlacements) return { ok: false, value: ERR_MAX_PLACEMENTS_EXCEEDED };
    if (candidate === "SP000000000000000000002Q6VF78") return { ok: false, value: ERR_INVALID_CANDIDATE };
    if (internshipId <= 0) return { ok: false, value: ERR_INVALID_INTERNSHIP };
    if (!location || location.length > 100) return { ok: false, value: ERR_INVALID_LOCATION };
    if (!["STX", "USD", "BTC"].includes(currency)) return { ok: false, value: ERR_INVALID_CURRENCY };
    if (duration <= 0) return { ok: false, value: ERR_INVALID_DURATION };
    if (!this.verifiedQuals.has(qualHash)) return { ok: false, value: ERR_UNVERIFIED_QUAL };
    const matchScore = this.calculateMatchScore(qualHash, reqSkills);
    if (matchScore < this.state.matchThreshold) return { ok: false, value: ERR_NO_MATCH };
    if (this.findPlacement(candidate, internshipId) !== null) return { ok: false, value: ERR_PLACEMENT_EXISTS };
    if (!this.state.authorityContract) return { ok: false, value: ERR_AUTHORITY_NOT_SET };

    this.stxTransfers.push({ amount: this.state.placementFee, from: this.caller, to: this.state.authorityContract });

    const id = this.state.nextPlacementId;
    const placement: Placement = {
      candidate,
      internshipId,
      status: "matched",
      matchScore,
      timestamp: this.blockHeight,
      employer: this.caller,
      location,
      currency,
      duration,
    };
    this.state.placements.set(id, placement);
    const candidatePlacements = this.state.placementsByCandidate.get(candidate) || [];
    candidatePlacements.push(id);
    this.state.placementsByCandidate.set(candidate, candidatePlacements);
    this.state.nextPlacementId++;
    return { ok: true, value: id };
  }

  private calculateMatchScore(qualHash: string, reqSkills: string[]): number {
    return reqSkills.length > 0 ? 100 : 0;
  }

  private findPlacement(candidate: string, internshipId: number): number | null {
    const placements = this.state.placementsByCandidate.get(candidate) || [];
    for (const id of placements) {
      const placement = this.state.placements.get(id);
      if (placement && placement.internshipId === internshipId) {
        return id;
      }
    }
    return null;
  }

  finalizePlacement(id: number, newStatus: string, newScore: number): Result<boolean> {
    const placement = this.state.placements.get(id);
    if (!placement) return { ok: false, value: false };
    if (placement.employer !== this.caller) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (!["pending", "matched", "confirmed", "rejected"].includes(newStatus)) return { ok: false, value: ERR_INVALID_STATUS };
    if (newScore < 0 || newScore > 100) return { ok: false, value: ERR_INVALID_MATCH_SCORE };

    const updated: Placement = {
      ...placement,
      status: newStatus,
      matchScore: newScore,
      timestamp: this.blockHeight,
    };
    this.state.placements.set(id, updated);
    this.state.placementUpdates.set(id, {
      updateStatus: newStatus,
      updateScore: newScore,
      updateTimestamp: this.blockHeight,
      updater: this.caller,
    });
    return { ok: true, value: true };
  }

  getPlacement(id: number): Placement | null {
    return this.state.placements.get(id) || null;
  }

  getPlacementCount(): Result<number> {
    return { ok: true, value: this.state.nextPlacementId };
  }

  checkPlacementExistence(candidate: string, internshipId: number): Result<boolean> {
    return { ok: true, value: this.findPlacement(candidate, internshipId) !== null };
  }
}

describe("PlacementManager", () => {
  let contract: PlacementManagerMock;

  beforeEach(() => {
    contract = new PlacementManagerMock();
    contract.reset();
  });

  it("processes application successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.verifiedQuals.add("hash1");
    const result = contract.processApplication(
      "ST3CAND",
      1,
      "hash1",
      ["skill1", "skill2"],
      "OfficeX",
      "STX",
      90
    );
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);

    const placement = contract.getPlacement(0);
    expect(placement?.candidate).toBe("ST3CAND");
    expect(placement?.internshipId).toBe(1);
    expect(placement?.status).toBe("matched");
    expect(placement?.matchScore).toBe(100);
    expect(placement?.employer).toBe("ST1TEST");
    expect(placement?.location).toBe("OfficeX");
    expect(placement?.currency).toBe("STX");
    expect(placement?.duration).toBe(90);
    expect(contract.stxTransfers).toEqual([{ amount: 500, from: "ST1TEST", to: "ST2TEST" }]);
  });

  it("rejects duplicate placement", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.verifiedQuals.add("hash1");
    contract.processApplication(
      "ST3CAND",
      1,
      "hash1",
      ["skill1"],
      "OfficeX",
      "STX",
      90
    );
    const result = contract.processApplication(
      "ST3CAND",
      1,
      "hash1",
      ["skill2"],
      "OfficeY",
      "USD",
      180
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_PLACEMENT_EXISTS);
  });

  it("rejects unverified qualification", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.processApplication(
      "ST3CAND",
      1,
      "hash2",
      ["skill1"],
      "OfficeX",
      "STX",
      90
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_UNVERIFIED_QUAL);
  });

  it("rejects low match score", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.verifiedQuals.add("hash1");
    const result = contract.processApplication(
      "ST3CAND",
      1,
      "hash1",
      [],
      "OfficeX",
      "STX",
      90
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NO_MATCH);
  });

  it("rejects without authority contract", () => {
    contract.verifiedQuals.add("hash1");
    const result = contract.processApplication(
      "ST3CAND",
      1,
      "hash1",
      ["skill1"],
      "OfficeX",
      "STX",
      90
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_AUTHORITY_NOT_SET);
  });

  it("rejects invalid internship id", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.verifiedQuals.add("hash1");
    const result = contract.processApplication(
      "ST3CAND",
      0,
      "hash1",
      ["skill1"],
      "OfficeX",
      "STX",
      90
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_INTERNSHIP);
  });

  it("finalizes placement successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.verifiedQuals.add("hash1");
    contract.processApplication(
      "ST3CAND",
      1,
      "hash1",
      ["skill1"],
      "OfficeX",
      "STX",
      90
    );
    const result = contract.finalizePlacement(0, "confirmed", 95);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const placement = contract.getPlacement(0);
    expect(placement?.status).toBe("confirmed");
    expect(placement?.matchScore).toBe(95);
    const update = contract.state.placementUpdates.get(0);
    expect(update?.updateStatus).toBe("confirmed");
    expect(update?.updateScore).toBe(95);
    expect(update?.updater).toBe("ST1TEST");
  });

  it("rejects finalize for non-existent placement", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.finalizePlacement(99, "confirmed", 95);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("rejects finalize by non-employer", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.verifiedQuals.add("hash1");
    contract.processApplication(
      "ST3CAND",
      1,
      "hash1",
      ["skill1"],
      "OfficeX",
      "STX",
      90
    );
    contract.caller = "ST4FAKE";
    const result = contract.finalizePlacement(0, "confirmed", 95);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("sets match threshold successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.setMatchThreshold(70);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.matchThreshold).toBe(70);
  });

  it("rejects invalid match threshold", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.setMatchThreshold(101);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("sets grace period successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.setGracePeriod(10);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.gracePeriod).toBe(10);
  });

  it("rejects invalid grace period", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.setGracePeriod(31);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("returns correct placement count", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.verifiedQuals.add("hash1");
    contract.processApplication(
      "ST3CAND1",
      1,
      "hash1",
      ["skill1"],
      "OfficeX",
      "STX",
      90
    );
    contract.processApplication(
      "ST3CAND2",
      2,
      "hash1",
      ["skill2"],
      "OfficeY",
      "USD",
      180
    );
    const result = contract.getPlacementCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("checks placement existence correctly", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.verifiedQuals.add("hash1");
    contract.processApplication(
      "ST3CAND",
      1,
      "hash1",
      ["skill1"],
      "OfficeX",
      "STX",
      90
    );
    const result = contract.checkPlacementExistence("ST3CAND", 1);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const result2 = contract.checkPlacementExistence("ST3CAND", 2);
    expect(result2.ok).toBe(true);
    expect(result2.value).toBe(false);
  });

  it("parses internship id with Clarity types", () => {
    const internshipId = uintCV(1);
    expect(internshipId.value).toEqual(BigInt(1));
  });

  it("rejects max placements exceeded", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.verifiedQuals.add("hash1");
    contract.state.maxPlacements = 1;
    contract.processApplication(
      "ST3CAND1",
      1,
      "hash1",
      ["skill1"],
      "OfficeX",
      "STX",
      90
    );
    const result = contract.processApplication(
      "ST3CAND2",
      2,
      "hash1",
      ["skill2"],
      "OfficeY",
      "USD",
      180
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_PLACEMENTS_EXCEEDED);
  });

  it("sets authority contract successfully", () => {
    const result = contract.setAuthorityContract("ST2TEST");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.authorityContract).toBe("ST2TEST");
  });

  it("rejects invalid authority contract", () => {
    const result = contract.setAuthorityContract("SP000000000000000000002Q6VF78");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });
});