const PACKAGES = {
  tokens: [],
  brand: [],
  ui: ["tokens", "brand"],
  i18n: [],
  core: [],
  protocol: ["core"],
  crypto: ["core", "protocol"],
  platform: ["core"],
  client: ["core", "protocol", "crypto", "platform"],
  features: ["client", "platform", "core", "ui", "i18n"],
  testing: ["core", "protocol", "crypto", "platform"],
  "config-typescript": [],
};

const CLIENT_APP = [
  "features",
  "client",
  "platform",
  "crypto",
  "protocol",
  "core",
  "ui",
  "tokens",
  "brand",
  "i18n",
];

const APPS = {
  desktop: CLIENT_APP,
  android: CLIENT_APP,
  web: CLIENT_APP,
  // Only "@sharely/crypto/seal". biome.json forbids the main entry, which can decrypt.
  relay: ["core", "protocol", "crypto"],
  landing: ["ui", "tokens", "brand", "i18n"],
  storybook: ["features", "client", "platform", "core", "ui", "tokens", "brand", "i18n"],
};

const TOOLS = {
  admin: ["core"],
  // Only its capture script reads the texts.
  device: ["client", "platform", "core", "i18n"],
};

/** The table in docs/architecture/packages.md. Change both together. */
export const ALLOWED = Object.fromEntries(
  Object.entries({ ...PACKAGES, ...APPS, ...TOOLS }).map(([name, allowed]) => [
    `@sharely/${name}`,
    allowed.map((dependency) => `@sharely/${dependency}`),
  ]),
);

/** Never part of what an app ships. The scripts of the relay use the Cloudflare access of `admin`. */
const DEV_ONLY = new Set(["@sharely/admin", "@sharely/config-typescript", "@sharely/testing"]);

/** Returns one message for each internal dependency that the table does not allow. */
export function findViolations(manifests) {
  return manifests.flatMap((manifest) => {
    const allowed = ALLOWED[manifest.name];
    if (!allowed) return [`${manifest.name}: not listed in scripts/dependency-rules.mjs`];
    const { devDependencies, dependencies, peerDependencies, optionalDependencies } = manifest;
    const internal = (group) =>
      Object.keys(group ?? {}).filter((name) => name.startsWith("@sharely/"));
    const forbidden = [
      ...internal({ ...dependencies, ...peerDependencies, ...optionalDependencies }).filter(
        (name) => !allowed.includes(name),
      ),
      ...internal(devDependencies).filter((name) => !allowed.includes(name) && !DEV_ONLY.has(name)),
    ];
    return forbidden.map((name) => `${manifest.name} must not depend on ${name}`);
  });
}
