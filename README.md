# SoftMeet

Frontend React e TypeScript con @avel/ui. Il registro del pacchetto è configurato in .npmrc.

- Installa le dipendenze con `npm ci` e avvia con `npm run dev`.
- Genera la build in dist con `npm run build`.
- Per i test usa `npx playwright install chromium` e `npm test`. La variabile CHROME permette di indicare un eseguibile già installato.

## Demo locale

La home apre il profilo amministratore di esempio. In Utenti puoi creare altri profili. Dal menu del profilo scegli Esci, poi Accedi per cambiare identità. Il selettore simula l'accesso e non verifica credenziali.

Le stanze quotidiane conservano il link fino all'eliminazione. Quelle temporanee scadono alla data indicata nel modulo. Per simulare un ospite, copia il link di una stanza pubblica e incollalo in una nuova scheda dello stesso profilo del browser. Entra in entrambe le schede e attiva la videocamera in una di esse.

Le stanze e i profili risiedono in localStorage. WebRTC usa BroadcastChannel per la segnalazione locale. Per l'uso tra dispositivi servono persistenza condivisa, autenticazione, autorizzazioni lato server e segnalazione di rete con supporto STUN/TURN.
