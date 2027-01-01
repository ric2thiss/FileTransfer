# Relay File Transfer

[Open Relay](https://filetransfer-ric.vercel.app/) to share up to 20 files totaling 1 GB (1,000,000,000 bytes). Anyone with a code, URL or QR can download the files for 24 hours after upload starts. There is no end-to-end encryption. Avoid sensitive files.

## Deployment

- Vercel serves static files only. The linked GitHub main branch builds with npm run build and publishes dist. The framework preset is Other, configured by vercel.json.
- The browser transfers files directly to https://relay-transfer-api.ric2thiss.workers.dev. Cloudflare handles uploads, downloads, expiry and metadata. Deploy API changes separately using Wrangler 4 with wrangler deploy from the repository root after authenticating to the intended account.
- Share links and QR codes use the current browser origin. When changing domains, update WEB_ORIGIN in Cloudflare Worker settings (comma-separated exact origins, preserved by keep_vars) and update Google OAuth authorized JavaScript origins, homepage and privacy links. Remove retired domains. For first deployment use `wrangler deploy --var WEB_ORIGIN:https://your-domain.example`. The Worker address in scripts/build.cjs and the Vercel content security policy must match your deployment. No Google client secret belongs in this repository.
- The previous ChatGPT Sites app and R2 storage are separate. Use the original links there for pre-migration transfers. Its legacy entry point is src/worker.mjs.

## Free storage design

The production entry point is src/cloudflare.mjs. The SQLite-backed Durable Object implementation in src/infrastructure/free-store.mjs uses a catalog for atomic reservations, upload authorization, filenames, byte offsets and expiry. The browser sends up to three 8 MiB parts concurrently. Each 64 MiB segment gets a separate object using 1 MiB rows. Downloads stream only the requested file or byte range. Each segment schedules deletion with a Durable Object alarm. The catalog enforces expiry independently of cleanup.

Relay reserves up to 4 GB across 500 concurrent entries including incomplete uploads. The Workers Free account quota is shared with other projects. Storage overhead, daily request, compute, and database quotas can limit availability sooner. Free quotas are finite. This deployment does not use R2, paid Workers or Vercel Functions.

## Run the production stack locally

Use Node 22.19 or later and npm ci. In separate terminals run these commands from the repository root.

1. npx wrangler@4 dev --local --port 8787 --var WEB_ORIGIN:http://127.0.0.1:3388
2. Set RELAY_API_ORIGIN to http://127.0.0.1:8787 in the shell, run npm run build, then python -m http.server 3388 --bind 127.0.0.1 --directory dist
3. Open http://127.0.0.1:3388. A real Google sign-in requires a registered origin.

The legacy npm start command runs a local R2 simulator on port 3000 for the original Sites build.

## Testing

Run npm test for domain validation. Set BASE to the frontend URL with a trailing slash for npm run browser and npm run resume. These require Chrome. The browser test covers QR decoding, code and link access, downloads, previews and a simulated Google Drive API. The resume test interrupts a part and drops the first completion response.

For a byte-for-byte transfer test, set BASE to the Worker URL with a trailing slash and run node tests/large.cjs. It sends and retrieves 1 GB by default. Use SIZE in bytes for a smaller test. Prefer local testing to conserve hosted quotas.

## Interrupted uploads and Google Drive

For downloads over 8 MiB, browsers with an active service worker request and validate ranges before passing bytes to the browser download manager. Failed ranges are retried. The worker does not cache file contents. Browsers without service worker support use the direct Cloudflare download, which supports byte ranges and declares the response length.

To test the actual browser download against a generated file, set RELAY_TEST_RECORD to a private path such as build/test-transfer.json when running tests/large.cjs. Set RELAY_TEST_UPLOAD_ONLY=1 to stop after upload. Then set RELAY_TEST_REUSE to that path and BASE to the frontend URL and run node tests/download.cjs. Keep the record private because it holds the transfer code.

Keep the tab open and the selection unchanged. Resume upload reuses acknowledged parts. Reloading clears in-memory progress. Changing files starts a new reservation.

The optional Google drive.file permission lets recipients save individual files or all files in the current transfer after sign-in. Keep the page open until saving finishes. The browser sends file data directly to Google. Relay stores no refresh token and uses no localStorage. Copies in Drive remain until the recipient deletes them. See public/privacy.html.
