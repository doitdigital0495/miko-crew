import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { hostEnv } from "../../core/hostEnv";
import type { CustodySlot, SecretCustody } from "../../core/secrets/custody";
import { ProtectedSecrets } from "../../core/secrets/protected";
import { clearPasswordStore, passwordStoreCustodies } from "../reset/outside";
import { createDarwinSecretCustody, type DarwinCustodyApi } from "./darwinSecretCustody";
import { eitherNameCustody, formerName } from "./formerCustodyNames";
import { createLinuxSecretCustody, type LibsecretApi } from "./linuxSecretCustody";
import {
  nativeApprover,
  nativeSecrets,
  nativeStandbyLock,
  SECRET_APPROVER_NAMES,
  SECRET_STANDBY_NAMES,
  SECRETS_CUSTODY_NAMES,
} from "./nativeSecrets";
import { HELLO_KEY_STATUS, type WindowsHelloApi } from "./windowsHelloKey";
import { createWindowsSecretCustody, type WindowsCustodyApi } from "./windowsSecretCustody";

// Intent: INA-751, the captain's "a new release must look under the new name
// first and then the old one". 0.8.19-alpha.9006 kept every key under its
// former name; the rename left them unread.

/** One computer's password store: each item by its name and slot, as the three native stores keep them. */
const items = new Map<string, Buffer>();
/** The Windows Hello keys this PC holds, by name, each with its public half. */
const helloKeys = new Map<string, Buffer>();

const linux: LibsecretApi = {
  lookup: async (name, slot) => {
    const held = items.get(`${name}/${slot}`);
    return held ? { kind: "value", bytes: Buffer.from(held) } : { kind: "absent" };
  },
  store: async (name, slot, _label, bytes) => {
    items.set(`${name}/${slot}`, Buffer.from(bytes));
    return { kind: "stored" };
  },
  remove: async (name, slot) => (items.delete(`${name}/${slot}`) ? "removed" : "absent"),
  unlock: async () => true,
  setup: async () => undefined,
  passwordOffered: async () => false,
  openWithPassword: async () => "unavailable",
  removeSafeStorage: async () => "absent",
};
const windows: WindowsCustodyApi = {
  read: (target) => {
    const held = items.get(target);
    return held ? { error: 0, bytes: Buffer.from(held) } : { error: 1168 };
  },
  write: (target, bytes) => {
    items.set(target, Buffer.from(bytes));
    return 0;
  },
  remove: (target) => (items.delete(target) ? 0 : 1168),
};
const darwin: DarwinCustodyApi = {
  setUserInteractionAllowed: () => {},
  read: (service, account) => {
    const held = items.get(`${service}/${account}`);
    return held ? { status: 0, bytes: Buffer.from(held) } : { status: -25300 };
  },
  readOffThread: async (service, account) => darwin.read(service, account),
  write: (service, account, bytes) => {
    items.set(`${service}/${account}`, Buffer.from(bytes));
    return 0;
  },
  remove: (service, account) => (items.delete(`${service}/${account}`) ? 0 : -25300),
};
const hello: WindowsHelloApi = {
  supported: async () => true,
  open: async (name) => {
    const publicKey = helloKeys.get(name);
    return publicKey
      ? { status: HELLO_KEY_STATUS.success, publicKey }
      : { status: HELLO_KEY_STATUS.notFound };
  },
  create: async () => ({ status: HELLO_KEY_STATUS.userCanceled }),
  sign: async (name) =>
    helloKeys.has(name)
      ? { status: HELLO_KEY_STATUS.success, signature: Buffer.from(name) }
      : { status: HELLO_KEY_STATUS.notFound },
};
const confirms = { available: async () => true, confirm: async () => true };

// The native stores themselves are the only stand-ins: no test here opens one.
vi.mock("./linuxSecretCustody", async (original) => ({
  ...(await original<typeof import("./linuxSecretCustody")>()),
  loadLibsecretApi: () => linux,
}));
vi.mock("./windowsSecretCustody", async (original) => ({
  ...(await original<typeof import("./windowsSecretCustody")>()),
  loadWindowsCustodyApi: () => windows,
}));
vi.mock("./darwinSecretCustody", async (original) => ({
  ...(await original<typeof import("./darwinSecretCustody")>()),
  loadDarwinCustodyApi: () => darwin,
}));
vi.mock("./windowsHelloKey", async (original) => ({
  ...(await original<typeof import("./windowsHelloKey")>()),
  loadWindowsHelloApi: () => hello,
}));
vi.mock("./linuxFreshAuthentication", async (original) => ({
  ...(await original<typeof import("./linuxFreshAuthentication")>()),
  createLinuxFreshAuthentication: () => confirms,
}));
vi.mock("./windowsFreshAuthentication", async (original) => ({
  ...(await original<typeof import("./windowsFreshAuthentication")>()),
  createWindowsFreshAuthentication: () => confirms,
}));
vi.mock("./darwinFreshAuthentication", async (original) => ({
  ...(await original<typeof import("./darwinFreshAuthentication")>()),
  createDarwinFreshAuthentication: () => confirms,
}));

