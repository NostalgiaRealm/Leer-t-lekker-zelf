# Host the browser game on your own website

The browser game is a folder of static files. [Build it](building.md) with `node tools/public-build/build.mjs stage --web` and upload the whole of `dist/web/runtime/` to your web server. It contains the launcher, all 541 editions, the WebAssembly modules, the worker scripts and all game data, about 40 GB in 1,842 files. It needs no database, server code or connection to the maintainer's site.

## Where to put it

Upload the contents of `runtime/` to the root of a domain or to any subdirectory, for example `https://example.org/learningland/`. All game paths are relative, so no base path setting is needed. Redirect the subdirectory without a trailing slash to the one with it.

The web server must be able to read every file. A build made with a restrictive umask has private files; run `chmod -R a+rX dist/web/runtime` before uploading, or make sure your upload tool sets readable permissions.

Upload each new version as a complete folder. Switch to it in one step, for example by renaming the folders or changing a symbolic link. Never mix files from two versions. The data packs in `content/packs/` are named by their SHA-256 and can be shared between versions.

## Server settings

- **HTTPS.** The game needs cross-origin isolation, which browsers only allow on HTTPS (and on `localhost`).
- **Headers on every response from the game folder:** `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp` and `Cross-Origin-Resource-Policy: same-origin`.
- **Content types:** `application/wasm` for `.wasm`, `text/javascript` for `.js`, `application/json` for `.json`, `text/html` for `.html`, `text/css` for `.css`, `image/svg+xml` for `.svg`, `font/otf` for `.otf` and `application/octet-stream` for `.llp` and `.bin`.
- **Byte ranges.** The game reads the packs in `content/packs/*.llp` (up to 384 MiB each) with single `Range` requests and expects `206 Partial Content` with a matching `Content-Range`. A server without range support sends each whole pack instead. The game still works then, but loading becomes far too slow to play.
- **Compression.** Do not compress `.llp` files. They are already compressed, and compression breaks their byte ranges. You may compress `.js`, `.json`, `.css`, `.svg`, `.html` and `.wasm`.
- **Caching.** `Cache-Control: no-cache` on the whole folder is safe: browsers revalidate and reuse unchanged files. The pack names change with their content, so `content/packs/` may also be served with a long `max-age` and `immutable`.

## Example: nginx

This is adapted from the official site's configuration. nginx answers range requests for static files by itself.

```nginx
location = /learningland {
    return 301 /learningland/$is_args$args;
}
location ~ ^/learningland/(?:\.|.*/\.) {
    return 404;
}
location /learningland/ {
    alias /var/www/learningland/current/;
    index index.html;
    try_files $uri $uri/ =404;
    types {
        text/html html; text/css css; text/javascript js; application/json json;
        application/wasm wasm; image/svg+xml svg; font/otf otf; text/plain txt;
        application/octet-stream llp bin;
    }
    add_header Cache-Control "no-cache" always;
    add_header Cross-Origin-Opener-Policy same-origin always;
    add_header Cross-Origin-Embedder-Policy require-corp always;
    add_header Cross-Origin-Resource-Policy same-origin always;
    gzip on;
    gzip_types application/json text/javascript text/css image/svg+xml application/wasm;
}
```

Point `alias` at the folder that holds `index.html`. Before each release this configuration serves a fresh public build from a separate origin in a clean browser profile. The result is part of the build record linked from the release notes.

## Request limits

Some hosts refuse requests above a set rate with `429 Too Many Requests` or `503 Service Unavailable`. The game handles this. All downloads share one gate: a refusal pauses every download until the server's `Retry-After` has passed (at most 60 seconds per wait), or for 1, 2, 4, 8, 16 and 30 seconds without it. The player sees "Waiting for the server…" in their language. If eight attempts fail, the game names the file and the status and offers Retry, keeping the game and its progress where they were. Error pages are never stored or decoded as game data.

A cold start of Dutch issue 1, from an empty cache to the first playable screen, makes 150 requests (28 of them for the launcher). Opening a second issue makes about 120 more. With a low limit the game still starts, but loading takes longer. If you control the server, raise or remove the limit for the game folder.

How each kind of request recovers from a refusal:

- **Game data, profiles, catalogue, decoders and compiled modules** go through the shared gate described above, in the page and in the game worker.
- **The launcher's scripts and style sheet** load before the gate exists. `web/boot.js` checks them and, after a refusal, reloads the launcher after 1, 2, 4, 8, 16 and 30 seconds, showing "Waiting for the server…".
- **The game worker's own scripts** are loaded by the browser. If one is refused, the launcher starts a fresh worker after the same pauses.
- **`index.html`, `web/boot.js`, the icons, pictures and the font** are not retried. A refused picture or font only changes the look of the launcher. If `index.html` or `web/boot.js` is refused, the browser shows the server's error page; reloading the page tries again.

The [request-limit test](../evidence/request-limits.json) ran these cases against a local server with a simulated limit of 30 requests per 10 seconds (429 without and with `Retry-After`, 503 with an HTTP date), with everything refused during loading and during play, and without range support.
