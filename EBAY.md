# eBay production key and the Cloudflare tunnel

eBay will not enable a production key until it can reach a public HTTPS endpoint for marketplace account deletion. The handler lives at `GET` and `POST /api/ebay/account-deletion` (`backend/src/external/ebay-deletion.ts`). The local backend is only on `http://localhost:5050`, so a Cloudflare quick tunnel publishes it while you save the endpoint in the developer portal.

These tunnels are temporary. The `https://….trycloudflare.com` hostname is new every time you start `cloudflared`. Restarting the Deckflip backend does not change it. Restarting the tunnel does, and the old URL stops working.

Official eBay guide: [Marketplace user account deletion](https://developer.ebay.com/develop/guides-v2/marketplace-user-account-deletion/marketplace-user-account-deletion).

## 1. Start the backend

From the repo root, with `backend/.env` filled in:

```bash
npm run dev
```

Leave this running. The tunnel forwards to port **5050**.

## 2. Start a temporary tunnel

Install the client once:

```bash
brew install cloudflared
```

In a second terminal:

```bash
cloudflared tunnel --url http://localhost:5050
```

The log prints a line like:

```text
https://random-words-here.trycloudflare.com
```

That hostname is only the tunnel. The endpoint eBay must call is the hostname plus the route:

```text
https://random-words-here.trycloudflare.com/api/ebay/account-deletion
```

Leave this terminal open until eBay has accepted the endpoint. Closing it, or running the command again, throws the hostname away.

## 3. Put the same values in `backend/.env`

```env
EBAY_CLIENT_ID=your-production-app-id
EBAY_CLIENT_SECRET=your-production-cert-id
EBAY_VERIFICATION_TOKEN=a-token-you-make-up-32-to-80-chars
EBAY_DELETION_ENDPOINT=https://random-words-here.trycloudflare.com/api/ebay/account-deletion
```

`EBAY_VERIFICATION_TOKEN` is a string you invent. eBay requires 32 to 80 characters, using letters, numbers, `_`, and `-`.

`EBAY_DELETION_ENDPOINT` must be the full URL, character for character, with no trailing slash and no extra characters on the path.

`backend/.env` is gitignored. Do not commit it.

Restart the backend (`Ctrl+C`, then `npm run dev`) so it reloads `.env`. Leave the `cloudflared` terminal alone.

## 4. Paste the same URL and token in the eBay developer portal

1. Open [Application Keys](https://developer.ebay.com/my/keys).
2. On the **Production** keyset, open **Notifications** (Alerts & Notifications).
3. Find **Marketplace account deletion**.
4. Endpoint: the same URL as `EBAY_DELETION_ENDPOINT`.
5. Verification token: the same string as `EBAY_VERIFICATION_TOKEN`.
6. Save.

Saving sends `GET /api/ebay/account-deletion?challenge_code=…` through the tunnel. The backend answers with a SHA-256 of `challenge_code` + verification token + the exact endpoint URL. All three have to match what you typed in the portal, or validation fails.

After it succeeds, eBay can send `POST /api/ebay/account-deletion` when a member asks eBay to delete their data. Deckflip does not store eBay accounts, so that route only acknowledges the request.

## When you need a new tunnel

Start `cloudflared tunnel --url http://localhost:5050` again, copy the new `https://….trycloudflare.com` host, and update both places:

- `EBAY_DELETION_ENDPOINT` in `backend/.env`, then restart `npm run dev`
- the endpoint field on the production keyset’s Marketplace account deletion page

Use the new URL in both places before you click Save. The verification token can stay the same.
