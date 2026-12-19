# SoftMeet — Roadmap

Le funzionalità sono raggruppate per ambito. Le caselle indicano lo stato di sviluppo.

## Gestione della riunione

- [x] **Co-host automatici per tutti gli utenti interni**
  Ogni utente interno autenticato che ha accesso alla stanza diventa co-host all’ingresso, anche nelle stanze pubbliche. Gli ospiti esterni restano partecipanti. Il ruolo vale per la riunione e non modifica i permessi di accesso alla stanza o di amministrazione degli utenti.

- [x] **Moderazione**
  I co-host possono ammettere o rifiutare gli ospiti in attesa, silenziare un singolo partecipante o silenziare tutti gli altri. Ogni partecipante può riattivare il proprio microfono. Nessuno può accendere quello di un’altra persona.

- [x] **Espulsione**
  Ogni co-host può espellere ospiti e altri co-host dalla riunione in corso. Il creatore è protetto. Gli ospiti devono richiedere nuovamente l’accesso. Gli utenti interni autorizzati possono rientrare subito. Prima della conferma, SoftMeet mostra il nome della persona e chiarisce se potrà rientrare. L’espulsione non elimina l’account.

- [x] **Termina per tutti**
  Nel pannello **Partecipanti**, ogni co-host presente può terminare la riunione dopo una conferma. SoftMeet disconnette i partecipanti, chiude le richieste in attesa e mostra a tutti un avviso. Il link rimane valido fino alla scadenza o all’eliminazione della stanza. Le stanze quotidiane scadono a mezzanotte (ora italiana) e il creatore può eliminarle prima. **Esci** disconnette solo chi lo seleziona.

## Esperienza durante la chiamata

- [x] **Notifiche sonore**
  Suoni distinti segnalano ingressi e uscite ai partecipanti e nuove richieste di ammissione ai co-host. In **Preferenze** si possono disattivare senza silenziare la conversazione.

- [x] **Tema scuro**
  In **Preferenze** si può scegliere il tema chiaro, scuro o automatico (predefinito, segue il sistema). La scelta viene salvata nel browser e vale per dashboard, anteprima, riunione e pannelli laterali.

- [x] **Notifiche push e installazione**
  Gli utenti interni scelgono per dispositivo quali avvisi ricevere per calendario, apertura delle stanze, primo ingresso, ospiti in attesa e chat in secondo piano. In Preferenze possono inviare una prova e installare SoftMeet sui dispositivi compatibili.

- [x] **Nome degli ospiti**
  Il browser ricorda il nome dopo un ingresso riuscito. L’ospite può modificarlo o dimenticarlo prima di entrare di nuovo.

## Organizzazione degli incontri

- [x] **Calendario e programmazione**
  Ogni incontro ha un titolo, un’icona con il colore della stanza, data e ora, durata e fuso orario. I pallini del calendario riprendono i colori delle stanze. SoftMeet crea una stanza privata dedicata 10 minuti prima dell’inizio. L’organizzatore può modificare o annullare l’incontro. L’orario di fine non interrompe la chiamata.

- [x] **Inviti interni**
  L’organizzatore seleziona gli utenti interni. Gli invitati trovano l’incontro nel proprio calendario e possono scaricare il file ICS. Il codice e il pulsante di ingresso compaiono all’apertura della stanza.

## Collaborazione

- [x] **Condivisione file**
  La chat trasferisce file ai partecipanti presenti tramite LiveKit. Mostra nome, dimensione, mittente, avanzamento ed errori. Limiti di 10 MB per file e 100 MB totali per browser in ciascuna chiamata. Gli allegati restano nella scheda fino all’uscita, senza archivio sul server.
