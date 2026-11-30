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
| Trafic: hartă, aglomerări și hotspot-uri | **IMPLEMENTED** | `ai/traffic/service.py` calculează aglomerarea și hotspot-urile modelate; `TrafficMap.jsx` le afișează. API-ul local a răspuns pentru starea modelată și a indicat TomTom configurat. | Tile-urile live rămân neverificate în browser. | — |
| Evoluție temporală a traficului | **IMPLEMENTED** | ai/traffic/model.py applies a 24-hour demand profile and TrafficPage.jsx lets users select an hour. | Typical weekday profile is assumed, not historical or calibrated forecast data. | P2 |
| Restricții și redirecționarea traficului | **PARTIALLY IMPLEMENTED** | `ai/traffic/restrictions.py`, `ai/traffic/roadgraph.py`, `TrafficPage.jsx` | A* și alocarea incrementală există, dar cererea este aproximată la nivel de drum, nu modelată prin perechi origine–destinație. Închiderea parțială blochează muchia grafului întreagă, iar scăderea fluxului nu este proporțională cu fracția închisă | **P0** |
| Rute alternative și redistribuirea fluxului | **PARTIALLY IMPLEMENTED** | `Simulation._assign` și `RoadGraph.shortest_path` calculează devieri. `_impact` returnează `divertedVph`, `noAlternative` și `detourSeconds`. | Lipsesc vizualizarea traseelor alternative și cererea pe perechi origine–destinație. | P1 |
| Compararea traficului normal cu scenariul simulat | **IMPLEMENTED** | ai/traffic/service.py returns baseline, delta and summary; TrafficPage.jsx displays before/after traffic metrics. | — | — |
| Compararea scenariilor de trafic și accesibilitate rutieră | **NOT IMPLEMENTED** | `TrafficPage.jsx` combină restricții într-un scenariu activ și îl compară cu situația de referință. | Lipsesc comparația între scenarii distincte și analiza accesibilității între origine și destinație. | P1 |
| Clădiri cu risc seismic și detalii individuale | **IMPLEMENTED** | `db/init.sql`, `backend/routes/riskZones.js`, `RiskMap.jsx`, `BuildingDetailsPanel.jsx` | — | — |
| Informații seismice oficiale și actualizate | **IMPLEMENTED** | Utilizatorul a confirmat descărcarea listei oficiale AMCCRS. Importul păstrează anul expertizei și data importului, afișate în panoul clădirii. | Data publicării sau actualizării listei nu este indicată în CSV. | — |
| Simulare ipotetică de cutremur și clădiri afectate | **IMPLEMENTED** | `App.jsx`, `backend/routes/simulations.js` și `ai/seismic/impact.py` implementează simularea și rezultatele pe clădire. | Modelul este euristic. Apelul local de verificare a expirat. | — |
| Obstacole pe drumuri și accesibilitate după cutremur | **NOT IMPLEMENTED** | Nu există legătură între rezultatul din `ai/seismic/impact.py` și `ai/traffic/service.py` | Definiți modelul de avariere/obstrucție și furnizați segmente afectate către simulatorul de trafic | **P0** |
| Rute devenite inaccesibile după cutremur | **NOT IMPLEMENTED** | Nu există endpoint sau funcție pentru acest flux | Adăugați analiză de rute și acces către destinații relevante, bazată pe drumurile afectate | **P0** |
| Indicatori de aer și distribuție spațială | **IMPLEMENTED** | `backend/services/environment.js` furnizează grila Open-Meteo, afișată de `EnvironmentMap.jsx`. API-ul local a returnat 12 celule pentru aer. Harta și legenda AQI folosesc albastru intens pentru Good și albastru deschis pentru Fair. | Rezoluția CAMS este de aproximativ 11 km. | — |
| Concentrații pentru poluanți individuali | **IMPLEMENTED** | `EnvironmentPage.jsx` deschide modulul pe PM2.5 și selectează prima oră corectată cu ML. `/api/environment/forecast` și `ai/forecast/model.py` oferă corecții pentru PM2.5 și PM10, cu revenire la CAMS brut la orele fără corecție. | Corecția este uniformă la nivelul orașului. Modelul curent este experimental și nu a atins pragul de validare. Valorile afișate sunt modelate. | — |
| Emisii estimate pe segmente de drum | **IMPLEMENTED** | ai/environment/model.py calculates road-level E=Q*L*EF(v) estimates with Tier 1 EMEP/EEA factors and disclosed fleet/speed assumptions. | Flow and fleet composition are modeled assumptions, not measured Bucharest counts; speed correction is a screening assumption. | P2 |
| Schimbări ale concentrațiilor atmosferice | **IMPLEMENTED** | `simulate_environment()` transmite poziția fiecărui drum către dispersie. Testul integrat verifică variații nenule de PM2.5 și PM10 în aval de vânt. | Estimarea este orientativă și depinde de disponibilitatea vântului. | — |
| Comparație înainte/după și zone cu variații | **IMPLEMENTED** | `EnvironmentPage.jsx` și `EnvironmentMap.jsx` afișează diferențele când există un scenariu cu restricții. Testul confirmă că valoarea de după scenariu include variația calculată. | Variațiile de concentrație sunt estimate pentru PM2.5 și PM10. | — |
| Date reale de la stații de monitorizare | **PARTIALLY IMPLEMENTED** | `ai/environment/eea_stations.py`, `/api/environment/stations` și `EnvironmentMap.jsx` implementează ingestia și afișarea observațiilor provizorii. Colectarea istorică a returnat observații de la șapte stații, dintre care două cu PM2.5. | În verificarea din 30 noiembrie 2026, furnizorul nu a returnat observații eligibile în intervalul de șapte zile folosit de model. Marcajele și corecția ML depind de disponibilitatea datelor. | P1 |
| Flux trafic → mediu | **IMPLEMENTED** | Restricțiile confirmate și ora simulării sunt păstrate în sesiunea browserului. Environmental Monitoring folosește scenariul pentru emisii și dispersie. Resetarea comparației de mediu păstrează restricțiile din Traffic. | Persistența acoperă navigarea și reîncărcarea aceluiași tab. | — |
| Flux cutremur → clădiri afectate → drumuri → trafic → poluare | **NOT IMPLEMENTED** | Modulele seism, trafic și mediu sunt independente | Implementați interfața comună pentru obstacole și transmiteți rezultatele între modelele de trafic și mediu | **P0** |
| Acces pentru intervenții și coridoare vulnerabile | **IMPLEMENTED** | Emergency Management calculează accesul rutier și grupează segmentele clasate într-o opțiune pentru fiecare stradă. La selectare, harta evidențiază segmentele clasate cu linie continuă și traseul OSM al străzii cu linie întreruptă. | Clasamentul măsoară suprapunerea rutelor estimate în scenariul de referință. | — |
| Cel puțin trei scenarii urbane integrate | **NOT IMPLEMENTED** | Nu există model/persistență pentru scenarii integrate | Implementați și testați trei scenarii demonstrabile, inclusiv unul seismic | **P0** |
| Comparație și prezentare rezultate interdisciplinare | **PARTIALLY IMPLEMENTED** | `TrafficPage.jsx`, `EnvironmentPage.jsx` | Traficul și mediul au comparații proprii; nu există comparație comună trafic–seismic–mediu | P1 |
| Rapoarte pentru decidenți și export | **PARTIALLY IMPLEMENTED** | `ai/assistant/`, `backend/routes/assistant.js` și `AiReport.jsx` oferă rapoarte pentru Risc, Trafic, Mediu și Urgențe, cu verificarea cifrelor, șablon de rezervă, copiere și descărcare `.txt`. Raportul de Urgențe acoperă grila de vulnerabilitate și rutele modelate. | Lipsesc exportul unificat și raportul comun pentru scenarii integrate. Generarea prin Gemini necesită `GEMINI_API_KEY`. | P1 |
| Evaluare de locație: acces, trafic, poluare și risc | **PARTIALLY IMPLEMENTED** | Selecție de clădire/drum/celulă în paginile modulelor | Nu există o evaluare unificată pentru aceeași locație și nici componenta de accesibilitate | P1 |
| Conturi, acces controlat și roluri | **OUT OF SCOPE** | UrbanFlow este un demo public, cu acces direct la module. | Conturile și rolurile sunt excluse din punctaj. | — |
| Protecția datelor și securitatea informației | **IMPLEMENTED** | Pentru scopul de demo public, `backend/server.js` configurează CORS și limita JSON, cheia TomTom rămâne în backend, Dockerfile-urile AI și backend declară utilizatori non-root, iar rutele de rapoarte AI au limitare de cereri. | Jurnalul de audit al utilizatorilor și limitarea generală a cererilor sunt în afara scopului agreat. | — |
| Actualizări, backup și recuperare | **PARTIALLY IMPLEMENTED** | `Makefile` oferă import și geocodare, iar `docker-compose.yml` persistă PostgreSQL într-un volum. | Reimportul este manual. Lipsesc o procedură de backup și o restaurare verificată. | P1 |
| Acoperire de minimum 20 intersecții | **IMPLEMENTED** | Am numărat 1.580 de coordonate comune între căi OSM cu nume distincte din cele 7.153 de căi. | Numărătoarea confirmă pragul pentru rețeaua disponibilă. Lipsește un contur GIS separat al zonei pilot. | — |
| Minimum 200 clădiri | **IMPLEMENTED** | Am numărat 2.794 de rânduri CSV și 2.794 de înregistrări cu coordonate în intervalul verificat pentru București prin API-ul local. | Numărătoarea nu măsoară precizia fiecărei geocodări. | — |
| Informații despre sursele datelor | **IMPLEMENTED** | Surse documentate în `README.md`, serviciul de mediu și interfața Environment. | — | P2 |
| Cel puțin trei scenarii integrate | **NOT IMPLEMENTED** | Nu există model/persistență pentru scenarii integrate | Implementați și testați trei scenarii demonstrabile, inclusiv unul seismic | **P0** |
| 90% teste critice trecute | **NOT VERIFIED** | Suitele automate includ o regresie pentru dispersie. | Lipsește inventarul testelor critice care ar permite calculul pragului de 90%. | P1 |
| Zero defecte critice nerezolvate | **NOT VERIFIED** | Defectul P0 de dispersie a fost remediat și verificat pe o rețea sintetică și pe rețeaua OSM din repo. | Acceptanța întregii platforme rămâne de verificat. | P1 |

