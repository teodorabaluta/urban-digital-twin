# UrbanFlow Digital Twin — Functional Audit

## Audit funcțional

Am verificat cele 40 de rânduri în cod și prin teste și apeluri la API-ul local. Cerința celor trei scenarii integrate apare de două ori și intră o singură dată în punctaj. Charter-ul și defalcarea celor 65 de subcriterii nu se găsesc în repo, astfel că evaluarea se bazează pe cerințele formulate în tabel.

| Cerință | Status | Dovezi din cod | Lipsă și acțiune recomandată | Prioritate |
|---|---|---|---|---|
| Aplicație web cu navigare pe hartă în București | **IMPLEMENTED** | `App.jsx`, `Dashboard.jsx`, `RiskMap.jsx`, `TrafficMap.jsx`, `EnvironmentMap.jsx` | — | — |
| Hartă 3D interactivă | **IMPLEMENTED** | `RiskMap.jsx` pornește cu pitch 55°, iar layer-ul `fill-extrusion` MapTiler afișează clădirile 3D de la zoom 15; navigarea permite apropierea până la zoom 17,5 | Clădirile extrudate apar doar la zoom apropiat și numai în modul Risk; trafic/mediu rămân hărți 2D, ceea ce nu contrazice cerința singulară pentru platformă | P2 |
| Straturi tematice pentru clădiri, trafic și aer | **IMPLEMENTED** | `RiskMap.jsx`, `TrafficMap.jsx`, `EnvironmentMap.jsx` | — | — |
| Filtrare geografică și temporală | **IMPLEMENTED** | Sector filters in App.jsx and EnvironmentPage.jsx; hourly selectors in TrafficPage.jsx and EnvironmentPage.jsx. | No calendar date picker, but the requirement allows date or hour and the supported flows expose hour selection. | P2 |
| Afișarea indicatorilor urbani | **IMPLEMENTED** | `RiskSidebar.jsx`, `TrafficPage.jsx`, `EnvironmentPage.jsx` afișează indicatori pentru modulele lor. | — | P2 |
| Dashboard centralizat de analiză | **PARTIALLY IMPLEMENTED** | `Dashboard.jsx` este navigatorul modulelor. | Indicatorii rămân în pagini separate; nu există o sinteză centrală de analiză. | P2 |
| Surse, timestamp și distincția dintre date măsurate/modelate | **IMPLEMENTED** | `DataProvenance.jsx` afișează sursa, tipul datelor și datele relevante în Risc, Trafic și Mediu. Expertizele AMCCRS, simulările, traficul live și observațiile provizorii sunt identificate distinct. | Data publicării listei AMCCRS și ora observației pentru tile-urile TomTom sunt afișate ca nespecificate. | — |
| Trafic: hartă, aglomerări și hotspot-uri | **IMPLEMENTED** | `ai/traffic.py` calculează aglomerarea și hotspot-urile modelate; `TrafficMap.jsx` le afișează. API-ul local a răspuns pentru starea modelată și a indicat TomTom configurat. | Tile-urile live rămân neverificate în browser. | — |
| Evoluție temporală a traficului | **IMPLEMENTED** | ai/traffic_model.py applies a 24-hour demand profile and TrafficPage.jsx lets users select an hour. | Typical weekday profile is assumed, not historical or calibrated forecast data. | P2 |
| Restricții și redirecționarea traficului | **PARTIALLY IMPLEMENTED** | `ai/restrictions.py`, `ai/roadgraph.py`, `TrafficPage.jsx` | A* și alocarea incrementală există, dar cererea este aproximată la nivel de drum, nu modelată prin perechi origine–destinație. Închiderea parțială blochează muchia grafului întreagă, iar scăderea fluxului nu este proporțională cu fracția închisă | **P0** |
| Rute alternative și redistribuirea fluxului | **PARTIALLY IMPLEMENTED** | `Simulation._assign` și `RoadGraph.shortest_path` calculează devieri. `_impact` returnează `divertedVph`, `noAlternative` și `detourSeconds`. | Lipsesc vizualizarea traseelor alternative și cererea pe perechi origine–destinație. | P1 |
| Compararea traficului normal cu scenariul simulat | **IMPLEMENTED** | ai/traffic.py returns baseline, delta and summary; TrafficPage.jsx displays before/after traffic metrics. | — | — |
| Compararea scenariilor de trafic și accesibilitate rutieră | **NOT IMPLEMENTED** | `TrafficPage.jsx` combină restricții într-un scenariu activ și îl compară cu situația de referință. | Lipsesc comparația între scenarii distincte și analiza accesibilității între origine și destinație. | P1 |
| Clădiri cu risc seismic și detalii individuale | **IMPLEMENTED** | `db/init.sql`, `backend/routes/riskZones.js`, `RiskMap.jsx`, `BuildingDetailsPanel.jsx` | — | — |
| Informații seismice oficiale și actualizate | **PARTIALLY IMPLEMENTED** | Importul AMCCRS păstrează anul expertizei și data importului. Clădirile existente primesc anul din CSV dacă potrivirea este unică, iar data importului lipsă primește data migrării. API-ul și panoul clădirii expun metadatele. | CSV-ul nu include data publicării sau actualizării listei. Actualitatea listei rămâne neverificată. | P1 |
| Simulare ipotetică de cutremur și clădiri afectate | **IMPLEMENTED** | `App.jsx`, `backend/routes/simulations.js` și `ai/impact.py` implementează simularea și rezultatele pe clădire. | Modelul este euristic. Apelul local de verificare a expirat. | — |
| Obstacole pe drumuri și accesibilitate după cutremur | **NOT IMPLEMENTED** | Nu există legătură între rezultatul din `ai/impact.py` și `ai/traffic.py` | Definiți modelul de avariere/obstrucție și furnizați segmente afectate către simulatorul de trafic | **P0** |
| Rute devenite inaccesibile după cutremur | **NOT IMPLEMENTED** | Nu există endpoint sau funcție pentru acest flux | Adăugați analiză de rute și acces către destinații relevante, bazată pe drumurile afectate | **P0** |
| Indicatori de aer și distribuție spațială | **IMPLEMENTED** | `backend/services/environment.js` furnizează grila Open-Meteo, afișată de `EnvironmentMap.jsx`. API-ul local a returnat 12 celule pentru aer. | Rezoluția CAMS este de aproximativ 11 km. | — |
| Concentrații pentru poluanți individuali | **IMPLEMENTED** | `EnvironmentPage.jsx`, `utils/environment.js` | Valorile și unitățile provin din grila Open-Meteo; nu sunt măsurători stradale | — |
| Emisii estimate pe segmente de drum | **IMPLEMENTED** | ai/environment.py calculates road-level E=Q*L*EF(v) estimates with Tier 1 EMEP/EEA factors and disclosed fleet/speed assumptions. | Flow and fleet composition are modeled assumptions, not measured Bucharest counts; speed correction is a screening assumption. | P2 |
| Schimbări ale concentrațiilor atmosferice | **PARTIALLY IMPLEMENTED** | `dispersion_delta()` calculează variații pentru PM2.5 și PM10 dacă primește geometria. `calculate_emissions()` omite `coords` și `mid`, astfel încât fluxul complet sare peste drumuri. | Reproducerea controlată din secțiunea de verificări confirmă defectul. | P0 |
| Comparație înainte/după și zone cu variații | **PARTIALLY IMPLEMENTED** | `EnvironmentPage.jsx` și `EnvironmentMap.jsx` oferă comparații de emisii și afișarea diferențelor de concentrație. | Comparația de concentrație rămâne ineficientă din cauza lipsei geometriei în dispersie. | P0 |
| Date reale de la stații de monitorizare | **PARTIALLY IMPLEMENTED** | `ai/eea_stations.py`, `/api/environment/stations` și `EnvironmentMap.jsx` implementează ingestia și afișarea observațiilor provizorii. | API-ul local a returnat zero stații și `measured data unavailable`. Testul existent verifică câmpuri și tratarea erorii furnizorului. | P1 |
| Flux trafic → mediu | **PARTIALLY IMPLEMENTED** | TrafficPage.jsx passes active restrictions through sessionStorage; /api/environment/simulate recalculates emissions from traffic model output. | Emission changes work, but concentration changes are currently zero due to missing road geometry in the dispersion pipeline; scenarios are not persistent. | **P0** |
| Flux cutremur → clădiri afectate → drumuri → trafic → poluare | **NOT IMPLEMENTED** | Modulele seism, trafic și mediu sunt independente | Implementați interfața comună pentru obstacole și transmiteți rezultatele între modelele de trafic și mediu | **P0** |
| Acces pentru intervenții și coridoare vulnerabile | **PLACEHOLDER** | `Dashboard.jsx` include Emergency Response; `App.jsx` afișează un `module-placeholder` pentru acel modul | Nu există calcul de acces, servicii de urgență sau coridoare | **P0** |
| Cel puțin trei scenarii urbane integrate | **NOT IMPLEMENTED** | Nu există model/persistență pentru scenarii integrate | Implementați și testați trei scenarii demonstrabile, inclusiv unul seismic | **P0** |
| Comparație și prezentare rezultate interdisciplinare | **PARTIALLY IMPLEMENTED** | `TrafficPage.jsx`, `EnvironmentPage.jsx` | Traficul și mediul au comparații proprii; nu există comparație comună trafic–seismic–mediu | P1 |
| Rapoarte pentru decidenți și export | **NOT IMPLEMENTED** | Nu există endpoint, UI sau serviciu de export | Adăugați export folosind infrastructura existentă, dacă apare; includeți scenarii, surse, metodă și limitări | P1 |
| Evaluare de locație: acces, trafic, poluare și risc | **PARTIALLY IMPLEMENTED** | Selecție de clădire/drum/celulă în paginile modulelor | Nu există o evaluare unificată pentru aceeași locație și nici componenta de accesibilitate | P1 |
| Conturi, acces controlat și roluri | **NOT IMPLEMENTED** | Nu există autentificare, utilizatori sau middleware de autorizare în `backend/server.js` | Adăugați identitate, autorizare și roluri înaintea utilizării cu acces restricționat | **P0** |
| Protecția datelor și securitatea informației | **PARTIALLY IMPLEMENTED** | `backend/server.js` configurează CORS și limita JSON. Cheia TomTom rămâne în backend, iar Dockerfile-urile AI și backend declară utilizatori non-root. | Lipsesc autentificarea, limitarea ratei și jurnalul de audit. | P1 |
| Actualizări, backup și recuperare | **PARTIALLY IMPLEMENTED** | `Makefile` oferă import și geocodare, iar `docker-compose.yml` persistă PostgreSQL într-un volum. | Reimportul este manual. Lipsesc o procedură de backup și o restaurare verificată. | P1 |
| Acoperire de minimum 20 intersecții | **IMPLEMENTED** | Am numărat 1.580 de coordonate comune între căi OSM cu nume distincte din cele 7.153 de căi. | Numărătoarea confirmă pragul pentru rețeaua disponibilă. Lipsește un contur GIS separat al zonei pilot. | — |
| Minimum 200 clădiri | **IMPLEMENTED** | Am numărat 2.794 de rânduri CSV și 2.794 de înregistrări cu coordonate în intervalul verificat pentru București prin API-ul local. | Numărătoarea nu măsoară precizia fiecărei geocodări. | — |
| Informații despre sursele datelor | **IMPLEMENTED** | Surse documentate în `README.md`, serviciul de mediu și interfața Environment. | — | P2 |
| Cel puțin trei scenarii integrate | **NOT IMPLEMENTED** | Nu există model/persistență pentru scenarii integrate | Implementați și testați trei scenarii demonstrabile, inclusiv unul seismic | **P0** |
| 90% teste critice trecute | **NOT VERIFIED** | Au trecut toate cele 27 de teste existente. | Lipsește inventarul testelor critice care ar permite calculul pragului de 90%. | P1 |
| Zero defecte critice nerezolvate | **NOT MET** | Testul controlat confirmă un defect de dispersie marcat P0 în audit. | Remediați transferul geometriei și verificați fluxul complet. | P0 |

