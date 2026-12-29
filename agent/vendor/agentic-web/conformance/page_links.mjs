// Reads the links in an HTML page that can lead to a site's agent files.

/**
 * Finds manifest links, a meta refresh and a canonical link in an HTML page.
 *
 * It reads the page's tags in one pass, the way a browser splits a page into tags, but
 * it is not a full HTML parser. It skips comments, the text inside script, style,
 * textarea and title elements, and quoted attribute values, so a "<" or ">" in them
 * starts or ends nothing. The pass takes time in proportion to the page's size. Only the
 * first MAX_TEXT characters are read.
 *
 * URLs are resolved against the page's <base href> when it has one, as a browser does.
 * The page is only read as data.
 */
export class PageLinks {
  /**
   * How many characters of a page to read (2 MB of plain text).
   */
  static MAX_TEXT = 2 * 1024 * 1024;

  /**
   * Elements whose content is text, not tags. A tag inside them is never read.
   */
  static RAW_TEXT_ENDS = {
    script: /<\/script[\t\n\f\r />]/gi,
    style: /<\/style[\t\n\f\r />]/gi,
    textarea: /<\/textarea[\t\n\f\r />]/gi,
    title: /<\/title[\t\n\f\r />]/gi,
  };

  /**
   * The characters that separate a tag's name and attributes.
   */
  static SPACES = "\t\n\f\r ";

