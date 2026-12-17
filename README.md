# Crazy Time analytics panel

A manual-sync dashboard for Crazy Time. It does not place bets and does not predict the next outcome.

## Run locally
1. Install Node.js 20+.
2. Run `npm install`.
3. Set `GAMEDATA365_API_KEY` in your environment (never commit the key).
4. Run `npm start`, then open `http://localhost:3000`.

## Deploy free on Render
1. Connect this repository to Render and create a Blueprint from `render.yaml`.
2. Add your GameData365 key as the secret `GAMEDATA365_API_KEY`.
3. Review and apply the Blueprint.

Important free-tier limitations:
- GameData365 free key currently allows 300 requests/month and the newest 50 rounds. The panel only syncs when you press the button; avoid frequent polling.
- Render Free web services sleep after 15 minutes without inbound traffic and can take about a minute to wake. They are not guaranteed 24/7.
- Round history is stored in this browser's local storage, not shared between devices. Export CSV regularly if you want a backup.
- GameData365 game-show history may include Top Slot on supported Crazy Time rounds, but bonus-game cash payouts are not provided.

## Data handling
The API key is kept server-side as an environment variable. The browser never receives it.
