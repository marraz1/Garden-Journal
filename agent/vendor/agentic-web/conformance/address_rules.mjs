// Decides whether an address is public, for the page check's two network gates.

import net from "node:net";

/**
 * Says whether an IP address is public, and what kind of address it is when it is not.
 *
 * The page check must keep pages away from the runner's computer and network. The fixed
 * blocks list the ranges that are never public, such as loopback, private and link-local
 * ones. runnerBlocks() adds the runner's own public addresses, and the /64 of each public
 * IPv6 one, from its network interfaces.
 *
 * Addresses are compared as bytes, never as text, so every way to write an address gives
 * the same answer. Every method is static and pure.
 */
export class AddressRules {
  /**
   * The IPv4 blocks that are never public, each with the kind of address it holds.
   */
  static IPV4_BLOCKS = [
    {
      cidr: "0.0.0.0/8",
      kind: "unspecified",
    },
    {
      cidr: "10.0.0.0/8",
      kind: "private",
    },
    {
      cidr: "100.64.0.0/10",
      kind: "shared",
    },
    {
      cidr: "127.0.0.0/8",
      kind: "loopback",
    },
    {
      cidr: "169.254.0.0/16",
      kind: "link-local",
    },
    {
      cidr: "172.16.0.0/12",
      kind: "private",
    },
    {
      cidr: "192.0.0.0/24",
      kind: "reserved",
    },
    {
      cidr: "192.0.2.0/24",
      kind: "documentation",
    },
    {
      cidr: "192.88.99.0/24",
      kind: "reserved",
    },
    {
      cidr: "192.168.0.0/16",
      kind: "private",
    },
    {
      cidr: "198.18.0.0/15",
      kind: "benchmark",
    },
    {
      cidr: "198.51.100.0/24",
      kind: "documentation",
    },
    {
      cidr: "203.0.113.0/24",
      kind: "documentation",
    },
    {
      cidr: "224.0.0.0/4",
      kind: "multicast",
    },
    {
      cidr: "240.0.0.0/4",
      kind: "reserved",
    },
  ];

  /**
   * The IPv6 blocks that are never public, each with the kind of address it holds. The
   * mapped, compatible, nat64 and sixto4 blocks carry an IPv4 address, so they take its
   * kind instead.
   */
  static IPV6_BLOCKS = [
    {
      cidr: "::/128",
      kind: "unspecified",
    },
    {
      cidr: "::1/128",
      kind: "loopback",
    },
    {
      cidr: "::ffff:0:0/96",
      kind: "mapped",
    },
    {
      cidr: "::/96",
      kind: "compatible",
    },
    {
      cidr: "64:ff9b::/96",
      kind: "nat64",
    },
    {
      cidr: "64:ff9b:1::/48",
      kind: "private",
    },
    {
      cidr: "100::/64",
      kind: "reserved",
    },
    {
      cidr: "2001::/32",
      kind: "reserved",
    },
    {
      cidr: "2001:2::/48",
      kind: "benchmark",
    },
    {
      cidr: "2001:10::/28",
      kind: "reserved",
    },
    {
      cidr: "2001:20::/28",
      kind: "reserved",
    },
    {
      cidr: "2001:db8::/32",
      kind: "documentation",
    },
    {
      cidr: "2002::/16",
      kind: "sixto4",
    },
    {
      cidr: "3fff::/20",
      kind: "documentation",
    },
    {
      cidr: "fc00::/7",
      kind: "private",
    },
    {
      cidr: "fe80::/10",
      kind: "link-local",
    },
    {
      cidr: "fec0::/10",
      kind: "private",
    },
    {
      cidr: "ff00::/8",
      kind: "multicast",
    },
  ];

  /**
   * Names that always mean this computer. Any name that ends in LOOPBACK_SUFFIX does too.
   */
  static LOOPBACK_NAMES = ["localhost", "localhost.localdomain", "ip6-localhost", "ip6-loopback"];

  /**
   * The ending that makes any name mean this computer, such as a.b.localhost.
   */
  static LOOPBACK_SUFFIX = ".localhost";

  /**
   * IPv6 block kinds whose last 32 bits are an IPv4 address.
   */
  static LAST_32_KINDS = ["mapped", "compatible", "nat64"];

  /**
   * The IPv6 block kind whose bits 16 to 47 are an IPv4 address.
   */
  static SIXTO4_KIND = "sixto4";

  /**
   * The shape of a host name in a CONNECT target: labels of letters, digits, "-" and "_",
   * joined by dots, with at most one dot at the end.
   */
  static NAME_SHAPE = /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\.?$/;

  /**
   * Say which IP version a host is.
   *
   * :param host: A host, such as "93.184.215.14", "[::1]", "fe80::1%en0" or "example.com".
   * :return: 4 or 6 for an IP address, with any brackets and %zone removed first, else 0.
   */
  static ipVersion(host) {
    return net.isIP(AddressRules.clean(host));
  }

