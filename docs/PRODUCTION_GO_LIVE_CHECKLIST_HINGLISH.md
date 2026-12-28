# ORBIT Quick-Commerce Dark Store — Production Go-Live Checklist (Hinglish)

> **Backlog Status:** `T-01` → `T-23` **100% DONE** • `T-24` **External Keys & Deployment Ready**

## 1. Backend Permanent HTTPS Hosting (Tunnel Drops Khatam Karne Ke Liye)
1. Code ko GitHub repository par push karein.
2. [Render.com](https://render.com) par **New → Blueprint** click karke is repo ka `render.yaml` select karein.
3. Render automatically **PostgreSQL (`orbit-postgres`)** + **Node API (`orbit-api`)** deploy kar dega (`Dockerfile.api`).
4. Deploy ke baad permanent HTTPS URL milega, jaise: `https://orbit-api.onrender.com`
5. First-time DB migrate & seed:
   ```bash
   DATABASE_URL=<RENDER_DB_URL> npm run migrate --workspace=@ops/api
   DATABASE_URL=<RENDER_DB_URL> npx tsx backend/src/db/seed-indore-store.ts
   DATABASE_URL=<RENDER_DB_URL> npx tsx backend/src/db/seed-indore-ops-pack.ts
   ```

## 2. Production Keys Add Karein
Template file: `backend/.env.production.example`
- **Razorpay / UPI:** `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- **SMS OTP (MSG91 / Twilio):** `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`
- **Push Notifications:** `EXPO_ACCESS_TOKEN` (FCM/APNs via Expo)
- **Crash Monitoring:** `SENTRY_DSN`
- **Geofence:** Production me `RIDER_GEOFENCE_ENABLED=true` rakhein

## 3. Teeno Standalone Android APKs Build Karein (`eas.json` Ready Hai)
Har app (`apps/buyer-app`, `apps/store-floor-app`, `apps/rider-app`) ke `eas.json` me `preview.env.EXPO_PUBLIC_API_URL` ko apna permanent HTTPS URL set karein, phir:
```bash
npx eas-cli login

cd apps/buyer-app && npx eas-cli build -p android --profile preview
cd ../store-floor-app && npx eas-cli build -p android --profile preview
cd ../rider-app && npx eas-cli build -p android --profile preview
```
Har build ke end me ek direct downloadable `.apk` link milega jo kisi bhi Android phone pe bina Expo Go ke install ho jayega!

## 4. Go-Live Smoke Verification
```bash
npm run build --workspace=@ops/contracts
npm run typecheck --workspace=@ops/api
npm run typecheck --workspace=@ops/web
npm run typecheck --workspace=@ops/buyer-app
npm run typecheck --workspace=@ops/store-floor-app
npm run typecheck --workspace=@ops/rider-app
TEST_API_URL=https://<YOUR-API-URL> npx vitest run backend/src/tests/buyer_engagement.test.ts backend/src/tests/indore_ops_flow.test.ts
```
