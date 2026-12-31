import type { IncomingMessage } from "node:http";

import { describe, expect, it } from "vitest";

import { clientIp } from "../../src/http/httpUtils.js";
import { inOneSpelling, networkOf } from "../../src/net/ipAddress.js";

describe("the one spelling of an address", () => {
  it.each([
    ["2001:DB8::AB", "2001:db8::ab"],
    ["2001:0db8:0000:0000:0000:0000:0000:00ab", "2001:db8::ab"],
    ["0:0:0:0:0:0:0:1", "::1"],
    ["2001:db8:0:0:1:0:0:1", "2001:db8::1:0:0:1"],
    ["2001:db8:0:1:1:1:1:1", "2001:db8:0:1:1:1:1:1"],
    ["::ffff:1.2.3.4", "1.2.3.4"],
    ["::FFFF:102:304", "1.2.3.4"],
    ["0:0:0:0:0:ffff:255.255.0.1", "255.255.0.1"],
    ["1.2.3.4", "1.2.3.4"],
    ["FE80:0::1%eth0", "fe80::1%eth0"]
  ])("%s is %s", (spelt, one) => {
    expect(inOneSpelling(spelt)).toBe(one);
    expect(inOneSpelling(one)).toBe(one);
  });

  it.each([
    ["the same number on two network cards", "fe80::1%eth0", "fe80::1%eth1"],
    ["cards whose names differ in capitals", "fe80::1%eth0", "fe80::1%Eth0"],
    ["an IPv4 address and the IPv6 address with the same digits", "1.2.3.4", "::1.2.3.4"],
    ["two neighbours", "2001:db8::ab", "2001:db8::ac"]
  ])("keeps apart %s", (_, one, other) => {
    expect(inOneSpelling(one)).not.toBe(inOneSpelling(other));
  });

  it.each(["unknown", "", "Not-An-Address", "1.2.3.4:80", "[::1]"])("leaves %j, which is no address, as it is", (text) => {
    expect(inOneSpelling(text)).toBe(text);
  });
});

describe("the network an address belongs to", () => {
  it.each([
    ["203.0.113.7", "203.0.113.7"],
    ["2001:db8:0:1:1:1:1:1", "2001:db8:0:1::/64"],
    ["2001:db8::ab", "2001:db8:0:0::/64"],
    ["2001:db8:0:7::", "2001:db8:0:7::/64"],
    ["1::4:5:6:7:8", "1:0:0:4::/64"],
    ["::3:4:5:6:7:8", "0:0:3:4::/64"],
    ["fe80::1%eth0", "fe80:0:0:0::/64"],
    ["unknown", "unknown"]
  ])("%s: %s", (address, network) => {
    expect(networkOf(address)).toBe(network);
  });
});

describe("the address of a visitor", () => {
  const from = (remoteAddress: string | undefined, forwarded?: string) =>
    ({ headers: forwarded === undefined ? {} : { "x-forwarded-for": forwarded }, socket: { remoteAddress } }) as unknown as IncomingMessage;

  it("is in its one spelling, from the connection and from the proxy", () => {
    expect(clientIp(from("::ffff:203.0.113.7"), false)).toBe("203.0.113.7");
    expect(clientIp(from("::1", " 2001:DB8:0::AB , 10.0.0.1"), true)).toBe("2001:db8::ab");
    expect(clientIp(from("::1", "2001:db8::ab"), false), "the header of a stranger is not believed").toBe("::1");
    expect(clientIp(from(undefined), true)).toBe("unknown");
  });
});
