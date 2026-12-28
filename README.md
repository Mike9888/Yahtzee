# Dobbelhuis

## Lokaal
Node 20+: `npm install`, `npm start`, open http://localhost:3000. Testen: `npm test`.

## Online zetten met Render
1. Zet deze map in een GitHub-repository (inclusief `package-lock.json`).
2. Kies op render.com: New, Blueprint, en selecteer de repository. `render.yaml` regelt de rest.
3. Deel de `/room/CODE`-link met vrienden. HTTPS en WSS werken automatisch.

Handmatig kan ook: Web Service, build `npm ci --omit=dev`, start `npm start`, health check `/health`.
Render zet `PORT` zelf.

## Beperkingen
Kamers staan in het geheugen. Na een herstart of slaapstand van de server (gratis plan) zijn lopende spellen weg.
Draai één instantie. Een offline speler wordt na 2 minuten uit het spel gehaald.
