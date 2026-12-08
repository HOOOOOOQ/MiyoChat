# REST API

Base path: `/api`

- `GET /health` — health check
- `POST /auth/google` — `{ idToken }`; verifies Google ID token, returns access token and user
- `POST /auth/username` — authenticated `{ username }`
- `GET /me` — authenticated current user
- `POST /devices/pairing` — create short-lived QR pairing
- `GET /devices/pairing/:token` — poll pairing status; browser token returned once after approval
- `POST /devices/pairing/approve` — authenticated Android `{ token, label }`
- `GET /devices` — list linked devices
- `DELETE /devices/:id` — revoke linked device
- `POST /conversations/direct` — authenticated `{ username }`
- `GET /conversations` — list conversations
- `GET /conversations/:id/messages` — last 50 messages

## WebSocket

Connect to `/ws?auth=ACCESS_TOKEN`.

Packets are JSON:
- `{ "event":"chat:send", "data":{"conversationId":"...","text":"Hi","clientMessageId":"optional-id"} }`
- `{ "event":"typing:start", "data":{"conversationId":"..."} }`
- `{ "event":"typing:stop", "data":{"conversationId":"..."} }`

Server events include `connected`, `chat:receive`, `typing:start`, `typing:stop`, and `error`.
