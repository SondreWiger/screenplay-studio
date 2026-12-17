# One Pro on every device

Rule 5 of 4.0: sign in once, buy Pro once (web, App Store or Google Play), and it
works everywhere. Pro is the production layer (lock, coloured revisions, sides,
watermarks); writing is free on every device.

## How it works

- A store purchase is a normal `subscriptions` row with `payment_method`
  `app_store` or `google_play` and `store_transaction_id` (Apple
  `originalTransactionId`, Google purchase token). Everything that already reads
  Pro (`profiles.is_pro`, `/api/cron/expire-pro`, `sps_project_has_pro`) works
  unchanged. Migration: `supabase/migrations/20261215120000_store_purchases.sql`.
- Only the server writes these rows, through `sps_apply_store_purchase` (service
  role only), after it has verified the purchase itself:
  - Apple: `src/lib/store/apple.ts` checks the JWS chain up to Apple Root CA - G3
    (pinned by SHA-256), the App Store marker extensions, and the ES256 signature.
  - Google: `src/lib/store/google.ts` asks `purchases.subscriptionsv2.get` with a
    service account and acknowledges new purchases (Google refunds
    unacknowledged ones after 3 days).
- Purchases carry the account id (`appAccountToken` on iOS,
  `obfuscatedAccountId` on Android). A purchase can never unlock a second account.
- Out-of-order notifications never shorten a live period.

| Route | Who calls it |
| --- | --- |
| `POST /api/store/apple { signedTransaction }` | iPhone/iPad app after a purchase or restore |
| `POST /api/store/google { purchaseToken }` | Android app after a purchase or restore |
| `POST /api/webhooks/app-store` | App Store Server Notifications V2 |
| `POST /api/webhooks/google-play?token=…` | Play real-time developer notifications (Pub/Sub push) |
| `GET /api/pro/status` | Every app: `{ pro, until, renews, source, manageUrl }` |

## Setup (Sondre)

1. Run the migration `20261215120000_store_purchases.sql`.
2. App Store Connect → Screenplay Studio → Subscriptions: one group "Pro" with
   `no.northem.screenplaystudio.pro.monthly` and `no.northem.screenplaystudio.pro.yearly`.
   App Information → App Store Server Notifications: Version 2, production and
   sandbox URL `https://screenplaystudio.fun/api/webhooks/app-store`.
3. Google Play Console (late March): subscription product `pro` with monthly and
   yearly base plans. Create a service account in Google Cloud, invite it in Play
   Console → Users and permissions with "View financial data" and "Manage orders and
   subscriptions", and put its JSON in `GOOGLE_PLAY_SERVICE_ACCOUNT` on Vercel.
   Monetization setup → Real-time developer notifications: a Pub/Sub topic with a
   push subscription to `https://screenplaystudio.fun/api/webhooks/google-play?token=<GOOGLE_PLAY_RTDN_TOKEN>`.
4. Store prices: the web is $29/month or $249/year (`src/lib/pricing.ts`). Apple and
   Google take 15% (small business programmes) to 30%; pick store prices in each console.

Sandbox and TestFlight purchases are accepted (App Review buys with sandbox against
the production server) and stored with `store_environment = 'Sandbox'`.

## Apps

- iPhone/iPad: `mobile/ScreenplayStudio/Core/Store/ProStore.swift` (StoreKit 2) and
  Settings → Pro (`Features/Settings/ProView.swift`). Listens to `Transaction.updates`
  from launch; a transaction is finished only after the server accepted it, so a
  failed send retries on the next launch.
- Android: not wired yet (Play Console access comes in late March). Use Play Billing,
  set `setObfuscatedAccountId(userId)`, send the token to `/api/store/google`.
