# Moderation der Deal-Kommentare

Die App akzeptiert nur Text. Weder der Sender noch andere Nutzer sehen
eingereichte Kommentare in der Liste, bis eine Person sie freigibt. Alte
Datensätze ohne Freigabestatus bleiben ebenfalls unsichtbar. Kontonamen und
Profilbilder werden nicht als Kommentarinhalt veröffentlicht. Ein allein
stehendes „mediamarkt.de“ ist als Shopname erlaubt, kein anklickbarer Link.

## Betrieb

Vor dem öffentlichen Start eine verantwortliche Person und Vertretung benennen.
Auf einem vertrauenswürdigen Administrationssystem mit beschränktem Datenbankzugang
und den Umgebungsvariablen MONGO_URL und DB_NAME arbeiten. Keine Zugangsdaten,
Kommentartexte oder Beweisinhalte in GitHub Actions, Tickets oder Chats kopieren.
Ohne Betreuung bleibt die Warteschlange geschlossen: Es gibt keine automatische Freigabe.

- `python backend/review_comments.py reports`: offene Meldungen, dringende zuerst.
- `python backend/review_comments.py pending`: die ältesten offenen Kommentar-IDs.
- `python backend/review_comments.py show KOMMENTAR_ID`: einzelnen Text mit Deal-ID
  im geschützten Terminal prüfen. Bei Deal-IDs nur passende Deal-Kommentare
  freigeben. Bei `board:ideas` sind Lob, sachliche Kritik und Ideen zur App
  ausdrücklich erwünscht. Keine Links öffnen oder Dateien herunterladen.
- `python backend/review_comments.py approve KOMMENTAR_ID` oder
  `reject KOMMENTAR_ID`: freigeben oder ausblenden. Eine durch Meldungen
  gesperrte Einsendung lässt sich so nicht versehentlich freigeben.
- `python backend/review_comments.py close-report MELDUNGS_ID`: erst nach Bearbeitung
  schließen. Bei Deal- und Kontomeldungen die geeignete Maßnahme im zuständigen
  System treffen; das Schließen allein sperrt weder Deal noch Konto.

Bei Verdacht auf sexuelle Ausbeutung Minderjähriger: verborgen lassen,
intern sofort an den benannten Kinderschutzkontakt eskalieren, keine Inhalte
weiterleiten und den vorgesehenen Melde- und Beweissicherungsprozess nutzen.
Es gibt keine automatische Behördenmeldung. Die Vorabprüfung betrifft
Community-Kommentare, nicht extern importierte Deal-Texte und -Bilder.
