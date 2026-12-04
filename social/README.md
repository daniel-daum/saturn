# social

likes and comments. everything for them lives in this folder, and none of it is served as a file.

## files

| file | what it does |
| --- | --- |
| `lib.js` | shared by everything: which pages are allowed, hashing, the html that gets written into a page |
| `functions/_middleware.js` | runs before a page is served and fills its `data-social` section from d1 |
| `functions/api/like.js` | the like button posts here |
| `functions/api/moderate.js` | the approve/delete page linked from new-comment emails |
| `functions/projects/` | not social: `/projects/` is showcase at code.danieldaum.net, redirected or proxied |
| `posts.js` | not social: my bluesky posts on `/`, `/blog/` and `/posts/`, read from kv, called from `_middleware.js`. see [posts](#posts) |
| `posts-data.js` | loads my posts from my pds and the appview. used by the cron worker and `posts-refresh.mjs` |
| `posts-cron.js` | cron worker: every 5 minutes, loads the posts and writes them to kv |
| `posts-refresh.mjs` | the same, once, from my machine (`mise run social-posts-refresh`) |
| `email.js` | email worker: turns mail sent to `reply@replies.danieldaum.net` into comments |
| `schema.sql` | the d1 tables: `Likes`, `LikeVoters`, `Comments` |
| `wrangler.toml` | pages config (d1 and kv bindings) |
| `email.toml` | email worker config (d1 + send-email bindings) |
| `posts-cron.toml` | posts cron worker config (cron trigger + kv binding) |
| `/_routes.json` | at the site root, because pages only reads it there. the paths the functions run on |

## how it works

**a page.** a visitor opens `/now/sep-2026/`. the path is in `_routes.json`, so `_middleware.js` runs. it finds `<section data-social>`, reads the like count and approved comments from d1, and writes them in. if anything fails, the page shows its fallback text ("likes and comments unavailable").

**a like.** the heart is a plain form (no js) that posts the page path to `/api/like`. the visitor is identified by a hash of ip + browser + today's date, so they get one like per page per day. the hash can't be reversed and is deleted after two days. a second like the same day does nothing.

**a comment.** "comment by email" opens a mailto with the post's url as the subject. cloudflare email routing hands the mail to `email.js`, which:

1. drops it if it fails dkim/spf, or if 20 comments already came in during the last hour (site-wide)
2. bounces it if the subject isn't a real post, the `name:` line is missing, or it's empty, too long, or has more than 2 links
3. cuts off quoted replies and signatures, then saves the name, comment, page and time. the sender's address is never saved
4. comments without links go live straight away. ones with a link wait for approval
5. emails me the comment with a signed link to `/api/moderate`

**moderating.** the link opens a page with approve/delete buttons. deleting removes the comment and its replies. replying to the notification email posts my answer under that comment, marked "author".

**replies** nest one level deep. a reply to a reply goes under the same top comment.

## adding likes and comments to a page

put this at the end of the post, inside `<article>` if it has one. the template already has it:

```html
<section class="post-social" id="comments" data-social aria-label="likes and comments">
    <p class="meta">likes and comments unavailable</p>
</section>
```

this works on `/about/`, `/now/<slug>/` and `/blog/<slug>/`. `/projects/` is showcase (`functions/projects/`), so it has none. take the section out and the page has none.

`/now/` is a copy of the newest edition, so it points at that edition: `data-social="/now/<slug>/"`. update it with each new now post. comments always go on the edition, never on `/now/`.

### a new kind of page (e.g. `/books/<slug>/`)

1. add it to `isLikeable()` in `lib.js`: `(blog|now)` → `(blog|now|books)`
2. add `"/books/*"` to `/_routes.json`. every path in there runs a function and isn't cached, so keep it narrow
3. add the section to the pages
4. `mise run social-email`: the worker uses `isLikeable()` too, so it rejects comments for the new pages until it's redeployed

## posts

my bluesky posts and reposts, newest first, replies left out:

| page | `data-posts` | shows |
| --- | --- | --- |
| `/` | `3` | the newest 3 |
| `/blog/` | `highlight` | the newest one as a card |
| `/posts/` | `all` | every post, each with an id so `/posts/#<rkey>` links to it |

which posts exist comes from my pds (`home.daum.dev`); bluesky's appview fills in the rest: reposted and quoted text, and image thumbnails, which load from `cdn.bsky.app`.

**the flow:**

1. every 5 minutes the cron worker (`posts-cron.js`, worker `saturn-posts-cron`) loads every post: `listRecords` on my pds for posts, then reposts, one page at a time, then `getPosts` on the appview. the whole load has an 8 s timeout. a post the appview doesn't return keeps its view from the copy already in kv, so an appview outage doesn't change the site
2. it writes `{ fetchedAt, items }` to the kv namespace `saturn-posts`, key `posts:v2`. if the pds fails or times out it writes nothing, so kv keeps the last good copy
3. on a page, `_middleware.js` hands the pages in `POST_PAGES` to `posts.js`, which reads kv (each isolate keeps its read for 30 s) and writes each `[data-posts]`. whatever is inside the element in the html is the fallback, kept if kv is empty or can't be read, or if its copy is more than 2 days old (the pds has been down that long)

**a page never calls my pds or the appview.** the pds sees about 4 requests every 5 minutes whatever the traffic. the version before refreshed from the request path on every stale hit with nothing stopping parallel refreshes, and on 2026-12-04 ~400 requests in a few seconds sent ~1,650 to the pds and used up its postgres connections.

- it runs on those three pages only. every other page and file is served straight from pages, no function (`/_routes.json`)
- no js in the browser. images are lazy, sized thumbnails

**changing it:** the pds, appview, timeout and `KV_KEY` are at the top of `posts-data.js`, `MEMO` and `MAX_AGE` at the top of `posts.js`; bump `KV_KEY` when the shape of the stored data changes, then redeploy the worker (`mise run social-posts`), refresh (`mise run social-posts-refresh`) and push. a change to `posts-data.js` needs the worker redeployed. a new page needs its path in `POST_PAGES` and `/_routes.json`. pages with images need `https://cdn.bsky.app` (and `https://video.bsky.app` for video thumbnails) in their `img-src`.

**a new post now:** `mise run social-posts-refresh` loads the posts from this machine and writes them to kv (needs `wrangler login`). otherwise it shows within 5 minutes, plus up to 30 s for the memo and about a minute for kv to reach every location.

**locally:** `mise run serve` doesn't run functions, so it shows the fallback. `mise run social-dev` uses a local, empty kv, so it shows the fallback too; to see real posts there, copy them in: `wrangler kv key get posts:v2 --binding POSTS --remote > /tmp/posts.json && wrangler kv key put posts:v2 --path /tmp/posts.json --binding POSTS --local`.

## deploying

- **functions:** automatic. on every push, ci (`.gitea/workflows/deploy.yaml`) runs wrangler from this folder
- **email worker:** `mise run social-email`, only when `email.js`, `lib.js` or `email.toml` change
- **posts cron worker:** `mise run social-posts`, only when `posts-cron.js`, `posts-data.js` or `posts-cron.toml` change. `mise run social-posts-refresh` runs it once by hand
- **kv namespace** (once): `wrangler kv namespace create saturn-posts`, then put the id it prints in both `wrangler.toml` and `posts-cron.toml`
- **secret:** `SOCIAL_SECRET` signs moderation links and like hashes. it's set on both the pages project and the worker:
  - `wrangler pages secret put SOCIAL_SECRET --project-name saturn`
  - `wrangler secret put SOCIAL_SECRET -c email.toml`

## locally

1. `echo 'SOCIAL_SECRET=anything' > .dev.vars` in this folder (gitignored)
2. `mise run social-dev`, then open localhost:8788

this uses a local, empty d1 in `.wrangler/`. comments can't be tested locally, but likes and the moderate page can.

## looking at the data

run these from this folder:

```
wrangler d1 execute saturn-social --remote --command "SELECT page, count FROM Likes"
wrangler d1 execute saturn-social --remote --command "SELECT id, page, name, approved FROM Comments ORDER BY created_at DESC LIMIT 10"
wrangler tail saturn-replies-inbound   # live worker logs, for when an email doesn't show up
```

to take a comment down without the email: `DELETE FROM Comments WHERE id = '...' OR parent = '...'`.
