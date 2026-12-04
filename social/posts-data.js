// loading my bluesky posts. shared by the cron worker (posts-cron.js), which
// is the only thing that fetches them and stores them in kv, and the pages
// function (posts.js), which only reads kv and renders. see README "posts"

export const PDS = "https://home.daum.dev";
export const DID = "did:plc:e3z5gj5iyuwgqao562bo4bdf";
export const HANDLE = "daum.dev";
export const APPVIEW = "https://public.api.bsky.app";

// kv holds { fetchedAt, items } under this key. bump it when the shape changes
export const KV_KEY = "posts:v2";

const FETCH_TIMEOUT = 8000; // ms, one whole load
const USER_AGENT = "danieldaum.net-posts/1.0 (+https://danieldaum.net)";

// { fetchedAt, items } or throws. the caller stores it only if this returns.
// `previous` is what kv held: a post the appview didn't return this time keeps
// its view from there, so an appview outage doesn't change the site
export async function load(previous) {
    const items = await loadItems(AbortSignal.timeout(FETCH_TIMEOUT));
    const old = new Map();
    for (const item of Array.isArray(previous?.items) ? previous.items : []) {
        if (item?.view) old.set(item.uri, item.view);
    }
    for (const item of items) item.view ??= old.get(item.uri);
    return { fetchedAt: new Date().toISOString(), items };
}

// every post and repost, newest first, each with the appview's copy of the
// post (`view`, missing if the appview failed). throws if the pds can't be read.
// one request to the pds at a time
async function loadItems(signal) {
    const posts = await listRecords("app.bsky.feed.post", signal);
    const reposts = await listRecords("app.bsky.feed.repost", signal);

    const items = [
        ...posts
            .filter((r) => typeof r.value?.text === "string" && !r.value.reply)
            .map((r) => ({ rkey: rkeyOf(r.uri), uri: r.uri, createdAt: r.value.createdAt, record: r.value })),
        ...reposts
            .filter((r) => typeof r.value?.subject?.uri === "string")
            .map((r) => ({ rkey: rkeyOf(r.uri), uri: r.value.subject.uri, createdAt: r.value.createdAt, repost: true })),
    ].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    const views = await getPosts(items.map((i) => i.uri), signal);
    for (const item of items) item.view = views.get(item.uri);
    return items;
}

// every page in turn, never two at once
async function listRecords(collection, signal) {
    const records = [];
    let cursor;
    do {
        const url = new URL("/xrpc/com.atproto.repo.listRecords", PDS);
        url.searchParams.set("repo", DID);
        url.searchParams.set("collection", collection);
        url.searchParams.set("limit", "100");
        if (cursor) url.searchParams.set("cursor", cursor);
        const res = await get(url, signal);
        if (!res.ok) throw new Error(`listRecords ${collection}: ${res.status}`);
        const page = await res.json();
        records.push(...(page.records ?? []));
        cursor = page.records?.length ? page.cursor : undefined;
    } while (cursor);
    return records;
}

// the appview's hydrated copy of each post, by uri, 25 per call. whatever
// it returned before failing
async function getPosts(uris, signal) {
    const views = new Map();
    try {
        for (let i = 0; i < uris.length; i += 25) {
            const url = new URL("/xrpc/app.bsky.feed.getPosts", APPVIEW);
            for (const uri of uris.slice(i, i + 25)) url.searchParams.append("uris", uri);
            const res = await get(url, signal);
            if (!res.ok) break;
            for (const view of (await res.json()).posts ?? []) views.set(view.uri, view);
        }
    } catch {}
    return views;
}

function get(url, signal) {
    return fetch(url, { signal, headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
}

function rkeyOf(uri) {
    return uri.split("/").pop();
}
