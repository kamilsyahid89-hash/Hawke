# IPOE Workspace

An installable, offline-first PWA for **Intelligence Preparation of the Operational Environment**. It walks you through the four IPOE steps for each operation and builds a brief from what you enter.

## Features

- **Operations**: keep several workspaces, each with its mission, commander's intent, timeframe and a classification/handling banner shown on every page.
- **Step 1, Define the OE**: AO, area of influence, AOI, significant characteristics, holdings, gaps, assumptions, and PIRs with LTIOV, indicators and status.
- **Step 2, Environmental effects**: an OAKOC terrain analysis (effects on friendly and threat forces), a weather forecast, a tap-to-rate weather effects matrix (F/M/U), an ASCOPE × PMESII-PT civil considerations matrix, and threat effects.
- **Step 3, Evaluate the threat**: current situation, threat forces (order of battle, capabilities, vulnerabilities, TTPs), threat models and a prioritised HVT list.
- **Step 4, Threat COAs**: COAs with MLCOA/MDCOA designation, a likelihood × danger plot, NAIs (the event template) linked to COAs and PIRs, an automatic event matrix, and decision points.
- **Brief**: generated from your entries, with BLUF, terrain/weather/civil tables, threat, COAs, event matrix and collection matrix. Copy it as Markdown, download it, print it or save it as PDF, or share it.
- **Tools** (all offline):
  - Live DTG in Zulu and local time.
  - GPS position to MGRS and DMS, and MGRS back to lat/lon.
  - Illumination data for up to 14 days: BMNT, sunrise, sunset, EENT, moonrise, moonset, and moon % and phase. It can be added to an operation's weather.
- **Guide**: the four steps with their sub-steps and products, plus OAKOC, ASCOPE, PMESII-PT, METT-TC, weather factors and a searchable glossary.
- **Training example**: a fully fictional scenario, *EXERCISE IRON VALLEY*, so you can see a completed IPOE.
- **Data**: everything is stored on the device. You can export or import one operation or back up everything as JSON.

> Use the app for unclassified planning, training and exercises only. Do not enter classified information on a personal or unaccredited device.

## Run locally

From the repository root:

```sh
python3 -m http.server 8000
# open http://localhost:8000/ipoe/
```

## Install on your phone

Once GitHub Pages is deployed (see the root README), open `https://<user>.github.io/<repo>/ipoe/` on your phone:

- **Android (Chrome):** menu → *Install app*, or use the *Install app* button on the Ops page.
- **iPhone (Safari):** Share → *Add to Home Screen*.

The app then works without a connection.
