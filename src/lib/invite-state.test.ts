import { describe, expect, it } from "vitest";
import { isInviteGone } from "./invite-state";

describe("isInviteGone", () => {
  it("is true for unknown tokens and revoked links (404)", () => {
    expect(isInviteGone(null)).toBe(true);
    expect(isInviteGone({ status: "inviteInvalid" })).toBe(true);
  });
  it("keeps the explanatory page for valid, expired and used-up links", () => {
    expect(isInviteGone({ status: "valid" })).toBe(false);
    expect(isInviteGone({ status: "inviteExpired" })).toBe(false);
    expect(isInviteGone({ status: "inviteUsedUp" })).toBe(false);
  });
});
