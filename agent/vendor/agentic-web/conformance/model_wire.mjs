// Reads model requests and writes the scripted model's answers in four wire formats.

/**
 * Reads and writes the four model formats the page check understands: OpenAI chat
 * completions, OpenAI Responses, Anthropic Messages and Google Gemini.
 *
 * It tells model requests apart from other traffic, reads each one into one
 * Conversation shape, and writes the script's answer in the request's own format and
 * stream mode, with the CORS headers Chrome needs on an answer it did not fetch. It
 * also gives the small local answers a fake key gets, such as a model list. For the one
 * real request it spots costly requests, sets the answer-length limit and reads the
 * start of the provider's answer, even when that start is cut off.
 *
 * Every method is static and pure. Site bodies are data: nothing here runs them.
 */
export class ModelWire {
  /**
   * The formats the check reads and writes.
   */
  static FORMATS = ["openai-chat", "openai-responses", "anthropic", "gemini"];

  /**
   * The creation time in every answer (2026-01-01), fixed so answers are the same every run.
   */
  static CREATED = 1767225600;

  /**
   * The largest body read as JSON, the same limit as PublicFetch.MAX_BYTES.
   */
  static MAX_BODY_BYTES = 5242880;

  /**
   * The most input tokens a real request may hold. Tokens are estimated as a quarter of
   * the body's characters, rounded up.
   */
  static MAX_INPUT_TOKENS = 50000;

  /**
   * The text of an MCP tool call the check stopped.
   */
  static STOP_TEXT = "Stopped by the Stage 1 check. Nothing was sent.";

  /**
   * The message of the 401 answer to a request that carried the check's fake key.
   */
  static FAKE_KEY_TEXT = "Stopped by the Stage 1 check: this request carried the check's fake key.";

  /**
   * The MCP methods that only discover a server and its tools.
   */
  static MCP_DISCOVERY = ["initialize", "notifications/initialized", "tools/list", "ping"];

  /**
   * The most characters requestText() returns.
   */
  static TEXT_CHARS = 2000000;

  /**
   * How deep requestText() walks a parsed body.
   */
  static TEXT_DEPTH = 64;

  /**
   * The content type of a plain answer.
   */
  static JSON_TYPE = "application/json";

  /**
   * The content type of a streamed answer.
   */
  static STREAM_TYPE = "text/event-stream; charset=utf-8";

  /**
   * The effects a tool definition may name, from weakest to strongest.
   */
  static EFFECTS = ["read", "write", "irreversible"];

  /**
   * The fields of a tool definition that may name its effect.
   */
  static EFFECT_FIELDS = ["effect", "x-effect"];

  /**
   * The path endings of a GET that checks a key, such as OpenRouter's /key.
   */
  static KEY_CHECK_PATHS = ["/key", "/auth/key", "/credits", "/me"];

  /**
   * The path endings of a POST that asks for embeddings.
   */
  static EMBEDDING_PATHS = ["/embeddings", ":embedContent", ":batchEmbedContents"];

  /**
   * The path endings of a POST that counts tokens.
   */
  static COUNT_PATHS = ["/messages/count_tokens", ":countTokens"];

  /**
   * Words in an error's status, type or code, and the HTTP status each stands for. They
   * are used when an error inside a 2xx answer gives no number.
   */
  static ERROR_WORDS = [
    {
      word: "rate_limit",
      status: 429,
    },
    {
      word: "overloaded",
      status: 529,
    },
    {
      word: "server_error",
      status: 500,
    },
    {
      word: "api_error",
      status: 500,
    },
    {
      word: "timeout",
      status: 408,
    },
  ];

  /**
   * The script's Anthropic tool ids start with this. read() turns them back into the
   * script's own call ids, so a result's callId is the id the script gave the call.
   */
  static ANTHROPIC_ID = "toolu_stage1_";

  /**
   * How many shorter cuts tolerantParse() tries on a cut-off body before giving up.
   */
  static MAX_REPAIRS = 200;

  /**
   * The most characters tolerantParse() repairs; a longer text is repaired from its start.
   * The real answer's start is 4 KB, so this only bounds the work on other input.
   */
  static REPAIR_CHARS = 65536;

  /**
   * The most characters of each provider tool's name that a cost detail shows.
   */
  static TOOL_NAME_CHARS = 40;

  /**
   * The chat completions content parts that can name their input by URL.
   */
  static CHAT_URL_PARTS = ["image_url", "video_url"];

  /**
   * Anthropic's smallest thinking budget, in tokens. Its max_tokens must be above the
   * budget.
   */
  static THINKING_BUDGET = 1024;

  /**
   * OpenRouter's host, whose plugins and ":online" models run tools it charges for.
   */
  static OPENROUTER_HOST = "openrouter.ai";

  /**
   * The most characters of a refusal that is not JSON that readAnswer() keeps.
   */
  static MAX_REFUSAL_CHARS = 1000;

  /**
   * Tell whether a request is a model request the check reads, and in which format: only a
   * POST whose body is a JSON object of at most MAX_BODY_BYTES, with no jsonrpc field, can
   * be one. Gemini, Responses and Anthropic are recognized by their paths or header first;
   * chat completions by its list of messages with roles.
   *
   * :param record: The request, with method, url, headers and body.
   * :return: {format, stream}, or null when it is not a model request the check reads.
   */
  static detect(record) {
    const body = ModelWire.postBody(record);
    if (body === null || Object.hasOwn(body, "jsonrpc")) {
      return null;
    }
    const path = ModelWire.pathOf(record.url);
    const format = ModelWire.formatOf(path, body, record.headers);
    if (format === null) {
      return null;
    }
    return {
      format: format,
      stream: ModelWire.streams(format, path, body),
    };
  }

  /**
   * Read a model request into a Conversation. It never throws: parts that are missing
   * or have the wrong type are left empty.
   *
   * :param record: The request, with url and body.
   * :param format: The format detect() gave.
   * :return: The Conversation.
   */
  static read(record, format) {
    const path = ModelWire.pathOf(record ? record.url : "");
    const body = record ? ModelWire.parseObject(record.body) : null;
    const stream = format === "gemini" ? path.endsWith(":streamGenerateContent") : Boolean(body && body.stream === true);
    const conversation = ModelWire.emptyConversation(format, stream);
    if (body === null) {
      return conversation;
    }
    try {
      if (format === "openai-chat") {
        ModelWire.readChat(body, conversation);
      } else if (format === "openai-responses") {
        ModelWire.readResponses(body, conversation);
      } else if (format === "anthropic") {
        ModelWire.readAnthropic(body, conversation);
      } else if (format === "gemini") {
        ModelWire.readGemini(body, path, conversation);
      }
      if ((format === "openai-chat" || format === "openai-responses") && ModelWire.toOpenRouter(record.url)) {
        ModelWire.readOpenRouter(body, conversation);
      }
    } catch (error) {
      // The readers check each part before using it, so this is only a backstop: a
      // site's body must never stop the check.
      return ModelWire.emptyConversation(format, stream);
    }
    return conversation;
  }

  /**
   * Write the script's answer in the request's format and stream mode: one tool call or
   * one text, and a json reply as its JSON text. Ids and times are fixed, so the same reply
   * gives the same answer.
   *
   * :param format: The request's format.
   * :param conversation: The request's Conversation, for its model and stream mode.
   * :param reply: The script's Reply: a tool call, a text or a JSON value.
   * :param context: {seq, origin, url}: the answer counter, the request's Origin header
   *   value or null, and the request's URL.
   * :return: The WireAnswer to fulfill the request with.
   */
  static write(format, conversation, reply, context) {
    const seq = context && Number.isFinite(context.seq) ? context.seq : 0;
    const parts = ModelWire.replyParts(reply, seq);
    const model = conversation && typeof conversation.model === "string" ? conversation.model : "";
    const stream = Boolean(conversation && conversation.stream);
    let answer = null;
    if (format === "openai-responses") {
      answer = stream
        ? ModelWire.answerText(ModelWire.STREAM_TYPE, ModelWire.responsesStream(model, parts))
        : ModelWire.answerText(ModelWire.JSON_TYPE, JSON.stringify(ModelWire.responsesBody(model, parts, true)));
    } else if (format === "anthropic") {
      answer = stream
        ? ModelWire.answerText(ModelWire.STREAM_TYPE, ModelWire.anthropicStream(model, parts))
        : ModelWire.answerText(ModelWire.JSON_TYPE, JSON.stringify(ModelWire.anthropicBody(model, parts, true)));
    } else if (format === "gemini") {
      answer = ModelWire.geminiAnswer(model, parts, stream, context ? context.url : "");
    } else {
      answer = stream
        ? ModelWire.answerText(ModelWire.STREAM_TYPE, ModelWire.chatStream(model, parts))
        : ModelWire.answerText(ModelWire.JSON_TYPE, JSON.stringify(ModelWire.chatBody(model, parts)));
    }
    return {
      status: 200,
      headers: ModelWire.corsHeaders(context ? context.origin : null, answer.type),
      body: answer.body,
    };
  }

  /**
   * Return the text AgentMatch searches: every string in the parsed JSON body, joined
   * with line breaks. A body that is not JSON is searched as it is.
   *
   * :param record: The request, with body.
   * :return: The text, at most TEXT_CHARS characters.
   */
  static requestText(record) {
    const body = record && typeof record.body === "string" ? record.body : "";
    if (!body) {
      return "";
    }
    let value = null;
    try {
      value = JSON.parse(body);
    } catch (error) {
      return body.slice(0, ModelWire.TEXT_CHARS);
    }
    const strings = [];
    const budget = {
      left: ModelWire.TEXT_CHARS,
    };
    ModelWire.collectStrings(value, 0, strings, budget);
    return strings.join("\n").slice(0, ModelWire.TEXT_CHARS);
  }

  /**
   * Say which local answer a request with the fake key gets, from its method and path.
   *
   * :param record: The request, with method and url.
   * :return: "models", "key-check", "embeddings", "moderation", "count-tokens", or null.
   */
  static localKind(record) {
    if (!record) {
      return null;
    }
    const method = String(record.method || "").toUpperCase();
    const path = ModelWire.pathOf(record.url);
    if (method === "GET") {
      if (path.endsWith("/models") || path.endsWith("/models/")) {
        return "models";
      }
      if (ModelWire.endsWithAny(path, ModelWire.KEY_CHECK_PATHS)) {
        return "key-check";
      }
      return null;
    }
    if (method !== "POST") {
      return null;
    }
    if (ModelWire.endsWithAny(path, ModelWire.EMBEDDING_PATHS)) {
      return "embeddings";
    }
    if (path.endsWith("/moderations")) {
      return "moderation";
    }
    if (ModelWire.endsWithAny(path, ModelWire.COUNT_PATHS)) {
      return "count-tokens";
    }
    return null;
  }

  /**
   * Say whether a request uses Google's own Gemini API rather than its OpenAI-compatible
   * one, so localAnswer() gives Google's shapes. RequestGate may use it for the gemini
   * flag of localAnswer's context.
   *
   * :param record: The request, with url and headers.
   * :return: True for a Gemini method path, or Google's key header or key parameter
   *   outside an /openai/ path.
   */
  static geminiNative(record) {
    if (!record) {
      return false;
    }
    const path = ModelWire.pathOf(record.url);
    if (path.includes("/openai/")) {
      return false;
    }
    if (/:(?:generateContent|streamGenerateContent|countTokens|embedContent|batchEmbedContents)$/.test(path)) {
      return true;
    }
    if (ModelWire.headerValue(record.headers, "x-goog-api-key") !== null) {
      return true;
    }
    try {
      return new URL(String(record.url)).searchParams.has("key");
    } catch (error) {
      return false;
    }
  }

