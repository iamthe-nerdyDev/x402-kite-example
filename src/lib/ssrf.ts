import { Agent } from "undici";
import config from "../config.js";
import dns from "node:dns";
import net from "node:net";

export class BlockedHostError extends Error {
  code = "EBLOCKED";
  constructor() {
    super("blocked host");
  }
}

function v4ToInt(ip: string) {
  return ip.split(".").reduce((acc, o) => acc * 256 + Number(o), 0);
}

const v4Blocks: [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
];

function isPrivateV4(ip: string) {
  const n = v4ToInt(ip);
  return v4Blocks.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (n & mask) >>> 0 === (v4ToInt(base) & mask) >>> 0;
  });
}

function isPrivateV6(ip: string) {
  const h = ip.toLowerCase().split("%")[0]!;
  if (h === "::" || h === "::1") return true;

  const dotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(h);
  if (dotted) return isPrivateV4(dotted[1]!);

  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(h);
  if (hex) {
    const a = parseInt(hex[1]!, 16);
    const b = parseInt(hex[2]!, 16);
    return isPrivateV4(`${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`);
  }

  return (
    /^f[cd]/.test(h) ||
    /^fe[89ab]/.test(h) ||
    h.startsWith("ff") ||
    h.startsWith("2001:db8") ||
    h.startsWith("64:ff9b")
  );
}

export function isPrivateAddress(ip: string) {
  const family = net.isIP(ip);
  if (family === 4) return isPrivateV4(ip);
  if (family === 6) return isPrivateV6(ip);
  return true;
}

const guardedLookup = ((
  hostname: string,
  options: dns.LookupOptions,
  callback: (...args: unknown[]) => void,
) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) {
      return callback(err);
    }

    const list = addrs as dns.LookupAddress[];
    if (list.length === 0 || list.some((a) => isPrivateAddress(a.address))) {
      return callback(new BlockedHostError());
    }

    if (options.all) return callback(null, list);
    return callback(null, list[0]!.address, list[0]!.family);
  });
}) as unknown as net.LookupFunction;

export const userUrlAgent = () => {
  const guardedAgent = new Agent({
    connect: {
      lookup: guardedLookup,
    },
    headersTimeout: 30000,
    bodyTimeout: 60000,
  });

  const unsafeAgent = new Agent({
    headersTimeout: 30000,
    bodyTimeout: 60000,
  });

  return config.NODE_ENV === "development" ? unsafeAgent : guardedAgent;
};
