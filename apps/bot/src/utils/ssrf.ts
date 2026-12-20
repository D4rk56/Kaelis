import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export const MAX_EXTERNAL_BODY_BYTES = 1_048_576; // 1 MB
export const EXTERNAL_FETCH_TIMEOUT_MS = 5_000; // 5s

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    num = (num << 8) | n;
  }
  return num >>> 0;
}

function isBlockedIpv4Int(num: number): boolean {
  // 0.0.0.0/8 ("this network")
  if (((num & 0xff000000) >>> 0) === 0x00000000) return true;
  // 10.0.0.0/8 (RFC1918 private)
  if (((num & 0xff000000) >>> 0) === 0x0a000000) return true;
  // 100.64.0.0/10 (CGNAT)
  if (((num & 0xffc00000) >>> 0) === 0x64400000) return true;
  // 127.0.0.0/8 (loopback)
  if (((num & 0xff000000) >>> 0) === 0x7f000000) return true;
  // 169.254.0.0/16 (link-local & cloud metadata)
  if (((num & 0xffff0000) >>> 0) === 0xa9fe0000) return true;
  // 172.16.0.0/12 (RFC1918 private)
  if (((num & 0xfff00000) >>> 0) === 0xac100000) return true;
  // 192.168.0.0/16 (RFC1918 private)
  if (((num & 0xffff0000) >>> 0) === 0xc0a80000) return true;
  // 224.0.0.0/4 multicast / 240.0.0.0/4 reserved
  if ((num >>> 28) >= 0xe) return true;
  return false;
}

function parseIpv6Hextets(ip: string): number[] | null {
  const doubleColonParts = ip.split('::');
  if (doubleColonParts.length > 2) return null;

  const parseGroups = (segment: string, isTail: boolean): number[] | null => {
    if (!segment) return [];
    const parts = segment.split(':');
    const out: number[] = [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (isTail && i === parts.length - 1 && part.includes('.')) {
        const v4 = ipv4ToInt(part);
        if (v4 === null) return null;
        out.push((v4 >>> 16) & 0xffff, v4 & 0xffff);
      } else {
        if (!/^[0-9a-f]{1,4}$/i.test(part)) return null;
        out.push(parseInt(part, 16));
      }
    }
    return out;
  };

  if (doubleColonParts.length === 1) {
    const groups = parseGroups(doubleColonParts[0], true);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseGroups(doubleColonParts[0], false);
  const right = parseGroups(doubleColonParts[1], true);
  if (!left || !right) return null;

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  return [...left, ...Array<number>(missing).fill(0), ...right];
}

export function isBlockedIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const zoneIdx = ip.indexOf('%');
  const cleanIp = zoneIdx >= 0 ? ip.slice(0, zoneIdx) : ip;

  const ipType = isIP(cleanIp);
  if (ipType === 0) return true;

  if (ipType === 4) {
    const num = ipv4ToInt(cleanIp);
    if (num === null) return true;
    return isBlockedIpv4Int(num);
  }

  const h = parseIpv6Hextets(cleanIp);
  if (!h) return true;

  // Unspecified ::
  if (h.every((v) => v === 0)) return true;

  // Loopback ::1
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0 && h[6] === 0 && h[7] === 1) {
    return true;
  }

  const tailV4 = ((h[6] << 16) | h[7]) >>> 0;

  // IPv4-compatible ::/96
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
    return isBlockedIpv4Int(tailV4);
  }

  // IPv4-mapped ::ffff:0:0/96
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0xffff) {
    return isBlockedIpv4Int(tailV4);
  }

  // IPv4-translated ::ffff:0:0:0/96
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0xffff && h[5] === 0) {
    return isBlockedIpv4Int(tailV4);
  }

  // NAT64 well-known prefix 64:ff9b::/96
  if (h[0] === 0x0064 && h[1] === 0xff9b && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
    return isBlockedIpv4Int(tailV4);
  }

  // NAT64 local-use prefix 64:ff9b:1::/48
  if (h[0] === 0x0064 && h[1] === 0xff9b && h[2] === 0x0001) {
    return true;
  }

  // 6to4 2002::/16 with embedded IPv4
  if (h[0] === 0x2002) {
    const embedded6to4 = ((h[1] << 16) | h[2]) >>> 0;
    if (isBlockedIpv4Int(embedded6to4)) return true;
  }

  // Unique local addresses fc00::/7
  if ((h[0] & 0xfe00) === 0xfc00) return true;

  // Link-local fe80::/10
  if ((h[0] & 0xffc0) === 0xfe80) return true;

  // Multicast ff00::/8
  if ((h[0] & 0xff00) === 0xff00) return true;

  // Documentation 2001:db8::/32
  if (h[0] === 0x2001 && h[1] === 0x0db8) return true;

  return false;
}

