// Tells which published agent a model request carries, from the agent's instructions.

/**
 * Finds the published agents whose instructions a request carries.
 *
 * A request carries an agent when at least half of the agent's instruction text is in
 * it, in pieces of MIN_PIECE or more characters, ignoring case, spacing and
 * {placeholders}. When the instructions are under SHORT_TOTAL characters, every piece
 * is needed. A runtime may send the instructions with commondefs filled in or not, so
 * the raw text and the expanded text each count.
 *
 * Only LLM agents are candidates, and never one whose texts are both empty: the runtime
 * runs such an agent with its own default text, and an empty text is in every request.
 */
export class AgentMatch {
  /**
   * The shortest piece of instruction text that counts, in characters.
   */
  static MIN_PIECE = 12;

  /**
   * Instructions shorter than this, in characters, need every piece in the request.
   */
  static SHORT_TOTAL = 200;

  /**
   * The share of a longer text's pieces, by length, that must be in the request.
   */
  static SHARE = 0.5;

  /**
   * A {placeholder} that commondefs may fill in, as the runtime finds them.
   */
  static PLACEHOLDER = /\{[A-Za-z0-9_]+\}/g;

  /**
   * A line break in instruction text.
   */
  static LINE_BREAK = /\r\n|\r|\n/;

  /**
   * About how many characters one carried() call may scan. Each search scans the request
   * text, so a long request allows fewer searches; past that, a piece counts as not found.
   * Real requests stay far below it, and it keeps a huge network or request from holding
   * up the check's process.
   */
  static SEARCH_CHARS = 2000000000;

  /**
   * Prepare the candidates and their pieces once.
   *
   * :param networks: [{name, agents: [{name, kind, instructions, expanded}]}], each
   *   network's agents in file order.
   */
  constructor(networks) {
    // Each candidate: {network, agent, index, texts}, texts as AgentMatch.prepare() gives them.
    this.candidates = [];
    let index = 0;
    for (const network of Array.isArray(networks) ? networks : []) {
      const agents = network && Array.isArray(network.agents) ? network.agents : [];
      for (const agent of agents) {
        const place = index;
        index += 1;
        if (!agent || agent.kind !== "agent") {
          continue;
        }
        const texts = AgentMatch.usableTexts(agent);
        if (!texts.length) {
          continue;
        }
        this.candidates.push({
          network: network.name,
          agent: agent.name,
          index: place,
          texts: texts,
        });
      }
    }
  }

  /**
   * Lower-case a text and turn every run of white space into one space.
   *
   * :param text: The text.
   * :return: The normalized text, trimmed; "" for anything that is not a string.
   */
  static normalize(text) {
    if (typeof text !== "string") {
      return "";
    }
    return text.toLowerCase().replace(/\s+/g, " ").trim();
  }

  /**
   * Split a text into the pieces that count: the parts between placeholders and line
   * breaks, normalized, of MIN_PIECE or more characters, each once.
   *
   * :param text: The instruction text.
   * :return: The pieces, in order.
   */
  static pieces(text) {
    const pieces = [];
    for (const part of AgentMatch.parts(text)) {
      if (part.length >= AgentMatch.MIN_PIECE) {
        pieces.push(part);
      }
    }
    return pieces;
  }

  /**
   * Split a text into all its parts between placeholders and line breaks, normalized,
   * each once, whatever their length.
   *
   * :param text: The instruction text.
   * :return: The non-empty parts, in order.
   */
  static parts(text) {
    const parts = [];
    const source = typeof text === "string" ? text : "";
    for (const chunk of source.split(AgentMatch.PLACEHOLDER)) {
      for (const line of chunk.split(AgentMatch.LINE_BREAK)) {
        const part = AgentMatch.normalize(line);
        if (part && !parts.includes(part)) {
          parts.push(part);
        }
      }
    }
    return parts;
  }

  /**
   * Measure how much of a text's pieces a haystack holds.
   *
   * :param pieces: The pieces.
   * :param haystack: The normalized request text.
   * :param search: Optional {found, left}: a cache of piece to whether the haystack holds
   *   it, so a piece several agents share is searched for once, and the searches left.
   * :return: {matched, total, matchedPieces}: the summed length of the pieces found, of
   *   all pieces, and the pieces found.
   */
  static score(pieces, haystack, search = null) {
    let matched = 0;
    let total = 0;
    const matchedPieces = [];
    for (const piece of pieces) {
      total += piece.length;
      if (AgentMatch.holds(haystack, piece, search)) {
        matched += piece.length;
        matchedPieces.push(piece);
      }
    }
    return {
      matched: matched,
      total: total,
      matchedPieces: matchedPieces,
    };
  }

  /**
   * Return the length that is compared with SHORT_TOTAL: the normalized text with every
   * placeholder removed.
   *
   * :param text: The instruction text.
   * :return: The length.
   */
  static textLength(text) {
    const source = typeof text === "string" ? text : "";
    return AgentMatch.normalize(source.replace(AgentMatch.PLACEHOLDER, "")).length;
  }

  /**
   * Say whether a score shows the text is carried.
   *
   * :param score: The score() result.
   * :param textLength: The text's textLength().
   * :return: False with no pieces; with a short text, true only when every piece was
   *   found; else true when at least SHARE of the pieces' length was found.
   */
  static passes(score, textLength) {
    if (score.total === 0) {
      return false;
    }
    if (textLength < AgentMatch.SHORT_TOTAL) {
      return score.matched === score.total;
    }
    return score.matched / score.total >= AgentMatch.SHARE;
  }