  /**
   * List the runner's own addresses as blocks to refuse: each public address as a /32 or
   * /128, and the /64 of each public IPv6 address, so its neighbours are refused too.
   * Addresses the fixed blocks already refuse are left out.
   *
   * :param interfaces: The object os.networkInterfaces() returns: names to lists of
   *   entries with an address field.
   * :return: The blocks, as [{ cidr, kind: "runner" }], each cidr once.
   */
  static runnerBlocks(interfaces) {
    const blocks = [];
    const source = interfaces || {};
    for (const name of Object.keys(source)) {
      for (const entry of source[name] || []) {
        const address = AddressRules.clean(entry.address);
        // The fixed blocks already refuse every address that is not public.
        if (AddressRules.classify(address).kind !== "public") {
          continue;
        }
        const bytes = AddressRules.bytesOf(address);
        if (bytes.length === 4) {
          AddressRules.addBlock(blocks, `${address}/32`);
        } else {
          AddressRules.addBlock(blocks, `${AddressRules.formatIpv6(bytes)}/128`);
          AddressRules.addBlock(blocks, `${AddressRules.formatIpv6(AddressRules.networkOf(bytes, 64))}/64`);
        }
      }
    }
    return blocks;
  }

  /**
   * Add a runner block to a list, unless the list already has it.
   *
   * :param blocks: The list of blocks.
   * :param cidr: The block, such as "93.184.215.14/32".
   */
  static addBlock(blocks, cidr) {
    for (const block of blocks) {
      if (block.cidr === cidr) {
        return;
      }
    }
    blocks.push({
      cidr: cidr,
      kind: "runner",
    });
  }

  /**
   * Say what kind of address an IP address is, testing the fixed blocks first, then the
   * extra blocks. A block that carries an IPv4 address takes the kind of that address,
   * extra blocks included, so ::ffff:127.0.0.1 is loopback.
   *
   * :param address: The address, such as "10.0.0.5", "[::1]" or "fe80::1%en0".
   * :param extra: More blocks to refuse, as [{ cidr, kind }], such as runnerBlocks().
   * :return: { kind, address }: kind is "public", a fixed block's kind, "runner" for an
   *   extra block, or "invalid" for text that is not an IP address; address is the text in
   *   lower case without brackets or %zone.
   * :raises Error: When an extra block's cidr is not an address block.
   */
  static classify(address, extra = []) {
    const clean = AddressRules.clean(address);
    // Every extra block is read first, so a bad one fails whatever the address is.
    const runner = AddressRules.parseBlocks(extra);
    const bytes = AddressRules.bytesOf(clean);
    if (bytes === null) {
      return {
        kind: "invalid",
        address: clean,
      };
    }
    const fixed = bytes.length === 4 ? AddressRules.IPV4_BLOCKS : AddressRules.IPV6_BLOCKS;
    for (const block of fixed) {
      if (!AddressRules.inBlock(bytes, AddressRules.parseBlock(block.cidr))) {
        continue;
      }
      const embedded = AddressRules.embeddedIpv4(bytes, block.kind);
      if (embedded === null) {
        return {
          kind: block.kind,
          address: clean,
        };
      }
      const inner = AddressRules.classify(embedded, extra).kind;
      if (inner !== "public") {
        return {
          kind: inner,
          address: clean,
        };
      }
      // The IPv4 address inside is public, so only the extra blocks are left to test.
      break;
    }
    for (const block of runner) {
      if (AddressRules.inBlock(bytes, block)) {
        return {
          kind: "runner",
          address: clean,
        };
      }
    }
    return {
      kind: "public",
      address: clean,
    };
  }

  /**
   * Say whether an IP address is public.
   *
   * :param address: The address.
   * :param extra: More blocks to refuse, as [{ cidr, kind }].
   * :return: True when classify() gives "public".
   */
  static isPublic(address, extra = []) {
    return AddressRules.classify(address, extra).kind === "public";
  }

  /**
   * Say whether a host name always means this computer, such as "localhost" or
   * "a.b.localhost".
   *
   * :param host: The host name.
   * :return: True for a loopback name, in any case and with or without one trailing dot.
   */
  static isLoopbackName(host) {
    let name = String(host).toLowerCase();
    if (name.endsWith(".")) {
      name = name.slice(0, -1);
    }
    return AddressRules.LOOPBACK_NAMES.includes(name) || name.endsWith(AddressRules.LOOPBACK_SUFFIX);
  }

