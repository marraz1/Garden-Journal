import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import lt from "../../../messages/lt.json";

// AI-24: Lithuanian has three plural forms in use (1, 2-9 and 20-29..., 0 and 10-20). The numbers
// that cross a form boundary (1, 2, 9, 10, 11, 12, 20, 21, 22, 101) are the ones that go wrong.
const t = (ns: string) => createTranslator({ locale: "lt", messages: lt, namespace: ns as never });

describe("Lithuanian plural forms of the assistant", () => {
  it("the confirmation title agrees with the number", () => {
    const c = t("assistant.confirm") as (k: string, v: { count: number }) => string;
    const title = (n: number) => c("titleMany", { count: n });
    expect(title(1)).toBe("Atlikti šį pakeitimą?");
    expect(title(2)).toBe("Atlikti šiuos 2 pakeitimus?");
    expect(title(9)).toBe("Atlikti šiuos 9 pakeitimus?");
    expect(title(10)).toBe("Atlikti šiuos 10 pakeitimų?");
    expect(title(11)).toBe("Atlikti šiuos 11 pakeitimų?");
    expect(title(21)).toBe("Atlikti šiuos 21 pakeitimą?");
    expect(title(22)).toBe("Atlikti šiuos 22 pakeitimus?");
  });

  it("the task counts of the care plan agree with the number", () => {
    const p = t("assistant.plan") as (k: string, v: { count: number }) => string;
    const forms = (key: string) => [1, 2, 10, 11, 21, 22, 101].map((n) => p(key, { count: n }));
    expect(forms("add")).toEqual([
      "Pridėti 1 darbą",
      "Pridėti 2 darbus",
      "Pridėti 10 darbų",
      "Pridėti 11 darbų",
      "Pridėti 21 darbą",
      "Pridėti 22 darbus",
      "Pridėti 101 darbą",
    ]);
    expect(forms("proposed")).toEqual([
      "Siūlomas 1 darbas",
      "Siūlomi 2 darbai",
      "Siūloma 10 darbų",
      "Siūloma 11 darbų",
      "Siūlomas 21 darbas",
      "Siūlomi 22 darbai",
      "Siūlomas 101 darbas",
    ]);
  });
});
