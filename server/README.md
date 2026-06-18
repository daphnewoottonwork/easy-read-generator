# Server notes

This small Express server provides GitHub OAuth and a /api/generate endpoint that calls Anthropic and returns a .docx file.

To run locally:
- Copy server/.env.example to server/.env and set required variables.
- npm install in the repo root (server/package.json is used).
- npm start