afterEach(() => {
  items.clear();
  helloKeys.clear();
  vi.unstubAllEnvs();
});

type Platform = "linux" | "win32" | "darwin";
/** The custody one version composes for one name. */
const custodyUnder = (platform: Platform, name: string): SecretCustody =>
  platform === "linux"
    ? createLinuxSecretCustody(linux, { store: name })
    : platform === "win32"
      ? createWindowsSecretCustody(windows, { name })
      : createDarwinSecretCustody(darwin, { service: name });

/** This build's Secrets on the person's own data folder, as the app composes it. */
function thisBuild(platform: Platform): SecretCustody {
  const composed = nativeSecrets({
    platform,
    choice: { kind: "flavor", flavor: "release", dir: "/data" },
    keychainFile: {
      status: async () => "unlocked",
      unlock: async () => ({ kind: "unlocked" }),
    },
  });
  if (!composed) throw new Error("no Secrets here");
  return composed.custody;
}

async function computer(platform: Platform) {
  const home = scratchDir("former-custody-names-");
  vi.stubEnv("HOME", home);
  const dir = join(home, "secrets");
  const open = (custody: SecretCustody, initialize = false) =>
    ProtectedSecrets.open({ dir, custody, environment: () => hostEnv(), initialize });
  const keep = async (custody: SecretCustody, ref: string) => {
    const owner = await open(custody, true);
    await owner.putSecret(ref, ref, Buffer.from("invented-value"), { discoverable: true });
  };
  const kept = async () => {
    const owner = await open(thisBuild(platform));
    return {
      availability: owner.availability,
      refs: (await owner.list()).map((entry) => entry.ref),
    };
  };
  return { open, keep, kept };
}

const names = (prefix: string) => [...items.keys()].filter((key) => key.startsWith(prefix));

describe.each(["linux", "win32", "darwin"] as const)("Secrets' key names on %s", (platform) => {
  it("reads a secret kept on 9006, and keeps the next one beside it", async () => {
    const { open, keep, kept } = await computer(platform);
    await keep(custodyUnder(platform, "Infinitary Secrets"), "from-9006");

    expect(await kept()).toEqual({ availability: "available", refs: ["from-9006"] });
    await keep(thisBuild(platform), "later");
    expect(names("Miko Crew")).toEqual([]);
    // 9006 still opens both, so going back a version loses nothing.
    const back = await open(custodyUnder(platform, "Infinitary Secrets"));
    expect((await back.list()).map((entry) => entry.ref).sort()).toEqual(["from-9006", "later"]);
  });

  it("reads keys made under the new name", async () => {
    const { keep, kept } = await computer(platform);
    await keep(custodyUnder(platform, "Miko Crew Secrets"), "from-9009");

    expect(await kept()).toEqual({ availability: "available", refs: ["from-9009"] });
    expect(names("Infinitary Secrets")).toEqual([]);
  });

  it("takes the new name's keys where both names hold some", async () => {
    const { keep, kept } = await computer(platform);
    // Another computer's leftover under the old name: its root opens nothing here.
    await custodyUnder(platform, "Infinitary Secrets").write("root", Buffer.alloc(32, 1));
    await keep(custodyUnder(platform, "Miko Crew Secrets"), "from-9009");

    expect(await kept()).toEqual({ availability: "available", refs: ["from-9009"] });
  });

  it("clears both names on a reset", async () => {
    vi.stubEnv("HOME", scratchDir("former-custody-reset-"));
    for (const name of ["Infinitary Secrets", "Miko Crew Secrets", "Infinitary Standby Secrets"])
      await custodyUnder(platform, name).write("root", Buffer.alloc(32, 2));

    expect(await clearPasswordStore(passwordStoreCustodies({ platform, flavor: "release" }))).toBe(
      true,
    );
    expect([...items.keys()]).toEqual([]);
  });

  it("reads the standby lock and the sign-ins key kept on 9006", async () => {
    vi.stubEnv("HOME", scratchDir("former-custody-standby-"));
    const old = custodyUnder(platform, "Infinitary Standby Secrets");
    const slots: CustodySlot[] = ["root", "post-quantum", "forge-sign-ins"];
    for (const slot of slots) await old.write(slot, Buffer.from(`9006 ${slot}`));
    const lock = nativeStandbyLock({ platform, flavor: "release", screen: async () => true });

    for (const slot of slots) {
      const read = await lock?.custody.read(slot);
      expect(read?.kind === "value" && read.bytes.toString()).toBe(`9006 ${slot}`);
    }
  });
});

