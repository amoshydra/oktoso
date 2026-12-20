#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const manifestPath = resolve("app.json");
const generatedManifestPath = resolve(".app.pack.json");
const rawHubOrigins = [
  ...(process.env.HUB_ORIGIN ? [process.env.HUB_ORIGIN] : []),
  ...(process.env.HUB_ORIGINS ? process.env.HUB_ORIGINS.split(",") : []),
]
  .map((value) => value.trim())
  .filter(Boolean);

let manifestToPack = manifestPath;

try {
  if (rawHubOrigins.length > 0) {
    const origins = [];
    for (const raw of rawHubOrigins) {
      try {
        origins.push(new URL(raw).origin);
      } catch {
        throw new Error(`HUB_ORIGIN is not a valid URL: ${raw}`);
      }
    }

    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const network = manifest.permissions?.find(
      (permission) => permission.name === "network",
    );
    if (!network) {
      throw new Error("app.json has no network permission to configure");
    }

    network.whitelist = [
      ...new Set([...origins, "http://127.0.0.1:8787"]),
    ];
    writeFileSync(
      generatedManifestPath,
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
    manifestToPack = generatedManifestPath;
    console.log(`Packing with hub origins ${origins.join(", ")}`);
  } else {
    console.warn(
      "HUB_ORIGIN is not set; packing the placeholder whitelist from app.json",
    );
  }

  const result = spawnSync("evenhub", ["pack", manifestToPack, "dist"], {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status ?? 1;
} finally {
  rmSync(generatedManifestPath, { force: true });
}