## Acoperire estimată

Din cele 39 de criterii distincte, 38 intră în punctaj. Criteriile din afara scopului sunt excluse. Un criteriu implementat valorează 1 punct, unul parțial 0,5 și un placeholder 0,25. Criteriile neimplementate, neverificate sau neîndeplinite au 0 puncte.

| Modul | Punctaj / criterii | Acoperire estimată |
|---|---:|---:|
| Platformă generală | 6.5 / 7 | 93% |
| Traffic Intelligence | 4 / 6 | 67% |
| Seismic Intelligence | 3 / 5 | 60% |
| Environmental Monitoring | 5.5 / 6 | 92% |
| Simulări urbane integrate | 2 / 4 | 50% |
| Analiză și raportare | 1.5 / 3 | 50% |
| Administrare și securitate | 1.5 / 2 | 75% |
| Criterii de acceptanță | 3 / 5 | 60% |
| **Total** | **27 / 38** | **71%** |

## Verificări și limite

- În ultimele verificări ale suitelor au trecut **51 de teste Python**, **20 de teste backend** și **19 teste frontend**. Testele zonelor prioritare acoperă gruparea, geometria, ordinea, cache-ul și randarea listei. Testele de urgențe acoperă clasificarea OSM, selecția rutelor, decuparea grilei, clasificarea accesibilității, cache-ul, verificarea cifrelor din raport și gruparea segmentelor pe străzi.
- Rapoartele pentru Risc, Trafic și Mediu au fost verificate anterior cu Gemini live. Raportul de Urgențe a fost testat cu răspunsuri Gemini simulate, inclusiv respingerea cifrelor neconfirmate și textul de rezervă.
- Verificările anterioare ale API-ului local au returnat starea modelată de trafic, 7.153 căi și 2.794 de clădiri. Cererile pentru statistica spațiilor verzi și simularea seismică au expirat atunci.
- La 30 noiembrie 2026, API-ul local a returnat 12 celule de calitate a aerului, 15 celule meteo și 48 de ore CAMS pentru prognoza de fond, cu `fallbackReason: insufficient_inputs`. Fereastra EEA de șapte zile a returnat zero observații eligibile. O verificare separată cu datele reale salvate a produs 48 de corecții orare ML.
- Am construit pipeline-ul complet de corecție, iar pe datele disponibile (aproximativ o lună) modelul nu depășește CAMS pentru ambii poluanți, de aceea rămâne experimental. În testul cronologic la 24 de ore, MAE a fost 2,83 µg/m³ pentru PM2.5 și 3,97 µg/m³ pentru PM10, față de 2,69 și 4,11 µg/m³ pentru CAMS brut. Setul pregătit cuprinde 9.112 exemple eligibile, împărțite cronologic pentru antrenare și evaluare. `ai/forecast-data/training-report.json` include și RMSE, R² și MBE.
- În testul sintetic, închiderea drumului reduce concentrațiile în aval de vânt. Variațiile în amonte și în scenariul fără restricții rămân zero. Pe rețeaua OSM din repo (7.153 drumuri), o închidere de arie a produs la receptorul de test variații de −0,42356 µg/m³ pentru PM2.5 și −0,59027 µg/m³ pentru PM10. Testele au rulat local, fără containere.

## Priorități din audit

- Conectarea impactului seismic la obstrucții, accesibilitate, trafic și poluare. Acest flux lipsește și blochează demonstrarea celor trei scenarii integrate.
- Validarea observațiilor EEA. Pentru criteriul de 90% este necesar și inventarul testelor critice.

## Funcționalități suplimentare față de aplicația inițială

- Zone prioritare în analiza seismică. DBSCAN grupează clădirile geocodate la scara aleasă. Harta și clasamentul prezintă zonele și statisticile lor, iar clădirile negrupate rămân vizibile. Scorul este euristic și nu face predicții.

- Selecție de segmente rutiere A–B pe geometria OSM, limită de viteză și închideri de drum/arie.
- Mod de trafic live TomTom separat de traficul modelat.
- Straturi de prognoză meteo și calitate a aerului, poligoane OSM pentru spații verzi și comparație de impact de mediu pentru scenarii de trafic.
- Rutare pe graf direcționat, ținând cont de sensuri unice, cu redistribuire estimată a fluxului.
- Rapoarte explicative AI (Google Gemini) pentru Risc, Trafic, Mediu și Urgențe. Python calculează cifrele, textul este verificat, iar raportul se poate copia, descărca și ascunde.
