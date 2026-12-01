import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { BlockList, isIP } from "node:net";
import { Agent, EnvHttpProxyAgent, fetch, type Dispatcher } from "undici";
import { ApiError } from "../errors.js";

/**
 * Lädt eine Rezeptseite. Der Server steht meist im Heimnetz, deshalb darf
 * ein eingefügter Link niemals interne Adressen erreichen (Router,
 * Proxmox, NAS …). Geprüft wird beim Verbindungsaufbau, also nach der
 * DNS-Auflösung und bei jeder Weiterleitung.
 */

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  ["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96],
] as const) blocked.addSubnet(net, prefix, "ipv6");

export function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return true;
  // IPv4 in IPv6 verpackt (::ffff:192.168.0.1)
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return blocked.check(mapped[1]!, "ipv4");
  return blocked.check(address, family === 4 ? "ipv4" : "ipv6");
}

const INTERNAL_SUFFIXES = [".local", ".lan", ".home", ".internal", ".localdomain", ".home.arpa", ".intranet", ".corp"];

export function assertPublicUrl(raw: string | URL): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ApiError(400, "validation_failed", "Das ist kein gültiger Link.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ApiError(400, "validation_failed", "Nur http- und https-Links werden unterstützt.");
  }
  if (url.username || url.password) {
    throw new ApiError(400, "validation_failed", "Links mit Zugangsdaten werden nicht abgerufen.");
  }
  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new ApiError(400, "validation_failed", "Nur Links ohne besonderen Port werden abgerufen.");
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    !host.includes(".") && isIP(host) === 0 ||
    INTERNAL_SUFFIXES.some((s) => host.endsWith(s)) ||
    (isIP(host) !== 0 && isPrivateAddress(host))
  ) {
    throw new ApiError(400, "validation_failed", "Interne Adressen werden aus Sicherheitsgründen nicht abgerufen.");
  }
  return url;
}

/** DNS-Auflösung, die interne Ziele verweigert (schützt auch vor DNS-Rebinding). */
export function safeLookup(
  hostname: string,
  options: object,
  callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void,
) {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, []);
    const list = addresses as LookupAddress[];
    if (list.length === 0 || list.some((a) => isPrivateAddress(a.address))) {
      const e = new Error(`Blocked internal address for ${hostname}`) as NodeJS.ErrnoException;
      e.code = "EBLOCKED";
      return callback(e, []);
    }
    if ((options as { all?: boolean }).all) return callback(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
}

export interface FetchOptions {
  /** Nur für Tests: interne Adressen erlauben. */
  allowPrivate?: boolean;
  timeoutMs?: number;
  maxBytes?: number;
}

let dispatcher: Dispatcher | undefined;
function getDispatcher(allowPrivate: boolean): Dispatcher {
  if (allowPrivate) return new Agent();
  // Hinter einem ausgehenden Proxy löst der Proxy DNS auf; dann bleibt die
  // Prüfung von Hostnamen und IP-Literalen in assertPublicUrl.
  dispatcher ??=
    process.env.HTTPS_PROXY || process.env.https_proxy
      ? new EnvHttpProxyAgent()
      : new Agent({ connect: { lookup: safeLookup as never } });
  return dispatcher;
}

const MAX_REDIRECTS = 5;

export async function fetchPage(
  input: string,
  { allowPrivate = false, timeoutMs = 10_000, maxBytes = 5 * 1024 * 1024 }: FetchOptions = {},
): Promise<{ html: string; url: string }> {
  let url = allowPrivate ? new URL(input) : assertPublicUrl(input);
  const signal = AbortSignal.timeout(timeoutMs);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let res;
    try {
      res = await fetch(url, {
        redirect: "manual",
        signal,
        dispatcher: getDispatcher(allowPrivate),
        headers: {
          "user-agent": "Mozilla/5.0 (compatible; Aislo/0.1; Rezept-Import fuer eine private Einkaufsliste)",
          accept: "text/html,application/xhtml+xml",
          "accept-language": "de-DE,de;q=0.9",
        },
      });
    } catch (err) {
      const code = (err as { cause?: { code?: string } }).cause?.code;
      if (code === "EBLOCKED") {
        throw new ApiError(400, "validation_failed", "Interne Adressen werden aus Sicherheitsgründen nicht abgerufen.");
      }
      if ((err as Error).name === "TimeoutError" || code === "UND_ERR_ABORTED") {
        throw new ApiError(502, "fetch_failed", "Die Seite hat zu lange nicht geantwortet.");
      }
      throw new ApiError(502, "fetch_failed", "Die Seite ist nicht erreichbar. Stimmt der Link?");
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      await res.body?.cancel();
      if (!location) break;
      const next = new URL(location, url);
      url = allowPrivate ? next : assertPublicUrl(next);
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new ApiError(502, "fetch_failed", `Die Seite antwortet mit Fehler ${res.status}.`);
    }
    const type = res.headers.get("content-type") ?? "";
    if (!/html|xml/i.test(type)) {
      await res.body?.cancel();
      throw new ApiError(422, "no_recipe", "Unter dem Link liegt keine Webseite.");
    }

    // Größe begrenzen, auch wenn der Server keine Content-Length schickt.
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body ?? []) {
      size += chunk.byteLength;
      if (size > maxBytes) {
        throw new ApiError(422, "no_recipe", "Die Seite ist zu groß.");
      }
      chunks.push(chunk);
    }
    return { html: Buffer.concat(chunks).toString("utf8"), url: url.toString() };
  }
  throw new ApiError(502, "fetch_failed", "Zu viele Weiterleitungen.");
}
