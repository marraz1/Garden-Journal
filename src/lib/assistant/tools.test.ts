import { describe, expect, it } from "vitest";
import { ASSISTANT_TOOLS, implementedTools, toolsForRole, type AssistantToolSpec } from "./tools";

// Section 5 of app_requirements/sodo-app-ai-padejejas.en.md. Keep this list literal: adding a tool
// to the registry must be a conscious edit here too.
const SECTION_5 = [
  "get_garden_state",
  "list_care_rules",
  "preview_care_plan",
  "apply_care_plan",
  "create_task",
  "complete_task",
  "reschedule_task",
  "add_plant",
  "open_page",
];

describe("assistant tool registry", () => {
  it("lists exactly the tools of section 5, once each", () => {
    expect(ASSISTANT_TOOLS.map((t) => t.name).sort()).toEqual([...SECTION_5].sort());
  });

  it("implemented tools are the reads, the care plan pair (AI-19, AI-20), the task tools (AI-15), reschedule_task (AI-16) and the AI-17 tools", () => {
    expect(
      implementedTools()
        .map((t) => t.name)
        .sort(),
    ).toEqual([
      "add_plant",
      "apply_care_plan",
      "complete_task",
      "create_task",
      "get_garden_state",
      "list_care_rules",
      "open_page",
      "preview_care_plan",
      "reschedule_task",
    ]);
  });

  it("every tool names the story that builds it and has a description", () => {
    for (const t of ASSISTANT_TOOLS) {
      expect(t.story, t.name).toMatch(/^AI-\d+$/);
      expect(t.description.length, t.name).toBeGreaterThan(10);
    }
  });

  it("tools that change data need editContent and ask for confirmation; reads need only view", () => {
    for (const t of ASSISTANT_TOOLS) {
      if (t.effect === "read") expect(t.action, t.name).toBe("view");
      else {
        expect(t.action, t.name).toBe("editContent");
        expect(t.effect, t.name).toBe("irreversible");
      }
    }
  });

  describe("role gate", () => {
    const all: AssistantToolSpec[] = ASSISTANT_TOOLS.map((t) => ({ ...t, implemented: true }));
    const names = (role: "viewer" | "editor" | "owner") =>
      toolsForRole(role, all).map((t) => t.name);

    it("a viewer gets only the tools that do not change data", () => {
      expect(names("viewer").sort()).toEqual(
        ["get_garden_state", "list_care_rules", "open_page", "preview_care_plan"].sort(),
      );
    });

    it("editors and owners get every implemented tool", () => {
      expect(names("editor").sort()).toEqual([...SECTION_5].sort());
      expect(names("owner").sort()).toEqual([...SECTION_5].sort());
    });

    it("never offers an unimplemented tool, whatever the role", () => {
      const reads = ["get_garden_state", "list_care_rules", "preview_care_plan", "open_page"];
      // A viewer never gets a tool that changes data.
      expect(toolsForRole("viewer").map((t) => t.name)).toEqual(reads);
      for (const role of ["editor", "owner"] as const) {
        expect(toolsForRole(role).map((t) => t.name)).toEqual([
          "get_garden_state",
          "list_care_rules",
          "preview_care_plan",
          "apply_care_plan",
          "create_task",
          "complete_task",
          "reschedule_task",
          "add_plant",
          "open_page",
        ]);
      }
      expect(
        toolsForRole(
          "owner",
          ASSISTANT_TOOLS.map((t) => ({ ...t, implemented: false })),
        ),
      ).toEqual([]);
    });
  });
});

describe("care plan tools (AI-19, AI-20)", () => {
  const row = (name: string) => ASSISTANT_TOOLS.find((t) => t.name === name)!;

  it("preview is a read tool a viewer may use; apply changes data and is for editors only", () => {
    expect(row("preview_care_plan")).toMatchObject({ action: "view", effect: "read" });
    expect(row("apply_care_plan")).toMatchObject({ action: "editContent", effect: "irreversible" });
    expect(toolsForRole("viewer").map((t) => t.name)).not.toContain("apply_care_plan");
  });

  it("apply always asks and draws its own review card: the card is the confirmation", () => {
    expect(row("apply_care_plan").alwaysConfirm).toBe(true);
    expect(row("apply_care_plan").ownReview).toBe(true);
  });

  it("a tool with its own review card must always ask and must be an irreversible change", () => {
    for (const t of ASSISTANT_TOOLS.filter((x) => x.ownReview)) {
      expect(t.alwaysConfirm, t.name).toBe(true);
      expect(t.effect, t.name).toBe("irreversible");
    }
  });
});