// Intent: INA-802, 1 January 2027: a store that did not answer one look was read as holding no key
// under the former name, and a new key was then kept beside the old one.
describe("a store that answers one look neither way", () => {
  function silentOnce() {
    let silent = false;
    const make = (name: string): SecretCustody => {
      const custody = custodyUnder("linux", name);
      return {
        ...custody,
        read: async (slot, leave) => {
          if (!silent) return custody.read(slot, leave);
          silent = false;
          return { kind: "unavailable" };
        },
      };
    };
    return {
      custody: eitherNameCustody("Miko Crew Secrets", make),
      next: () => {
        silent = true;
      },
    };
  }

  it.each(["root", "forge-sign-ins"] as const)(
    "is never taken to hold no %s key: no read calls it absent and no write goes beside it",
    async (slot) => {
      await custodyUnder("linux", "Infinitary Secrets").write(slot, Buffer.from("kept on 9006"));
      const { custody, next } = silentOnce();

      next();
      expect(await custody.read(slot)).toEqual({ kind: "unavailable" });
      next();
      expect(await custody.write(slot, Buffer.from("a new key"))).toBe("unavailable");

      expect(names("Miko Crew")).toEqual([]);
      const read = await custody.read(slot);
      expect(read.kind === "value" && read.bytes.toString()).toBe("kept on 9006");
    },
  );
});

it("knows the former name of every name the app keeps keys under", () => {
  const sets = [SECRETS_CUSTODY_NAMES, SECRET_APPROVER_NAMES, SECRET_STANDBY_NAMES];
  expect(sets.flatMap(({ release, dev }) => [release, dev]).map(formerName)).toEqual([
    "Infinitary Secrets",
    "Infinitary Secrets (development)",
    "Infinitary Secret Approvals",
    "Infinitary Secret Approvals (development)",
    "Infinitary Standby Secrets",
    "Infinitary Standby Secrets (development)",
  ]);
});

describe("Secret Approvals' key names", () => {
  const approver = (platform: Platform) =>
    nativeApprover({ platform, choice: { kind: "flavor", flavor: "release", dir: "/data" } });

  it("reads a Mac's approval key kept on 9006", async () => {
    await custodyUnder("darwin", "Infinitary Secret Approvals").write(
      "root",
      Buffer.from("9006 approval key"),
    );
    const mac = approver("darwin");
    const read = mac && "custody" in mac ? await mac.custody.read("root") : undefined;
    expect(read?.kind === "value" && read.bytes.toString()).toBe("9006 approval key");
  });

  const hold = async (name: string, device: string) => {
    await custodyUnder("win32", name).write("root", Buffer.from(JSON.stringify({ device })));
    const { generateKeyPairSync } = await import("node:crypto");
    const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    helloKeys.set(name, publicKey.export({ format: "der", type: "spki" }));
  };
  const signer = () => {
    const pc = approver("win32");
    if (!pc || !("signer" in pc)) throw new Error("no Windows signer");
    return pc.signer;
  };

  it("keeps a Windows PC approving with the key it enrolled on 9006", async () => {
    await hold("Infinitary Secret Approvals", "enrolled-on-9006");

    expect((await signer().read())?.device).toBe("enrolled-on-9006");
    expect(await signer().sign("a decision", "why")).toBe(
      Buffer.from("Infinitary Secret Approvals").toString("base64"),
    );
  });

  // The PC may have waited for the update, or been set up again first on 9009.
  it("takes the key a Windows PC enrolled again under the new name", async () => {
    await hold("Infinitary Secret Approvals", "enrolled-on-9006");
    await hold("Miko Crew Secret Approvals", "enrolled-on-9009");

    expect((await signer().read())?.device).toBe("enrolled-on-9009");
    expect(await signer().sign("a decision", "why")).toBe(
      Buffer.from("Miko Crew Secret Approvals").toString("base64"),
    );
  });

  it("never pairs one name's device id with the other name's Windows Hello key", async () => {
    // A setup on 9009 that stopped after Windows Hello made its key, before the item was kept.
    await hold("Infinitary Secret Approvals", "enrolled-on-9006");
    await hold("Miko Crew Secret Approvals", "never-kept");
    items.delete("Miko Crew Secret Approvals/root");
    expect((await signer().read())?.device).toBe("enrolled-on-9006");
    expect(await signer().sign("a decision", "why")).toBe(
      Buffer.from("Infinitary Secret Approvals").toString("base64"),
    );

    // The new item with its Windows Hello key gone: no key, never the older one.
    await hold("Miko Crew Secret Approvals", "enrolled-on-9009");
    helloKeys.delete("Miko Crew Secret Approvals");
    expect(await signer().read()).toBeNull();
  });
});
