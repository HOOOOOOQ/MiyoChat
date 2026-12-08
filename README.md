# MiyoChat — full-stack starter

MiyoChat is a WhatsApp-style messaging project with:
- Android app: Flutter
- Web app: Next.js (Vercel)
- API + realtime: Node.js, Express, `ws` (Pterodactyl)
- Database: MongoDB / Mongoose
- Android sign-in: Google Sign-In, followed by username setup
- Web linking: QR pairing approved from the authenticated Android app
- Voice/video calling: intentionally deferred

This is a runnable **starter implementation**, not a finished production messenger. It includes the main auth, chat, realtime, pairing, and theme foundations. Media storage, push notifications, E2EE, abuse controls, and production deployment hardening still need to be added.

## 1. Backend setup

1. Create a MongoDB database (Atlas or self-hosted).
2. Copy `server/.env.example` to `server/.env` and fill in values.
3. In `server/`, run `npm install` then `npm run dev`.
4. The server listens on `PORT` and serves REST under `/api` plus WebSocket at `/ws`.

```bash
cd server
cp .env.example .env
npm install
npm run dev
```

Generate a strong JWT secret, use HTTPS/WSS in production, and never commit `.env`.

## 2. Web setup

```bash
cd web
cp .env.example .env.local
npm install
npm run dev
```

Set `NEXT_PUBLIC_API_URL` to the backend HTTPS URL and `NEXT_PUBLIC_WS_URL` to its WSS URL. Deploy the `web/` directory as a Vercel project.

## 3. Android setup

Install Flutter, then:

```bash
cd mobile
flutter pub get
flutter run
```

Configure Google Sign-In in your Google Cloud/Firebase project. Add the Android package name and SHA-1/SHA-256 fingerprints. Set `GOOGLE_WEB_CLIENT_ID` in `mobile/lib/config/app_config.dart` to the **Web OAuth client ID**. Backend `GOOGLE_CLIENT_ID` must match that audience. Do not put a Google client secret in the app.

## 4. QR device-link flow

1. The web page asks the backend to create a short-lived pairing session.
2. Backend returns a random one-time pairing token and a QR payload (`miyochat://link?token=...`).
3. Android, already authenticated, scans the QR and submits the token over HTTPS.
4. Android shows a confirmation screen, then calls approve.
5. Backend marks the pairing approved and creates a browser session token.
6. Web polls the pairing status, receives the browser token once, and connects to REST/WS.

The QR contains only a short-lived pairing token, never a password or permanent JWT. In production, add rate limits, origin checks, device labels, audit logs, and a user-visible approval screen.

## 5. Important limitations before public launch

- WebSocket authentication uses a short-lived access JWT in the `auth` query parameter for simplicity. Prefer a secure cookie or first-message auth in production.
- Messages are stored as plaintext in MongoDB in this starter. This is **not end-to-end encryption**.
- The sample upload route is not implemented; add private object storage and signed URLs.
- Add push notifications (FCM/APNs), moderation/reporting, spam controls, backups, monitoring, and automated tests.
- Use a reverse proxy with TLS and WebSocket upgrade support on Pterodactyl.