  /**
   * A character reference, such as &amp; or &#47;.
   */
  static ENTITY = /&(#x[0-9a-f]+|#[0-9]+|amp|quot|apos|lt|gt);/gi;

  /**
   * The characters the named references stand for.
   */
  static NAMED = {
    amp: "&",
    quot: "\"",
    apos: "'",
    lt: "<",
    gt: ">",
  };

  /**
   * The path of a manifest file.
   */
  static MANIFEST_PATH = /\/agent-manifest\.json$/;

  /**
   * Read the links in a page.
   *
   * :param html: The page's text.
   * :param pageUrl: The page's final URL, which relative links are read against.
   * :return: manifests (each with url, and declared: true for <link rel="agent-manifest">,
   *   with declared links first), refresh (the meta refresh URL or null) and canonical
   *   (the canonical URL or null).
   */
  static read(html, pageUrl) {
    const tags = PageLinks.tags(String(html).slice(0, PageLinks.MAX_TEXT));
    const base = PageLinks.baseUrl(tags, pageUrl);
    const declared = [];
    const linked = [];
    // A Set next to each list, so a page with many links is still read in one pass.
    const declaredSeen = new Set();
    const linkedSeen = new Set();
    let refresh = null;
    let canonical = null;
    for (const tag of tags) {
      const rel = PageLinks.relTokens(tag);
      if (tag.name === "link" && rel.includes("agent-manifest")) {
        PageLinks.addUrl(declared, declaredSeen, PageLinks.resolve(tag.attributes.get("href"), base));
        continue;
      }
      if (tag.name === "link" && rel.includes("canonical") && canonical === null) {
        canonical = PageLinks.resolve(tag.attributes.get("href"), base);
      }
      if (tag.name === "meta" && refresh === null && String(tag.attributes.get("http-equiv") || "").toLowerCase() === "refresh") {
        refresh = PageLinks.refreshTarget(tag.attributes.get("content"), base);
      }
      for (const name of ["href", "src"]) {
        const url = PageLinks.resolve(tag.attributes.get(name), base);
        if (url !== null && PageLinks.MANIFEST_PATH.test(new URL(url).pathname)) {
          PageLinks.addUrl(linked, linkedSeen, url);
        }
      }
    }
    const manifests = [];
    for (const url of declared) {
      manifests.push({
        url: url,
        declared: true,
      });
    }
    for (const url of linked) {
      if (!declaredSeen.has(url)) {
        manifests.push({
          url: url,
          declared: false,
        });
      }
    }
    return {
      manifests: manifests,
      refresh: refresh,
      canonical: canonical,
    };
  }

  /**
   * List the start tags in a page, in one pass.
   *
   * :param text: The page's text.
   * :return: Tags, each with name (in lower case) and attributes (a Map).
   */
  static tags(text) {
    const tags = [];
    let index = 0;
    while (index < text.length) {
      const open = text.indexOf("<", index);
      if (open < 0) {
        break;
      }
      const next = text.charAt(open + 1);
      let end = -1;
      if (text.startsWith("<!--", open)) {
        end = PageLinks.commentEnd(text, open);
      } else if (PageLinks.isLetter(next)) {
        const tag = PageLinks.readTag(text, open + 1);
        if (tag === null) {
          // A tag that never closes runs to the end of the page, as in a browser.
          break;
        }
        tags.push(tag);
        end = Object.hasOwn(PageLinks.RAW_TEXT_ENDS, tag.name) ? PageLinks.rawTextEnd(text, tag.name, tag.end) : tag.end;
      } else if (next === "/" && PageLinks.isLetter(text.charAt(open + 2))) {
        // An end tag. Its attributes are read only to find where it ends.
        const tag = PageLinks.readTag(text, open + 2);
        end = tag === null ? -1 : tag.end;
      } else if (next === "!" || next === "?" || next === "/") {
        // A doctype, or text a browser reads as a comment, up to the next ">".
        end = text.indexOf(">", open + 2);
        end = end < 0 ? -1 : end + 1;
      } else {
        // A "<" that starts no tag is text.
        end = open + 1;
      }
      if (end < 0) {
        break;
      }
      index = end;
    }
    return tags;
  }

  /**
   * Find where a comment ends.
   *
   * :param text: The page's text.
   * :param open: Where the comment's "<!--" starts.
   * :return: The index just after the comment, or -1 when it runs to the end of the page.
   */
  static commentEnd(text, open) {
    // Browsers end "<!-->" and "<!--->" at once.
    if (text.startsWith(">", open + 4)) {
      return open + 5;
    }
    if (text.startsWith("->", open + 4)) {
      return open + 6;
    }
    const close = text.indexOf("-->", open + 4);
    return close < 0 ? -1 : close + 3;
  }

  /**
   * Find where the text of a script, style, textarea or title element ends.
   *
   * :param text: The page's text.
   * :param name: The element's name, in lower case.
   * :param from: The index just after its start tag.
   * :return: The index of its end tag, or -1 when it runs to the end of the page.
   */
  static rawTextEnd(text, name, from) {
    const pattern = PageLinks.RAW_TEXT_ENDS[name];
    pattern.lastIndex = from;
    const match = pattern.exec(text);
    return match === null ? -1 : match.index;
  }

  /**
   * Read one tag's name and attributes, up to the ">" that ends it outside quotes.
   *
   * :param text: The page's text.
   * :param start: The index of the tag name's first letter.
   * :return: name (in lower case), attributes (a Map from lower-case name to decoded
   *   value, "" for an attribute with no value) and end (the index just after the tag),
   *   or null when the tag does not end before the end of the page.
   */
  static readTag(text, start) {
    let index = start;
    while (index < text.length && !PageLinks.endsName(text.charAt(index))) {
      index += 1;
    }
    const name = text.slice(start, index).toLowerCase();
    const attributes = new Map();
    while (index < text.length) {
      const char = text.charAt(index);
      if (char === ">") {
        return {
          name: name,
          attributes: attributes,
          end: index + 1,
        };
      }
      if (PageLinks.SPACES.includes(char) || char === "/") {
        index += 1;
        continue;
      }
      index = PageLinks.readAttribute(text, index, attributes);
      if (index < 0) {
        return null;
      }
    }
    return null;
  }

  /**
   * Read one attribute and add it to the tag's attributes.
   *
   * :param text: The page's text.
   * :param start: The index of the attribute name's first character.
   * :param attributes: The tag's attributes, added to here.
   * :return: The index just after the attribute, or -1 when a quoted value runs to the
   *   end of the page.
   */
  static readAttribute(text, start, attributes) {
    // As in a browser, a name may start with "=", and then runs to a space, "/", ">" or "=".
    let index = start + 1;
    while (index < text.length && !PageLinks.endsName(text.charAt(index)) && text.charAt(index) !== "=") {
      index += 1;
    }
    const name = text.slice(start, index).toLowerCase();
    let value = "";
    let after = PageLinks.skipSpaces(text, index);
    if (text.charAt(after) === "=") {
      const valueStart = PageLinks.skipSpaces(text, after + 1);
      const quote = text.charAt(valueStart);
      if (quote === "\"" || quote === "'") {
        const close = text.indexOf(quote, valueStart + 1);
        if (close < 0) {
          return -1;
        }
        value = text.slice(valueStart + 1, close);
        after = close + 1;
      } else {
        after = valueStart;
        while (after < text.length && !PageLinks.SPACES.includes(text.charAt(after)) && text.charAt(after) !== ">") {
          after += 1;
        }
        value = text.slice(valueStart, after);
      }
    } else {
      // An attribute with no value: what follows the spaces is the next attribute.
      after = index;
    }
    // As in HTML, the first of two attributes with one name wins.
    if (!attributes.has(name)) {
      attributes.set(name, PageLinks.decode(value));
    }
    return after;
  }

  /**
   * Say whether a character ends a tag or attribute name.
   *
   * :param char: One character.
   * :return: True for a space, "/" or ">".
   */
  static endsName(char) {
    return PageLinks.SPACES.includes(char) || char === "/" || char === ">";
  }

  /**
   * Say whether a character is an ASCII letter, which starts a tag name.
   *
   * :param char: One character, or "" past the end of the text.
   * :return: True for a to z and A to Z.
   */
  static isLetter(char) {
    return (char >= "a" && char <= "z") || (char >= "A" && char <= "Z");
  }

  /**
   * Skip the spaces at an index.
   *
   * :param text: The text.
   * :param index: Where to start.
   * :return: The index of the first character that is not a space.
   */
  static skipSpaces(text, index) {
    let at = index;
    while (at < text.length && PageLinks.SPACES.includes(text.charAt(at))) {
      at += 1;
    }
    return at;
  }

  /**
   * Replace character references, such as &amp;, with the characters they stand for.
   *
   * :param value: An attribute's value.
   * :return: The decoded value.
   */
  static decode(value) {
    let decoded = "";
    let last = 0;
    for (const match of value.matchAll(PageLinks.ENTITY)) {
      decoded += value.slice(last, match.index) + PageLinks.entityText(match[0], match[1]);
      last = match.index + match[0].length;
    }
    return decoded + value.slice(last);
  }

  /**
   * Return the text one character reference stands for.
   *
   * :param reference: The whole reference, such as "&#47;".
   * :param body: The part between "&" and ";", such as "#47".
   * :return: The character, or the reference itself when it names no character.
   */
  static entityText(reference, body) {
    const lower = body.toLowerCase();
    if (!lower.startsWith("#")) {
      return PageLinks.NAMED[lower];
    }
    const code = lower.startsWith("#x") ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10);
    if (!Number.isInteger(code) || code < 1 || code > 0x10ffff) {
      return reference;
    }
    return String.fromCodePoint(code);
  }