  /**
   * List the agents a request carries.
   *
   * :param requestText: The request's text, as ModelWire.requestText() gives it.
   * :return: The CarriedAgents, in file order: {network, agent, share, matched, total,
   *   pieces, index}, where share is the passing test's (the better one when both texts
   *   pass), rounded to 2 decimals, and pieces are the pieces it found.
   */
  carried(requestText) {
    const haystack = AgentMatch.normalize(requestText);
    const search = {
      found: new Map(),
      left: Math.floor(AgentMatch.SEARCH_CHARS / (haystack.length + 1)),
    };
    const carried = [];
    for (const candidate of this.candidates) {
      let best = null;
      for (const text of candidate.texts) {
        const test = AgentMatch.test(text, haystack, search);
        if (test !== null && (best === null || AgentMatch.better(test, best))) {
          best = test;
        }
      }
      if (best === null) {
        continue;
      }
      carried.push({
        network: candidate.network,
        agent: candidate.agent,
        share: Math.round(best.share * 100) / 100,
        matched: best.matched,
        total: best.total,
        pieces: best.pieces,
        index: candidate.index,
      });
    }
    return carried;
  }

  /**
   * Pick the agent that speaks in a request.
   *
   * :param carried: The carried() list.
   * :return: {network, agent}, or null when no agent is carried. With several, the one
   *   with the most pieces no other carried agent has wins, then the higher share, then
   *   more matched text, then the earlier agent in file order.
   */
  speaker(carried) {
    if (!Array.isArray(carried) || !carried.length) {
      return null;
    }
    const counts = new Map();
    for (const entry of carried) {
      for (const piece of entry.pieces) {
        counts.set(piece, (counts.get(piece) || 0) + 1);
      }
    }
    const ranked = [];
    for (const entry of carried) {
      let unique = 0;
      for (const piece of entry.pieces) {
        if (counts.get(piece) === 1) {
          unique += 1;
        }
      }
      ranked.push({
        entry: entry,
        unique: unique,
      });
    }
    ranked.sort(AgentMatch.byRank);
    return {
      network: ranked[0].entry.network,
      agent: ranked[0].entry.agent,
    };
  }

  /**
   * Order ranked speakers: more unique pieces first, then a higher share, then more
   * matched text, then file order.
   *
   * :param first: One ranked entry, {entry, unique}.
   * :param second: Another ranked entry.
   * :return: A negative number when first comes first, positive when second does.
   */
  static byRank(first, second) {
    if (first.unique !== second.unique) {
      return second.unique - first.unique;
    }
    if (first.entry.share !== second.entry.share) {
      return second.entry.share - first.entry.share;
    }
    if (first.entry.matched !== second.entry.matched) {
      return second.entry.matched - first.entry.matched;
    }
    return first.entry.index - second.entry.index;
  }

  /**
   * Prepare an agent's raw and expanded instruction texts, leaving out empty ones.
   *
   * :param agent: The agent, with instructions and expanded.
   * :return: [{pieces, parts, length}] for each different text that is not empty.
   */
  static usableTexts(agent) {
    const texts = [];
    const seen = [];
    for (const value of [agent.instructions, agent.expanded]) {
      const text = typeof value === "string" ? value : "";
      // An empty text is in every request, so it can never show which agent speaks.
      if (AgentMatch.textLength(text) === 0 || seen.includes(text)) {
        continue;
      }
      seen.push(text);
      texts.push({
        pieces: AgentMatch.pieces(text),
        parts: AgentMatch.parts(text),
        length: AgentMatch.textLength(text),
      });
    }
    return texts;
  }

  /**
   * Test one prepared text against the haystack.
   *
   * :param text: The prepared text, {pieces, parts, length}.
   * :param haystack: The normalized request text.
   * :param search: {found, left}: the cache of searches and the searches left.
   * :return: {share, matched, total, pieces} when the text passes, else null.
   */
  static test(text, haystack, search) {
    if (text.pieces.length) {
      const score = AgentMatch.score(text.pieces, haystack, search);
      if (!AgentMatch.passes(score, text.length)) {
        return null;
      }
      return {
        share: score.matched / score.total,
        matched: score.matched,
        total: score.total,
        pieces: score.matchedPieces,
      };
    }
    // With no piece of MIN_PIECE characters, every part must be there, so a filled
    // placeholder between the parts does not break the match.
    let total = 0;
    for (const part of text.parts) {
      if (!AgentMatch.holds(haystack, part, search)) {
        return null;
      }
      total += part.length;
    }
    return {
      share: 1,
      matched: total,
      total: total,
      pieces: text.parts.slice(),
    };
  }

  /**
   * Say whether one test result is better than another: a higher share, then more
   * matched text.
   *
   * :param first: A test() result.
   * :param second: Another test() result.
   * :return: True when first is better.
   */
  static better(first, second) {
    if (first.share !== second.share) {
      return first.share > second.share;
    }
    return first.matched > second.matched;
  }

  /**
   * Say whether the haystack holds a piece, using and filling the cache.
   *
   * :param haystack: The normalized request text.
   * :param piece: The piece.
   * :param search: {found, left}: the cache and the searches left, or null for none.
   * :return: True when the haystack holds the piece; false once no searches are left.
   */
  static holds(haystack, piece, search) {
    if (search === null) {
      return haystack.includes(piece);
    }
    if (!search.found.has(piece)) {
      if (search.left <= 0) {
        return false;
      }
      search.left -= 1;
      search.found.set(piece, haystack.includes(piece));
    }
    return search.found.get(piece);
  }
}
