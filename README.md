# SoftMeet

SoftMeet è un’app per riunioni interne e pubbliche. L’immagine Docker contiene il frontend React compilato, le API Node.js e LiveKit Server. Il proxy esterno termina TLS. L’applicazione e LiveKit ricevono HTTP e WebSocket senza certificati nel container.

## Struttura

- `frontend/` contiene React, TypeScript, @avel/ui, LiveKit Components e i test Playwright.
- `server/` contiene le API Express, il database SQLite, l’emissione dei token LiveKit e i test Node.
- `Dockerfile` costruisce l’immagine di runtime. `compose.yaml` configura una singola istanza con volume persistente. `compose.dev.yaml` avvia il solo LiveKit per lo sviluppo.
- `.github/workflows/image.yml` verifica il progetto e produce un archivio Docker per Linux amd64.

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

- Le stanze interne sono aperte a tutti gli utenti o solo ai destinatari selezionati. Il creatore conserva l’accesso. Solo il creatore può modificare o eliminare una stanza.
- Per una stanza pubblica aprire il link in una finestra privata, inserire un nome e chiedere l’accesso. Il creatore vede le richieste durante la conferenza. L’approvazione abilita un singolo ritiro del token. Le richieste inattive scadono dopo 60 secondi.
- I token di ingresso sono validi al massimo 60 secondi. La scadenza della stanza è gestita dal server. Le modifiche ai permessi sostituiscono il canale LiveKit e interrompono la conferenza precedente. Anche la rimozione di un utente ruota i canali interni a cui aveva accesso. I partecipanti rimasti autorizzati possono rientrare dal link. La pulizia dei canali viene eseguita ogni cinque secondi con nuovi tentativi in caso di indisponibilità di LiveKit.
- La chat è quella della conferenza LiveKit e non viene archiviata. Prima di entrare si possono attivare separatamente microfono e webcam, entrambi inizialmente spenti. L’anteprima video è locale e si interrompe anche durante l’attesa di ammissione. La demo non invia email.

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
