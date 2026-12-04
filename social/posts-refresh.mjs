// `mise run social-posts-refresh`: what the cron worker does, once, from
// this machine. to seed kv after creating it, or to show a new post now.
// writes with wrangler, so it needs `wrangler login`. on any pds failure
// it exits before writing and kv keeps what it had

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KV_KEY, load } from "./posts-data.js";

const kv = ["--binding", "POSTS", "-c", "posts-cron.toml", "--remote"];

// what kv holds now, for the appview views. none is fine
let previous = null;
try {
    previous = JSON.parse(execFileSync("wrangler", ["kv", "key", "get", KV_KEY, ...kv], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
} catch {}

const data = await load(previous);
console.log(`loaded ${data.items.length} posts`);

const dir = mkdtempSync(join(tmpdir(), "posts-"));
try {
    const file = join(dir, "posts.json");
    writeFileSync(file, JSON.stringify(data));
    execFileSync(
        "wrangler",
        ["kv", "key", "put", KV_KEY, "--path", file, ...kv],
        { stdio: "inherit" },
    );
} finally {
    rmSync(dir, { recursive: true, force: true });
}
