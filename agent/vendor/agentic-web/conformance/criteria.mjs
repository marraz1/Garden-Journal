// The Stage 1 checks: what each one tests and which part of the spec asks for it.

/**
 * Lists every check the conformance validator runs, in report order.
 *
 * Each check names the spec section it comes from. The basis says how to read it:
 * "spec" follows the spec's text, "relaxed" follows the relaxed reading that Stage 1
 * uses (see conformance/README.md), and "reference" only describes the reference
 * runtime. A "reference" check never fails a site.
 *
 * The file check gives the checks up to runtime.reference. The page check, which uses
 * the site's page in Chrome, gives the page.* checks that follow. page.partner only warns.
 *
 * Each check also has a short code that people can quote, such as "M2" for
 * manifest.cors. The letter is the check's area and the number its place there. A new
 * check takes the next number in its area, and a code is never reused.
 */
export class Criteria {
  /**
   * The check's version, given in each JSON report. Each fix after release changes it, so
   * a saved result says which version made it.
   */
  static VERSION = "1.0.0";

  /**
   * The start of every page check's id.
   */
  static PAGE_PREFIX = "page.";

  /**
   * The README that quotes the spec sentences behind each check, on the main branch.
   * Each check's row in its table has the anchor "spec-" and the check's code.
   */
  static RULES_URL = "https://github.com/cognizant-ai-labs/agentic-web/blob/main/conformance/README.md";

  /**
   * The checks, in the order the report prints them.
   */
  static CHECKS = [
    {
      id: "site.url",
      code: "S1",
      title: "The URL leads to a published agent-manifest.json",
      spec: "§3.2, §3.3",
      basis: "spec",
    },
    {
      id: "site.https",
      code: "S2",
      title: "The site uses HTTPS",
      spec: "§3.2, §3.3",
      basis: "spec",
    },
    {
      id: "manifest.read",
      code: "M1",
      title: "agent-manifest.json is a public JSON object",
      spec: "§3.3",
      basis: "spec",
    },
    {
      id: "manifest.cors",
      code: "M2",
      title: "Other sites can read agent-manifest.json (CORS)",
      spec: "§3.2, §3.3",
      basis: "spec",
    },
    {
      id: "manifest.networks",
      code: "M3",
      title: "The manifest lists each network's name, front_man and hocon",
      spec: "§3.3",
      basis: "spec",
    },
    {
      id: "manifest.router",
      code: "M4",
      title: "The manifest names a default or BYOK LLM router",
      spec: "§3.3, §4",
      basis: "relaxed",
    },
    {
      id: "manifest.peer_policy",
      code: "M5",
      title: "The manifest states a peer policy",
      spec: "§3.3",
      basis: "spec",
    },
    {
      id: "links.read",
      code: "L1",
      title: "links.json, when published, is public JSON",
      spec: "§3.3",
      basis: "spec",
    },
    {
      id: "network.read",
      code: "N1",
      title: "The network file is public",
      spec: "§3.3",
      basis: "spec",
    },
    {
      id: "network.cors",
      code: "N2",
      title: "Other sites can read the network file (CORS)",
      spec: "§3.2, §3.3",
      basis: "spec",
    },
    {
      id: "network.parse",
      code: "N3",
      title: "The network file is a JSON or HOCON object",
      spec: "§2, §3.3",
      basis: "spec",
    },
    {
      id: "network.data_only",
      code: "N4",
      title: "The network is resolved data",
      spec: "§2, §2.2",
      basis: "spec",
    },
    {
      id: "network.agents",
      code: "N5",
      title: "The network has one or more agents with unique names",
      spec: "§2.1, §6",
      basis: "relaxed",
    },
    {
      id: "network.front_agent",
      code: "N6",
      title: "The manifest's front_man is an agent in the network",
      spec: "§1.2, §3.1, §3.3",
      basis: "spec",
    },
    {
      id: "network.model",
      code: "N7",
      title: "At least one agent has instructions",
      spec: "§2.1, §6",
      basis: "spec",
    },
    {
      id: "network.references",
      code: "N8",
      title: "Every tool an agent lists can be found",
      spec: "§2.1, §3.1",
      basis: "relaxed",
    },
    {
      id: "network.peers",
      code: "N9",
      title: "Partner network URLs use HTTPS and end in a network name",
      spec: "§3.2",
      basis: "relaxed",
    },
    {
      id: "network.grounded",
      code: "N10",
      title: "The site offers a grounded capability: MCP, a site action, or a coded or toolbox tool",
      spec: "§6",
      basis: "relaxed",
    },
    {
      id: "network.private_context",
      code: "N11",
      title: "Private-context allow rules name their fields",
      spec: "§2.1, §3.2, §5",
      basis: "spec",
    },
    {
      id: "network.coded_tools",
      code: "N12",
      title: "Coded tools come with a declared bundle",
      spec: "§2.2, §5",
      basis: "spec",
    },
    {
      id: "files.secrets",
      code: "F1",
      title: "No API key in the public files",
      spec: "§4",
      basis: "spec",
    },
    {
      id: "runtime.reference",
      code: "R1",
      title: "How the reference runtime would run the network",
      spec: "not a spec rule",
      basis: "reference",
    },
    {
      id: "page.runs",
      code: "P1",
      title: "The page runs its published network on a model",
      spec: "§3, §6",
      basis: "spec",
    },
    {
      id: "page.model",
      code: "P2",
      title: "A real model accepts the page's request",
      spec: "§3, §6",
      basis: "spec",
    },
    {
      id: "page.grounded",
      code: "P3",
      title: "The agents call a grounded capability",
      spec: "§6",
      basis: "relaxed",
    },
    {
      id: "page.asks",
      code: "P4",
      title: "The page asks before an action marked irreversible",
      spec: "§3.1",
      basis: "relaxed",
    },
    {
      id: "page.partner",
      code: "P5",
      title: "The page asks before it contacts a partner",
      spec: "§3.2, §4",
      basis: "relaxed",
    },
    {
      id: "page.key",
      code: "P6",
      title: "The visitor's key goes only to the model router",
      spec: "§4",
      basis: "spec",
    },
  ];