  /**
   * Return the URL that relative links in the page are read against.
   *
   * :param tags: The page's tags.
   * :param pageUrl: The page's final URL.
   * :return: The first <base href>, resolved, or the page's URL.
   */
  static baseUrl(tags, pageUrl) {
    for (const tag of tags) {
      if (tag.name === "base" && tag.attributes.has("href")) {
        const base = PageLinks.resolve(tag.attributes.get("href"), pageUrl);
        return base === null ? pageUrl : base;
      }
    }
    return pageUrl;
  }

  /**
   * Return the words of a tag's rel attribute.
   *
   * :param tag: A tag from tags().
   * :return: The words in lower case, such as ["alternate"].
   */
  static relTokens(tag) {
    return String(tag.attributes.get("rel") || "").toLowerCase().trim().split(/\s+/);
  }

  /**
   * Read the URL from a meta refresh's content, such as "0; url=https://site.example/".
   * It reads the delay, ";" or "," and "url=" in order, each character once, so a crafted
   * value cannot slow the check.
   *
   * :param content: The content attribute.
   * :param base: The URL to read a relative URL against.
   * :return: The URL, or null when the content names none.
   */
  static refreshTarget(content, base) {
    const text = String(content || "");
    let index = PageLinks.skipSpaces(text, 0);
    while (index < text.length && "0123456789.".includes(text.charAt(index))) {
      index += 1;
    }
    index = PageLinks.skipSpaces(text, index);
    if (text.charAt(index) === ";" || text.charAt(index) === ",") {
      index = PageLinks.skipSpaces(text, index + 1);
    }
    if (text.slice(index, index + 3).toLowerCase() === "url") {
      const equals = PageLinks.skipSpaces(text, index + 3);
      if (text.charAt(equals) === "=") {
        index = PageLinks.skipSpaces(text, equals + 1);
      }
    }
    let url = text.slice(index);
    const quote = url.charAt(0);
    if (quote === "\"" || quote === "'") {
      const close = url.indexOf(quote, 1);
      url = close < 0 ? url.slice(1) : url.slice(1, close);
    }
    return PageLinks.resolve(url, base);
  }

  /**
   * Resolve a link to a full http(s) URL without its "#" part.
   *
   * :param value: The link as written, or undefined.
   * :param base: The URL to read a relative link against.
   * :return: The URL, or null when the link is empty or not http(s).
   */
  static resolve(value, base) {
    if (typeof value !== "string" || !value.trim()) {
      return null;
    }
    let url = null;
    try {
      url = new URL(value.trim(), base);
    } catch (error) {
      return null;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }
    url.hash = "";
    return url.href;
  }

  /**
   * Add a URL to a list once. The Set holds the URLs already in the list, so the test
   * takes the same time however long the list is.
   *
   * :param list: The list.
   * :param seen: The Set of the URLs in the list, added to here.
   * :param url: The URL, or null to add nothing.
   */
  static addUrl(list, seen, url) {
    if (url !== null && !seen.has(url)) {
      seen.add(url);
      list.push(url);
    }
  }
}
