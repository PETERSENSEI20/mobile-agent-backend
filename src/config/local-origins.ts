import { hostname, networkInterfaces } from 'node:os';

type LocalInterfaces = Record<string, readonly { family: string; address: string; internal: boolean }[] | undefined>;

function isPrivateIPv4(address: string): boolean {
  const parts = address.split('.');
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return false;
  const [first, second] = parts.map(Number);
  return first === 10 || (first === 192 && second === 168) || (first === 172 && second >= 16 && second <= 31);
}

/** Exact origins for this PC, rather than a wildcard for every LAN website. */
export function localFrontendOrigins(interfaces: LocalInterfaces = networkInterfaces(), computerName = hostname()): string[] {
  const origins = new Set<string>();
  if (/^[a-z0-9-]+$/i.test(computerName)) {
    origins.add(`http://${computerName}:8080`);
    origins.add(`http://${computerName}.local:8080`);
  }
  for (const addresses of Object.values(interfaces)) {
    for (const entry of addresses ?? []) {
      if (entry.family === 'IPv4' && !entry.internal && isPrivateIPv4(entry.address)) origins.add(`http://${entry.address}:8080`);
    }
  }
  return [...origins];
}