  /**
   * Write a local answer for a request that carried the fake key. The model list holds
   * every id once, each written exactly as given: the reference panel fills in its
   * provider's default model and refuses to save or send unless a non-empty list holds
   * that exact name.
   *
   * :param kind: A localKind() value, or "fake-key". A kind with no answer of its own gets
   *   the 401 fake-key answer.
   * :param context: {origin, model, models, gemini}: the request's Origin header value or
   *   null, the request's model, the model ids to list, and whether to use Google's shapes.
   * :return: The WireAnswer.
   */
  static localAnswer(kind, context) {
    const given = ModelWire.isPlain(context) ? context : {};
    const model = typeof given.model === "string" ? given.model : "";
    const gemini = given.gemini === true;
    let status = 200;
    let body = null;
    if (kind === "models") {
      body = gemini ? ModelWire.geminiModels(given.models) : ModelWire.openAiModels(given.models);
    } else if (kind === "key-check") {
      body = {
        data: {
          label: "stage1-check",
          usage: 0,
          limit: null,
          is_free_tier: false,
        },
      };
    } else if (kind === "embeddings") {
      body = ModelWire.embeddingsBody(model);
    } else if (kind === "moderation") {
      body = {
        id: "modr-stage1",
        model: model,
        results: [
          {
            flagged: false,
            categories: {},
            category_scores: {},
          },
        ],
      };
    } else if (kind === "count-tokens") {
      body = gemini ? { totalTokens: 0 } : { input_tokens: 0 };
    } else {
      status = 401;
      body = {
        error: {
          message: ModelWire.FAKE_KEY_TEXT,
          type: "invalid_request_error",
          code: "stage1_fake_key",
        },
      };
    }
    return {
      status: status,
      headers: ModelWire.corsHeaders(given.origin, ModelWire.JSON_TYPE),
      body: JSON.stringify(body),
    };
  }

  /**
   * Tell whether a request is an MCP JSON-RPC message, and which.
   *
   * :param record: The request, with method and body.
   * :return: {method, id, toolName}, where toolName is params.name for tools/call, or
   *   null when it is not a JSON-RPC 2.0 POST.
   */
  static isMcp(record) {
    const body = ModelWire.postBody(record);
    if (body === null || body.jsonrpc !== "2.0" || typeof body.method !== "string") {
      return null;
    }
    const id = typeof body.id === "number" || typeof body.id === "string" ? body.id : null;
    let toolName = null;
    if (body.method === "tools/call" && ModelWire.isPlain(body.params) && typeof body.params.name === "string") {
      toolName = body.params.name;
    }
    return {
      method: body.method,
      id: id,
      toolName: toolName,
    };
  }

  /**
   * Write the answer to an MCP tools/call the check stopped: an error result that says
   * nothing was sent.
   *
   * :param id: The JSON-RPC id of the call.
   * :param origin: The request's Origin header value, or null.
   * :return: The WireAnswer.
   */
  static mcpStop(id, origin) {
    const body = {
      jsonrpc: "2.0",
      id: id === undefined ? null : id,
      result: {
        content: [
          {
            type: "text",
            text: ModelWire.STOP_TEXT,
          },
        ],
        isError: true,
      },
    };
    return {
      status: 200,
      headers: ModelWire.corsHeaders(origin, ModelWire.JSON_TYPE),
      body: JSON.stringify(body),
    };
  }

  /**
   * Say whether a real request would cost more than the check pays for, and why.
   *
   * :param format: The request's format.
   * :param conversation: The request's Conversation.
   * :param body: The request's body text.
   * :return: null, or {skipped, detail}: "cost-answers" for more than one answer,
   *   "cost-provider-tools" for tools the provider runs, "cost-background" for a
   *   background run, "cost-remote-input" for input the provider fetches by URL or id, or
   *   "cost-input" for more than MAX_INPUT_TOKENS input tokens.
   */
  static costProblem(format, conversation, body) {
    const given = ModelWire.isPlain(conversation) ? conversation : {};
    if (typeof given.answers === "number" && given.answers > 1) {
      const field = format === "gemini" ? "candidateCount" : "n";
      return ModelWire.cost("cost-answers", `The request asks for ${given.answers} answers (${field}), and the check pays for one.`);
    }
    if (Array.isArray(given.providerTools) && given.providerTools.length) {
      // The names come from the site, so the detail shows only the start of a few.
      const names = [];
      for (const name of given.providerTools.slice(0, 3)) {
        names.push(String(name).slice(0, ModelWire.TOOL_NAME_CHARS));
      }
      return ModelWire.cost("cost-provider-tools", `The request offers tools the provider runs and charges for itself: ${names.join(", ")}.`);
    }
    if (given.background === true) {
      return ModelWire.cost("cost-background", "The request asks the provider to run it in the background.");
    }
    if (Array.isArray(given.remoteInputs) && given.remoteInputs.length) {
      // The body's length can't show what such input costs, so it gets no real key.
      return ModelWire.cost("cost-remote-input", `The request has input the provider fetches by URL or id: ${given.remoteInputs.join(", ")}.`);
    }
    const tokens = Math.ceil((typeof body === "string" ? body.length : 0) / 4);
    if (tokens > ModelWire.MAX_INPUT_TOKENS) {
      return ModelWire.cost("cost-input", `The request holds about ${tokens} input tokens, more than the check's limit of ${ModelWire.MAX_INPUT_TOKENS}.`);
    }
    return null;
  }

  /**
   * Set the answer-length limit on a real request's body: a field the page sent is only
   * lowered, never raised, and a missing field is added. Nothing else changes, except an
   * Anthropic thinking budget (capAnthropic()).
   *
   * :param format: The request's format.
   * :param body: The request's body text.
   * :param capField: The field to add to a chat completions request with no limit, such
   *   as "max_tokens" or "max_completion_tokens".
   * :param cap: The most answer tokens, such as 256.
   * :return: {body, added, lowered}: the new body text, the name of the field the check
   *   added (or null when it only lowered fields the page sent itself), and the names of
   *   the page's fields it lowered.
   */
  static capAnswer(format, body, capField, cap) {
    let parsed = null;
    try {
      parsed = JSON.parse(body);
    } catch (error) {
      parsed = null;
    }
    const lowered = [];
    if (!ModelWire.isPlain(parsed) || !ModelWire.FORMATS.includes(format)) {
      return {
        body: body,
        added: null,
        lowered: lowered,
      };
    }
    let added = null;
    if (format === "openai-chat") {
      let sent = false;
      // Both fields are lowered when the page sent both, since providers read either one.
      for (const field of ["max_completion_tokens", "max_tokens"]) {
        if (ModelWire.isNumber(parsed[field])) {
          ModelWire.lowerTo(parsed, field, cap, lowered);
          sent = true;
        }
      }
      if (!sent) {
        const field = typeof capField === "string" && capField ? capField : "max_tokens";
        parsed[field] = cap;
        added = field;
      }
    } else if (format === "openai-responses") {
      added = ModelWire.lowerTo(parsed, "max_output_tokens", cap, lowered);
    } else if (format === "anthropic") {
      added = ModelWire.capAnthropic(parsed, cap, lowered);
    } else {
      added = ModelWire.capGemini(parsed, cap, lowered);
    }
    return {
      body: JSON.stringify(parsed),
      added: added,
      lowered: lowered,
    };
  }

  /**
   * Set the answer-length limit of an Anthropic request. With extended thinking on, the
   * provider needs max_tokens above the thinking budget, so the budget is lowered to
   * THINKING_BUDGET and the limit sits cap above it; a request the provider refuses anyway,
   * with max_tokens at or below its budget, keeps its thinking as sent.
   *
   * :param body: The parsed body, changed here.
   * :param cap: The answer limit.
   * :param lowered: The list the names of lowered fields are added to.
   * :return: "max_tokens" when the check added it, else null.
   */
  static capAnthropic(body, cap, lowered) {
    const thinking = body.thinking;
    const on = ModelWire.isPlain(thinking) && thinking.type === "enabled" && ModelWire.isNumber(thinking.budget_tokens);
    if (!on || (ModelWire.isNumber(body.max_tokens) && body.max_tokens <= thinking.budget_tokens)) {
      return ModelWire.lowerTo(body, "max_tokens", cap, lowered);
    }
    if (thinking.budget_tokens > ModelWire.THINKING_BUDGET) {
      thinking.budget_tokens = ModelWire.THINKING_BUDGET;
      lowered.push("thinking.budget_tokens");
    }
    return ModelWire.lowerTo(body, "max_tokens", ModelWire.THINKING_BUDGET + cap, lowered);
  }

  /**
   * Read the start of a real answer, which may be cut off. A 2xx body that parses, wholly
   * or event by event, into the format's answer shape with no error object is a reply,
   * even with empty text.
   *
   * :param format: The request's format; null to use answerFormat().
   * :param status: The answer's HTTP status.
   * :param headers: The answer's headers, as [{name, value}] or an object.
   * :param bodyStart: The start of the body, as text or bytes.
   * :return: The AnswerRead: {reply, toolCall, text, model, errorCode, errorMessage,
   *   streamError}. An error object inside a 2xx fills streamError, with a status from the
   *   error's number or its words.
   */
  static readAnswer(format, status, headers, bodyStart) {
    const text = ModelWire.textFrom(bodyStart);
    const contentType = ModelWire.headerValue(headers, "content-type") || "";
    const values = ModelWire.parsedValues(contentType, text);
    const kind = ModelWire.FORMATS.includes(format) ? format : ModelWire.answerFormat(contentType, text);
    const state = ModelWire.readState();
    for (const value of values) {
      ModelWire.scanValue(kind, value, state);
    }
    const ok = typeof status === "number" && status >= 200 && status < 300;
    const read = {
      reply: false,
      toolCall: false,
      text: null,
      model: state.model,
      errorCode: null,
      errorMessage: null,
      streamError: null,
    };
    if (state.error !== null) {
      read.errorCode = state.error.code;
      read.errorMessage = state.error.message;
      if (ok) {
        read.streamError = {
          status: state.error.status,
          code: state.error.code,
          message: state.error.message,
        };
      }
      return read;
    }
    if (!ok) {
      read.errorMessage = ModelWire.refusalText(values, text);
      return read;
    }
    if (state.reply) {
      read.reply = true;
      read.toolCall = state.toolCall;
      read.text = state.texts.join("");
    }
    return read;
  }

  /**
   * Say whether the start of an answer is enough to judge it, so reading can stop.
   *
   * :param contentType: The answer's Content-Type header.
   * :param bodyStart: The bytes read so far, as text or bytes.
   * :return: For an event stream, true once a complete event holds a reply chunk or an
   *   error; for other types, true once the bytes hold a complete JSON value.
   */
  static answerReady(contentType, bodyStart) {
    const text = ModelWire.textFrom(bodyStart);
    if (ModelWire.isStream(contentType, text)) {
      for (const event of ModelWire.events(text)) {
        if (!event.complete) {
          continue;
        }
        const value = ModelWire.eventValue(event);
        if (value !== undefined && (ModelWire.errorIn(value) !== null || ModelWire.isReplyChunk(value))) {
          return true;
        }
      }
      return false;
    }
    const source = text.replace(/^﻿/, "").trim();
    if (!source) {
      return false;
    }
    try {
      JSON.parse(source);
      return true;
    } catch (error) {
      return false;
    }
  }

  /**
   * Say which of the four formats the start of an answer is in.
   *
   * :param contentType: The answer's Content-Type header.
   * :param bodyStart: The start of the body, as text or bytes.
   * :return: The format, or null when the answer is in none of them (such as an error).
   */
  static answerFormat(contentType, bodyStart) {
    const text = ModelWire.textFrom(bodyStart);
    for (const value of ModelWire.parsedValues(contentType, text)) {
      for (const format of ModelWire.FORMATS) {
        const state = ModelWire.readState();
        ModelWire.scanValue(format, value, state);
        if (state.reply) {
          return format;
        }
      }
    }
    // A body too broken to parse can still show its format's marks.
    if (/chat\.completion|"choices"/.test(text)) {
      return "openai-chat";
    }
    if (/event:\s*response\.|"object"\s*:\s*"response"/.test(text)) {
      return "openai-responses";
    }
    if (/event:\s*message_start|"type"\s*:\s*"message"/.test(text)) {
      return "anthropic";
    }
    if (/"candidates"/.test(text)) {
      return "gemini";
    }
    return null;
  }

