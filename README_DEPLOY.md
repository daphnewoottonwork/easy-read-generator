# Easy Read generator - deployment and setup

This document explains how to deploy the Anthropic-backed server and configure GitHub OAuth so only your allowlisted team members can generate documents.

Prerequisites
- An Anthropic API key (server-side). Do NOT commit it to the repo.
- A GitHub account where you can create an OAuth App or access an existing one.
- A hosting provider for the server (recommended: Vercel or Render). Local testing is supported.

Required environment variables (set these in your host or in a local .env file for dev):
- ANTHROPIC_API_KEY — your Anthropic server API key
- ANTHROPIC_MODEL — optional model id (defaults to claude-sonnet-4-6)
- GITHUB_CLIENT_ID — from the GitHub OAuth App
- GITHUB_CLIENT_SECRET — from the GitHub OAuth App
- ALLOWLIST — comma-separated GitHub usernames allowed to use the generator (e.g. daphnewoottonwork,alice)
- SESSION_SECRET — a random string for express-session
- PORT — optional (default 3000)

Create a GitHub OAuth App
1. Go to GitHub → Settings → Developer settings → OAuth Apps → New OAuth App.
2. App name: Easy Read Generator
3. Homepage URL: https://your-deploy-domain (for local dev use http://localhost:3000)
4. Authorization callback URL:
   - Local dev: http://localhost:3000/auth/callback
   - Production: https://<your-domain>/auth/callback
5. Click Register and copy the Client ID and Client Secret into your host env variables.

Local development
1. Copy `.env.example` to `.env` and fill values.
2. Install dependencies: `cd server && npm install` (or run from repo root `npm install`)
3. Start server: `npm start` (or `npm run dev` if you have nodemon)
4. Open http://localhost:3000/easy_read_generator_v4.html and click "Sign in with GitHub" then complete OAuth. Your GitHub username must be in ALLOWLIST.

Deploy to Vercel (recommended)
1. Connect this repo in Vercel and select branch `feature/anthropic-backend`.
2. In Vercel project settings, add the environment variables listed above.
3. Set the GitHub OAuth App callback URL to `https://<vercel-app>.vercel.app/auth/callback`.
4. Deploy. Visit the app URL and sign in.

Notes
- Never store secrets in the repository.
- For production, consider adding rate limiting and logging.
- If you prefer not to use OAuth, you can use a static shared secret (less secure) — see server/index.js for where session checks happen.

