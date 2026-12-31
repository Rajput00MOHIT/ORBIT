# ORBIT | Shared mock API

This adds an isolated, disposable development server for Buyer, Business, Store Floor, Rider and the web portals. It runs the application routes and a fresh embedded PostgreSQL database so changes propagate between roles. Test identities, OTP, one store, products, stock and geocoding belong to the server. No separate hosted database or provider account is needed for the COD rehearsal. This is a local integration environment. It does not emulate a real payment network or real SMS delivery.

## Launch

From the root of a clean checkout with Node 24 and npm, as a non-root user:

```sh
npm ci
npm run build -w @ops/contracts -w @ops/ui
npm run mock:api
```

Wait for the local server message. Use a second terminal at the same repo root.

```sh
npm run mock:web
```

Open http://127.0.0.1:5173/login in separate private browser contexts for different roles. Local API port is 4100 and PostgreSQL uses 55483. A new temporary staff password prints only in the server terminal. Stop the API to discard the test database. Clear test app storage or sign in again after restart. Do not use real personal information or production credentials. The web banner indicates mock mode. Verify the server at http://127.0.0.1:4100/__orbit/mock.

| Role | Local sign-in | First action |
|---|---|---|
| Admin web | admin@ops.local | Check seller and store totals |
| Seller web / Business | seller@ops.local | Verify the three seeded products and inventory |
| Manager web / Store Floor | manager@ops.local | Use password login and DS-BLR-01 |
| Rider | 9880112233 | Request mock OTP and open assigned jobs |
| Buyer | 9876543210 | Request mock OTP and add a test Bengaluru address with pincode 560038 |

## Expo development clients

The short command is `npm run mock:mobile -- buyer http://10.0.2.2:4100`. Substitute business, store-floor or rider for buyer. Run one command per terminal. Ports 8081 to 8084 correspond to these four apps.

For manual configuration, run each command separately from the project root. The examples use a POSIX shell and an Android emulator. For iOS Simulator use 127.0.0.1. For a physical device, start the mock API with ORBIT_MOCK_HOST=0.0.0.0 only on a trusted private test network and set EXPO_PUBLIC_MOCK_URL to the computer's private IPv4 address on port 4100. Use a development client permitting local HTTP. Do not expose this server to the internet.

```sh
export EXPO_PUBLIC_ORBIT_MODE=mock
export EXPO_PUBLIC_MOCK_URL=http://10.0.2.2:4100
npm run start -w @ops/buyer-app -- --port 8081
npm run start -w @ops/business-app -- --port 8082
npm run start -w @ops/store-floor-app -- --port 8083
npm run start -w @ops/rider-app -- --port 8084
```

In PowerShell use `$env:EXPO_PUBLIC_ORBIT_MODE="mock"` and `$env:EXPO_PUBLIC_MOCK_URL="http://10.0.2.2:4100"` in each terminal. Restart Metro after changing environment variables.

## Automated checks

Stop the mock API first. Each API check creates a new database and shuts down after the test. Do not run multiple copies on the same ports.

```sh
node --import tsx --test backend/scripts/target-check.mjs
npm run mock:api -- --check
ORBIT_SCENARIO=empty npm run mock:api -- --check
ORBIT_SCENARIO=stock-error npm run mock:api -- --check
ORBIT_SCENARIO=slow npm run mock:api -- --check
npm run test -w @ops/web -- OrderVerification SellerStoreConsole AdminConsole --minWorkers=1 --maxWorkers=1
```

The normal check uses Fastify injection, bearer tokens and real SQL. It covers staff, seller and rider login, product reads, buyer OTP, reviews, wishlist, ticket, address, cart, rejected prepaid, COD replay, buyer/seller/store order visibility, picking, packing, assignment, rider pickup and delivery. The other modes separately exercise an empty catalogue, seller inventory 503 and a delayed response. Omit --check to interact with a scenario. The actual UI still needs device testing.

## Manual rehearsal

1. Place a COD order from Buyer. Confirm one order number on retry and compare amounts across roles.
2. Open Store Board. Press Scan Pick. Use a keyboard scanner or type actual bin, SKU, batch and quantity. Verify a wrong bin is blocked and a short count requires a reason. For a short pick compare the invoice and settlement before release.
3. Pack one bag, assign the seeded rider, scan pickup, and complete with the buyer delivery OTP. Confirm the buyer timeline and seller order history.
4. On a separate order test the staff delivery path. Enter less than the amount due, acknowledge the shortfall and independently reconcile the physical deposit.
5. Test no GPS, interrupted network, account switching, denied camera permission, app restart after checkout and stock exhaustion. Use only test data. A real phone, camera, GPS and notification provider are outside the API checks.

## Connecting a real service

- Configure EXPO_PUBLIC_ORBIT_MODE=live and a distinct EXPO_PUBLIC_API_URL HTTPS origin without a path in each EAS preview and production environment. Live mode requires a URL. Rebuild clients after changes. No secret keys belong in EXPO_PUBLIC variables.
- Keep web /api routing same-origin, including streaming and file endpoints. Use VITE_API_PROXY_TARGET for the standard development proxy. Use the regular server and database migration workflow outside mock mode. Never deploy the mock launcher.
- Preserve /api/v1 paths, the success/data and error envelopes, authentication, role restrictions and checkout idempotency. The mock server marks responses with x-orbit-mode: mock. A live server must omit that header.
- Synthetic prepaid creation and test confirmation are restricted. A real gateway needs a provider order adapter, buyer checkout flow, signed provider confirmation, refund reconciliation, and sandbox evidence before enabling. Replace development OTP with a verified SMS provider. Configure real maps, file storage, push and invoice details separately.
- A locally generated order summary is not a tax invoice. Membership and referral promotions were removed from the visible flow until they have server-backed entitlements. Local preferences, viewed items and saved-for-later remain on device. Some external links and map tiles can require internet access.