export type LookupFn = (hostname: string) => Promise<Array<{ address: string }>>;

async function defaultLookup(hostname: string): Promise<Array<{ address: string }>> {
  const results = await lookup(hostname, { all: true, verbatim: true });
  return results.map((r) => ({ address: r.address }));
}

export async function validateSafeExternalUrl(
  rawUrl: string,
  lookupFn: LookupFn = defaultLookup,
): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'URL invalide.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Seules les URLs HTTPS (https://) sont autorisées.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Les identifiants dans l’URL ne sont pas autorisés.' };
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.arpa')
  ) {
    return { ok: false, error: 'Nom d’hôte interne interdit.' };
  }

  if (isIP(hostname) !== 0) {
    if (isBlockedIpAddress(hostname)) {
      return { ok: false, error: 'Adresse IP privée, locale ou de métadonnées interdite.' };
    }
    return { ok: true, url: parsed };
  }

  try {
    const resolved = await lookupFn(hostname);
    if (resolved.length === 0) {
      return { ok: false, error: 'Impossible de résoudre le nom de domaine.' };
    }
    for (const entry of resolved) {
      if (isBlockedIpAddress(entry.address)) {
        return { ok: false, error: 'Le domaine pointe vers une adresse IP privée ou interdite.' };
      }
    }
  } catch {
    return { ok: false, error: 'Échec de résolution DNS pour cette URL.' };
  }

  return { ok: true, url: parsed };
}

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  headers?: Record<string, string>;
  lookupFn?: LookupFn;
  fetchFn?: typeof fetch;
}

export async function safeFetchExternalText(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<{ ok: true; text: string; status: number } | { ok: false; error: string }> {
  const check = await validateSafeExternalUrl(rawUrl, options.lookupFn);
  if (!check.ok) return check;

  const timeoutMs = options.timeoutMs ?? EXTERNAL_FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? MAX_EXTERNAL_BODY_BYTES;
  const fetchFn = options.fetchFn ?? fetch;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchFn(check.url.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        'User-Agent': 'KaelisBot/1.0 (+https://kaelis.local)',
        ...(options.headers ?? {}),
      },
    });

    if (res.status >= 300 && res.status < 400) {
      return { ok: false, error: 'Les redirections HTTP ne sont pas autorisées pour ce flux.' };
    }

    if (!res.ok) {
      return { ok: false, error: `Réponse HTTP invalide (${res.status}).` };
    }

    const contentLength = Number(res.headers.get('content-length') ?? '0');
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      return { ok: false, error: 'La réponse dépasse la limite de 1 Mo.' };
    }

    if (!res.body) {
      const text = await res.text();
      if (Buffer.byteLength(text, 'utf8') > maxBytes) {
        return { ok: false, error: 'La réponse dépasse la limite de 1 Mo.' };
      }
      return { ok: true, text, status: res.status };
    }

    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => null);
          return { ok: false, error: 'La réponse dépasse la limite de 1 Mo.' };
        }
        chunks.push(value);
      }
    }

    const buf = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    return { ok: true, text: buf.toString('utf8'), status: res.status };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      return { ok: false, error: 'Délai d’attente dépassé (5s).' };
    }
    return { ok: false, error: 'Erreur réseau lors de la récupération du flux.' };
  } finally {
    clearTimeout(timer);
  }
}
