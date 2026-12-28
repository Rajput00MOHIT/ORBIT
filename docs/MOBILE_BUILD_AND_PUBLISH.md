# ORBIT Mobile Apps — Local Build & Team Publishing Guide

All three Expo React Native apps live in `apps/` and share `@ops/contracts` directly with `@ops/api`:
- `apps/buyer-app` (`com.orbit.wkqc.buyer`) — Consumer ordering, live tracking, OTP, wallet
- `apps/store-floor-app` (`com.orbit.wkqc.storefloor`) — Dark store receiving, unit stickers, putaway, FEFO pick & pack
- `apps/rider-app` (`com.orbit.wkqc.rider`) — Geofenced shift check-in, bag handover, navigation, 10s GPS pings, OTP/COD delivery

## 1. 100% Free / Open-Source Stack Used
- **Geocoding & Address Search:** OpenStreetMap **Nominatim** (`GET /api/v1/buyer/geo/search` & `/reverse`) with local PostgreSQL `pincodes` fallback.
- **Geofencing & Serviceability:** `expo-location` + Haversine/Polygon matching in `GeoService`.
- **Turn-by-Turn Navigation:** Native `geo:lat,lng` intent (zero Google Maps API billing required).
- **Payments:** Cash on Delivery + Razorpay Test Mode (`/api/v1/buyer/payments/confirm-test` in non-production, HMAC webhook `/api/v1/webhooks/payments/razorpay`).

## 2. Install Mobile Dependencies
From the repository root (`/Users/webkorps/Desktop/ORBIT`):
```bash
npm install
```

## 3. Instant LAN Testing (Team on Same Wi-Fi)
1. Ensure `@ops/api` is running on `0.0.0.0:4000` (reachable on your Mac's LAN IP, e.g. `http://192.168.0.99:4000`).
2. Start any app in LAN mode:
   ```bash
   EXPO_PUBLIC_API_URL=http://192.168.0.99:4000 npm start --workspace=@ops/buyer-app
   EXPO_PUBLIC_API_URL=http://192.168.0.99:4000 npm start --workspace=@ops/store-floor-app
   EXPO_PUBLIC_API_URL=http://192.168.0.99:4000 npm start --workspace=@ops/rider-app
   ```
3. Scan the QR code with **Expo Go** on Android/iOS.

## 4. Remote Team Testing (Outside Office Wi-Fi, Free HTTPS Tunnel)
```bash
brew install cloudflared
cloudflared tunnel --url http://127.0.0.1:4000
```
Copy the generated `https://*.trycloudflare.com` URL and pass it as `EXPO_PUBLIC_API_URL` when starting or building.

## 5. Build Standalone Installable Android APKs Locally (No Play Store / No Paid EAS Cloud)
Prerequisites: Android Studio / Android SDK + `eas-cli` (`npm i -g eas-cli`).
```bash
cd apps/buyer-app
EXPO_PUBLIC_API_URL=https://your-tunnel-or-lan-url eas build --platform android --profile preview --local
```
Repeat in `apps/store-floor-app` and `apps/rider-app`. Each produces a signed `.apk` file in the app directory that you can share directly via **Firebase App Distribution** (free) or a download link for your team to install on Android phones.
