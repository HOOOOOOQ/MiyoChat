# Deployment notes

## Pterodactyl
- Create a Node.js server/egg with a supported Node LTS runtime.
- Upload the contents of `server/`.
- Install dependencies with `npm install`.
- Set startup command to `npm start`.
- Set environment variables from `.env.example` in the panel.
- Allocate a port and set `PORT` to the allocated port.
- Put a TLS reverse proxy in front, forwarding `/ws` with WebSocket upgrade headers and `/api` to the Node process.
- Configure CORS origins to the exact Vercel domain(s).

## Vercel
- Create a project from the `web/` directory.
- Set `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_WS_URL`.
- Deploy. Ensure backend permits the Vercel origin.

## MongoDB
- Create a database user with least-privilege access.
- Restrict network access to the backend host where possible.
- Use a strong password and rotate credentials if exposed.
