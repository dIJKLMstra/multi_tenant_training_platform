// Run only this task with the project's nvm installation when the shell is too old.
const { existsSync, readFileSync } = require("node:fs");
const { homedir } = require("node:os");
const { join, delimiter } = require("node:path");
const { spawnSync } = require("node:child_process");

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  const version = readFileSync(join(__dirname, "../.nvmrc"), "utf8").trim();
  const nvm = process.env.NVM_DIR || join(homedir(), ".nvm");
  const bin = join(nvm, "versions", "node", "v" + version, "bin");
  if (!existsSync(join(bin, "node"))) {
    console.error(
      "Found " +
        process.version +
        ". This project needs Node.js >=22.13.0. " +
        "Install Node.js " +
        version +
        " or run 'nvm install && nvm use' in the project directory.",
    );
    process.exit(1);
  }
  console.log(
    "Using project Node.js " + version + " instead of " + process.version,
  );
  process.env.PATH = bin + delimiter + process.env.PATH;
}

// The command is a fixed package.json script. Pass extra CLI arguments separately.
const [command, ...args] = process.argv.slice(2);
const child =
  process.platform === "win32"
    ? spawnSync(command, args, { shell: true, stdio: "inherit" })
    : spawnSync("/bin/sh", ["-c", command + ' "$@"', "task", ...args], {
        stdio: "inherit",
      });
if (child.error) throw child.error;
process.exitCode = child.status ?? 1;
