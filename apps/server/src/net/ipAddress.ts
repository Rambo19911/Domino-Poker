import { isIPv6 } from "node:net";

/** An IPv4 address in the clothes of an IPv6 one, as `URL` writes it: `::ffff:102:304` is 1.2.3.4. */
const IPV4_AS_IPV6 = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/u;

/**
 * The one spelling of an address: an IPv6 address has many (`2001:DB8::AB`, `2001:db8:0:0:0:0:0:ab`), and addresses are
 * compared as text. Small letters, the longest row of zeros left out, IPv4 as IPv4. The network card behind a `%`
 * stays: on another card the same number is another computer. What is no address stays as it is.
 */
export function inOneSpelling(ip: string): string {
  if (!isIPv6(ip)) return ip;
  const [number = "", card] = ip.split("%");
  const short = new URL(`http://[${number}]`).hostname.slice(1, -1);
  if (card !== undefined) return `${short}%${card}`;
  const [, high, low] = IPV4_AS_IPV6.exec(short) ?? [];
  if (high === undefined || low === undefined) return short;
  return [high, low].map((half) => parseInt(half, 16)).flatMap((half) => [half >> 8, half & 255]).join(".");
}
