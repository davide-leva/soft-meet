# SoftMeet

SoftMeet è un’app per riunioni interne e pubbliche. L’immagine Docker contiene il frontend React compilato, le API Node.js e LiveKit Server. Il proxy esterno termina TLS. L’applicazione e LiveKit ricevono HTTP e WebSocket senza certificati nel container.

## Struttura

- `frontend/` contiene React, TypeScript, @avel/ui, LiveKit Components e i test Playwright.
- `server/` contiene le API Express, il database SQLite, l’emissione dei token LiveKit e i test Node.
- `Dockerfile` costruisce l’immagine di runtime. `compose.yaml` configura una singola istanza con volume persistente. `compose.dev.yaml` avvia il solo LiveKit per lo sviluppo.
- `.github/workflows/image.yml` verifica il progetto e pubblica il container per Linux AMD64 e ARM64.
- `.github/workflows/android.yml` compila e pubblica l’APK universale di SoftMeet.

## Sviluppo locale

Usare Node 24 LTS aggiornato, npm e Docker. Eseguire i comandi dalla radice.

```sh
npm ci
npm run setup
docker compose -f compose.dev.yaml up -d livekit
npm run dev
```

Aprire [localhost:5174](http://localhost:5174) e scegliere **Accedi**. Usare `ADMIN_EMAIL` e `ADMIN_PASSWORD` del file locale `.env`. Lo script di setup genera credenziali casuali e non sovrascrive un file già presente. Saltare il setup se la configurazione esiste già. Il database di sviluppo è `data/softmeet.sqlite`. I profili e le stanze del vecchio prototipo in localStorage non vengono importati automaticamente. I relativi link non identificano stanze server.

Se cambia l’indirizzo dell’interfaccia di rete su Windows, fermare il dev server, eseguire `npm run setup -- --refresh-rtc`, riapplicare Compose di sviluppo e riavviare il dev server. Per Firefox il relay UDP locale su 7882 accetta pacchetti solo dall’indirizzo del computer. In produzione il relay è disattivato.

## Android con Capacitor

Al primo avvio inserire il dominio o l’indirizzo HTTPS del proprio server SoftMeet, con l’eventuale porta. L’app verifica la risposta di `/api/state` prima di salvare la scelta sul dispositivo. In **Preferenze → Server SoftMeet** è possibile cambiare server o tornare alla scelta iniziale. La modifica è disponibile fuori dalle riunioni. Per chiudere una sessione usare **Esci** prima di cambiare server.

L’APK include il frontend React compilato. La WebView usa l’origine HTTPS scelta per le API, i cookie e i link alle riunioni. Non serve ricompilare l’app per passare a un altro server.

Con JDK 21, Android SDK Platform 37.0, Build Tools 36 e un dispositivo Android 8 o successivo con debug USB autorizzato, dalla radice eseguire:

```sh
npm ci
npm run android:debug -w frontend
adb devices -l
adb install -r frontend/android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n app.softmeet.android/.MainActivity
```

Per presentare, entrare in una riunione e scegliere **Schermo**. Android chiede il consenso a ogni avvio della cattura. Il servizio in primo piano usa MediaProjection e invia il video alla WebView tramite una connessione WebRTC locale senza server STUN o TURN. La WebView pubblica la traccia sulla stessa identità LiveKit della chiamata. Il microfono resta indipendente e l’audio delle altre app è escluso. Usare **Interrompi** o il controllo di sistema per fermare la cattura.

Per la verifica con due dispositivi controllare che il numero di partecipanti resti invariato, che il video remoto si aggiorni anche cambiando app e che il riquadro sparisca dopo lo stop. Verificare anche l’annullamento del consenso. L’APK di debug è destinato allo sviluppo e non va distribuito come versione firmata di produzione.

## Distribuzione con proxy esterno

1. Creare un file privato `.env.production` da `.env.example`. Non usare il file di sviluppo. Scegliere una password iniziale lunga e casuale, una chiave LiveKit e un segreto distinti. Si possono generare rispettivamente con `openssl rand -hex 24`, `openssl rand -hex 12` e `openssl rand -hex 32`.
2. Impostare `APP_URL=https://meet.example.org`, `LIVEKIT_URL=wss://rtc.example.org` e `LIVEKIT_RTC_IP` all’IPv4 raggiungibile dai partecipanti. Sostituire gli indirizzi di esempio con quelli dell’installazione.
3. Configurare il proxy e il firewall secondo la tabella. Compose scarica `ghcr.io/davide-leva/soft-meet:latest`. Per bloccare la versione impostare `SOFTMEET_IMAGE=ghcr.io/davide-leva/soft-meet:<sha>` con lo SHA completo del commit.
4. Avviare il servizio e controllare lo stato.

```sh
docker compose --env-file .env.production up -d --pull always
docker compose --env-file .env.production ps
curl -fsS https://meet.example.org/healthz
```

| Traffico                       | Destinazione        | Configurazione                                                                       |
| ------------------------------ | ------------------- | ------------------------------------------------------------------------------------ |
| HTTPS del sito, incluse le API | HTTP 8081           | Inoltrare l’intero host dell’app. Escludere /api dalla cache.                        |
| HTTPS e WSS di LiveKit         | HTTP 7880           | Inoltrare l’intero host RTC. Abilitare WebSocket Upgrade e timeout lunghi.           |
| WebRTC                         | UDP 7882 e TCP 7881 | Inoltrare direttamente al nodo LiveKit sulle stesse porte, anche in presenza di NAT. |

Compose pubblica le porte TCP 8081 e 7880 su tutte le interfacce IPv4 (`PROXY_BIND_IP=0.0.0.0`). Limitare l’accesso a queste porte al solo proxy tramite firewall e regole di rete cloud. Per restringere l’ascolto a una singola interfaccia impostare `PROXY_BIND_IP` sull’IP privato del server raggiungibile dal proxy.

Se Nginx Proxy Manager gira in un container separato, usare come destinazione l’IP privato del server. Se il vecchio file di ambiente contiene `PROXY_BIND_IP=127.0.0.1`, rimuovere la riga o sostituire il valore con l’IP privato, poi rieseguire `docker compose up -d` con lo stesso file di ambiente. Il valore esplicito ha precedenza sul default di Compose.

Conservare Host, impostare X-Forwarded-Proto e riscrivere X-Forwarded-For con l’indirizzo attendibile del client. Configurare `TRUSTED_PROXIES` con i soli IP o CIDR del proxy visti da Node, separati da virgola. Senza questa impostazione i limiti sono applicati all’IP della connessione diretta. Il flag Secure dei cookie dipende da APP_URL. Non serve un certificato dentro l’immagine.

La configurazione integrata è per un singolo nodo. Per reti che richiedono TURN, configurare un servizio RTC con TURN raggiungibile. È possibile avviare la stessa immagine con `LIVEKIT_BUNDLED=false`, impostare LIVEKIT_URL e le chiavi del servizio esterno e, se necessario, `LIVEKIT_INTERNAL_URL` per l’API di gestione HTTP(S). In questo caso pubblicare soltanto la porta 8080 dell’app. Per i segreti montati su file sono disponibili `ADMIN_PASSWORD_FILE` e `LIVEKIT_API_SECRET_FILE` in alternativa alle variabili dirette. L’utente del container deve poter leggere i file e scrivere in /data.

## Account, stanze e accessi

I codici di ingresso sono di 7 caratteri alfanumerici. Al primo avvio dopo l’aggiornamento, le stanze con codici di lunghezza diversa ricevono nuovi codici. Condividere di nuovo i link di invito perché quelli precedenti non funzionano più.

Il primo avvio crea l’amministratore se il database è vuoto. Cambiare la password dal profilo e rimuovere la password iniziale dalla configurazione dopo il bootstrap. Modificare la variabile non reimposta una password esistente. Creare i profili da **Utenti**, fornire la password iniziale con un canale riservato e chiedere al destinatario di cambiarla. Le sessioni durano 12 ore. Il cambio password revoca le altre sessioni. Rimuovere un utente trasferisce le sue stanze all’amministratore.

- Le stanze **Quotidiane** scadono alla mezzanotte successiva nel fuso italiano (`Europe/Rome`), anche nei giorni di cambio dell’ora. Il creatore può eliminarle prima da **⋯ → Elimina**. Le stanze quotidiane esistenti alla prima installazione di questa versione scadono alla prima mezzanotte dopo l’aggiornamento. Le stanze temporanee e quelle del calendario mantengono le proprie regole.
- Le stanze interne sono aperte a tutti gli utenti o solo ai destinatari selezionati. Il creatore conserva l’accesso. Solo il creatore può modificare o eliminare una stanza.
- Per una stanza pubblica aprire il link in una finestra privata, inserire un nome e chiedere l’accesso. Tutti gli utenti interni autenticati entrano direttamente come co-host e possono ammettere o rifiutare gli ospiti, anche quando il creatore è assente. L’approvazione abilita un singolo ritiro del token. Le richieste inattive scadono dopo 60 secondi.
- In riunione, **Schermo** avvia la condivisione in diretta se il browser supporta `getDisplayMedia`. Se la funzione manca, scegli uno screenshot PNG, JPEG o WebP, controlla l’anteprima e premi **Presenta a tutti**. L’immagine resta fissa fino a **Interrompi**.
- Nel pannello **Partecipanti**, i co-host possono silenziare un singolo microfono o tutti gli altri. Ogni partecipante può riattivare il proprio microfono. La moderazione non interrompe la condivisione dello schermo o il relativo audio.
- Con **Espelli** un co-host può disconnettere un ospite o un altro co-host, tranne il creatore. L’ospite può chiedere di nuovo l’accesso, mentre un interno autorizzato può rientrare direttamente. L’espulsione non modifica account o permessi.
- **Esci** lascia la chiamata. In **Partecipanti → Termina per tutti** ogni co-host presente può confermare la chiusura dell’incontro, incluse le richieste in attesa. Il link e il codice restano validi fino alla scadenza o all’eliminazione della stanza.
- Aprire **Preferenze** dalla dashboard o dalla chiamata per scegliere il tema (automatico, chiaro o scuro) e attivare o disattivare i suoni di ingresso, uscita e richiesta di ammissione. Le impostazioni sono salvate nel browser e non modificano l’audio della conversazione.
- I token di ingresso sono validi al massimo 60 secondi. La scadenza della stanza è gestita dal server. Le modifiche ai permessi sostituiscono il canale LiveKit e interrompono la conferenza precedente. Anche la rimozione di un utente ruota i canali interni a cui aveva accesso. I partecipanti rimasti autorizzati possono rientrare dal link. La pulizia dei canali viene eseguita ogni cinque secondi con nuovi tentativi in caso di indisponibilità di LiveKit.
- La chat è quella della conferenza LiveKit e non viene archiviata. Prima di entrare si possono attivare separatamente microfono e webcam, entrambi inizialmente spenti. L’anteprima video è locale e si interrompe anche durante l’attesa di ammissione.

Dopo il primo ingresso riuscito, SoftMeet ricorda il nome dell’ospite esterno nel browser. Prima di ogni nuovo ingresso l’ospite può modificarlo oppure scegliere **Dimentica nome**. Una richiesta rifiutata non sostituisce il nome salvato.

## Notifiche push e installazione

Dopo l’accesso, aprire **Preferenze → Attiva notifiche push**, accettare il permesso del browser e scegliere **Invia notifica di prova**. Ogni dispositivo ha preferenze separate. Quando il browser lo consente, in **Preferenze** compare anche **Installa SoftMeet**. Su [iOS e iPadOS dalla versione 16.4](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) usare **Condividi → Aggiungi alla schermata Home**, quindi aprire SoftMeet dall’icona e abilitare le notifiche.

- Gli invitati ricevono inviti, modifiche e annullamenti. All’apertura della stanza, normalmente 10 minuti prima, il promemoria raggiunge anche l’organizzatore. Toccando l’avviso si apre il giorno dell’incontro o la stanza.
- L’organizzatore può ricevere avvisi per il primo ingresso di un altro utente interno e per gli ospiti in attesa. I co-host già collegati possono ricevere avvisi locali in secondo piano.
- Gli avvisi della chat richiedono la chiamata aperta in secondo piano. Il testo dei messaggi resta fuori dalle notifiche.

Le push del server possono arrivare a scheda chiusa. Con il browser completamente terminato la consegna dipende da sistema operativo e browser. Titoli e orari possono apparire sulla schermata di blocco. La scadenza della sessione non interrompe le push. Su dispositivi condivisi usare **Esci** o **Disattiva notifiche push** per rimuovere la sottoscrizione.

In produzione servono HTTPS e accesso in uscita sulla porta 443 ai servizi push dei browser. In sviluppo si può usare localhost. Il server genera le chiavi VAPID al primo avvio e le conserva con le sottoscrizioni in SQLite. Proteggere il volume e i backup. Per il contatto VAPID si può impostare `PUSH_CONTACT=mailto:admin@example.org` in `.env` con un indirizzo presidiato. Se omesso, viene usata l’origine di `APP_URL`. Non occorrono altri container.

## Calendario e inviti interni

In **Calendario → Programma incontro** scegliere titolo, icona e colore, data e ora, fuso e durata (da 5 minuti a 24 ore). I pallini sotto ogni giorno riprendono il colore delle stanze. Se ci sono più di quattro incontri, il calendario mostra anche il numero di quelli aggiuntivi. L’agenda usa il fuso del browser.

Il server crea una stanza privata dedicata 10 minuti prima dell’inizio, anche con tutti i browser chiusi. Se mancano meno di 10 minuti, la crea subito. Al riavvio recupera le aperture previste durante il fermo per gli incontri ancora in programma o in corso. Il codice e il comando **Entra** compaiono all’apertura. La fine prevista non interrompe la chiamata e la stanza resta disponibile finché non viene eliminata.

Solo l’organizzatore e gli utenti interni selezionati (fino a 100) vedono l’incontro e possono accedere alla stanza. Senza invitati l’accesso è riservato all’organizzatore. L’invito appare nel calendario personale, senza email. L’esportazione ICS include il link solo quando la stanza è già stata creata.

Fino alla fine prevista, gestire la stanza dal calendario. Annullare un incontro elimina anche la relativa stanza e disconnette i partecipanti. Se si sposta l’incontro oltre la finestra di apertura, la stanza attuale viene chiusa e ne viene creata una nuova 10 minuti prima del nuovo orario.

## Allegati in chiamata

Usare la graffetta in **Chat** quando è presente almeno un altro partecipante. LiveKit trasferisce file non vuoti di qualsiasi formato tramite il canale dati ai partecipanti connessi in quel momento. Il limite è 10 MiB per file e 100 MiB tra invii e ricezioni per scheda nella chiamata. I file vengono scaricati come dati binari, senza anteprima o scansione antivirus. Aprire solo allegati attendibili.

SoftMeet non salva i file sul server. Chi entra dopo non riceve lo storico. Il pulsante di download resta disponibile fino all’uscita dalla chiamata. Le copie già scaricate rimangono sul dispositivo.

## Operazioni

Il volume `softmeet-data` contiene SQLite in modalità WAL. Mantenere una sola istanza per volume. Prima di aggiornare creare un backup coerente con la funzione di backup SQLite oppure fermare il servizio e copiare l’intero contenuto di /data, inclusi eventuali file WAL. Conservare i backup cifrati fuori dal nodo. Per il ripristino fermare il servizio, ripristinare il volume con permessi di scrittura per l’utente node e riavviare. Non usare `down -v` sui dati di produzione.

Il controllo Docker verifica l’API e LiveKit integrato. Monitorare anche conferenze reali da reti esterne, spazio su disco, errori del proxy e disponibilità del servizio RTC. I log di LiveKit possono contenere dati dei partecipanti. Limitare accesso e conservazione.

## Test e immagine

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
docker build -t softmeet:local .
```

Per i test browser locali lasciare attivi LiveKit e il dev server per il relay Windows. Playwright avvia il frontend compilato e le API su localhost:5184 con un database di test separato. `CHROME` permette di indicare un eseguibile compatibile. Usare `E2E_URL` solo per un container di test vuoto con le credenziali fittizie del workflow.

La GitHub Action viene eseguita sulle pull request, sui push a main o master, sui tag v* e manualmente. Su runner nativi Linux AMD64 e ARM64 esegue audit npm, test delle API durante la build e test browser contro il container. Fuori dalle pull request allega `softmeet.tar.gz` e il checksum all’esecuzione per 14 giorni. Dopo il successo di entrambe le build pubblica un unico manifest multipiattaforma su GHCR con lo SHA completo e con `latest` sul ramo predefinito o con il tag di versione sui tag `v*`. Le pull request non pubblicano immagini. Il deploy resta manuale.

Al primo caricamento aprire [le impostazioni del pacchetto](https://github.com/users/davide-leva/packages/container/soft-meet/settings) e selezionare **Change visibility → Public** per consentire il pull anonimo. La visibilità del repository è indipendente da quella del pacchetto.

Docker seleziona automaticamente l’architettura corretta. Per usare l’archivio offline scegliere quello della propria architettura, impostare `SOFTMEET_IMAGE=softmeet:<sha>` e avviare Compose con `up -d --pull never` dopo il caricamento. Dopo aver estratto l’artefatto, verificare e caricare l’immagine.

```sh
sha256sum -c softmeet.tar.gz.sha256
docker load -i softmeet.tar.gz
```

Il frontend usa `vendor/avel-ui-0.4.0.tgz` per installare `@avel/ui` anche in CI e Docker senza accesso al registro interno. L’archivio contiene la libreria compilata e va condiviso solo con chi è autorizzato a riceverla. Per aggiornarla, sostituire l’archivio, aggiornare il percorso in `frontend/package.json` e rigenerare `package-lock.json` con `npm install --package-lock-only` dalla radice.

### APK Android su GitHub

Il workflow **SoftMeet Android** usa gli stessi eventi del container. Nelle pull request verifica la build di debug senza pubblicare file. Per le altre esecuzioni conserva `SoftMeet.apk` e `SoftMeet.apk.sha256` negli allegati di Actions per 14 giorni. Dal ramo predefinito e dai tag `v*` produce una release firmata e pubblica entrambi i file su GHCR in un pacchetto separato, con lo SHA completo e con `latest` o il tag di versione. Il pacchetto contiene solo i due file. Per estrarli con Docker Buildx:

```sh
echo 'FROM ghcr.io/davide-leva/soft-meet-android:latest' | docker buildx build --pull --output type=local,dest=./android-download -
cd android-download
sha256sum -c SoftMeet.apk.sha256
```

Per aggiornare un’installazione Android occorre conservare la stessa firma. Il workflow legge i secret Actions `ANDROID_KEYSTORE_BASE64` (PKCS12 codificato in Base64, alias `softmeet`) e `ANDROID_KEYSTORE_PASSWORD`. Conservare una copia di sicurezza privata della chiave e della password. La versione di debug locale usa una firma diversa. Per passare alla versione distribuita occorre disinstallare prima quella di debug, perdendo le impostazioni locali.
