# WebSocket protocol

The `/ws` endpoint authenticates using a short-lived JWT. Do not log query strings because they contain credentials. For stronger production security, replace query-string authentication with first-message authentication or secure cookie-based auth.

Chat messages are validated for conversation membership before being persisted. A message is broadcast only to online participants of that conversation. Offline delivery is provided by loading stored messages via REST when the client reconnects.