  /**
   * Read a CONNECT target such as "example.com:443" or "[::1]:8080".
   *
   * :param target: The target text.
   * :param defaultPort: The port to use when the target has none.
   * :return: { host, port }, with the host in lower case and an IPv6 address without
   *   brackets, or null when the target is malformed or its port is not 1 to 65535.
   */
  static hostPort(target, defaultPort) {
    if (typeof target !== "string" || target === "") {
      return null;
    }
    let host = "";
    let portText = null;
    if (target.startsWith("[")) {
      const close = target.indexOf("]");
      if (close === -1) {
        return null;
      }
      host = target.slice(1, close).toLowerCase();
      const rest = target.slice(close + 1);
      // Brackets hold only an IPv6 address.
      if (net.isIP(host) !== 6) {
        return null;
      }
      if (rest.startsWith(":")) {
        portText = rest.slice(1);
      } else if (rest !== "") {
        return null;
      }
    } else {
      const parts = target.split(":");
      // An IPv6 address needs brackets, or its colons read as a port.
      if (parts.length > 2) {
        return null;
      }
      host = parts[0].toLowerCase();
      portText = parts.length === 2 ? parts[1] : null;
      if (!AddressRules.NAME_SHAPE.test(host)) {
        return null;
      }
    }
    const port = portText === null ? defaultPort : AddressRules.portOf(portText);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return null;
    }
    return {
      host: host,
      port: port,
    };
  }

  /**
   * Read a port written in decimal digits.
   *
   * :param text: The port's text.
   * :return: The port as a number, or null when the text is not one to five digits.
   */
  static portOf(text) {
    if (!/^[0-9]{1,5}$/.test(text)) {
      return null;
    }
    return Number(text);
  }

  /**
   * Remove the parts that are not the address itself.
   *
   * :param text: A host or address.
   * :return: The text in lower case, without enclosing brackets and without a %zone.
   */
  static clean(text) {
    let value = String(text).toLowerCase();
    if (value.startsWith("[") && value.endsWith("]")) {
      value = value.slice(1, -1);
    }
    const zone = value.indexOf("%");
    if (zone !== -1) {
      value = value.slice(0, zone);
    }
    return value;
  }

  /**
   * Turn an IP address into its bytes.
   *
   * :param text: A clean address, from clean().
   * :return: 4 bytes for IPv4, 16 for IPv6, or null when the text is not an IP address.
   */
  static bytesOf(text) {
    const version = net.isIP(text);
    if (version === 4) {
      // isIP has checked the shape: four decimal numbers from 0 to 255.
      const bytes = [];
      for (const part of text.split(".")) {
        bytes.push(Number(part));
      }
      return bytes;
    }
    if (version === 6) {
      return AddressRules.ipv6Bytes(text);
    }
    return null;
  }

  /**
   * Turn an IPv6 address into its 16 bytes, filling in "::" and an IPv4 tail such as the
   * 127.0.0.1 of ::ffff:127.0.0.1.
   *
   * :param text: An IPv6 address that net.isIP accepts, without a %zone.
   * :return: The 16 bytes, or null when the groups do not add up to 8.
   */
  static ipv6Bytes(text) {
    const halves = text.split("::");
    if (halves.length > 2) {
      return null;
    }
    const head = AddressRules.groupsOf(halves[0]);
    const tail = halves.length === 2 ? AddressRules.groupsOf(halves[1]) : [];
    if (head === null || tail === null) {
      return null;
    }
    const missing = 8 - head.length - tail.length;
    // Without "::" the groups must already be 8. With it, "::" stands for the rest.
    if (missing < 0 || (halves.length === 1 && missing !== 0)) {
      return null;
    }
    const groups = head;
    for (let index = 0; index < missing; index += 1) {
      groups.push(0);
    }
    for (const group of tail) {
      groups.push(group);
    }
    const bytes = [];
    for (const group of groups) {
      bytes.push(Math.floor(group / 256), group % 256);
    }
    return bytes;
  }

  /**
   * Read the 16-bit groups of one side of an IPv6 address. An IPv4 tail gives two groups.
   *
   * :param text: The groups, joined by ":", or "" for none.
   * :return: The groups as numbers, or null when one is not a group.
   */
  static groupsOf(text) {
    const groups = [];
    if (text === "") {
      return groups;
    }
    for (const part of text.split(":")) {
      if (part.includes(".")) {
        const bytes = AddressRules.bytesOf(part);
        if (bytes === null || bytes.length !== 4) {
          return null;
        }
        groups.push(bytes[0] * 256 + bytes[1], bytes[2] * 256 + bytes[3]);
      } else if (/^[0-9a-f]{1,4}$/.test(part)) {
        groups.push(Number.parseInt(part, 16));
      } else {
        return null;
      }
    }
    return groups;
  }

  /**
   * Read an address block.
   *
   * :param cidr: The block, such as "10.0.0.0/8" or "2001:db8::/32".
   * :return: { bytes, prefix }, or null when the text is not an address block.
   */
  static parseBlock(cidr) {
    if (typeof cidr !== "string") {
      return null;
    }
    const slash = cidr.indexOf("/");
    if (slash === -1) {
      return null;
    }
    const bytes = AddressRules.bytesOf(AddressRules.clean(cidr.slice(0, slash)));
    const prefixText = cidr.slice(slash + 1);
    if (bytes === null || !/^[0-9]{1,3}$/.test(prefixText)) {
      return null;
    }
    const prefix = Number(prefixText);
    if (prefix > bytes.length * 8) {
      return null;
    }
    return {
      bytes: bytes,
      prefix: prefix,
    };
  }

  /**
   * Read a list of extra blocks.
   *
   * :param extra: The blocks, as [{ cidr, kind }].
   * :return: The blocks read, as parseBlock() gives them.
   * :raises Error: When a block's cidr is not an address block.
   */
  static parseBlocks(extra) {
    const blocks = [];
    for (const entry of extra || []) {
      const block = AddressRules.parseBlock(entry === null || typeof entry !== "object" ? null : entry.cidr);
      if (block === null) {
        throw new Error(`Not an address block: ${JSON.stringify(entry)}`);
      }
      blocks.push(block);
    }
    return blocks;
  }

  /**
   * Say whether an address is inside a block. Both must be the same IP version.
   *
   * :param bytes: The address's bytes.
   * :param block: The block, as parseBlock() gives it.
   * :return: True when the address's first prefix bits equal the block's.
   */
  static inBlock(bytes, block) {
    if (bytes.length !== block.bytes.length) {
      return false;
    }
    let bits = block.prefix;
    for (let index = 0; index < bytes.length && bits > 0; index += 1) {
      const take = Math.min(8, bits);
      const mask = (0xff << (8 - take)) & 0xff;
      if ((bytes[index] & mask) !== (block.bytes[index] & mask)) {
        return false;
      }
      bits -= take;
    }
    return true;
  }

  /**
   * Return the IPv4 address an IPv6 block carries, for the blocks that carry one.
   *
   * :param bytes: The IPv6 address's 16 bytes.
   * :param kind: The kind of the block it is in.
   * :return: The IPv4 address, such as "127.0.0.1", or null for a block that carries none.
   */
  static embeddedIpv4(bytes, kind) {
    let start = -1;
    if (AddressRules.LAST_32_KINDS.includes(kind)) {
      start = 12;
    } else if (kind === AddressRules.SIXTO4_KIND) {
      // 6to4 puts the IPv4 address in bits 16 to 47, right after 2002.
      start = 2;
    }
    if (start === -1) {
      return null;
    }
    return `${bytes[start]}.${bytes[start + 1]}.${bytes[start + 2]}.${bytes[start + 3]}`;
  }

  /**
   * Keep the first bits of an address and set the rest to zero.
   *
   * :param bytes: The address's bytes.
   * :param prefix: How many bits to keep.
   * :return: The network address's bytes.
   */
  static networkOf(bytes, prefix) {
    const network = [];
    let bits = prefix;
    for (const byte of bytes) {
      const take = Math.max(0, Math.min(8, bits));
      network.push(byte & ((0xff << (8 - take)) & 0xff));
      bits -= take;
    }
    return network;
  }

  /**
   * Write an IPv6 address in its short form, with the longest run of two or more zero
   * groups written as "::".
   *
   * :param bytes: The address's 16 bytes.
   * :return: The address, such as "2606:2800:21f:cb07::".
   */
  static formatIpv6(bytes) {
    const groups = [];
    for (let index = 0; index < 16; index += 2) {
      groups.push(bytes[index] * 256 + bytes[index + 1]);
    }
    let bestStart = -1;
    let bestLength = 1;
    let runStart = -1;
    for (let index = 0; index <= groups.length; index += 1) {
      if (index < groups.length && groups[index] === 0) {
        if (runStart === -1) {
          runStart = index;
        }
      } else if (runStart !== -1) {
        if (index - runStart > bestLength) {
          bestStart = runStart;
          bestLength = index - runStart;
        }
        runStart = -1;
      }
    }
    if (bestStart === -1) {
      return AddressRules.hexGroups(groups);
    }
    const head = AddressRules.hexGroups(groups.slice(0, bestStart));
    const tail = AddressRules.hexGroups(groups.slice(bestStart + bestLength));
    return `${head}::${tail}`;
  }

  /**
   * Write 16-bit groups in hexadecimal, joined by ":".
   *
   * :param groups: The groups as numbers.
   * :return: The text, such as "2606:2800:21f".
   */
  static hexGroups(groups) {
    const parts = [];
    for (const group of groups) {
      parts.push(group.toString(16));
    }
    return parts.join(":");
  }
}
