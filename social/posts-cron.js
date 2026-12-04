// cron worker: every 5 minutes, loads my bluesky posts and stores them in kv
// for posts.js. the only thing that calls my pds for posts, so the pds sees
// the same few requests however busy the site is. no fetch handler and no
// route: nothing outside can make it run. see README "posts"

import { KV_KEY, load } from "./posts-data.js";

export default {
    async scheduled(controller, env, ctx) {
        const previous = await env.POSTS.get(KV_KEY, { type: "json" }).catch(() => null);
        // throws on any pds failure, before the write: kv keeps the last good copy
        const data = await load(previous);
        await env.POSTS.put(KV_KEY, JSON.stringify(data));
    },
};