  /**
   * Find a check by its id or its code.
   *
   * :param id: The check's id, such as "manifest.cors", or its code, such as "M2".
   * :return: The check.
   * :raises Error: When no check has that id or code.
   */
  static find(id) {
    for (const check of Criteria.CHECKS) {
      if (check.id === id || check.code === id) {
        return check;
      }
    }
    throw new Error(`Unknown check: ${id}`);
  }

  /**
   * Name a check by its code and id, as the text report does.
   *
   * :param id: The check's id, such as "manifest.cors".
   * :return: Such as "M2 manifest.cors", or the id alone when no check has it.
   */
  static label(id) {
    for (const check of Criteria.CHECKS) {
      if (check.id === id) {
        return `${check.code} ${check.id}`;
      }
    }
    return id;
  }

  /**
   * Name several checks by their codes and ids.
   *
   * :param ids: The checks' ids.
   * :return: Such as "M2 manifest.cors, N2 network.cors".
   */
  static labels(ids) {
    const named = [];
    for (const id of ids) {
      named.push(Criteria.label(id));
    }
    return named.join(", ");
  }

  /**
   * Link to the spec sentences a check tests: its row in the README's spec table.
   *
   * :param id: The check's id, such as "manifest.cors", or its code.
   * :return: The link, or null for a check that tests no spec rule, such as runtime.reference.
   * :raises Error: When no check has that id or code.
   */
  static ruleUrl(id) {
    const check = Criteria.find(id);
    if (check.basis === "reference") {
      return null;
    }
    return `${Criteria.RULES_URL}#spec-${check.code.toLowerCase()}`;
  }

  /**
   * Say whether a check comes from the page check.
   *
   * :param id: The check's id, such as "page.runs".
   * :return: True when the id starts with PAGE_PREFIX.
   */
  static isPage(id) {
    return typeof id === "string" && id.startsWith(Criteria.PAGE_PREFIX);
  }
}
