import { describe, expect, it } from "vitest";
import { isQuotaResponse, UploadQuotaError, uploadErrorKey } from "./upload-errors";

describe("isQuotaResponse", () => {
  it("accepts only 429 with the quota key", () => {
    expect(isQuotaResponse(429, { error: "uploadQuotaExceeded" })).toBe(true);
    expect(isQuotaResponse(400, { error: "uploadQuotaExceeded" })).toBe(false);
    expect(isQuotaResponse(429, { error: "Upload failed" })).toBe(false);
    expect(isQuotaResponse(429, null)).toBe(false);
    expect(isQuotaResponse(429, "uploadQuotaExceeded")).toBe(false);
  });
});

describe("uploadErrorKey", () => {
  it("maps the quota error to its key", () => {
    expect(uploadErrorKey(new UploadQuotaError())).toBe("uploadQuotaExceeded");
  });
  it("keeps every other failure generic", () => {
    expect(uploadErrorKey(new Error("Failed to retrieve the client token"))).toBe("uploadFailed");
    expect(uploadErrorKey("x")).toBe("uploadFailed");
    expect(uploadErrorKey(undefined)).toBe("uploadFailed");
  });
});
