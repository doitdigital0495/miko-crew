import { X509Certificate } from "node:crypto";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { join } from "node:path";
import { parsePairingLink } from "@shared/devices";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { createKeyIdentity } from "./identity";
import { DevicePairing } from "./pairing";
import { systemRecordSchema } from "./pairingRecords";

/**
 * An Android phone at pairing (`src/shared/contract-changes/android-system.md`):
 * it joins as a phone does, and what it said it is stays readable by a build
 * from before `android-system` (docs/saved-data-compatibility.md).
 */

const made: DevicePairing[] = [];
afterEach(() => {
  for (const pairing of made.splice(0)) pairing.dispose();
});

function pairingIn(
  dir = join(scratchDir("miko-crew-pairing-android-"), "devices"),
  androidOnly = false,
) {
  const problems: string[] = [];
  const pairing = new DevicePairing({
    dir,
    androidOnly,
    onProblem: (text) => problems.push(text),
    interfaces: () => ({}),
    ownUid: 501,
  });
  made.push(pairing);
  return { pairing, dir, problems };
}

function claimAsPixel(pairing: DevicePairing, kind: "mac" | "work") {
  const key = createKeyIdentity("Pixel");
  return pairing.claim(
    {
      code: parsePairingLink(pairing.invite({ kind }).link).code,
      kind,
      name: "Test Pixel",
      system: "android",
    },
    {
      headers: {},
      socket: {
        remoteAddress: "192.168.1.30",
        getPeerX509Certificate: () => new X509Certificate(key.cert),
      },
    } as unknown as IncomingMessage,
  );
}

/** The systems file as a build from before `android-system` parses it: strictly, without `android`. */
const olderSystemsFile = z.strictObject({
  version: z.literal(1),
  devices: z.record(
    z.string(),
    systemRecordSchema.extend({
      system: z.enum(["macos", "linux", "windows", "ios"]).optional(),
    }),
  ),
});

// INA-553's Android-only choice leaves old saved registrations readable on rollback but never sends them.
it("rejects an Apple claim without spending the link and suppresses a kept Apple address", () => {
  const { pairing: before, dir } = pairingIn();
  const socketOf = (name: string) => {
    const identity = createKeyIdentity(name);
    return {
      headers: {},
      socket: {
        remoteAddress: "192.168.1.31",
        getPeerX509Certificate: () => new X509Certificate(identity.cert),
      },
    } as unknown as IncomingMessage;
  };
  const old = before.claim(
    {
      code: parsePairingLink(before.invite({ kind: "mac" }).link).code,
      kind: "mac",
      name: "Existing iPhone",
      system: "ios",
    },
    socketOf("Existing iPhone"),
  );
  if (!old.ok) throw new Error(old.reason);
  const kept = {
    token: "0123456789abcdef".repeat(4),
    environment: "production" as const,
    grant: `1816979200.${Buffer.alloc(32, 3).toString("base64url")}`,
    key: Buffer.alloc(32, 7).toString("base64url"),
  };
  expect(before.setPush(old.grant.deviceId, kept)).toEqual({ kept: true });
  const { pairing } = pairingIn(dir, true);
  expect(pairing.list()).toMatchObject([{ id: old.grant.deviceId, system: "ios" }]);
  expect(pairing.letterBoxes()).toEqual([]);
  expect(pairing.pushTargets()).toEqual([]);
  const code = parsePairingLink(pairing.invite({ kind: "mac" }).link).code;
  expect(
    pairing.claim({ code, kind: "mac", name: "New iPhone", system: "ios" }, socketOf("New iPhone")),
  ).toMatchObject({ ok: false, refused: "kind" });
  const pixel = pairing.claim(
    { code, kind: "mac", name: "Test Pixel", system: "android" },
    socketOf("Test Pixel"),
  );
  if (!pixel.ok) throw new Error(pixel.reason);
  expect(pairing.setPush(pixel.grant.deviceId, kept)).toEqual({ kept: false });
  const fcm = { ...kept, service: "fcm" as const, token: `fcm:${"abcDEF_123-".repeat(10)}` };
  expect(pairing.setPush(pixel.grant.deviceId, fcm)).toEqual({ kept: true });
  expect(pairing.pushTargets()).toEqual([{ deviceId: pixel.grant.deviceId, registration: fcm }]);
});

describe("an Android phone at pairing", () => {
  it("joins by a link for a Mac as a view that never runs work, listed as android", () => {
    const { pairing } = pairingIn();
    expect(claimAsPixel(pairing, "mac")).toMatchObject({ ok: true, grant: { kind: "view" } });
    expect(pairing.list().map(({ name, kind, system }) => ({ name, kind, system }))).toEqual([
      { name: "Test Pixel", kind: "view", system: "android" },
    ]);
  });

  it("is refused a claim to run work, as an iPhone is, and lists nothing", () => {
    const { pairing } = pairingIn();
    expect(claimAsPixel(pairing, "work")).toMatchObject({ ok: false, refused: "kind" });
    expect(pairing.list()).toEqual([]);
  });

  // The brief's named-change path keeps older computers reading `ios` for an
  // Android phone, a build from before `android-system` among them.
  it("is kept as ios in the systems file an older build reads, and as android after a restart", () => {
    const { pairing, dir, problems } = pairingIn();
    const claim = claimAsPixel(pairing, "mac");
    if (!claim.ok) throw new Error(claim.reason);
    const id = claim.grant.deviceId;
    const saved = olderSystemsFile.parse(
      JSON.parse(readFileSync(join(dir, "systems.json"), "utf8")),
    );
    expect(saved.devices[id]?.system).toBe("ios");
    expect(JSON.parse(readFileSync(join(dir, "android.json"), "utf8"))).toEqual({
      version: 1,
      devices: [id],
    });
    expect(statSync(join(dir, "android.json")).mode & 0o777).toBe(0o600);

    const again = pairingIn(dir).pairing;
    expect(again.list()).toMatchObject([{ id, kind: "view", system: "android" }]);
    again.remove(id);
    expect(JSON.parse(readFileSync(join(dir, "android.json"), "utf8")).devices).toEqual([]);
    expect(problems).toEqual([]);
  });

  it("reads as an iPhone, still a phone, when the Android file cannot be read", () => {
    const { pairing, dir } = pairingIn();
    if (!claimAsPixel(pairing, "mac").ok) throw new Error("Test Pixel did not join");
    writeFileSync(join(dir, "android.json"), "{ not json");
    const again = pairingIn(dir);
    expect(again.pairing.list()).toMatchObject([{ kind: "view", system: "ios" }]);
    expect(again.problems).toEqual([
      "Which phones are Android phones cannot be read; each reads as an iPhone.",
    ]);
    // A later save of what each device is leaves the unreadable file as it is.
    again.pairing.remove(again.pairing.list()[0]?.id ?? "");
    expect(readFileSync(join(dir, "android.json"), "utf8")).toBe("{ not json");
  });
});
