// Checks one agent site's published files against the Stage 1 criteria.

import { resolveUrl } from "../skills/agentify-website/runtime/remote.js";
import { ActionCatalog } from "./action_catalog.mjs";
import { Criteria } from "./criteria.mjs";
import { ManifestRules } from "./manifest_rules.mjs";
import { NetworkParser } from "./network_parser.mjs";
import { NetworkRules } from "./network_rules.mjs";
import { PageLinks } from "./page_links.mjs";
import { PublicFetch } from "./public_fetch.mjs";
import { Report } from "./report.mjs";
import { SecretScan } from "./secret_scan.mjs";

/**
 * Finds a site's manifest from the URL it is given, then checks the manifest, links.json
 * and each network file the way a browser on another site reads them.
 *
 * The URL may be the site's folder or page (all its networks are checked), or a network
 * URL, the folder followed by a network name (only that network is checked). When the
 * URL's folder has no manifest, it follows the page's link to one in the page's folder,
 * or says where the files may be.
 *
 * When the host does not serve a file the check needs, the site is DOWN: its result is
 * not settled until a later check, unless a check fails that the file cannot change. Not
 * served means no answer, or a 402, 408, 429 or 5xx answer. All of a site's requests
 * share one time limit. The check reads public files only, never runs the site's code,
 * and calls no model.
 *
 * It requests only https, so a batch cannot reach plain-http services on the
 * judge's own network. When the caller allows it, a site on a loopback host may use http
 * on that computer, for a team testing before it publishes; a batch never allows it. An
 * address the check does not request is never DOWN: a site, manifest or network file
 * there FAILs, and a links.json there gets a WARN, since callers ignore it.
 */
export class SiteCheck {
  /**
   * The Origin sent by default. It stands for any other site; .example is never a real site.
   */
  static ANY_SITE = "https://caller.example";

  /**
   * Statuses that mean the host is not serving the site right now, besides 5xx.
   * Vercel, for example, answers 402 when a deployment is switched off.
   */
  static DOWN_STATUSES = [402, 408, 429];

  /**
   * Folders under the site's origin where participants often put their agent files.
   * The skill does not use them, so a manifest there is only a hint.
   */
  static HINT_FOLDERS = [
    "agents",
    "agentic",
  ];

  /**
   * The most manifest links from one page to follow or name.
   */
  static MAX_PAGE_LINKS = 5;

  /**
   * Endings of a URL's last segment that make it a file, so its folder is the site.
   */
  static FILE_ENDINGS = [".html", ".htm", ".json", ".hocon", ".conf", ".php", ".asp", ".aspx", ".jsp", ".js", ".mjs", ".txt", ".md", ".xml"];

  /**
   * The code of the error thrown when the check itself fails while checking a network.
   */
  static CHECK_ERROR = "check-error";

  /**
   * The hosts of GitHub Codespaces' forwarded ports.
   */
  static CODESPACES_HOST = /\.app\.github\.dev$/i;

  /**
   * The most networks to read for one site, so one manifest cannot hold the check for
   * hours. A manifest with more fails, as one of the check's own limits.
   */
  static MAX_NETWORKS = 20;

  /**
   * The note added to a network's grounding REVIEW when another network of the site is
   * grounded, since one grounded network is enough for the site (§6).
   */
  static GROUNDED_ELSEWHERE = "Another network of this site is grounded, and one is enough (§6).";

  /**
   * A path that names a JSON or HOCON file, so it is not the page to open.
   */
  static FILE_PATH = /\.(json|hocon)$/i;

  /**
   * The error codes of a TLS certificate the checker refused, such as CERT_HAS_EXPIRED,
   * ERR_TLS_CERT_ALTNAME_INVALID or UNABLE_TO_VERIFY_LEAF_SIGNATURE.
   */
  static TLS_ERROR = /CERT|^ERR_TLS_|SSL|^UNABLE_TO_|^CRL_/i;

  /**
   * For each stage of the check, the checks that a file the host did not serve could
   * still change. A manifest not found yet could change any check (null), a links.json
   * only the tool names it may bind, and a network file none that already failed.
   */
  static OPEN_CHECKS = {
    "site.url": null,
    "links.read": [
      "network.references",
    ],
    "network.read": [],
  };

  /**
   * Store the URL and options.
   *
   * :param url: The site, page or network URL to check.
   * :param options: fetch (the fetch function), secondFetch (a second fetch that asks
   *   again after a 403, or none), origin (the Origin to send), timeoutMs, parseTimeMs
   *   and parseMemoryMb (how long the HOCON parser may take on one network file, and how
   *   much memory it may use), and localHttp (true to allow http when the URL itself is on
   *   a loopback host, as in a single-site run).
   */
  constructor(url, options) {
    this.url = url;
    this.origin = options.origin || SiteCheck.ANY_SITE;
    // Only a site on this computer may use http, and PublicFetch allows it only while a
    // request stays here, so no other site can lead the check to a plain-http service.
    const localHttp = options.localHttp === true && SiteCheck.onLoopback(url);
    this.fetcher = new PublicFetch(options.fetch, this.origin, options.timeoutMs || PublicFetch.TIMEOUT_MS, options.secondFetch || null, localHttp);
    this.parseTimeMs = options.parseTimeMs || NetworkParser.TIME_LIMIT_MS;
    this.parseMemoryMb = options.parseMemoryMb || NetworkParser.MEMORY_LIMIT_MB;
    this.report = new Report(url);
    // Pages and files read only to find the site or to give hints. They are not agent
    // files, so the secret scan skips them and a key in a page never changes a result.
    this.hintFiles = new Set();
    // The check whose files are being read, which gets the finding when time runs out.
    this.stage = "site.url";
    // The first network file each origin did not serve. No more are read from that origin.
    this.downOrigins = new Map();
    // links.json when the host did not serve it, and the tool names it might bind.
    this.linksDown = null;
    this.unknownNames = new Set();
    // Each network file that parsed, with its config, so the secret scan reads the same data.
    this.networkConfigs = new Map();
    // The site found, as findManifest returns it, and each checked network's entry and
    // NetworkRules, for facts().
    this.found = null;
    this.networkRules = [];
  }

  /**
   * Run every check.
   *
   * :return: The Report.
   * :raises Error: When the check itself fails, such as on a bug.
   */
  async run() {
    try {
      await this.checkAll();
    } catch (error) {
      // The site's time limit stops every request, so the result is not settled.
      if (!PublicFetch.isOutOfTime(error)) {
        throw error;
      }
      this.reportOutOfTime();
      // A links.json the host did not serve still leaves the names it may bind open.
      this.reportLinksDown();
    }
    this.checkSecrets();
    this.report.files = this.fetcher.files;
    return this.report;
  }

  /**
   * Check the URL, find the manifest and check the site's files. When the site's time
   * limit runs out, PublicFetch.get()'s error stops it.
   */
  async checkAll() {
    const target = this.checkUrl();
    if (target === null) {
      return;
    }
    const found = await this.findManifest(target);
    if (found === null) {
      return;
    }
    const note = SiteCheck.hostNote(target);
    if (note) {
      this.report.add("site.url", "warn", note);
    }
    await this.checkSite(found);
  }

  /**
   * Record that the site's time limit ran out, naming the file being read. The site is
   * DOWN unless a failure that no unserved file can change makes it FAIL.
   */
  reportOutOfTime() {
    const files = this.fetcher.files;
    const seconds = this.fetcher.siteTimeMs / 1000;
    const parts = [
      `The check ran out of time for this site, which gets ${seconds} second${seconds === 1 ? "" : "s"} for all its requests.`,
    ];
    if (files.length) {
      parts.push(`It stopped while reading ${files[files.length - 1].requested}.`);
    }
    parts.push("Hosts that answer slowly or sleep when idle can do this.");
    this.report.addDown(this.stage, parts.join(" "), SiteCheck.OPEN_CHECKS[this.stage]);
  }

  /**
   * Check that the URL is a full http(s) URL, and that it uses https.
   *
   * :return: The URL object without its query and hash, or null when it is not a full
   *   http(s) URL or uses http that the check may not request.
   */
  checkUrl() {
    let url = null;
    try {
      url = new URL(this.url);
    } catch (error) {
      url = null;
    }
    if (url === null || (url.protocol !== "http:" && url.protocol !== "https:")) {
      this.report.add("site.url", "fail", `"${this.url}" is not a full http or https URL.`);
      return null;
    }
    if (url.protocol === "https:") {
      this.report.add("site.https", "pass", "Uses https.");
    } else if (this.fetcher.localHttp) {
      this.report.add("site.https", "warn", "Uses http on this computer, which is fine for testing. The published site must use https.");
    } else {
      // No request may go to this URL, so there is nothing more to check.
      this.report.add("site.https", "fail", `${url.origin} uses http. A published site must use https (§3.3). The check sends no plain-http request, so it read nothing from this site.`);
      return null;
    }
    url.search = "";
    url.hash = "";
    return url;
  }

