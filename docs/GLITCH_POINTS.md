# Glitch Points (Konzept, Backend umgesetzt)

Status: Backend in backend/community.py. App-Oberflaeche folgt separat.

## Punkte verdienen
- Fund eingereicht und nach Pruefung veroeffentlicht: +50
- Anderer Nutzer bestaetigt den Fund: +5 (nur die ersten 10 Bestaetigungen)
- Limit: 5 Einreichungen pro 24 Stunden, keine doppelten Links, keine Kraftausdruecke

## Raenge
Scout (0), Spotter (100), Hunter (300), Legend (1000)

## Punkte einloesen
- Such-Boost 24 Std. (100 Punkte): bis zu 150 statt 30 Treffer und Archiv-Suche der letzten 30 Tage
- Such-Boost 7 Tage (400 Punkte)

## Datenschutz
- PLZ wird nur als Suchparameter genutzt, nicht pro Nutzer gespeichert.
- DELETE /api/community/me loescht Punkte, Boosts und Bestaetigungen; veroeffentlichte Funde bleiben anonymisiert.
- Pruefung nur mit ADMIN_TOKEN (Render-Umgebungsvariable, nie ins Repo).