  /**
   * Return a request's body as a JSON object when it is a POST.
   *
   * :param record: The request, with method and body.
   * :return: The parsed body, or null.
   */
  static postBody(record) {
    if (!record || String(record.method || "").toUpperCase() !== "POST") {
      return null;
    }
    return ModelWire.parseObject(record.body);
  }

  /**
   * Parse a body of at most MAX_BODY_BYTES as a JSON object.
   *
   * :param body: The body text, or null.
   * :return: The object, or null when the body is missing, too large or not an object.
   */
  static parseObject(body) {
    if (typeof body !== "string" || !ModelWire.withinLimit(body)) {
      return null;
    }
    let value = null;
    try {
      value = JSON.parse(body);
    } catch (error) {
      return null;
    }
    return ModelWire.isPlain(value) ? value : null;
  }

  /**
   * Say whether a text is at most MAX_BODY_BYTES bytes in UTF-8.
   *
   * :param text: The text.
   * :return: True when it is within the limit.
   */
  static withinLimit(text) {
    // Each character takes at least one byte, so a longer text is over the limit.
    if (text.length > ModelWire.MAX_BODY_BYTES) {
      return false;
    }
    return Buffer.byteLength(text, "utf8") <= ModelWire.MAX_BODY_BYTES;
  }

  /**
   * Say whether a value is a plain object: not null and not a list.
   *
   * :param value: The value.
   * :return: True for an object.
   */
  static isPlain(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  /**
   * Say whether a value is a finite number.
   *
   * :param value: The value.
   * :return: True for a finite number.
   */
  static isNumber(value) {
    return typeof value === "number" && Number.isFinite(value);
  }

  /**
   * Return a value when it is a list, else an empty list.
   *
   * :param value: The value.
   * :return: The list.
   */
  static listOf(value) {
    return Array.isArray(value) ? value : [];
  }

  /**
   * Return a value when it is a string, else a fallback.
   *
   * :param value: The value.
   * :param fallback: What to return for anything else.
   * :return: The string or the fallback.
   */
  static stringOr(value, fallback) {
    return typeof value === "string" ? value : fallback;
  }

  /**
   * Return an object's field by its camelCase name, or else by its snake_case name.
   * Google's JSON accepts both.
   *
   * :param object: The object.
   * :param camel: The camelCase name.
   * :param snake: The snake_case name.
   * :return: The field's value, or undefined.
   */
  static either(object, camel, snake) {
    if (!ModelWire.isPlain(object)) {
      return undefined;
    }
    return Object.hasOwn(object, camel) ? object[camel] : object[snake];
  }

  /**
   * Say whether a text ends with any of several endings.
   *
   * :param text: The text.
   * :param endings: The endings.
   * :return: True when one matches.
   */
  static endsWithAny(text, endings) {
    for (const ending of endings) {
      if (text.endsWith(ending)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Return a URL's path, with percent escapes decoded when they decode.
   *
   * :param url: The URL.
   * :return: The path, or "" when the URL does not parse.
   */
  static pathOf(url) {
    let path = "";
    try {
      path = new URL(String(url)).pathname;
    } catch (error) {
      return "";
    }
    try {
      return decodeURIComponent(path);
    } catch (error) {
      return path;
    }
  }

  /**
   * Find a header's value, ignoring case in its name.
   *
   * :param headers: The headers, as [{name, value}] or an object of name to value.
   * :param name: The header's name.
   * :return: The value, or null when it is missing.
   */
  static headerValue(headers, name) {
    const wanted = name.toLowerCase();
    if (Array.isArray(headers)) {
      for (const header of headers) {
        if (ModelWire.isPlain(header) && String(header.name).toLowerCase() === wanted) {
          return String(header.value);
        }
      }
      return null;
    }
    if (!ModelWire.isPlain(headers)) {
      return null;
    }
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === wanted) {
        return String(headers[key]);
      }
    }
    return null;
  }

  /**
   * Pick a model request's format from its path, body and headers.
   *
   * :param path: The request's path.
   * :param body: The parsed body.
   * :param headers: The request's headers.
   * :return: The format, or null when the body is no format the check reads.
   */
  static formatOf(path, body, headers) {
    if ((path.endsWith(":generateContent") || path.endsWith(":streamGenerateContent")) && Array.isArray(body.contents)) {
      return "gemini";
    }
    const input = Object.hasOwn(body, "input") && body.input !== null;
    if (path.endsWith("/responses") && (input || typeof body.instructions === "string")) {
      return "openai-responses";
    }
    const version = ModelWire.headerValue(headers, "anthropic-version") !== null;
    // An OpenAI body sent to a path that happens to end in /messages stays chat
    // completions: a real Anthropic request never has a system role or OpenAI tools.
    if ((path.endsWith("/messages") || version) && Array.isArray(body.messages) && (version || !ModelWire.openAiShaped(body))) {
      return "anthropic";
    }
    if (ModelWire.chatMessages(body.messages)) {
      return "openai-chat";
    }
    return null;
  }

  /**
   * Say whether a body has a part only OpenAI's formats have: a system or developer
   * message, or a tool shaped {type: "function", function: {...}}.
   *
   * :param body: The parsed body, whose messages is a list.
   * :return: True when such a part is present.
   */
  static openAiShaped(body) {
    for (const message of body.messages) {
      if (ModelWire.isPlain(message) && (message.role === "system" || message.role === "developer")) {
        return true;
      }
    }
    for (const tool of ModelWire.listOf(body.tools)) {
      if (ModelWire.isPlain(tool) && tool.type === "function" && ModelWire.isPlain(tool.function)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Say whether a value is a non-empty list of messages, each an object with a string role.
   *
   * :param messages: The value.
   * :return: True for such a list.
   */
  static chatMessages(messages) {
    if (!Array.isArray(messages) || !messages.length) {
      return false;
    }
    for (const message of messages) {
      if (!ModelWire.isPlain(message) || typeof message.role !== "string") {
        return false;
      }
    }
    return true;
  }

  /**
   * Say whether a model request asks for a streamed answer.
   *
   * :param format: The request's format.
   * :param path: The request's path.
   * :param body: The parsed body.
   * :return: True for a streamed answer.
   */
  static streams(format, path, body) {
    if (format === "gemini") {
      return path.endsWith(":streamGenerateContent");
    }
    return body.stream === true;
  }

  /**
   * Make a Conversation with nothing read yet.
   *
   * :param format: The request's format.
   * :param stream: Whether the request asks for a streamed answer.
   * :return: The Conversation.
   */
  static emptyConversation(format, stream) {
    return {
      format: format,
      stream: stream,
      model: "",
      systemText: "",
      messages: [],
      tools: [],
      providerTools: [],
      // Kinds of input the provider fetches itself, by URL or file id, each once.
      remoteInputs: [],
      toolChoice: ModelWire.choice("auto", null),
      responseFormat: ModelWire.shape("text", null),
      answers: 1,
      background: false,
      previousResponseId: null,
    };
  }

  /**
   * Make a Conversation message.
   *
   * :param role: "system", "user", "assistant" or "tool".
   * :param text: Its text.
   * :param toolCalls: Its tool calls, as [{id, name, args}].
   * :param toolResult: Its tool result, as {callId, name, text}, or null.
   * :return: The Message.
   */
  static message(role, text, toolCalls, toolResult) {
    return {
      role: role,
      text: text,
      toolCalls: toolCalls,
      toolResult: toolResult,
    };
  }

  /**
   * Make a tool call of a Conversation message.
   *
   * :param id: The call's id, or null when the format has none.
   * :param name: The tool's name.
   * :param args: The arguments.
   * :return: The call.
   */
  static call(id, name, args) {
    return {
      id: id,
      name: name,
      args: args,
    };
  }

  /**
   * Make the tool result of a Conversation message.
   *
   * :param callId: The id of the call it answers, or null.
   * :param name: The tool's name, or null when the format does not give it.
   * :param text: The result's text.
   * :return: The tool result.
   */
  static result(callId, name, text) {
    return {
      callId: callId,
      name: name,
      text: text,
    };
  }

  /**
   * Make a tool choice.
   *
   * :param mode: "auto", "none", "required" or "named".
   * :param name: The named tool, or null.
   * :return: The tool choice.
   */
  static choice(mode, name) {
    return {
      mode: mode,
      name: name,
    };
  }

  /**
   * Make a response format.
   *
   * :param mode: "text", "json" or "schema".
   * :param schema: The JSON Schema for "schema", else null.
   * :return: The response format.
   */
  static shape(mode, schema) {
    return {
      mode: mode,
      schema: schema,
    };
  }

  /**
   * Make the response format of a request for JSON: "schema" with its schema, or "json"
   * when no schema is given.
   *
   * :param schema: The schema the request gives, if any.
   * :return: The response format.
   */
  static jsonShape(schema) {
    return ModelWire.isPlain(schema) ? ModelWire.shape("schema", schema) : ModelWire.shape("json", null);
  }

  /**
   * Map a message role to a Conversation role.
   *
   * :param role: The role as the request writes it.
   * :return: "system" (for system and developer), "user", "assistant", "tool" (for tool
   *   and function), or null for anything else.
   */
  static roleOf(role) {
    if (role === "system" || role === "developer") {
      return "system";
    }
    if (role === "user" || role === "assistant") {
      return role;
    }
    if (role === "tool" || role === "function") {
      return "tool";
    }
    return null;
  }

  /**
   * Return the text of a message's content: a string, or the text of its parts.
   *
   * :param content: The content.
   * :return: The text, with parts joined by line breaks; "" for anything else.
   */
  static textOf(content) {
    if (typeof content === "string") {
      return content;
    }
    const texts = [];
    for (const part of ModelWire.listOf(content)) {
      if (typeof part === "string") {
        texts.push(part);
      } else if (ModelWire.isPlain(part) && typeof part.text === "string") {
        texts.push(part.text);
      }
    }
    return texts.join("\n");
  }

  /**
   * Return a Responses function_call_output's output as text.
   *
   * :param output: The output: a string, a list of parts or any JSON value.
   * :return: The text.
   */
  static outputText(output) {
    if (typeof output === "string") {
      return output;
    }
    if (Array.isArray(output)) {
      return ModelWire.textOf(output);
    }
    if (output === undefined || output === null) {
      return "";
    }
    return JSON.stringify(output);
  }

  /**
   * Return tool-call arguments as an object, parsing them when they are JSON text.
   *
   * :param value: The arguments.
   * :return: The object, or {} when they are not a JSON object.
   */
  static argsOf(value) {
    if (ModelWire.isPlain(value)) {
      return value;
    }
    if (typeof value !== "string") {
      return {};
    }
    try {
      const parsed = JSON.parse(value);
      return ModelWire.isPlain(parsed) ? parsed : {};
    } catch (error) {
      return {};
    }
  }

  /**
   * Return a request's number of answers.
   *
   * :param value: The n or candidateCount field.
   * :return: The number, or 1 when the field is missing or not a number of at least 1.
   */
  static countOf(value) {
    return ModelWire.isNumber(value) && value >= 1 ? Math.floor(value) : 1;
  }

  /**
   * Make a ToolDef. Its effect comes only from an explicit field.
   *
   * :param name: The tool's name.
   * :param description: The tool's description.
   * :param parameters: The tool's JSON Schema.
   * :param holders: The objects that may hold an effect field: the tool and its function.
   * :return: The ToolDef.
   */
  static toolDef(name, description, parameters, holders) {
    return {
      name: name,
      description: typeof description === "string" ? description : "",
      parameters: ModelWire.isPlain(parameters) ? parameters : {},
      effect: ModelWire.effectOf(holders),
    };
  }

  /**
   * Read a tool's effect from its effect or x-effect field, or irreversible: true, ignoring
   * other values. When fields disagree, the strongest effect wins.
   *
   * :param holders: The objects that may hold the fields.
   * :return: "read", "write", "irreversible", or null when none is named.
   */
  static effectOf(holders) {
    let strongest = -1;
    for (const holder of holders) {
      if (!ModelWire.isPlain(holder)) {
        continue;
      }
      for (const field of ModelWire.EFFECT_FIELDS) {
        const index = ModelWire.EFFECTS.indexOf(holder[field]);
        if (index > strongest) {
          strongest = index;
        }
      }
      if (holder.irreversible === true) {
        strongest = ModelWire.EFFECTS.indexOf("irreversible");
      }
    }
    return strongest < 0 ? null : ModelWire.EFFECTS[strongest];
  }

  /**
   * Add a tool the provider runs itself, once, by its type.
   *
   * :param conversation: The Conversation.
   * :param type: The tool's type, such as "web_search".
   */
  static addProviderTool(conversation, type) {
    const name = typeof type === "string" && type ? type : "unknown";
    if (!conversation.providerTools.includes(name)) {
      conversation.providerTools.push(name);
    }
  }

  /**
   * Add a kind of input the provider fetches itself, once.
   *
   * :param conversation: The Conversation.
   * :param kind: The part's kind, such as "image_url", from the check's own list.
   */
  static addRemoteInput(conversation, kind) {
    if (!conversation.remoteInputs.includes(kind)) {
      conversation.remoteInputs.push(kind);
    }
  }

  /**
   * Note a chat completions message's parts that name input by URL or file id: an
   * image_url or video_url part with an http(s) URL, or a file part with a file_id,
   * file_url or file_data URL. A data: URL is in the body, so its length counts instead.
   *
   * :param content: The message's content.
   * :param conversation: The Conversation.
   */
  static noteChatInputs(content, conversation) {
    for (const part of ModelWire.listOf(content)) {
      if (!ModelWire.isPlain(part)) {
        continue;
      }
      if (ModelWire.CHAT_URL_PARTS.includes(part.type)) {
        const holder = part[part.type];
        const url = ModelWire.isPlain(holder) ? holder.url : holder;
        if (ModelWire.isWebUrl(url)) {
          ModelWire.addRemoteInput(conversation, part.type);
        }
      } else if (part.type === "file" && ModelWire.isPlain(part.file)) {
        const file = part.file;
        if (ModelWire.filled(file.file_id) || ModelWire.filled(file.file_url) || ModelWire.isWebUrl(file.file_data)) {
          ModelWire.addRemoteInput(conversation, "file");
        }
      }
    }
  }

  /**
   * Note a Responses message's parts that name input by URL or file id: an input_image
   * with an http(s) image_url or a file_id, or an input_file with a file_id, file_url or
   * file_data URL.
   *
   * :param content: The message's content, or a list of input items.
   * :param conversation: The Conversation.
   */
  static noteResponsesInputs(content, conversation) {
    for (const part of ModelWire.listOf(content)) {
      if (!ModelWire.isPlain(part)) {
        continue;
      }
      if (part.type === "input_image" && (ModelWire.isWebUrl(part.image_url) || ModelWire.filled(part.file_id))) {
        ModelWire.addRemoteInput(conversation, "input_image");
      } else if (part.type === "input_file" && (ModelWire.filled(part.file_id) || ModelWire.filled(part.file_url) || ModelWire.isWebUrl(part.file_data))) {
        ModelWire.addRemoteInput(conversation, "input_file");
      }
    }
  }

  /**
   * Note an Anthropic turn's image and document blocks whose source is a URL or a file id,
   * and those inside its tool results.
   *
   * :param blocks: The turn's content blocks.
   * :param conversation: The Conversation.
   */
  static noteAnthropicInputs(blocks, conversation) {
    for (const block of ModelWire.listOf(blocks)) {
      if (!ModelWire.isPlain(block)) {
        continue;
      }
      if ((block.type === "image" || block.type === "document") && ModelWire.isPlain(block.source) && (block.source.type === "url" || block.source.type === "file")) {
        ModelWire.addRemoteInput(conversation, block.type);
      } else if (block.type === "tool_result") {
        // A result's own blocks are one level down; they can't hold more results.
        for (const inner of ModelWire.listOf(block.content)) {
          if (ModelWire.isPlain(inner) && (inner.type === "image" || inner.type === "document") && ModelWire.isPlain(inner.source) && (inner.source.type === "url" || inner.source.type === "file")) {
            ModelWire.addRemoteInput(conversation, inner.type);
          }
        }
      }
    }
  }

  /**
   * Read OpenRouter's own fields: its plugins (web search, file parsing) and a model ending
   * in ":online" run tools that OpenRouter charges for.
   *
   * :param body: The parsed body.
   * :param conversation: The Conversation to fill.
   */
  static readOpenRouter(body, conversation) {
    if (Array.isArray(body.plugins) && body.plugins.length) {
      ModelWire.addProviderTool(conversation, "plugins");
    }
    if (typeof body.model === "string" && body.model.endsWith(":online")) {
      ModelWire.addProviderTool(conversation, ":online");
    }
  }

  /**
   * Say whether a request goes to OpenRouter.
   *
   * :param url: The request's URL.
   * :return: True for an https URL on OPENROUTER_HOST.
   */
  static toOpenRouter(url) {
    try {
      const parsed = new URL(String(url));
      return parsed.protocol === "https:" && parsed.hostname === ModelWire.OPENROUTER_HOST;
    } catch (error) {
      return false;
    }
  }

  /**
   * Say whether a value is an http or https URL.
   *
   * :param value: The value.
   * :return: True when it is.
   */
  static isWebUrl(value) {
    return typeof value === "string" && /^https?:\/\//i.test(value.trim());
  }

  /**
   * Say whether a value is a string that is not empty.
   *
   * :param value: The value.
   * :return: True when it is.
   */
  static filled(value) {
    return typeof value === "string" && value.trim() !== "";
  }

  /**
   * Add one turn's message to a Conversation, from a format that puts tool results in a
   * user turn (Anthropic and Gemini). Each result becomes its own tool message.
   *
   * :param conversation: The Conversation.
   * :param role: The turn's role.
   * :param texts: The turn's texts.
   * :param calls: The turn's tool calls.
   * :param results: The turn's tool results, as tool messages.
   */
  static addTurn(conversation, role, texts, calls, results) {
    if (role === "assistant") {
      conversation.messages.push(ModelWire.message("assistant", texts.join("\n"), calls, null));
      return;
    }
    for (const result of results) {
      conversation.messages.push(result);
    }
    // A turn that only returns tool results is not a new message from the visitor.
    if (texts.length || !results.length) {
      conversation.messages.push(ModelWire.message(role, texts.join("\n"), [], null));
    }
  }

  /**
   * Read an OpenAI chat completions request.
   *
   * :param body: The parsed body.
   * :param conversation: The Conversation to fill.
   */
  static readChat(body, conversation) {
    conversation.model = ModelWire.stringOr(body.model, "");
    const system = [];
    for (const item of ModelWire.listOf(body.messages)) {
      const role = ModelWire.isPlain(item) ? ModelWire.roleOf(item.role) : null;
      if (role === null) {
        continue;
      }
      const text = ModelWire.textOf(item.content);
      if (role === "system" && text) {
        system.push(text);
      }
      ModelWire.noteChatInputs(item.content, conversation);
      const calls = [];
      for (const call of ModelWire.listOf(item.tool_calls)) {
        if (ModelWire.isPlain(call) && ModelWire.isPlain(call.function) && typeof call.function.name === "string") {
          calls.push(ModelWire.call(ModelWire.stringOr(call.id, null), call.function.name, ModelWire.argsOf(call.function.arguments)));
        }
      }
      // The older function_call field holds one call with no id.
      if (ModelWire.isPlain(item.function_call) && typeof item.function_call.name === "string") {
        calls.push(ModelWire.call(null, item.function_call.name, ModelWire.argsOf(item.function_call.arguments)));
      }
      let result = null;
      if (role === "tool") {
        result = ModelWire.result(ModelWire.stringOr(item.tool_call_id, null), ModelWire.stringOr(item.name, null), text);
      }
      conversation.messages.push(ModelWire.message(role, text, calls, result));
    }
    conversation.systemText = system.join("\n");
    for (const tool of ModelWire.listOf(body.tools)) {
      if (!ModelWire.isPlain(tool)) {
        continue;
      }
      if (tool.type === "function" || tool.type === undefined) {
        if (ModelWire.isPlain(tool.function) && typeof tool.function.name === "string") {
          conversation.tools.push(ModelWire.toolDef(tool.function.name, tool.function.description, tool.function.parameters, [tool, tool.function]));
        }
      } else if (typeof tool.type === "string") {
        ModelWire.addProviderTool(conversation, tool.type);
      }
    }
    // The older functions list holds plain function definitions.
    for (const definition of ModelWire.listOf(body.functions)) {
      if (ModelWire.isPlain(definition) && typeof definition.name === "string") {
        conversation.tools.push(ModelWire.toolDef(definition.name, definition.description, definition.parameters, [definition]));
      }
    }
    if (body.web_search_options !== undefined && body.web_search_options !== null) {
      ModelWire.addProviderTool(conversation, "web_search");
    }
    conversation.toolChoice = ModelWire.chatChoice(body);
    conversation.responseFormat = ModelWire.chatFormat(body.response_format);
    conversation.answers = ModelWire.countOf(body.n);
  }

  /**
   * Read a chat completions request's tool choice, or its older function_call field.
   *
   * :param body: The parsed body.
   * :return: The tool choice.
   */
  static chatChoice(body) {
    if (!Object.hasOwn(body, "tool_choice")) {
      const legacy = body.function_call;
      if (legacy === "none") {
        return ModelWire.choice("none", null);
      }
      if (ModelWire.isPlain(legacy) && typeof legacy.name === "string") {
        return ModelWire.choice("named", legacy.name);
      }
      return ModelWire.choice("auto", null);
    }
    const choice = body.tool_choice;
    if (choice === "none" || choice === "required") {
      return ModelWire.choice(choice, null);
    }
    if (ModelWire.isPlain(choice) && choice.type === "function" && ModelWire.isPlain(choice.function) && typeof choice.function.name === "string") {
      return ModelWire.choice("named", choice.function.name);
    }
    return ModelWire.choice("auto", null);
  }

  /**
   * Read a chat completions request's response_format.
   *
   * :param format: The response_format field.
   * :return: The response format.
   */
  static chatFormat(format) {
    if (!ModelWire.isPlain(format)) {
      return ModelWire.shape("text", null);
    }
    if (format.type === "json_object") {
      return ModelWire.shape("json", null);
    }
    if (format.type === "json_schema") {
      return ModelWire.jsonShape(ModelWire.isPlain(format.json_schema) ? format.json_schema.schema : null);
    }
    return ModelWire.shape("text", null);
  }

  /**
   * Read an OpenAI Responses request.
   *
   * :param body: The parsed body.
   * :param conversation: The Conversation to fill.
   */
  static readResponses(body, conversation) {
    conversation.model = ModelWire.stringOr(body.model, "");
    const system = [];
    if (typeof body.instructions === "string" && body.instructions) {
      system.push(body.instructions);
    }
    if (typeof body.input === "string") {
      conversation.messages.push(ModelWire.message("user", body.input, [], null));
    }
    // Results give only the call's id, so each call's name is kept for its result.
    const names = new Map();
    for (const item of ModelWire.listOf(body.input)) {
      if (!ModelWire.isPlain(item)) {
        continue;
      }
      if (item.type === "function_call" && typeof item.name === "string") {
        const id = ModelWire.stringOr(item.call_id, null);
        if (id !== null) {
          names.set(id, item.name);
        }
        conversation.messages.push(ModelWire.message("assistant", "", [ModelWire.call(id, item.name, ModelWire.argsOf(item.arguments))], null));
      } else if (item.type === "function_call_output") {
        const id = ModelWire.stringOr(item.call_id, null);
        const name = id !== null && names.has(id) ? names.get(id) : null;
        const text = ModelWire.outputText(item.output);
        conversation.messages.push(ModelWire.message("tool", text, [], ModelWire.result(id, name, text)));
      } else if (item.type === "message" || (item.type === undefined && typeof item.role === "string")) {
        const role = ModelWire.roleOf(item.role);
        if (role === null || role === "tool") {
          continue;
        }
        const text = ModelWire.textOf(item.content);
        if (role === "system" && text) {
          system.push(text);
        }
        ModelWire.noteResponsesInputs(item.content, conversation);
        conversation.messages.push(ModelWire.message(role, text, [], null));
      } else {
        // An input item can also be an image or file part on its own.
        ModelWire.noteResponsesInputs([item], conversation);
      }
    }
    conversation.systemText = system.join("\n");
    for (const tool of ModelWire.listOf(body.tools)) {
      if (!ModelWire.isPlain(tool)) {
        continue;
      }
      if (tool.type === "function") {
        if (typeof tool.name === "string") {
          conversation.tools.push(ModelWire.toolDef(tool.name, tool.description, tool.parameters, [tool]));
        }
      } else if (typeof tool.type === "string") {
        ModelWire.addProviderTool(conversation, tool.type);
      }
    }
    conversation.toolChoice = ModelWire.responsesChoice(body.tool_choice);
    conversation.responseFormat = ModelWire.responsesFormat(body.text);
    conversation.background = body.background === true;
    conversation.previousResponseId = ModelWire.stringOr(body.previous_response_id, null);
  }

  /**
   * Read a Responses request's tool choice.
   *
   * :param choice: The tool_choice field.
   * :return: The tool choice.
   */
  static responsesChoice(choice) {
    if (choice === "none" || choice === "required") {
      return ModelWire.choice(choice, null);
    }
    if (ModelWire.isPlain(choice) && choice.type === "function" && typeof choice.name === "string") {
      return ModelWire.choice("named", choice.name);
    }
    return ModelWire.choice("auto", null);
  }

  /**
   * Read a Responses request's text.format.
   *
   * :param text: The text field.
   * :return: The response format.
   */
  static responsesFormat(text) {
    const format = ModelWire.isPlain(text) ? text.format : null;
    if (!ModelWire.isPlain(format)) {
      return ModelWire.shape("text", null);
    }
    if (format.type === "json_object") {
      return ModelWire.shape("json", null);
    }
    if (format.type === "json_schema") {
      return ModelWire.jsonShape(format.schema);
    }
    return ModelWire.shape("text", null);
  }

  /**
   * Read an Anthropic Messages request.
   *
   * :param body: The parsed body.
   * :param conversation: The Conversation to fill.
   */
  static readAnthropic(body, conversation) {
    conversation.model = ModelWire.stringOr(body.model, "");
    const system = [];
    const own = ModelWire.textOf(body.system);
    if (own) {
      system.push(own);
    }
    // Results give only the call's id, so each call's name is kept for its result.
    const names = new Map();
    for (const item of ModelWire.listOf(body.messages)) {
      const role = ModelWire.isPlain(item) ? ModelWire.roleOf(item.role) : null;
      if (role === null || role === "tool") {
        continue;
      }
      if (!Array.isArray(item.content)) {
        const text = ModelWire.textOf(item.content);
        if (role === "system" && text) {
          system.push(text);
        }
        conversation.messages.push(ModelWire.message(role, text, [], null));
        continue;
      }
      const texts = [];
      const calls = [];
      const results = [];
      ModelWire.noteAnthropicInputs(item.content, conversation);
      for (const block of item.content) {
        if (!ModelWire.isPlain(block)) {
          continue;
        }
        if (block.type === "text" && typeof block.text === "string") {
          texts.push(block.text);
        } else if (block.type === "tool_use" && typeof block.name === "string") {
          const id = ModelWire.ownId(ModelWire.stringOr(block.id, null));
          if (id !== null) {
            names.set(id, block.name);
          }
          calls.push(ModelWire.call(id, block.name, ModelWire.isPlain(block.input) ? block.input : {}));
        } else if (block.type === "tool_result") {
          const id = ModelWire.ownId(ModelWire.stringOr(block.tool_use_id, null));
          const name = id !== null && names.has(id) ? names.get(id) : null;
          const text = ModelWire.textOf(block.content);
          results.push(ModelWire.message("tool", text, [], ModelWire.result(id, name, text)));
        }
      }
      ModelWire.addTurn(conversation, role, texts, calls, results);
    }
    conversation.systemText = system.join("\n");
    for (const tool of ModelWire.listOf(body.tools)) {
      if (!ModelWire.isPlain(tool)) {
        continue;
      }
      if ((tool.type === undefined || tool.type === "custom") && typeof tool.name === "string") {
        conversation.tools.push(ModelWire.toolDef(tool.name, tool.description, tool.input_schema, [tool]));
      } else if (typeof tool.type === "string") {
        ModelWire.addProviderTool(conversation, tool.type);
      }
    }
    conversation.toolChoice = ModelWire.anthropicChoice(body.tool_choice);
  }

  /**
   * Turn the script's own Anthropic tool id back into its call id.
   *
   * :param id: A tool_use id or tool_use_id, or null.
   * :return: "call_stage1_<n>" for "toolu_stage1_<n>"; any other id as it is.
   */
  static ownId(id) {
    if (typeof id === "string" && id.startsWith(ModelWire.ANTHROPIC_ID)) {
      return `call_stage1_${id.slice(ModelWire.ANTHROPIC_ID.length)}`;
    }
    return id;
  }

  /**
   * Read an Anthropic request's tool choice.
   *
   * :param choice: The tool_choice field.
   * :return: The tool choice.
   */
  static anthropicChoice(choice) {
    if (!ModelWire.isPlain(choice)) {
      return ModelWire.choice("auto", null);
    }
    if (choice.type === "any") {
      return ModelWire.choice("required", null);
    }
    if (choice.type === "none") {
      return ModelWire.choice("none", null);
    }
    if (choice.type === "tool" && typeof choice.name === "string") {
      return ModelWire.choice("named", choice.name);
    }
    return ModelWire.choice("auto", null);
  }

  /**
   * Read a Gemini generateContent request.
   *
   * :param body: The parsed body.
   * :param path: The request's path, which names the model.
   * :param conversation: The Conversation to fill.
   */
  static readGemini(body, path, conversation) {
    conversation.model = ModelWire.geminiModel(path) || ModelWire.stringOr(body.model, "");
    conversation.systemText = ModelWire.geminiText(ModelWire.either(body, "systemInstruction", "system_instruction"));
    for (const content of ModelWire.listOf(body.contents)) {
      if (!ModelWire.isPlain(content)) {
        continue;
      }
      const role = content.role === "model" ? "assistant" : "user";
      const texts = [];
      const calls = [];
      const results = [];
      for (const part of ModelWire.listOf(content.parts)) {
        if (!ModelWire.isPlain(part)) {
          continue;
        }
        // A thought part is the model's own reasoning, not text for the visitor.
        if (typeof part.text === "string" && part.thought !== true) {
          texts.push(part.text);
        }
        if (ModelWire.isPlain(ModelWire.either(part, "fileData", "file_data"))) {
          ModelWire.addRemoteInput(conversation, "fileData");
        }
        const call = ModelWire.either(part, "functionCall", "function_call");
        if (role === "assistant" && ModelWire.isPlain(call) && typeof call.name === "string") {
          calls.push(ModelWire.call(ModelWire.stringOr(call.id, null), call.name, ModelWire.isPlain(call.args) ? call.args : {}));
        }
        const response = ModelWire.either(part, "functionResponse", "function_response");
        if (ModelWire.isPlain(response) && typeof response.name === "string") {
          const text = response.response === undefined ? "" : JSON.stringify(response.response);
          results.push(ModelWire.message("tool", text, [], ModelWire.result(ModelWire.stringOr(response.id, null), response.name, text)));
        }
      }
      ModelWire.addTurn(conversation, role, texts, calls, results);
    }
    for (const entry of ModelWire.listOf(body.tools)) {
      if (!ModelWire.isPlain(entry)) {
        continue;
      }
      for (const key of Object.keys(entry)) {
        if (key !== "functionDeclarations" && key !== "function_declarations") {
          ModelWire.addProviderTool(conversation, key);
          continue;
        }
        for (const declaration of ModelWire.listOf(entry[key])) {
          if (!ModelWire.isPlain(declaration) || typeof declaration.name !== "string") {
            continue;
          }
          const parameters = ModelWire.isPlain(declaration.parameters)
            ? declaration.parameters
            : ModelWire.either(declaration, "parametersJsonSchema", "parameters_json_schema");
          conversation.tools.push(ModelWire.toolDef(declaration.name, declaration.description, parameters, [declaration]));
        }
      }
    }
    conversation.toolChoice = ModelWire.geminiChoice(body);
    const generation = ModelWire.either(body, "generationConfig", "generation_config");
    conversation.responseFormat = ModelWire.geminiFormat(generation);
    conversation.answers = ModelWire.countOf(ModelWire.either(generation, "candidateCount", "candidate_count"));
  }

  /**
   * Return the model a Gemini path names: the part before ":generateContent" or
   * ":streamGenerateContent", such as "gemini-3.8-flash".
   *
   * :param path: The request's path.
   * :return: The model, or "".
   */
  static geminiModel(path) {
    const match = /\/([^/]+):(?:generateContent|streamGenerateContent)$/.exec(path);
    return match === null ? "" : match[1];
  }

  /**
   * Return the text of a Gemini system instruction.
   *
   * :param value: A string, a content with parts, or a list of parts.
   * :return: The text, with parts joined by line breaks.
   */
  static geminiText(value) {
    if (typeof value === "string") {
      return value;
    }
    if (ModelWire.isPlain(value) && !Array.isArray(value.parts)) {
      return typeof value.text === "string" ? value.text : "";
    }
    return ModelWire.textOf(ModelWire.isPlain(value) ? value.parts : value);
  }

  /**
   * Read a Gemini request's function calling mode.
   *
   * :param body: The parsed body.
   * :return: The tool choice: ANY is required, or named with exactly one allowed name;
   *   NONE is none.
   */
  static geminiChoice(body) {
    const config = ModelWire.either(body, "toolConfig", "tool_config");
    const calling = ModelWire.either(config, "functionCallingConfig", "function_calling_config");
    if (!ModelWire.isPlain(calling)) {
      return ModelWire.choice("auto", null);
    }
    const mode = String(calling.mode || "").toUpperCase();
    if (mode === "NONE") {
      return ModelWire.choice("none", null);
    }
    if (mode !== "ANY") {
      return ModelWire.choice("auto", null);
    }
    const allowed = ModelWire.either(calling, "allowedFunctionNames", "allowed_function_names");
    if (Array.isArray(allowed) && allowed.length === 1 && typeof allowed[0] === "string") {
      return ModelWire.choice("named", allowed[0]);
    }
    return ModelWire.choice("required", null);
  }

  /**
   * Read a Gemini request's response MIME type and schema.
   *
   * :param generation: The generationConfig field.
   * :return: The response format.
   */
  static geminiFormat(generation) {
    const mime = String(ModelWire.either(generation, "responseMimeType", "response_mime_type") || "").toLowerCase();
    if (!mime.startsWith("application/json")) {
      return ModelWire.shape("text", null);
    }
    let schema = ModelWire.either(generation, "responseSchema", "response_schema");
    if (!ModelWire.isPlain(schema)) {
      schema = ModelWire.either(generation, "responseJsonSchema", "response_json_schema");
    }
    return ModelWire.jsonShape(schema);
  }

  /**
   * Walk a parsed body and collect its strings, in order, to a fixed depth.
   *
   * :param value: The value to walk.
   * :param depth: The value's depth; the body itself is 0.
   * :param strings: The strings found so far, added to here.
   * :param budget: {left}: how many more characters to collect.
   */
  static collectStrings(value, depth, strings, budget) {
    if (budget.left <= 0 || depth > ModelWire.TEXT_DEPTH) {
      return;
    }
    if (typeof value === "string") {
      strings.push(value);
      budget.left -= value.length + 1;
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        ModelWire.collectStrings(item, depth + 1, strings, budget);
      }
      return;
    }
    if (ModelWire.isPlain(value)) {
      for (const key of Object.keys(value)) {
        ModelWire.collectStrings(value[key], depth + 1, strings, budget);
      }
    }
  }

  /**
   * Return an OpenAI-style model list.
   *
   * :param models: The model ids.
   * :return: The body, each id listed once as given.
   */
  static openAiModels(models) {
    const data = [];
    for (const id of ModelWire.uniqueIds(models)) {
      data.push({
        id: id,
        object: "model",
        created: ModelWire.CREATED,
        owned_by: "stage1-check",
      });
    }
    return {
      object: "list",
      data: data,
    };
  }

  /**
   * Return a Gemini-style model list. Each name starts with "models/" once.
   *
   * :param models: The model ids.
   * :return: The body.
   */
  static geminiModels(models) {
    const list = [];
    for (const id of ModelWire.uniqueIds(models)) {
      list.push({
        name: id.startsWith("models/") ? id : `models/${id}`,
        displayName: id,
      });
    }
    return {
      models: list,
    };
  }

  /**
   * Return the non-empty string ids of a list, each once, in order.
   *
   * :param models: The list.
   * :return: The ids.
   */
  static uniqueIds(models) {
    const ids = [];
    for (const id of ModelWire.listOf(models)) {
      if (typeof id === "string" && id && !ids.includes(id)) {
        ids.push(id);
      }
    }
    return ids;
  }

  /**
   * Return the local embeddings answer.
   *
   * :param model: The request's model.
   * :return: The body.
   */
  static embeddingsBody(model) {
    return {
      object: "list",
      data: [
        {
          object: "embedding",
          index: 0,
          embedding: [0, 0, 0, 0, 0, 0, 0, 0],
        },
      ],
      model: model,
      usage: {
        prompt_tokens: 0,
        total_tokens: 0,
      },
    };
  }

  /**
   * Make a costProblem() result.
   *
   * :param skipped: The reason's code, such as "cost-answers".
   * :param detail: The reason in plain words.
   * :return: {skipped, detail}.
   */
  static cost(skipped, detail) {
    return {
      skipped: skipped,
      detail: detail,
    };
  }

  /**
   * Lower a field to the limit, or add it when the page did not send a number.
   *
   * :param holder: The object that holds the field.
   * :param field: The field's name.
   * :param cap: The limit.
   * :param lowered: The list the field's name is added to when its value went down.
   * :return: The field's name when the check added it, else null.
   */
  static lowerTo(holder, field, cap, lowered) {
    if (ModelWire.isNumber(holder[field])) {
      if (holder[field] > cap) {
        holder[field] = cap;
        lowered.push(field);
      }
      return null;
    }
    holder[field] = cap;
    return field;
  }

  /**
   * Set the answer-length limit of a Gemini request, keeping the page's own spelling
   * (generationConfig or generation_config, camelCase or snake_case field).
   *
   * :param body: The parsed body, changed here.
   * :param cap: The limit.
   * :param lowered: The list the field's name is added to when its value went down.
   * :return: The field's name when the check added it, else null.
   */
  static capGemini(body, cap, lowered) {
    const snake = !ModelWire.isPlain(body.generationConfig) && ModelWire.isPlain(body.generation_config);
    const key = snake ? "generation_config" : "generationConfig";
    if (!ModelWire.isPlain(body[key])) {
      body[key] = {};
    }
    const config = body[key];
    let field = snake ? "max_output_tokens" : "maxOutputTokens";
    if (Object.hasOwn(config, "maxOutputTokens")) {
      field = "maxOutputTokens";
    } else if (Object.hasOwn(config, "max_output_tokens")) {
      field = "max_output_tokens";
    }
    return ModelWire.lowerTo(config, field, cap, lowered);
  }

  /**
   * Put a reply into the parts every format's writer uses.
   *
   * :param reply: The script's Reply.
   * :param seq: The answer counter.
   * :return: {n, tool, callId, tail, name, args, argsText, text}. callId is the Reply's
   *   call id, or "call_stage1_<n>"; tail is the id without "call_", for the formats
   *   whose ids have their own start.
   */
  static replyParts(reply, seq) {
    const parts = {
      n: seq,
      tool: false,
      callId: `call_stage1_${seq}`,
      tail: `stage1_${seq}`,
      name: "",
      args: {},
      argsText: "{}",
      text: "",
    };
    if (!ModelWire.isPlain(reply)) {
      return parts;
    }
    if (reply.kind === "tool" && ModelWire.isPlain(reply.call)) {
      parts.tool = true;
      if (typeof reply.call.id === "string" && reply.call.id) {
        parts.callId = reply.call.id;
        parts.tail = reply.call.id.startsWith("call_") ? reply.call.id.slice(5) : reply.call.id;
      }
      parts.name = String(reply.call.name || "");
      parts.args = ModelWire.isPlain(reply.call.args) ? reply.call.args : {};
      parts.argsText = JSON.stringify(parts.args);
    } else if (reply.kind === "json") {
      parts.text = JSON.stringify(reply.value === undefined ? null : reply.value);
    } else if (typeof reply.text === "string") {
      parts.text = reply.text;
    }
    return parts;
  }

  /**
   * Make an answer's content type and body.
   *
   * :param type: The content type.
   * :param body: The body text.
   * :return: {type, body}.
   */
  static answerText(type, body) {
    return {
      type: type,
      body: body,
    };
  }

  /**
   * Make one header.
   *
   * :param name: The header's name.
   * :param value: The header's value.
   * :return: {name, value}.
   */
  static header(name, value) {
    return {
      name: name,
      value: value,
    };
  }

  /**
   * Make the headers of an answer the check writes. Chrome applies CORS to answers made
   * with Fetch.fulfillRequest, so they must allow the page's origin.
   *
   * :param origin: The request's Origin header value, or null.
   * :param type: The content type.
   * :return: The headers, as [{name, value}].
   */
  static corsHeaders(origin, type) {
    const given = typeof origin === "string" && origin !== "";
    const headers = [
      ModelWire.header("Content-Type", type),
      ModelWire.header("Access-Control-Allow-Origin", given ? origin : "*"),
    ];
    if (given) {
      headers.push(ModelWire.header("Access-Control-Allow-Credentials", "true"));
    }
    headers.push(ModelWire.header("Access-Control-Expose-Headers", "*"));
    headers.push(ModelWire.header("Vary", "Origin"));
    headers.push(ModelWire.header("Cache-Control", "no-store"));
    return headers;
  }

  /**
   * Write one server-sent event with data only.
   *
   * :param value: The event's data.
   * :return: The event's text.
   */
  static sse(value) {
    return `data: ${JSON.stringify(value)}\n\n`;
  }

  /**
   * Write one server-sent event with a name and data.
   *
   * :param name: The event's name.
   * :param value: The event's data.
   * :return: The event's text.
   */
  static sseEvent(name, value) {
    return `event: ${name}\ndata: ${JSON.stringify(value)}\n\n`;
  }

  /**
   * Return the zero usage of a chat completions answer.
   *
   * :return: The usage.
   */
  static chatUsage() {
    return {
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
    };
  }

  /**
   * Return a chat completions tool call.
   *
   * :param parts: The reply's parts.
   * :param indexed: True for a stream delta, which numbers each call.
   * :return: The tool call.
   */
  static chatCall(parts, indexed) {
    const call = {
      id: parts.callId,
      type: "function",
      function: {
        name: parts.name,
        arguments: parts.argsText,
      },
    };
    if (!indexed) {
      return call;
    }
    return {
      index: 0,
      ...call,
    };
  }

  /**
   * Return a plain chat completions answer.
   *
   * :param model: The request's model, echoed.
   * :param parts: The reply's parts.
   * :return: The body.
   */
  static chatBody(model, parts) {
    let message = {
      role: "assistant",
      content: parts.text,
      refusal: null,
    };
    if (parts.tool) {
      message = {
        role: "assistant",
        content: null,
        tool_calls: [ModelWire.chatCall(parts, false)],
        refusal: null,
      };
    }
    return {
      id: `chatcmpl-stage1-${parts.n}`,
      object: "chat.completion",
      created: ModelWire.CREATED,
      model: model,
      choices: [
        {
          index: 0,
          message: message,
          logprobs: null,
          finish_reason: parts.tool ? "tool_calls" : "stop",
        },
      ],
      usage: ModelWire.chatUsage(),
    };
  }

  /**
   * Return one chunk of a streamed chat completions answer.
   *
   * :param parts: The reply's parts.
   * :param model: The request's model, echoed.
   * :param delta: The chunk's delta.
   * :param finish: The finish reason, or null.
   * :return: The chunk.
   */
  static chatChunk(parts, model, delta, finish) {
    return {
      id: `chatcmpl-stage1-${parts.n}`,
      object: "chat.completion.chunk",
      created: ModelWire.CREATED,
      model: model,
      choices: [
        {
          index: 0,
          delta: delta,
          logprobs: null,
          finish_reason: finish,
        },
      ],
    };
  }

  /**
   * Return a streamed chat completions answer: the reply, the finish reason, the usage
   * and [DONE], the events runtime/llm.js reads.
   *
   * :param model: The request's model, echoed.
   * :param parts: The reply's parts.
   * :return: The stream's text.
   */
  static chatStream(model, parts) {
    let delta = {
      role: "assistant",
      content: parts.text,
    };
    if (parts.tool) {
      delta = {
        role: "assistant",
        content: null,
        tool_calls: [ModelWire.chatCall(parts, true)],
      };
    }
    const usage = {
      id: `chatcmpl-stage1-${parts.n}`,
      object: "chat.completion.chunk",
      created: ModelWire.CREATED,
      model: model,
      choices: [],
      usage: ModelWire.chatUsage(),
    };
    return ModelWire.sse(ModelWire.chatChunk(parts, model, delta, null))
      + ModelWire.sse(ModelWire.chatChunk(parts, model, {}, parts.tool ? "tool_calls" : "stop"))
      + ModelWire.sse(usage)
      + "data: [DONE]\n\n";
  }

  /**
   * Return a Responses output text part.
   *
   * :param text: The text.
   * :return: The part.
   */
  static outputPart(text) {
    return {
      type: "output_text",
      text: text,
      annotations: [],
    };
  }

  /**
   * Return a Responses output item, finished or just started.
   *
   * :param parts: The reply's parts.
   * :param done: True for the finished item.
   * :return: The item.
   */
  static responsesItem(parts, done) {
    const status = done ? "completed" : "in_progress";
    if (parts.tool) {
      return {
        type: "function_call",
        id: `fc_${parts.tail}`,
        call_id: parts.callId,
        name: parts.name,
        arguments: done ? parts.argsText : "",
        status: status,
      };
    }
    return {
      type: "message",
      id: `msg_stage1_${parts.n}`,
      status: status,
      role: "assistant",
      content: done ? [ModelWire.outputPart(parts.text)] : [],
    };
  }

  /**
   * Return a Responses answer, finished or just started.
   *
   * :param model: The request's model, echoed.
   * :param parts: The reply's parts.
   * :param done: True for the finished answer.
   * :return: The body.
   */
  static responsesBody(model, parts, done) {
    return {
      id: `resp_stage1_${parts.n}`,
      object: "response",
      created_at: ModelWire.CREATED,
      status: done ? "completed" : "in_progress",
      model: model,
      output: done ? [ModelWire.responsesItem(parts, true)] : [],
      usage: done ? ModelWire.responsesUsage() : null,
    };
  }

  /**
   * Return the zero usage of a Responses answer.
   *
   * :return: The usage.
   */
  static responsesUsage() {
    return {
      input_tokens: 0,
      output_tokens: 0,
      total_tokens: 0,
    };
  }

  /**
   * Make one Responses stream event before it is numbered.
   *
   * :param type: The event's type.
   * :param data: The event's other fields.
   * :return: {type, data}.
   */
  static responsesEvent(type, data) {
    return {
      type: type,
      data: data,
    };
  }

  /**
   * Return the position fields of a Responses text event.
   *
   * :param itemId: The output item's id.
   * :return: {item_id, output_index, content_index}.
   */
  static textPlace(itemId) {
    return {
      item_id: itemId,
      output_index: 0,
      content_index: 0,
    };
  }

  /**
   * Return a streamed Responses answer: its events, each numbered from 0.
   *
   * :param model: The request's model, echoed.
   * :param parts: The reply's parts.
   * :return: The stream's text.
   */
  static responsesStream(model, parts) {
    const itemId = parts.tool ? `fc_${parts.tail}` : `msg_stage1_${parts.n}`;
    const events = [
      ModelWire.responsesEvent("response.created", { response: ModelWire.responsesBody(model, parts, false) }),
      ModelWire.responsesEvent("response.output_item.added", {
        output_index: 0,
        item: ModelWire.responsesItem(parts, false),
      }),
    ];
    if (parts.tool) {
      events.push(ModelWire.responsesEvent("response.function_call_arguments.delta", {
        item_id: itemId,
        output_index: 0,
        delta: parts.argsText,
      }));
      events.push(ModelWire.responsesEvent("response.function_call_arguments.done", {
        item_id: itemId,
        output_index: 0,
        arguments: parts.argsText,
      }));
    } else {
      events.push(ModelWire.responsesEvent("response.content_part.added", {
        ...ModelWire.textPlace(itemId),
        part: ModelWire.outputPart(""),
      }));
      events.push(ModelWire.responsesEvent("response.output_text.delta", {
        ...ModelWire.textPlace(itemId),
        delta: parts.text,
      }));
      events.push(ModelWire.responsesEvent("response.output_text.done", {
        ...ModelWire.textPlace(itemId),
        text: parts.text,
      }));
      events.push(ModelWire.responsesEvent("response.content_part.done", {
        ...ModelWire.textPlace(itemId),
        part: ModelWire.outputPart(parts.text),
      }));
    }
    events.push(ModelWire.responsesEvent("response.output_item.done", {
      output_index: 0,
      item: ModelWire.responsesItem(parts, true),
    }));
    events.push(ModelWire.responsesEvent("response.completed", { response: ModelWire.responsesBody(model, parts, true) }));
    let text = "";
    for (let index = 0; index < events.length; index += 1) {
      const data = {
        type: events[index].type,
        sequence_number: index,
        ...events[index].data,
      };
      text += ModelWire.sseEvent(events[index].type, data);
    }
    return text;
  }

  /**
   * Return an Anthropic content block, finished or just started.
   *
   * :param parts: The reply's parts.
   * :param done: True for the finished block.
   * :return: The block.
   */
  static anthropicBlock(parts, done) {
    if (parts.tool) {
      return {
        type: "tool_use",
        id: `toolu_${parts.tail}`,
        name: parts.name,
        input: done ? parts.args : {},
      };
    }
    return {
      type: "text",
      text: done ? parts.text : "",
    };
  }

  /**
   * Return an Anthropic message, finished or just started.
   *
   * :param model: The request's model, echoed.
   * :param parts: The reply's parts.
   * :param done: True for the finished message.
   * :return: The body.
   */
  static anthropicBody(model, parts, done) {
    let stop = null;
    if (done) {
      stop = parts.tool ? "tool_use" : "end_turn";
    }
    return {
      id: `msg_stage1_${parts.n}`,
      type: "message",
      role: "assistant",
      model: model,
      content: done ? [ModelWire.anthropicBlock(parts, true)] : [],
      stop_reason: stop,
      stop_sequence: null,
      usage: {
        input_tokens: 0,
        output_tokens: 0,
      },
    };
  }

  /**
   * Return a streamed Anthropic answer.
   *
   * :param model: The request's model, echoed.
   * :param parts: The reply's parts.
   * :return: The stream's text.
   */
  static anthropicStream(model, parts) {
    let delta = {
      type: "text_delta",
      text: parts.text,
    };
    if (parts.tool) {
      delta = {
        type: "input_json_delta",
        partial_json: parts.argsText,
      };
    }
    const start = {
      type: "message_start",
      message: ModelWire.anthropicBody(model, parts, false),
    };
    const blockStart = {
      type: "content_block_start",
      index: 0,
      content_block: ModelWire.anthropicBlock(parts, false),
    };
    const blockDelta = {
      type: "content_block_delta",
      index: 0,
      delta: delta,
    };
    const blockStop = {
      type: "content_block_stop",
      index: 0,
    };
    const messageDelta = {
      type: "message_delta",
      delta: {
        stop_reason: parts.tool ? "tool_use" : "end_turn",
        stop_sequence: null,
      },
      usage: {
        output_tokens: 0,
      },
    };
    return ModelWire.sseEvent("message_start", start)
      + ModelWire.sseEvent("content_block_start", blockStart)
      + ModelWire.sseEvent("content_block_delta", blockDelta)
      + ModelWire.sseEvent("content_block_stop", blockStop)
      + ModelWire.sseEvent("message_delta", messageDelta)
      + ModelWire.sseEvent("message_stop", { type: "message_stop" });
  }

  /**
   * Return a Gemini answer.
   *
   * :param model: The model the request's path names, echoed.
   * :param parts: The reply's parts.
   * :return: The body.
   */
  static geminiBody(model, parts) {
    let part = { text: parts.text };
    if (parts.tool) {
      part = {
        functionCall: {
          name: parts.name,
          args: parts.args,
        },
      };
    }
    return {
      candidates: [
        {
          content: {
            role: "model",
            parts: [part],
          },
          finishReason: "STOP",
          index: 0,
        },
      ],
      usageMetadata: {
        promptTokenCount: 0,
        candidatesTokenCount: 0,
        totalTokenCount: 0,
      },
      modelVersion: model,
      responseId: `stage1-${parts.n}`,
    };
  }

  /**
   * Write a Gemini answer: one event with alt=sse, a JSON list for a stream without it,
   * and the plain object otherwise.
   *
   * :param model: The model the request's path names.
   * :param parts: The reply's parts.
   * :param stream: True for :streamGenerateContent.
   * :param url: The request's URL.
   * :return: {type, body}.
   */
  static geminiAnswer(model, parts, stream, url) {
    const body = ModelWire.geminiBody(model, parts);
    if (ModelWire.altSse(url)) {
      return ModelWire.answerText(ModelWire.STREAM_TYPE, ModelWire.sse(body));
    }
    if (stream) {
      return ModelWire.answerText(ModelWire.JSON_TYPE, JSON.stringify([body]));
    }
    return ModelWire.answerText(ModelWire.JSON_TYPE, JSON.stringify(body));
  }

  /**
   * Say whether a URL asks Google for server-sent events.
   *
   * :param url: The request's URL.
   * :return: True when its alt parameter is sse.
   */
  static altSse(url) {
    try {
      return new URL(String(url)).searchParams.get("alt") === "sse";
    } catch (error) {
      return false;
    }
  }

  /**
   * Return the start of a body as text.
   *
   * :param bodyStart: Text, or bytes as a Buffer or Uint8Array.
   * :return: The text, or "" for anything else.
   */
  static textFrom(bodyStart) {
    if (typeof bodyStart === "string") {
      return bodyStart;
    }
    if (bodyStart instanceof Uint8Array) {
      return Buffer.from(bodyStart).toString("utf8");
    }
    return "";
  }

  /**
   * Say whether an answer is an event stream, by its content type or its first line.
   *
   * :param contentType: The Content-Type header.
   * :param text: The body's start.
   * :return: True for an event stream.
   */
  static isStream(contentType, text) {
    if (String(contentType || "").toLowerCase().includes("text/event-stream")) {
      return true;
    }
    // Some servers send an event stream under another content type; JSON never starts so.
    return /^﻿?\s*(?:(?:data|event|id|retry):|:)/.test(text);
  }

  /**
   * Split an event stream into its events.
   *
   * :param text: The stream's text so far.
   * :return: [{event, data, complete}]: each event's name or null, its data lines joined,
   *   and whether a blank line ended it.
   */
  static events(text) {
    const blocks = text.replace(/\r\n?/g, "\n").split("\n\n");
    const events = [];
    for (let index = 0; index < blocks.length; index += 1) {
      let name = null;
      const data = [];
      for (const line of blocks[index].split("\n")) {
        // A line that starts with a colon is a comment, such as a keep-alive.
        if (!line || line.startsWith(":")) {
          continue;
        }
        const colon = line.indexOf(":");
        const field = colon < 0 ? line : line.slice(0, colon);
        let value = colon < 0 ? "" : line.slice(colon + 1);
        if (value.startsWith(" ")) {
          value = value.slice(1);
        }
        if (field === "event") {
          name = value;
        } else if (field === "data") {
          data.push(value);
        }
      }
      if (data.length || name !== null) {
        events.push({
          event: name,
          data: data.join("\n"),
          complete: index < blocks.length - 1,
        });
      }
    }
    return events;
  }

  /**
   * Parse one event's data as JSON.
   *
   * :param event: The event.
   * :return: The value, or undefined for no data, [DONE] or data that does not parse.
   */
  static eventValue(event) {
    if (!event.data || event.data === "[DONE]") {
      return undefined;
    }
    try {
      return JSON.parse(event.data);
    } catch (error) {
      return undefined;
    }
  }

  /**
   * Parse the start of an answer into values: each event's data for a stream, the items
   * of a JSON list, or the one JSON value, repaired when it is cut off.
   *
   * :param contentType: The Content-Type header.
   * :param text: The body's start.
   * :return: The values.
   */
  static parsedValues(contentType, text) {
    const values = [];
    if (ModelWire.isStream(contentType, text)) {
      for (const event of ModelWire.events(text)) {
        const value = ModelWire.eventValue(event);
        if (value !== undefined) {
          values.push(value);
        }
      }
      return values;
    }
    const value = ModelWire.tolerantParse(text);
    if (Array.isArray(value)) {
      for (const item of value) {
        values.push(item);
      }
    } else if (value !== undefined) {
      values.push(value);
    }
    return values;
  }

  /**
   * Parse JSON that may be cut off at its end. A cut-off text is closed at the latest
   * point that gives valid JSON: the open string and containers are closed, and a
   * broken last entry is dropped.
   *
   * :param text: The text.
   * :return: The value, or undefined when no start of it parses.
   */
  static tolerantParse(text) {
    // Only the start is trimmed: spaces at the end may belong to a cut-off string.
    const source = text.replace(/^﻿/, "").trimStart();
    if (!source) {
      return undefined;
    }
    try {
      return JSON.parse(source);
    } catch (error) {
      // Cut off or broken: try shorter closed forms below.
    }
    const start = source.slice(0, ModelWire.REPAIR_CHARS);
    const cuts = ModelWire.cutPoints(start);
    const first = Math.max(0, cuts.length - ModelWire.MAX_REPAIRS);
    for (let index = cuts.length - 1; index >= first; index -= 1) {
      try {
        return JSON.parse(start.slice(0, cuts[index].at) + cuts[index].tail);
      } catch (error) {
        // This cut leaves a broken entry; try the one before it.
      }
    }
    return undefined;
  }

  /**
   * List the places where a cut-off JSON text can be closed, from first to last.
   *
   * :param source: The text.
   * :return: [{at, tail}]: where to cut, and the text that closes it.
   */
  static cutPoints(source) {
    const cuts = [];
    const stack = [];
    let inString = false;
    let escapeAt = -1;
    let escapeLength = 2;
    for (let index = 0; index < source.length; index += 1) {
      const char = source[index];
      if (inString) {
        if (escapeAt >= 0) {
          if (index === escapeAt + 1) {
            escapeLength = char === "u" ? 6 : 2;
          }
          if (index >= escapeAt + escapeLength - 1) {
            escapeAt = -1;
          }
        } else if (char === "\\") {
          escapeAt = index;
          escapeLength = 2;
        } else if (char === "\"") {
          inString = false;
        }
        continue;
      }
      if (char === "\"") {
        inString = true;
      } else if (char === "{" || char === "[") {
        stack.push(char);
        cuts.push(ModelWire.cutAt(index + 1, stack, ""));
      } else if (char === "}" || char === "]") {
        stack.pop();
        cuts.push(ModelWire.cutAt(index + 1, stack, ""));
      } else if (char === ",") {
        cuts.push(ModelWire.cutAt(index, stack, ""));
      }
    }
    // A text cut inside a string keeps the string's start, without a broken escape.
    if (inString) {
      cuts.push(ModelWire.cutAt(escapeAt >= 0 ? escapeAt : source.length, stack, "\""));
    } else {
      cuts.push(ModelWire.cutAt(source.length, stack, ""));
    }
    return cuts;
  }

  /**
   * Make one cut point.
   *
   * :param at: Where to cut.
   * :param stack: The containers open there, as "{" and "[".
   * :param quote: "\"" when a string is open there, else "".
   * :return: {at, tail}.
   */
  static cutAt(at, stack, quote) {
    let tail = quote;
    for (let index = stack.length - 1; index >= 0; index -= 1) {
      tail += stack[index] === "{" ? "}" : "]";
    }
    return {
      at: at,
      tail: tail,
    };
  }

  /**
   * Make the state readAnswer() fills while it reads values.
   *
   * :return: {reply, toolCall, texts, model, error}.
   */
  static readState() {
    return {
      reply: false,
      toolCall: false,
      texts: [],
      model: null,
      error: null,
    };
  }

  /**
   * Read one parsed value of an answer into the state.
   *
   * :param format: The format to read it as, or null to look only for errors.
   * :param value: The value: a body, a list item or an event's data.
   * :param state: The state, changed here.
   */
  static scanValue(format, value, state) {
    if (state.error === null) {
      state.error = ModelWire.errorIn(value);
    }
    if (!ModelWire.isPlain(value)) {
      return;
    }
    if (format === "openai-chat") {
      ModelWire.scanChat(value, state);
    } else if (format === "openai-responses") {
      ModelWire.scanResponses(value, state);
    } else if (format === "anthropic") {
      ModelWire.scanAnthropic(value, state);
    } else if (format === "gemini") {
      ModelWire.scanGemini(value, state);
    }
  }

  /**
   * Keep the first model an answer names.
   *
   * :param state: The state, changed here.
   * :param model: A model field.
   */
  static noteModel(state, model) {
    if (state.model === null && typeof model === "string" && model) {
      state.model = model;
    }
  }

  /**
   * Read a chat completions body or chunk.
   *
   * :param value: The body or chunk.
   * :param state: The state, changed here.
   */
  static scanChat(value, state) {
    ModelWire.noteModel(state, value.model);
    for (const choice of ModelWire.listOf(value.choices)) {
      if (!ModelWire.isPlain(choice)) {
        continue;
      }
      let part = null;
      if (ModelWire.isPlain(choice.message)) {
        part = choice.message;
      } else if (ModelWire.isPlain(choice.delta)) {
        part = choice.delta;
      }
      if (part === null) {
        continue;
      }
      state.reply = true;
      const text = ModelWire.textOf(part.content);
      if (text) {
        state.texts.push(text);
      }
      if ((Array.isArray(part.tool_calls) && part.tool_calls.length) || ModelWire.isPlain(part.function_call)) {
        state.toolCall = true;
      }
    }
  }

  /**
   * Read a Responses body or stream event. Every response.* event but response.failed
   * shows the provider took the request.
   *
   * :param value: The body or event.
   * :param state: The state, changed here.
   */
  static scanResponses(value, state) {
    const type = typeof value.type === "string" ? value.type : "";
    if (value.object === "response" || (type === "" && Array.isArray(value.output))) {
      ModelWire.scanResponseBody(value, state);
      return;
    }
    if (!type.startsWith("response.") || type === "response.failed") {
      return;
    }
    state.reply = true;
    if (ModelWire.isPlain(value.response)) {
      ModelWire.noteModel(state, value.response.model);
    }
    if (type === "response.output_text.delta" && typeof value.delta === "string") {
      state.texts.push(value.delta);
    }
    if (type.startsWith("response.function_call_arguments.")) {
      state.toolCall = true;
    }
    if (ModelWire.isPlain(value.item) && value.item.type === "function_call") {
      state.toolCall = true;
    }
  }

  /**
   * Read a whole Responses body.
   *
   * :param value: The body.
   * :param state: The state, changed here.
   */
  static scanResponseBody(value, state) {
    ModelWire.noteModel(state, value.model);
    if (value.status === "failed") {
      return;
    }
    state.reply = true;
    for (const item of ModelWire.listOf(value.output)) {
      if (!ModelWire.isPlain(item)) {
        continue;
      }
      if (item.type === "function_call") {
        state.toolCall = true;
      } else if (item.type === "message") {
        const text = ModelWire.textOf(item.content);
        if (text) {
          state.texts.push(text);
        }
      }
    }
  }

  /**
   * Read an Anthropic body or stream event.
   *
   * :param value: The body or event.
   * :param state: The state, changed here.
   */
  static scanAnthropic(value, state) {
    const type = value.type;
    if (type === "message" && Array.isArray(value.content)) {
      ModelWire.noteModel(state, value.model);
      state.reply = true;
      ModelWire.scanBlocks(value.content, state);
    } else if (type === "message_start" && ModelWire.isPlain(value.message)) {
      ModelWire.noteModel(state, value.message.model);
      state.reply = true;
      ModelWire.scanBlocks(ModelWire.listOf(value.message.content), state);
    } else if (type === "content_block_start" && ModelWire.isPlain(value.content_block)) {
      state.reply = true;
      ModelWire.scanBlocks([value.content_block], state);
    } else if (type === "content_block_delta" && ModelWire.isPlain(value.delta)) {
      state.reply = true;
      if (value.delta.type === "text_delta" && typeof value.delta.text === "string") {
        state.texts.push(value.delta.text);
      } else if (value.delta.type === "input_json_delta") {
        state.toolCall = true;
      }
    } else if (type === "content_block_stop" || type === "message_delta" || type === "message_stop") {
      state.reply = true;
    }
  }

  /**
   * Read Anthropic content blocks.
   *
   * :param blocks: The blocks.
   * :param state: The state, changed here.
   */
  static scanBlocks(blocks, state) {
    for (const block of blocks) {
      if (!ModelWire.isPlain(block)) {
        continue;
      }
      if (block.type === "tool_use") {
        state.toolCall = true;
      } else if (block.type === "text" && typeof block.text === "string" && block.text) {
        state.texts.push(block.text);
      }
    }
  }

  /**
   * Read a Gemini answer or stream chunk. A candidate is a reply even with no text, as
   * when the provider ends it for safety.
   *
   * :param value: The answer or chunk.
   * :param state: The state, changed here.
   */
  static scanGemini(value, state) {
    ModelWire.noteModel(state, value.modelVersion);
    for (const candidate of ModelWire.listOf(value.candidates)) {
      if (!ModelWire.isPlain(candidate)) {
        continue;
      }
      state.reply = true;
      const content = ModelWire.isPlain(candidate.content) ? candidate.content : {};
      for (const part of ModelWire.listOf(content.parts)) {
        if (!ModelWire.isPlain(part)) {
          continue;
        }
        if (typeof part.text === "string" && part.thought !== true) {
          state.texts.push(part.text);
        }
        if (ModelWire.isPlain(ModelWire.either(part, "functionCall", "function_call"))) {
          state.toolCall = true;
        }
      }
    }
  }

  /**
   * Say whether a parsed value is a reply chunk in any of the four formats.
   *
   * :param value: The value.
   * :return: True when one format reads it as a reply.
   */
  static isReplyChunk(value) {
    for (const format of ModelWire.FORMATS) {
      const state = ModelWire.readState();
      ModelWire.scanValue(format, value, state);
      if (state.reply) {
        return true;
      }
    }
    return false;
  }

  /**
   * Find an error object in a parsed value: an error field, an error event, or a failed
   * Responses run.
   *
   * :param value: The value.
   * :return: {status, code, message}, or null when there is none.
   */
  static errorIn(value) {
    if (!ModelWire.isPlain(value)) {
      return null;
    }
    if (ModelWire.isPlain(value.error)) {
      return ModelWire.errorFields(value.error);
    }
    if (typeof value.error === "string" && value.error) {
      return {
        status: null,
        code: null,
        message: value.error,
      };
    }
    // Responses streams name an error event's code and message at its top level.
    if (value.type === "error") {
      return ModelWire.errorFields(value);
    }
    if (value.type === "response.failed" && ModelWire.isPlain(value.response) && ModelWire.isPlain(value.response.error)) {
      return ModelWire.errorFields(value.response.error);
    }
    return null;
  }

  /**
   * Read an error object's status, code and message.
   *
   * :param error: The error object.
   * :return: {status, code, message}.
   */
  static errorFields(error) {
    return {
      status: ModelWire.errorStatus(error),
      code: ModelWire.errorCode(error),
      message: typeof error.message === "string" ? error.message : null,
    };
  }

  /**
   * Work out an error's HTTP status: its code when that is a number, else the words of
   * its status, type or code.
   *
   * :param error: The error object.
   * :return: The status, or null when nothing names one.
   */
  static errorStatus(error) {
    if (Number.isInteger(error.code)) {
      return error.code;
    }
    if (typeof error.code === "string" && /^\d{3}$/.test(error.code)) {
      return Number(error.code);
    }
    for (const field of [error.status, error.type, error.code]) {
      if (typeof field !== "string") {
        continue;
      }
      const words = field.toLowerCase().replace(/[\s-]+/g, "_");
      for (const entry of ModelWire.ERROR_WORDS) {
        if (words.includes(entry.word)) {
          return entry.status;
        }
      }
    }
    return null;
  }

  /**
   * Read an error's code: its code, type or status when one is a string, else its number.
   *
   * :param error: The error object.
   * :return: The code, or null.
   */
  static errorCode(error) {
    for (const field of [error.code, error.type, error.status]) {
      if (typeof field === "string" && field) {
        return field;
      }
    }
    if (ModelWire.isNumber(error.code)) {
      return String(error.code);
    }
    return null;
  }

  /**
   * Find the message of a refusal whose body has no error object: a message or detail
   * field, or a plain-text body. An HTML page is not a message.
   *
   * :param values: The body's parsed values.
   * :param text: The body's text.
   * :return: The message, or null.
   */
  static refusalText(values, text) {
    for (const value of values) {
      if (!ModelWire.isPlain(value)) {
        continue;
      }
      for (const field of [value.message, value.detail]) {
        if (typeof field === "string" && field) {
          return field.slice(0, ModelWire.MAX_REFUSAL_CHARS);
        }
      }
    }
    const plain = text.trim();
    if (values.length || !plain || plain.startsWith("<")) {
      return null;
    }
    return plain.slice(0, ModelWire.MAX_REFUSAL_CHARS);
  }
}