  /**
   * Return the places a manifest may be, given the URL, in the order to try them.
   *
   * :param url: The URL without query and hash.
   * :return: Candidates, each with base (the folder, no trailing "/") and network (a name, or null for all).
   */
  static candidates(url) {
    const folder = new URL("./", url).href.replace(/\/$/, "");
    if (url.pathname.endsWith("/")) {
      return [
        {
          base: folder,
          network: null,
        },
      ];
    }
    const segments = url.pathname.split("/");
    const last = segments[segments.length - 1];
    // A file such as index.html or agent-manifest.json: its folder is the site. A folder
    // with a dot in its name, such as "v1.2", is read like any other folder.
    if (SiteCheck.isFileName(last)) {
      return [
        {
          base: folder,
          network: null,
        },
      ];
    }
    // Either a network URL (folder + network name, §3.2) or a site folder without its "/".
    return [
      {
        base: folder,
        network: SiteCheck.decodeName(last),
      },
      {
        base: url.href.replace(/\/$/, ""),
        network: null,
      },
    ];
  }

  /**
   * Say whether a URL's last segment names a file, by its ending.
   *
   * :param segment: The last segment, such as "index.html" or "v1.2".
   * :return: True when it ends in one of FILE_ENDINGS, in any case.
   */
  static isFileName(segment) {
    const lower = String(segment).toLowerCase();
    for (const ending of SiteCheck.FILE_ENDINGS) {
      if (lower.endsWith(ending)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Read the last segment of a network URL as a network name.
   *
   * :param segment: The segment as written in the URL, such as "harbor%20desk".
   * :return: The decoded name, or the segment as written when it is not valid
   *   percent-encoding, such as "%E0%A4%A".
   */
  static decodeName(segment) {
    try {
      return decodeURIComponent(segment);
    } catch (error) {
      return segment;
    }
  }

  /**
   * Return the network a manifest lists for a network URL's last segment: the segment
   * decoded, or else the segment as written, which is how the reference runtime reads it.
   *
   * :param manifest: The parsed manifest.
   * :param name: The decoded segment, from candidates().
   * :param url: The URL without query and hash.
   * :return: The listed name, or null when the manifest lists neither.
   */
  static listedName(manifest, name, url) {
    if (SiteCheck.lists(manifest, name)) {
      return name;
    }
    const segments = url.pathname.split("/");
    const written = segments[segments.length - 1];
    return written !== name && SiteCheck.lists(manifest, written) ? written : null;
  }

  /**
   * Write a network name as the last segment of a network URL.
   *
   * :param name: The network name.
   * :return: The encoded name, or the name as it is when it cannot be encoded, such as a
   *   name with a lone surrogate.
   */
  static encodeName(name) {
    try {
      return encodeURIComponent(name);
    } catch (error) {
      return name;
    }
  }

  /**
   * Find the manifest for the URL.
   *
   * :param url: The URL without query and hash.
   * :return: base, network (a name or null), file and manifest; or null when none is found.
   */
  async findManifest(url) {
    const tried = [];
    let unlisted = null;
    let notJson = null;
    for (const candidate of SiteCheck.candidates(url)) {
      const file = await this.fetcher.get(`${candidate.base}/agent-manifest.json`);
      tried.push(file);
      if (file.status !== 200) {
        continue;
      }
      const manifest = SiteCheck.parseObject(file.text);
      if (manifest === null) {
        if (SiteCheck.isHtml(file)) {
          // A page sent in place of the file is not an agent file, so the secret scan skips it.
          this.hintFiles.add(file);
        }
        // Many hosts answer a missing file with their home page, so keep looking.
        notJson = notJson || file;
        continue;
      }
      const network = candidate.network === null ? null : SiteCheck.listedName(manifest, candidate.network, url);
      if (candidate.network !== null && network === null) {
        // The last segment may be the site's folder instead; try that before failing.
        unlisted = {
          base: candidate.base,
          network: candidate.network,
          file: file,
          manifest: manifest,
        };
        continue;
      }
      this.report.add("site.url", "pass", `Found ${file.url}${network === null ? "" : `, which lists the network "${network}"`}.`);
      return {
        base: candidate.base,
        network: network,
        file: file,
        manifest: manifest,
      };
    }
    if (unlisted !== null) {
      // The page at the URL settles it first, even when the URL's own folder did not answer.
      return this.findFromPageRoute(url, unlisted, tried);
    }
    if (SiteCheck.anyDown(tried)) {
      // A place that may hold the manifest was not served, so the URL cannot be settled.
      this.reportDown(tried, url, "");
      return null;
    }
    return this.findFromPage(url, tried, notJson);
  }

  /**
   * Make the site DOWN, since a file that may settle the URL was not served.
   *
   * :param places: The files read to find the manifest, in order. At least one was not served.
   * :param url: The URL without query and hash.
   * :param context: A sentence that says why these files matter, or "".
   */
  reportDown(places, url, context) {
    this.report.addDown("site.url", SiteCheck.sentences([
      context,
      this.downMessage(places),
      SiteCheck.hostNote(url),
    ]), SiteCheck.OPEN_CHECKS["site.url"]);
  }

  /**
   * Handle a URL whose last segment names no network in its folder's manifest. A page of
   * the site checks every network listed, with a warning, and a URL that redirects only
   * to add a "/" is searched as a folder.
   *
   * :param url: The URL without query and hash.
   * :param unlisted: The folder's manifest: base, network (the name it does not list), file and manifest.
   * :param tried: The manifest files tried.
   * :return: The site to check, as findManifest returns it, or null after a failure.
   */
  async findFromPageRoute(url, unlisted, tried) {
    const page = await this.readHint(url.href);
    const unlistedText = `${unlisted.file.url} lists no network named "${unlisted.network}"`;
    if (SiteCheck.isPageAt(page)) {
      const example = `${unlisted.base}/${SiteCheck.encodeName(SiteCheck.firstNetwork(unlisted.manifest))}`;
      this.report.add("site.url", "warn", `${url.href} is a page, not a network URL. ${unlistedText}, so every network it lists is checked. A partner calls a network by its network URL, such as ${example}.`);
      return {
        base: unlisted.base,
        network: null,
        file: unlisted.file,
        manifest: unlisted.manifest,
      };
    }
    if (SiteCheck.isDown(page) && !SiteCheck.moved(page)) {
      // Only the page's answer can show whether the URL is a page of the site. A page
      // that moved to another address is not one, whatever that address answers.
      this.reportDown(tried.concat([page]), url, `${unlistedText}, so the check reads ${url.href} to see whether it is a page of the site.`);
      return null;
    }
    if (page.status !== null && SiteCheck.addsSlash(page)) {
      return this.findFromFolderPage(url, unlisted, tried, page);
    }
    if (SiteCheck.anyDown(tried)) {
      // The URL's own folder was not served, and it may hold the manifest for this URL.
      this.reportDown(tried.concat([page]), url, `${unlistedText}.`);
      return null;
    }
    this.report.add("site.url", "fail", SiteCheck.sentences([
      `${unlistedText}, and a caller never runs another one (§3.2). ${SiteCheck.listedText(unlisted.manifest)}`,
      SiteCheck.hostNote(url),
    ]));
    return null;
  }

  /**
   * Search a URL that redirects only to add a "/". It is a folder, so its own manifest is
   * the one that counts: follow the folder page's links and look in the common agent
   * folders, as findFromPage does.
   *
   * :param url: The URL without query and hash.
   * :param unlisted: The parent folder's manifest: base, network (the name it does not
   *   list), file and manifest.
   * :param tried: The manifest files tried.
   * :param page: The folder's page, read through the redirect.
   * :return: The site found through the page's link, as findManifest returns it, or null
   *   after a failure.
   */
  async findFromFolderPage(url, unlisted, tried, page) {
    const folderText = `${url.href} redirects to ${page.url}, so it is a folder`;
    if (SiteCheck.anyDown(tried)) {
      // The folder's own manifest was not served.
      this.reportDown(tried, url, `${unlisted.file.url} lists no network named "${unlisted.network}", and ${folderText}.`);
      return null;
    }
    const hints = [];
    const followed = [];
    const linked = await this.readPage(page, url, tried, hints, followed);
    if (linked !== null) {
      return linked;
    }
    if (SiteCheck.anyDown(followed)) {
      // A manifest the folder's page links to was not served.
      this.reportDown(tried.concat(followed), url, `${folderText}, and its page links to a manifest.`);
      return null;
    }
    await this.addFolderHints(url, hints);
    const parts = [
      `${unlisted.file.url} lists no network named "${unlisted.network}", and a caller never runs another one (§3.2). ${SiteCheck.listedText(unlisted.manifest)}`,
      `${folderText}, and that folder has no agent-manifest.json. Tried: ${SiteCheck.triedText(tried)}.`,
    ];
    for (const hint of hints) {
      parts.push(hint);
    }
    parts.push(SiteCheck.hostNote(url));
    this.report.add("site.url", "fail", SiteCheck.sentences(parts));
    return null;
  }

  /**
   * Say which networks a manifest lists, or what is wrong with its networks list.
   *
   * :param manifest: The parsed manifest.
   * :return: A sentence such as "It lists: harbor, ferries.".
   */
  static listedText(manifest) {
    if (!Array.isArray(manifest.networks) || !manifest.networks.length) {
      return ManifestRules.noNetworksMessage(manifest);
    }
    return `It lists: ${SiteCheck.networkNames(manifest)}.`;
  }

  /**
   * Look for the site through the page and in common agent folders after no manifest was
   * found, then fail with what was tried and where the files may be.
   *
   * :param url: The URL without query and hash.
   * :param tried: The manifest files tried, in order.
   * :param notJson: The first of them that answered 200 but is not a JSON object, or null.
   * :return: The site found through the page's link, as findManifest returns it, or null after a failure.
   */
  async findFromPage(url, tried, notJson) {
    const hints = [];
    const followed = [];
    const page = await this.readHint(url.href);
    // A URL that names agent-manifest.json is not a page, and its answer is already in the list.
    if (!tried.includes(page)) {
      if (SiteCheck.isDown(page) && !SiteCheck.moved(page)) {
        // The page's links could lead to the manifest, so the URL cannot be settled. A
        // page that moved is not read for links, so its new address does not matter.
        this.reportDown(tried.concat([page]), url, `No folder the URL names has an agent-manifest.json, and the page at ${url.href} may link to one.`);
        return null;
      }
      const linked = await this.readPage(page, url, tried, hints, followed);
      if (linked !== null) {
        return linked;
      }
    }
    if (SiteCheck.anyDown(followed)) {
      // A manifest the page links to was not served, so the URL cannot be settled.
      this.reportDown(tried.concat(followed), url, "");
      return null;
    }
    await this.addFolderHints(url, hints);
    const parts = [
      SiteCheck.notFoundMessage(tried, notJson),
    ];
    for (const hint of hints) {
      parts.push(hint);
    }
    parts.push(SiteCheck.hostNote(url));
    this.report.add("site.url", "fail", SiteCheck.sentences(parts));
    return null;
  }

  /**
   * Look for a manifest in the common agent folders, and add a hint for each one found.
   *
   * :param url: The URL without query and hash.
   * :param hints: Sentences for the failure message, added to here.
   */
  async addFolderHints(url, hints) {
    for (const folder of SiteCheck.hintFolders(url)) {
      const file = await this.readHint(`${folder}/agent-manifest.json`);
      if (SiteCheck.manifestOf(file) !== null) {
        hints.push(`Found an agent-manifest.json in ${folder}/. If that is your agent site, give that folder's URL.`);
      }
      // A host too slow for one folder is too slow for more.
      if (file.error === PublicFetch.TIMED_OUT) {
        break;
      }
    }
  }

  /**
   * Read the page at the URL: follow its link to a manifest, or add hints.
   *
   * :param page: The page's file.
   * :param url: The URL without query and hash.
   * :param tried: The manifest files tried.
   * :param hints: Sentences for the failure message, added to here.
   * :param followed: The followed links' files that could hold the site's manifest, added to here.
   * :return: The site found through a link, as findManifest returns it, or null.
   */
  async readPage(page, url, tried, hints, followed) {
    if (page.status === 404) {
      hints.push("The page itself answers 404, so nothing is published at this address.");
      return null;
    }
    if (SiteCheck.moved(page) && page.redirects.length <= PublicFetch.MAX_REDIRECTS) {
      // The links of the page it moved to belong to that page, so they are not followed,
      // whether or not that page answers.
      if (!SiteCheck.endsWhereTried(page, tried)) {
        hints.push(`The page redirects to ${PublicFetch.shortUrl(page.url)}.`);
      }
      return null;
    }
    // No answer, a redirect loop or a page over the size limit gives nothing to read.
    if (page.status === null) {
      return null;
    }
    if (page.status !== 200 || !SiteCheck.isHtml(page)) {
      return null;
    }
    const links = PageLinks.read(page.text, page.url);
    const found = await this.followManifestLinks(page, links.manifests, url, tried, hints, followed);
    if (found !== null) {
      return found;
    }
    SiteCheck.redirectHints(links, page, hints);
    return null;
  }

  /**
   * Follow the page's declared manifest links and its links into its own folder, and name
   * the links to other folders and other sites.
   *
   * :param page: The page's file.
   * :param links: The page's manifest links, from PageLinks.read().
   * :param url: The URL without query and hash.
   * :param tried: The manifest files tried.
   * :param hints: Sentences for the failure message, added to here.
   * :param followed: The followed links' files that could hold the site's manifest, added to here.
   * :return: The site found, as findManifest returns it, or null.
   */
  async followManifestLinks(page, links, url, tried, hints, followed) {
    const order = SiteCheck.linkOrder(page, links, url, tried);
    let count = 0;
    for (const link of order.follow) {
      if (count >= SiteCheck.MAX_PAGE_LINKS) {
        break;
      }
      count += 1;
      const file = await this.readHint(link.url);
      // Only a file named agent-manifest.json can be the site's manifest (§3.2).
      const named = PageLinks.MANIFEST_PATH.test(new URL(link.url).pathname);
      if (named) {
        followed.push(file);
      }
      const manifest = SiteCheck.manifestOf(file);
      if (manifest !== null && named) {
        // The linked manifest is the site's own file now, so the secret scan reads it.
        this.hintFiles.delete(file);
        this.report.add("site.url", "pass", `Found ${file.url}.`);
        this.report.add("site.url", "info", `Found through the page's link to ${link.url}.`);
        return {
          base: new URL("./", link.url).href.replace(/\/$/, ""),
          network: null,
          file: file,
          manifest: manifest,
        };
      }
      hints.push(SiteCheck.followedHint(link, file, manifest));
    }
    for (const link of order.otherFolders) {
      if (count >= SiteCheck.MAX_PAGE_LINKS) {
        break;
      }
      count += 1;
      hints.push(`${SiteCheck.linkWords(link)} ${link.url}, in another folder of this host. If that is your agent site, give that folder's URL.`);
    }
    for (const link of order.away) {
      if (count >= SiteCheck.MAX_PAGE_LINKS) {
        break;
      }
      count += 1;
      hints.push(`${SiteCheck.linkWords(link)} ${link.url}, on another site. If that is your agent site, give that folder's URL.`);
    }
    return null;
  }

  /**
   * Say what a followed link gave when it did not lead to the site's manifest.
   *
   * :param link: The link: url, and declared for <link rel="agent-manifest">.
   * :param file: The linked file.
   * :param manifest: The file read as a manifest with a networks list, or null.
   * :return: The hint.
   */
  static followedHint(link, file, manifest) {
    const words = SiteCheck.linkWords(link);
    if (manifest !== null) {
      return `${words} ${link.url}, which has a networks list but is not named agent-manifest.json. A caller reads agent-manifest.json from the site's folder (§3.2).`;
    }
    if (file.status === null || SiteCheck.isDown(file)) {
      // There is no answer to judge, so only its status is shown.
      return `${words} ${link.url} (${PublicFetch.describe(file)}).`;
    }
    return `${words} ${link.url} (${PublicFetch.describe(file)}), which is not an agent-manifest.json with a networks list (§3.3).`;
  }

  /**
   * Sort a page's manifest links into the ones to follow, in order, the ones to other
   * folders of the same host, and the ones on other sites.
   *
   * :param page: The page's file.
   * :param links: The page's manifest links, declared ones first.
   * :param url: The URL without query and hash.
   * :param tried: The manifest files tried, which are not read again.
   * :return: follow (declared links and links under the page's folder), otherFolders
   *   (other links on the same host) and away (links to other sites).
   */
  static linkOrder(page, links, url, tried) {
    // The folder of a page at the root is the whole origin.
    const folder = new URL("./", page.url).href;
    const skip = SiteCheck.requestedUrls(tried);
    const follow = [];
    const otherFolders = [];
    const away = [];
    for (const link of links) {
      if (new URL(link.url).origin !== url.origin) {
        away.push(link);
      } else if (skip.includes(link.url)) {
        // Its answer is already in the list of places tried.
        continue;
      } else if (link.declared || link.url.startsWith(folder)) {
        follow.push(link);
      } else {
        // Another folder on a shared host, such as github.io, may be another site, such
        // as a partner's, so it is named but not read.
        otherFolders.push(link);
      }
    }
    return {
      follow: follow,
      otherFolders: otherFolders,
      away: away,
    };
  }

  /**
   * Start a hint about one of the page's manifest links.
   *
   * :param link: The link: url, and declared for <link rel="agent-manifest">.
   * :return: Words such as "The page links to".
   */
  static linkWords(link) {
    return link.declared ? "The page's <link rel=\"agent-manifest\"> points to" : "The page links to";
  }

  /**
   * Add hints for a meta refresh or canonical link to another address.
   *
   * :param links: The page's links, from PageLinks.read().
   * :param page: The page's file.
   * :param hints: Sentences for the failure message, added to here.
   */
  static redirectHints(links, page, hints) {
    if (links.refresh !== null && !SiteCheck.sameAddress(links.refresh, page.url)) {
      hints.push(`The page redirects to ${links.refresh}. Give that address.`);
    }
    const canonical = links.canonical;
    if (canonical === null || SiteCheck.sameAddress(canonical, page.url)) {
      return;
    }
    if (links.refresh !== null && SiteCheck.sameAddress(canonical, links.refresh)) {
      return;
    }
    hints.push(`The page names ${canonical} as its canonical address. If your agent site is there, give that address.`);
  }

  /**
   * List the folders to look in for a hint, after no manifest was found.
   *
   * :param url: The URL without query and hash.
   * :return: Folder URLs without a trailing "/": <origin>/agents, <origin>/agentic, then
   *   agents/ under the URL's folder when that differs.
   */
  static hintFolders(url) {
    const folders = [];
    for (const name of SiteCheck.HINT_FOLDERS) {
      folders.push(`${url.origin}/${name}`);
    }
    for (const candidate of SiteCheck.candidates(url)) {
      const folder = `${candidate.base}/agents`;
      // A folder that is already an agent folder is not searched for another one inside it.
      const last = candidate.base.slice(candidate.base.lastIndexOf("/") + 1);
      if (!folders.includes(folder) && !SiteCheck.HINT_FOLDERS.includes(last)) {
        folders.push(folder);
      }
    }
    return folders;
  }

  /**
   * Read a file to find the site or give a hint, and keep it out of the secret scan.
   *
   * :param url: The file's URL.
   * :return: The file, which is the one already read when the URL was read before.
   */
  async readHint(url) {
    const known = this.fetcher.alreadyRead(url);
    if (known !== null) {
      return known;
    }
    const file = await this.fetcher.get(url);
    this.hintFiles.add(file);
    return file;
  }

  /**
   * Parse a file as a manifest with a networks list.
   *
   * :param file: A file from PublicFetch.get().
   * :return: The manifest, or null when the file is not a JSON object with a "networks" list.
   */
  static manifestOf(file) {
    if (file.status !== 200) {
      return null;
    }
    const manifest = SiteCheck.parseObject(file.text);
    return manifest !== null && Array.isArray(manifest.networks) ? manifest : null;
  }

  /**
   * Say whether a file is an HTML page served at its own address. A URL that redirects
   * only to add a "/" is a folder, not a page.
   *
   * :param file: A file from PublicFetch.get().
   * :return: True for a 200 HTML answer that did not redirect to another address or to
   *   the URL's folder.
   */
  static isPageAt(file) {
    return file.status === 200 && SiteCheck.isHtml(file) && !SiteCheck.moved(file) && !SiteCheck.addsSlash(file);
  }

  /**
   * Say whether a request was redirected only to add a "/" to its path.
   *
   * :param file: A file from PublicFetch.get().
   * :return: True when the final URL is the requested one with a "/" at the end.
   */
  static addsSlash(file) {
    if (!file.redirects.length) {
      return false;
    }
    const from = new URL(file.requested);
    const to = new URL(file.url);
    return to.origin === from.origin && to.pathname === `${from.pathname}/`;
  }

  /**
   * Say whether a file is HTML, by its content type or its first tag.
   *
   * :param file: A file from PublicFetch.get() with a status.
   * :return: True for an HTML page.
   */
  static isHtml(file) {
    const type = file.headers === null ? "" : file.headers.get("content-type") || "";
    if (/\b(text\/html|application\/xhtml\+xml)\b/i.test(type)) {
      return true;
    }
    return /^\s*(<!doctype html|<html)/i.test(file.text);
  }

  /**
   * Say whether a request was redirected to another address.
   *
   * :param file: A file from PublicFetch.get().
   * :return: True when the final URL differs from the requested one by more than a trailing "/".
   */
  static moved(file) {
    return file.redirects.length > 0 && !SiteCheck.sameAddress(file.url, file.requested);
  }

  /**
   * Say whether a page moved to where one of the tried manifest requests ended, so the
   * list of places tried already shows the move.
   *
   * :param page: The page's file.
   * :param tried: The manifest files tried.
   * :return: True when a redirected manifest request ended at the page's final address.
   */
  static endsWhereTried(page, tried) {
    for (const file of tried) {
      if (file.redirects.length > 0 && SiteCheck.sameAddress(file.url, page.url)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Say whether two URLs name the same address, ignoring query, "#" and a trailing "/".
   *
   * :param first: A URL.
   * :param second: Another URL.
   * :return: True when they have the same origin and path.
   */
  static sameAddress(first, second) {
    return SiteCheck.address(first) === SiteCheck.address(second);
  }

  /**
   * Return a URL's origin and path, without a trailing "/".
   *
   * :param url: A URL.
   * :return: The address, such as "https://site.example/agents".
   */
  static address(url) {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname.replace(/\/$/, "")}`;
  }

  /**
   * Say why no manifest was found, with the places tried and how to fix it.
   *
   * :param tried: The manifest files tried.
   * :param notJson: The first of them that answered 200 but is not a JSON object, or null.
   * :return: The message.
   */
  static notFoundMessage(tried, notJson) {
    const list = `Tried: ${SiteCheck.triedText(tried)}.`;
    const refused = SiteCheck.firstNotHttps(tried);
    if (refused !== null) {
      return `${SiteCheck.notHttpsWords(refused)}. A published site must use https, so the check does not read it (§3.2, §3.3). ${list}`;
    }
    for (const file of tried) {
      if (file.error === PublicFetch.REFUSED) {
        const where = file.redirects.length ? `${file.requested} redirects to ${PublicFetch.shortUrl(file.url)}, whose address` : `The address of ${file.requested}`;
        return `${where} is on the runner's own computer or network, so the check did not request it. A published site must be at a public address that visitors' browsers can reach (§3.2, §3.3). ${list}`;
      }
    }
    if (SiteCheck.anyStatus(tried, 401)) {
      return `The host asks visitors to sign in. ${list} The agent files must be public (§3.3).`;
    }
    if (SiteCheck.anyStatus(tried, 403)) {
      return `The host refused the request. ${list} A firewall or bot rule can do this, and some hosts answer 403 for a missing file. The agent files must be public (§3.3).`;
    }
    if (notJson !== null && notJson.redirects.length > 0) {
      // Often a sign-in page, so the host's home-page hint would mislead.
      return `${notJson.requested} was redirected to ${PublicFetch.shortUrl(notJson.url)}, a page that is not JSON. ${list} The file must be public at its own address (§3.3).`;
    }
    if (notJson !== null) {
      return `${notJson.url} answered 200 but is not a JSON object. Hosts often send their home page for a missing file. ${list}`;
    }
    return `No agent-manifest.json found. ${list} Give the folder that holds agent-manifest.json, or a network URL such as https://site.example/network_name.`;
  }

  /**
   * Return the first file the check did not request, since it is not https.
   *
   * :param files: Files from PublicFetch.get().
   * :return: The file, or null when every file was requested.
   */
  static firstNotHttps(files) {
    for (const file of files) {
      if (file.error === PublicFetch.NOT_HTTPS) {
        return file;
      }
    }
    return null;
  }

  /**
   * Name the address of a file the check did not request, since it is not https.
   *
   * :param file: A file from PublicFetch.get() whose error is PublicFetch.NOT_HTTPS.
   * :return: Text such as "https://site.example/agent-manifest.json redirects to
   *   http://site.example/agent-manifest.json, which is not https".
   */
  static notHttpsWords(file) {
    if (file.redirects.length) {
      return `${file.requested} redirects to ${PublicFetch.shortUrl(file.url)}, which is not https`;
    }
    return `${file.requested} is not https`;
  }

  /**
   * Say whether any of the files answered with a status.
   *
   * :param files: Files from PublicFetch.get().
   * :param status: The HTTP status.
   * :return: True when one of them ended with that status.
   */
  static anyStatus(files, status) {
    for (const file of files) {
      if (file.status === status) {
        return true;
      }
    }
    return false;
  }

  /**
   * Say which places the host did not serve, what else was tried, and why.
   *
   * :param places: The files read to find the manifest, in order. At least one was not served.
   * :return: The message.
   */
  downMessage(places) {
    const missing = [];
    const others = [];
    for (const file of places) {
      // A real answer, such as 404, is listed with the others but is not a cause.
      if (SiteCheck.isDown(file)) {
        missing.push(file);
      } else {
        others.push(file);
      }
    }
    const parts = [
      `The host did not serve ${SiteCheck.filesText(missing)}.`,
    ];
    if (others.length) {
      parts.push(`Also tried: ${SiteCheck.triedText(others)}.`);
    }
    parts.push(this.causeText(missing));
    return SiteCheck.sentences(parts);
  }

  /**
   * Say why the host did not serve some files and what to do, one sentence per cause.
   *
   * :param files: Files for which isDown is true.
   * :return: The sentences, or "" when there are no files.
   */
  causeText(files) {
    const causes = [];
    let missingHost = "";
    let certificate = "";
    for (const file of files) {
      const cause = SiteCheck.downCause(file);
      if (!causes.includes(cause)) {
        causes.push(cause);
      }
      if (cause === "no_host" && !missingHost) {
        missingHost = new URL(file.url).hostname;
      }
      if (cause === "tls" && !certificate) {
        certificate = file.error;
      }
    }
    const parts = [];
    if (causes.includes("timeout")) {
      const seconds = this.fetcher.timeoutMs / 1000;
      parts.push(`It did not answer within ${seconds} second${seconds === 1 ? "" : "s"}. Hosts that sleep when idle, such as Render's free plan, can take minutes to wake, so run the check again.`);
    }
    if (causes.includes("no_host")) {
      parts.push(`There is no host named ${missingHost}. Check the address.`);
    }
    if (causes.includes("tls")) {
      parts.push(`The host's TLS certificate was refused (${certificate}). If the site opens in a browser without a warning, the checker's connection may be the cause; otherwise fix the certificate.`);
    }
    if (causes.includes("connection")) {
      parts.push("The connection failed before any answer. If the site opens in a browser, the checker's internet connection may be the cause, so try again later or from another connection.");
    }
    if (causes.includes("status")) {
      parts.push("Check that the site is deployed and try again later.");
    }
    return parts.join(" ");
  }

  /**
   * Name why a file that is down was not served.
   *
   * :param file: A file for which isDown is true.
   * :return: "timeout", "no_host" (ENOTFOUND), "tls" (a refused certificate),
   *   "connection" (any other fetch error) or "status".
   */
  static downCause(file) {
    if (file.status !== null) {
      return "status";
    }
    if (file.error === PublicFetch.TIMED_OUT) {
      return "timeout";
    }
    if (file.error === "ENOTFOUND") {
      return "no_host";
    }
    if (SiteCheck.TLS_ERROR.test(file.error)) {
      return "tls";
    }
    return "connection";
  }

  /**
   * Name files with how each request ended, as a list that ends in "and".
   *
   * :param files: Files from PublicFetch.get().
   * :return: Text such as "https://site.example/agent-manifest.json (503)".
   */
  static filesText(files) {
    const parts = [];
    for (const file of files) {
      parts.push(`${file.requested} (${PublicFetch.describe(file)})`);
    }
    return SiteCheck.andList(parts);
  }

  /**
   * Join words as a plain list that ends in "and".
   *
   * :param words: The words, one or more.
   * :return: Text such as "a", "a and b", or "a, b and c".
   */
  static andList(words) {
    if (words.length < 2) {
      return words.join("");
    }
    return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
  }

  /**
   * Say whether any file answered like an outage.
   *
   * :param files: Files from PublicFetch.get().
   * :return: True when one of them is down.
   */
  static anyDown(files) {
    for (const file of files) {
      if (SiteCheck.isDown(file)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Tell whether a response means the host is not serving the site right now.
   *
   * :param file: A file from PublicFetch.get().
   * :return: True for no answer (a timeout or a connection error), 402, 408, 429 or a 5xx status.
   */
  static isDown(file) {
    if (file.status === null) {
      // A redirect loop, a file over the size limit and an address the check does not
      // request, since it is not https or is on the runner's network, are the site's own
      // doing, not an outage.
      return file.tooLarge !== true && file.redirects.length <= PublicFetch.MAX_REDIRECTS && file.error !== PublicFetch.NOT_HTTPS && file.error !== PublicFetch.REFUSED;
    }
    return SiteCheck.DOWN_STATUSES.includes(file.status) || file.status >= 500;
  }

  /**
   * List the places tried, each with its status.
   *
   * :param tried: The files tried.
   * :return: Text such as "https://site.example/agent-manifest.json (404)".
   */
  static triedText(tried) {
    const parts = [];
    for (const file of tried) {
      parts.push(`${file.requested} (${PublicFetch.describe(file)})`);
    }
    return parts.join(", ");
  }

  /**
   * Say what matters about the URL's host, for site.url messages.
   *
   * :param url: The URL object.
   * :return: A sentence, or "" when there is nothing to say.
   */
  static hostNote(url) {
    if (SiteCheck.CODESPACES_HOST.test(url.hostname)) {
      return "This is a GitHub Codespaces address, which works only while the codespace runs. Publish the site on a static host.";
    }
    return "";
  }

  /**
   * Join sentences into one message, leaving out empty ones.
   *
   * :param parts: The sentences.
   * :return: The message.
   */
  static sentences(parts) {
    const kept = [];
    for (const part of parts) {
      if (part) {
        kept.push(part);
      }
    }
    return kept.join(" ");
  }

  /**
   * List the URLs that files were requested from.
   *
   * :param files: Files from PublicFetch.get().
   * :return: The requested URLs, normalized.
   */
  static requestedUrls(files) {
    const urls = [];
    for (const file of files) {
      urls.push(new URL(file.requested).href);
    }
    return urls;
  }

  /**
   * Return the name of the first network a manifest lists, for an example network URL.
   *
   * :param manifest: The parsed manifest.
   * :return: The name, or "network_name" when it lists none.
   */
  static firstNetwork(manifest) {
    if (Array.isArray(manifest.networks)) {
      for (const entry of manifest.networks) {
        if (entry !== null && typeof entry === "object" && typeof entry.name === "string" && entry.name) {
          return entry.name;
        }
      }
    }
    return "network_name";
  }

  /**
   * Check the manifest, links.json and the networks.
   *
   * :param found: The result of findManifest.
   */
  async checkSite(found) {
    this.found = found;
    const manifest = found.manifest;
    this.report.add("manifest.read", "pass", `${found.file.url} is a JSON object.`);
    this.checkCors(found.file, "manifest.cors", "agent-manifest.json");
    let entries = ManifestRules.networks(manifest, this.report);
    if (found.network !== null) {
      const chosen = [];
      for (const entry of entries) {
        if (entry.name === found.network) {
          chosen.push(entry);
        }
      }
      entries = chosen;
    }
    if (entries.length > SiteCheck.MAX_NETWORKS) {
      // A network the check does not read could fail, so this limit fails the site.
      this.report.add("manifest.networks", "fail", `The manifest lists ${entries.length} networks, more than the ${SiteCheck.MAX_NETWORKS} the check reads. This is one of the check's own limits, so the site fails. List at most ${SiteCheck.MAX_NETWORKS} networks in this manifest.`);
      entries = entries.slice(0, SiteCheck.MAX_NETWORKS);
    }
    ManifestRules.router(manifest, this.report);
    ManifestRules.peerPolicy(manifest, this.report);
    this.stage = "links.read";
    const links = await this.readLinks(found.base);
    this.stage = "network.read";
    for (const entry of entries) {
      const label = entries.length > 1 ? `${entry.name}: ` : "";
      const networkLinks = Object.hasOwn(links, entry.name) && links[entry.name] !== null && typeof links[entry.name] === "object" ? links[entry.name] : {};
      await this.checkNetwork(entry, found.base, manifest, networkLinks, label);
    }
    this.groundPerSite();
    this.reportLinksDown();
  }

  /**
   * Give one grounding result per site. One network that runs and is grounded is enough
   * (§6), so when one network's grounding passes, each other network's grounding REVIEW
   * becomes INFO.
   */
  groundPerSite() {
    if (!this.filesGrounded()) {
      return;
    }
    for (const finding of this.report.findingsOf("network.grounded")) {
      if (finding.status === "review") {
        this.report.restate(finding, "info", SiteCheck.GROUNDED_ELSEWHERE);
      }
    }
  }

  /**
   * Say whether the files show a grounded network.
   *
   * :return: True when some network.grounded finding is PASS.
   */
  filesGrounded() {
    for (const finding of this.report.findingsOf("network.grounded")) {
      if (finding.status === "pass") {
        return true;
      }
    }
    return false;
  }

  /**
   * Add a CORS finding for a fetched file.
   *
   * :param file: The fetched file.
   * :param check: The check's id.
   * :param what: The file's name in messages.
   * :param label: A prefix for messages, or "".
   */
  checkCors(file, check, what, label = "") {
    const problem = this.fetcher.corsProblem(file);
    if (problem === null) {
      const allowed = file.headers.get("access-control-allow-origin");
      this.report.add(check, "pass", `${label}${what} sends Access-Control-Allow-Origin ${allowed === null ? "(same origin)" : `"${allowed}"`}.`);
      return;
    }
    // Many hosts can't add headers to their redirects, so the redirect's fix also says how
    // to avoid it: give the address the redirect leads to.
    const fix = problem.hop === null ? "Send Access-Control-Allow-Origin: * with this file." : `Send Access-Control-Allow-Origin: * with the redirect as well, or, if your host can't, use the address it leads to, ${file.url}, in your submission and your manifest.`;
    this.report.add(check, "fail", `${label}${what} at ${file.url} ${problem.words}. ${fix} Every agent site needs it, even one that only calls others (§3.3).`);
  }

  /**
   * Read links.json, which is optional.
   *
   * :param base: The site's folder.
   * :return: Its "networks" object, from network name to bindings, or {} when unusable.
   */
  async readLinks(base) {
    const file = await this.fetcher.get(`${base}/links.json`);
    if (file.status === 404) {
      this.report.add("links.read", "pass", "No links.json. It is needed only for named partner links.");
      return {};
    }
    if (SiteCheck.isDown(file)) {
      // The reference runtime reads a links.json it cannot get as empty, and so does the
      // check. reportLinksDown says after the networks whether that matters.
      this.linksDown = file;
      return {};
    }
    if (file.status === null) {
      this.report.add("links.read", "warn", `links.json at ${file.requested} could not be read (${PublicFetch.describe(file)}), so callers ignore it.`);
      return {};
    }
    if (file.status !== 200) {
      this.report.add("links.read", "warn", `links.json at ${file.requested} answered ${PublicFetch.describe(file)}, so callers ignore it.`);
      return {};
    }
    const doc = SiteCheck.parseObject(file.text);
    const type = file.headers.get("content-type") || "";
    if (doc === null && type.includes("text/html")) {
      // A host's home page sent for a missing file: there is no links.json. The page is
      // not an agent file, so the secret scan skips it.
      this.hintFiles.add(file);
      this.report.add("links.read", "pass", "No links.json (the host sends a page instead). It is needed only for named partner links.");
      return {};
    }
    if (doc === null) {
      this.report.add("links.read", "warn", `links.json at ${file.url} is not a JSON object, so callers ignore it.`);
      return {};
    }
    const problem = this.fetcher.corsProblem(file);
    if (problem !== null) {
      // The site's own page reads links.json from its own origin, which needs no CORS
      // header, so its links still count for the network's tools.
      this.report.add("links.read", "warn", `links.json at ${file.url} ${problem.words}. Partner sites can't read it, but this site's own page can, so the check still uses its links.`);
    } else {
      this.report.add("links.read", "pass", `${file.url} is public JSON.`);
    }
    const networks = doc.networks;
    return networks !== null && typeof networks === "object" && !Array.isArray(networks) ? networks : {};
  }

  /**
   * Say what a links.json that was not served means, once the networks are checked or the
   * time ran out. When it may bind a tool name the check could not find, it is recorded
   * as not served, which leaves network.references open.
   */
  reportLinksDown() {
    const file = this.linksDown;
    if (file === null) {
      return;
    }
    const where = `links.json at ${file.requested} (${PublicFetch.describe(file)})`;
    if (!this.unknownNames.size) {
      this.report.add("links.read", "info", `The host did not serve ${where}. The reference runtime reads a links.json it cannot get as empty, and so does this check.`);
      return;
    }
    const names = [];
    for (const name of this.unknownNames) {
      names.push(`"${name}"`);
    }
    this.report.addDown("links.read", SiteCheck.sentences([
      `The host did not serve ${where}. It may bind ${SiteCheck.andList(names)}, which the check could not find (§3.3).`,
      this.causeText([file]),
    ]), SiteCheck.OPEN_CHECKS["links.read"]);
  }

  /**
   * Fetch, parse and check one network.
   *
   * :param entry: The manifest's entry for the network.
   * :param base: The site's folder.
   * :param manifest: The parsed manifest.
   * :param links: This network's bindings from links.json.
   * :param label: A prefix for messages, or "".
   */
  async checkNetwork(entry, base, manifest, links, label) {
    const url = resolveUrl(base, entry.hocon);
    let parsed = null;
    try {
      parsed = new URL(url);
    } catch (error) {
      parsed = null;
    }
    if (parsed === null || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
      this.report.add("network.read", "fail", `${label}hocon "${entry.hocon}" does not resolve to an http(s) URL.`);
      return;
    }
    const siteLoopback = PublicFetch.isLoopback(new URL(`${base}/`));
    if (SiteCheck.onlyHere(parsed, siteLoopback)) {
      // Each visitor's browser would ask its own computer, and the check would read its own.
      this.report.add("network.read", "fail", `${label}hocon "${entry.hocon}" points to ${parsed.href}, on the publisher's own computer, which visitors' browsers cannot reach. Publish the network file with the site (§3.2, §3.3).`);
      return;
    }
    if (SiteCheck.usesHttp(parsed)) {
      // The check sends no plain-http request, so the file fails unread and cannot make
      // the site DOWN.
      this.report.add("network.read", "fail", SiteCheck.httpMessage(`${label}The network file at ${parsed.href} uses http, so the check did not read it.`));
      return;
    }
    const first = this.downOrigins.get(parsed.origin);
    if (first !== undefined) {
      this.report.add("network.read", "info", `${label}The network file at ${parsed.href} was not read, since the host did not serve ${first.requested}.`);
      return;
    }
    const file = await this.fetcher.get(parsed.href);
    const hop = SiteCheck.unusableHop(file, siteLoopback);
    if (hop !== null && SiteCheck.onlyHere(new URL(hop), siteLoopback)) {
      // Anything read there is on the checker's own computer, not the site's, so it is
      // not used, scanned or kept for snapshots.
      file.text = "";
      this.hintFiles.add(file);
      this.report.add("network.read", "fail", `${label}The network file at ${file.requested} redirects to ${hop}, on the publisher's own computer, which visitors' browsers cannot reach (§3.2, §3.3).`);
      return;
    }
    if (hop !== null) {
      // Any other unusable hop is http, which the check does not request, so nothing was read.
      this.report.add("network.read", "fail", SiteCheck.httpMessage(`${label}The network file at ${file.requested} redirects to ${hop}, which uses http, so the check did not read it.`));
      return;
    }
    if (SiteCheck.isDown(file)) {
      this.downOrigins.set(parsed.origin, file);
      // The network cannot be checked, so the result is not settled.
      this.report.addDown("network.read", SiteCheck.sentences([
        `${label}The host did not serve the network file at ${file.requested} (${PublicFetch.describe(file)}), so the check cannot read this network.`,
        this.causeText([file]),
      ]), SiteCheck.OPEN_CHECKS["network.read"]);
      return;
    }
    if (file.status === null) {
      this.report.add("network.read", "fail", `${label}The network file at ${file.requested} could not be read (${PublicFetch.describe(file)}).`);
      return;
    }
    if (file.status !== 200) {
      const hint = await this.rootPathHint(entry.hocon, base, file);
      this.report.add("network.read", "fail", SiteCheck.sentences([
        `${label}The network file at ${file.requested} answered ${PublicFetch.describe(file)}, not 200.`,
        hint,
      ]));
      return;
    }
    this.report.add("network.read", "pass", `${label}${file.url} (200).`);
    this.checkCors(file, "network.cors", "The network file", label);
    try {
      await this.checkNetworkFile(file, entry, base, manifest, links, label);
    } catch (error) {
      // An error here is the check's own, such as a parser process that could not start,
      // so it never fails the site: the check stops, and a batch makes the row ERROR and
      // checks it again.
      const stopped = new Error(`The check stopped on the network file at ${file.url} with an error: ${SiteCheck.errorText(error)}. This is a problem in the check, not in the site. Run the check again, and report it if it happens again.`);
      stopped.code = SiteCheck.CHECK_ERROR;
      throw stopped;
    }
  }

  /**
   * Say whether a URL is on a loopback host while the site is not, so it names a file on
   * the publisher's own computer.
   *
   * :param url: A URL object.
   * :param siteLoopback: True when the site itself is on loopback.
   * :return: True when visitors' browsers would ask their own computers for it.
   */
  static onlyHere(url, siteLoopback) {
    return PublicFetch.isLoopback(url) && !siteLoopback;
  }

  /**
   * Say whether a URL uses http on a host that is not loopback.
   *
   * :param url: A URL object.
   * :return: True when published files there would need https.
   */
  static usesHttp(url) {
    return url.protocol === "http:" && !PublicFetch.isLoopback(url);
  }

  /**
   * Say whether the URL a check is given is on a loopback host.
   *
   * :param url: The URL as given, a string.
   * :return: True for a URL on localhost, 127.0.0.1 or [::1]; false for any other URL or
   *   for text that is not a URL.
   */
  static onLoopback(url) {
    try {
      return PublicFetch.isLoopback(new URL(url));
    } catch (error) {
      return false;
    }
  }

  /**
   * Find the first address a network file's request was redirected to that visitors'
   * browsers cannot use: http on a host that is not loopback, or the publisher's own
   * computer.
   *
   * :param file: The network file.
   * :param siteLoopback: True when the site itself is on loopback.
   * :return: The address, or null when every address after the first is usable.
   */
  static unusableHop(file, siteLoopback) {
    // The first hop is the URL requested, which checkNetwork has judged already.
    const later = [];
    for (let index = 1; index < file.redirects.length; index += 1) {
      later.push(file.redirects[index].url);
    }
    if (file.redirects.length) {
      later.push(file.url);
    }
    for (const address of later) {
      const parsed = new URL(address);
      if (SiteCheck.usesHttp(parsed) || SiteCheck.onlyHere(parsed, siteLoopback)) {
        return address;
      }
    }
    return null;
  }

  /**
   * Finish a network.read message about a file that uses http.
   *
   * :param start: The sentence that names the file, with any label.
   * :return: The message, with why https is needed.
   */
  static httpMessage(start) {
    return `${start} Published files must use https, and http is only for local development (§3.2, §3.3). A browser on an https page also blocks it as mixed content.`;
  }

  /**
   * Parse a network file that answered 200 and run the network rules on it.
   *
   * :param file: The network file.
   * :param entry: The manifest's entry for the network.
   * :param base: The site's folder.
   * :param manifest: The parsed manifest.
   * :param links: This network's bindings from links.json.
   * :param label: A prefix for messages, or "".
   */
  async checkNetworkFile(file, entry, base, manifest, links, label) {
    const parsed = await NetworkParser.parse(file.text, this.parseTimeMs, this.parseMemoryMb);
    if (parsed.status !== "object") {
      if (SiteCheck.isHtml(file)) {
        // A host's page sent in place of the file is not an agent file, so the secret scan skips it.
        this.hintFiles.add(file);
      }
      this.report.add("network.parse", "fail", `${label}${this.parseProblem(file, parsed.status)}`);
      return;
    }
    const config = parsed.value;
    this.networkConfigs.set(file, config);
    this.report.add("network.parse", "pass", `${label}Parses as an object.`);
    const site = {
      base: base,
      manifest: manifest,
      links: links,
    };
    const rules = new NetworkRules(config, entry, site, this.report, label);
    rules.check();
    this.networkRules.push({
      entry: entry,
      rules: rules,
    });
    if (this.linksDown !== null) {
      this.noteUnknownNames(rules, label);
    }
  }

  /**
   * Say why a network file did not parse as an object.
   *
   * :param file: The network file.
   * :param status: The status from NetworkParser.parse(): "invalid", "time" or "memory".
   * :return: The message, without a label.
   */
  parseProblem(file, status) {
    const start = `The network file at ${file.url} is not JSON, and the reference runtime's HOCON parser did not finish on it`;
    const stall = "so a visitor's browser would stall on it too.";
    if (status === "time") {
      const seconds = this.parseTimeMs / 1000;
      return `${start} within ${seconds} second${seconds === 1 ? "" : "s"}, ${stall}`;
    }
    if (status === "memory") {
      return `${start} within ${this.parseMemoryMb} MB of memory, ${stall}`;
    }
    return `The network file at ${file.url} is not a JSON or HOCON object.`;
  }

  /**
   * Note the tool names that network.references failed as unknown. A links.json binding
   * could make such a name known.
   *
   * :param rules: The NetworkRules, after check().
   * :param label: The network's prefix for messages, or "".
   */
  noteUnknownNames(rules, label) {
    if (rules.network === null) {
      return;
    }
    const failed = new Set();
    for (const finding of this.report.findingsOf("network.references")) {
      if (finding.status === "fail") {
        failed.add(finding.message);
      }
    }
    if (!failed.size) {
      return;
    }
    for (const agent of rules.network.config.tools) {
      if (!Array.isArray(agent.tools)) {
        continue;
      }
      for (const ref of agent.tools) {
        // The words NetworkRules adds for a name it cannot find, as Report.add keeps
        // every message.
        if (typeof ref === "string" && failed.has(Report.shown(`${label}${NetworkRules.unknownToolMessage(agent.name, ref)}`))) {
          this.unknownNames.add(ref);
        }
      }
    }
  }

  /**
   * Explain a network file that answered 404 when its hocon starts with "/". The
   * reference runtime adds such a path to the site's folder, but URL resolution puts it
   * at the origin's root, so other runtimes may read another file.
   *
   * :param hocon: The manifest's hocon value.
   * :param base: The site's folder.
   * :param file: The network file as the reference runtime reads it.
   * :return: A hint, or "" when it does not apply.
   */
  async rootPathHint(hocon, base, file) {
    const folder = new URL(`${base}/`);
    if (!hocon.startsWith("/") || file.status !== 404 || folder.pathname === "/") {
      return "";
    }
    let standard = null;
    try {
      standard = new URL(hocon, folder);
    } catch (error) {
      return "";
    }
    if (standard.href === new URL(file.requested).href) {
      return "";
    }
    const other = await this.readHint(standard.href);
    if (other.status !== 200) {
      return "";
    }
    const relative = SiteCheck.relativePath(folder, standard);
    const written = relative === null ? `the full URL ${standard.href}` : `"${relative}" or as the full URL ${standard.href}`;
    return `The reference runtime reads hocon "${hocon}" as ${file.requested}, under the site's folder, but ${standard.href} answers 200. Write it as ${written}, so every runtime reads the same file (§3.2).`;
  }

  /**
   * Write a URL as a path relative to a folder.
   *
   * :param folder: The folder's URL, ending in "/".
   * :param target: The URL to reach.
   * :return: A path such as "../harbor.network.json", or null when the target is on
   *   another origin.
   */
  static relativePath(folder, target) {
    if (folder.origin !== target.origin) {
      return null;
    }
    const from = folder.pathname.split("/").slice(1, -1);
    const to = target.pathname.split("/").slice(1);
    let same = 0;
    while (same < from.length && same < to.length - 1 && from[same] === to[same]) {
      same += 1;
    }
    const parts = [];
    for (let index = same; index < from.length; index += 1) {
      parts.push("..");
    }
    for (let index = same; index < to.length; index += 1) {
      parts.push(to[index]);
    }
    const path = parts.join("/");
    return `${path.startsWith("../") ? "" : "./"}${path}${target.search}${target.hash}`;
  }

  /**
   * Return an error's message on one line, for a report.
   *
   * :param error: What was thrown, which may not be an Error.
   * :return: The message without a closing period, or the thrown value as text when it
   *   has no message.
   */
  static errorText(error) {
    let text = "";
    if (error !== null && typeof error === "object" && typeof error.message === "string") {
      text = error.message;
    }
    if (!text.trim()) {
      text = String(error);
    }
    return text.replace(/\s+/g, " ").trim().replace(/\.+$/, "");
  }

  /**
   * Scan every agent file read for API keys, but not pages and hint files. A network file
   * is scanned with the config it parsed to, so its text is not parsed again.
   */
  checkSecrets() {
    let scanned = 0;
    let found = false;
    for (const file of this.fetcher.files) {
      if (file.status !== 200 || this.hintFiles.has(file)) {
        continue;
      }
      scanned += 1;
      for (const key of SecretScan.scan(file.text, this.networkConfigs.get(file))) {
        found = true;
        if (key.firebase) {
          this.report.add("files.secrets", "warn", `${file.url} holds what looks like a Firebase web config key (${key.masked}). Firebase documents these keys as safe to publish, but anyone can use one for the Google APIs it allows. Restrict it to your site and the APIs it needs.`);
          continue;
        }
        this.report.add("files.secrets", "fail", `${file.url} holds what looks like ${SiteCheck.article(key.name)} ${key.name} ${key.noun} (${key.masked}). Anyone can read and use it: revoke it, then remove it.`);
      }
    }
    if (scanned && !found) {
      this.report.add("files.secrets", "pass", `No API key found in the ${scanned} file${scanned === 1 ? "" : "s"} read.`);
    }
  }

  /**
   * Choose "a" or "an" for a provider's name.
   *
   * :param name: The name, such as "OpenAI" or "Google".
   * :return: "an" before a vowel sound, as in "an OpenAI key" and "an xAI key", else "a".
   */
  static article(name) {
    return /^(?:[aeiou]|xai)/i.test(name) ? "an" : "a";
  }

  /**
   * Parse text as a JSON object.
   *
   * :param text: The text.
   * :return: The object, or null when the text is not a JSON object.
   */
  static parseObject(text) {
    let value = null;
    try {
      value = JSON.parse(text);
    } catch (error) {
      return null;
    }
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return null;
    }
    return value;
  }

  /**
   * Say whether a manifest lists a network by name.
   *
   * :param manifest: The parsed manifest.
   * :param name: The network name.
   * :return: True when an entry has exactly that name.
   */
  static lists(manifest, name) {
    if (!Array.isArray(manifest.networks)) {
      return false;
    }
    for (const entry of manifest.networks) {
      if (entry !== null && typeof entry === "object" && entry.name === name) {
        return true;
      }
    }
    return false;
  }

  /**
   * List a manifest's network names for a message.
   *
   * :param manifest: The parsed manifest.
   * :return: The names joined with commas, or "none".
   */
  static networkNames(manifest) {
    const names = [];
    if (Array.isArray(manifest.networks)) {
      for (const entry of manifest.networks) {
        if (entry !== null && typeof entry === "object" && typeof entry.name === "string") {
          names.push(entry.name);
        }
      }
    }
    return names.length ? names.join(", ") : "none";
  }

  /**
   * Return what the page check needs to know from the file check (SiteFacts). Call it
   * after run().
   *
   * :return: url, pageUrl, fallbackUrl, siteBase, siteOrigin, siteOnLoopback,
   *   layer1Result, manifest, router, networks, labels, declaredActions, partnerOrigins,
   *   partnerToolNames, mcpUrls, modelNames, reviews and filesGrounded; or null when no
   *   network was loaded.
   */
  facts() {
    const networks = [];
    for (const item of this.networkRules) {
      const facts = item.rules.facts();
      if (facts !== null) {
        networks.push(facts);
      }
    }
    if (this.found === null || !networks.length) {
      return null;
    }
    const found = this.found;
    const siteOrigin = new URL(found.base).origin;
    const pageUrl = this.pageUrl();
    const folder = `${found.base}/`;
    const catalog = new ActionCatalog(found.manifest);
    const partners = SiteCheck.partnerFacts(networks, siteOrigin);
    const mcpUrls = [];
    const modelNames = new Set();
    for (const network of networks) {
      for (const server of network.mcpUrls) {
        mcpUrls.push(server);
      }
      for (const name of network.modelNames) {
        modelNames.add(name);
      }
    }
    return {
      url: this.url,
      pageUrl: pageUrl,
      fallbackUrl: SiteCheck.withoutQuery(pageUrl) === folder ? null : folder,
      siteBase: found.base,
      siteOrigin: siteOrigin,
      siteOnLoopback: PublicFetch.isLoopback(new URL(pageUrl)),
      layer1Result: this.report.result(),
      manifest: found.manifest,
      router: SiteCheck.routerFacts(found.manifest, found.base, this.fetcher.localHttp),
      networks: networks,
      labels: catalog.labels(),
      declaredActions: catalog.names(),
      partnerOrigins: partners.origins,
      partnerToolNames: partners.toolNames,
      mcpUrls: mcpUrls,
      modelNames: Array.from(modelNames).sort(),
      reviews: this.reviewFacts(),
      filesGrounded: this.filesGrounded(),
    };
  }

  /**
   * Return the page the page check opens. A network URL, or a URL that names a JSON or
   * HOCON file, opens the site's folder; any other URL is a page and opens as given.
   *
   * :return: The URL, with any query and "#" part kept for a page.
   */
  pageUrl() {
    const given = new URL(this.url);
    if (this.found.network !== null || SiteCheck.FILE_PATH.test(given.pathname)) {
      return `${this.found.base}/`;
    }
    return given.href;
  }

  /**
   * Return a URL without its query and "#" part.
   *
   * :param url: A URL.
   * :return: The URL as text, without them.
   */
  static withoutQuery(url) {
    const parsed = new URL(url);
    parsed.search = "";
    parsed.hash = "";
    return parsed.href;
  }

  /**
   * Read the manifest's router fields for the page check (RouterFacts).
   *
   * :param manifest: The parsed manifest.
   * :param base: The site's folder, no trailing "/".
   * :param localHttp: True when the site itself is read over http on this computer. A
   *   byok_router on this computer then stands for the published one.
   * :return: baseUrl (trimmed, or null), baseUrlAbsolute, byokRouter (a value a browser
   *   can call, or null), byokRouterAbsolute, mock and publisherFunded.
   */
  static routerFacts(manifest, base, localHttp = false) {
    const router = manifest.llm_router;
    if (!ActionCatalog.isObject(router)) {
      return {
        baseUrl: null,
        baseUrlAbsolute: null,
        byokRouter: null,
        byokRouterAbsolute: null,
        mock: false,
        publisherFunded: false,
      };
    }
    const baseUrl = typeof router.base_url === "string" && router.base_url.trim() ? router.base_url.trim() : null;
    let byokRouter = ManifestRules.byokRouter(router);
    const declared = typeof router.byok_router === "string" ? router.byok_router.trim() : "";
    // A page on this computer can call a router on this computer, as the published page
    // calls the published one.
    if (byokRouter === null && localHttp && SiteCheck.routerUrl(declared, base) !== null && SiteCheck.onLoopback(declared)) {
      byokRouter = declared;
    }
    return {
      baseUrl: baseUrl,
      baseUrlAbsolute: SiteCheck.routerUrl(baseUrl, base),
      byokRouter: byokRouter,
      byokRouterAbsolute: SiteCheck.routerUrl(byokRouter, base),
      mock: router.mock === true,
      publisherFunded: router.publisher_funded === true,
    };
  }

  /**
   * Resolve a router value against the site's folder.
   *
   * :param value: An http(s) URL, a path on this site such as "/api/llm", or null.
   * :param base: The site's folder, no trailing "/".
   * :return: The absolute URL, or null when the value is not an http(s) URL or such a path.
   */
  static routerUrl(value, base) {
    if (value === null) {
      return null;
    }
    let url = null;
    try {
      url = ManifestRules.SITE_PATH.test(value) ? new URL(value, `${base}/`) : new URL(value);
    } catch (error) {
      return null;
    }
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  }

  /**
   * Gather the partners the networks name: their origins, and the tool names a runtime
   * may offer for them.
   *
   * :param networks: The NetworkFacts of each loaded network.
   * :param siteOrigin: The site's own origin. A partner there is part of the site.
   * :return: origins (other origins, sorted) and toolNames (sorted): each partner URL's
   *   path without its leading "/", made safe, and the tool name of each partner and
   *   link entry.
   */
  static partnerFacts(networks, siteOrigin) {
    const origins = new Set();
    const toolNames = new Set();
    for (const network of networks) {
      for (const url of network.partnerUrls) {
        const parsed = new URL(url);
        if (parsed.origin !== siteOrigin) {
          origins.add(parsed.origin);
        }
        toolNames.add(NetworkRules.safeName(parsed.pathname.replace(/^\//, "")));
      }
      for (const agent of network.agents) {
        for (const tool of agent.tools) {
          if ((tool.kind === "partner" || tool.kind === "link") && tool.toolName !== null) {
            toolNames.add(tool.toolName);
          }
        }
      }
    }
    return {
      origins: Array.from(origins).sort(),
      toolNames: Array.from(toolNames).sort(),
    };
  }

  /**
   * List the file check's REVIEW findings, which the page check settles.
   *
   * :return: One {check, message} per REVIEW finding, in report order.
   */
  reviewFacts() {
    const reviews = [];
    for (const check of Criteria.CHECKS) {
      for (const finding of this.report.findingsOf(check.id)) {
        if (finding.status === "review") {
          reviews.push({
            check: finding.check,
            message: finding.message,
          });
        }
      }
    }
    return reviews;
  }
}