## Acoperire estimată

Punctajul folosește cele 39 de criterii distincte. Un criteriu implementat valorează 1 punct, unul parțial 0,5 și un placeholder 0,25. Criteriile neimplementate, neverificate sau neîndeplinite au 0 puncte. Procentul descrie acoperirea pe această listă.

| Modul | Punctaj / criterii | Acoperire estimată |
|---|---:|---:|
| Platformă generală | 6.5 / 7 | 93% |
| Traffic Intelligence | 4 / 6 | 67% |
| Seismic Intelligence | 2.5 / 5 | 50% |
| Environmental Monitoring | 4.5 / 6 | 75% |
| Simulări urbane integrate | 0.75 / 4 | 19% |
| Analiză și raportare | 1 / 3 | 33% |
| Administrare și securitate | 1 / 3 | 33% |
| Criterii de acceptanță | 3 / 5 | 60% |
| **Total** | **23.25 / 39** | **60%** |

## Verificări și limite

- Au trecut **27 din 27 de teste** (11 Python, 7 backend, 9 frontend), lintul și buildul frontend. Testul de import verifică preluarea anului expertizei și excluderea potrivirilor ambigue. Migrarea unui volum PostgreSQL existent și verificarea vizuală în browser rămân deschise.
- API-ul local a returnat starea modelată de trafic, 7.153 căi, 2.794 de clădiri, 12 celule de calitate a aerului și 15 celule de temperatură. EEA a returnat zero observații. Cererile pentru statistica spațiilor verzi și simularea seismică au expirat.
- Într-o rețea sintetică, închiderea unui drum a redus emisiile PM2.5 de la 19,40 la 0 g/h. Fluxul complet a raportat dispersie disponibilă și diferențe zero. Când intrarea directă în dispersie a inclus geometria drumului, diferențele au fost −0,01208 µg/m³ pentru PM2.5 și −0,01629 µg/m³ pentru PM10. Testele existente exercită dispersia cu geometrie și emisiile cu dispersia dezactivată, în teste separate.

## Priorități din audit

- Corectarea transferului geometriei către dispersie și verificarea fluxului complet cu un caz care produce diferențe nenule.
- Conectarea impactului seismic la obstrucții, accesibilitate, trafic și poluare. Acest flux lipsește și blochează demonstrarea celor trei scenarii integrate.
- Validarea observațiilor EEA și documentarea versiunii listei seismice. Pentru criteriul de 90% este necesar și inventarul testelor critice.

## Funcționalități suplimentare față de aplicația inițială

- Selecție de segmente rutiere A–B pe geometria OSM, limită de viteză și închideri de drum/arie.
- Mod de trafic live TomTom separat de traficul modelat.
- Straturi de prognoză meteo și calitate a aerului, poligoane OSM pentru spații verzi și comparație de impact de mediu pentru scenarii de trafic.
- Rutare pe graf direcționat, ținând cont de sensuri unice, cu redistribuire estimată a fluxului.
