import { build } from "esbuild";
import { spawnSync } from "node:child_process";
const {
  outputFiles: [bundle],
} = await build({
  entryPoints: ["tests/core.test.ts"],
  bundle: true,
  write: false,
  platform: "node",
  format: "cjs",
  sourcemap: "inline",
  logLevel: "warning",
});
const result = spawnSync(process.execPath, ["--enable-source-maps", "--input-type=commonjs", "-"], {
  input: bundle.contents,
  stdio: ["pipe", "inherit", "inherit"],
  env: { ...process.env, TZ: "America/New_York" },
});
process.exitCode = result.status ?? 1;
