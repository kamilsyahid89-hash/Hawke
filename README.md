# Hawke — Drone Pilot Logbook

> This repo also contains **IPOE Workspace**, an offline intelligence preparation of the operational environment PWA, in [`ipoe/`](ipoe/README.md). It is served at `/ipoe/`.

A drone pilot logbook that you can install on your phone (a PWA). It works fully offline, and everything stays on your device.

## Features

- **Flight timer**: tap *Take off* in the field and *Land* when you're done. This opens a new flight entry with the date, times, duration, aircraft and GPS position already filled in.
- **Flight log**: date, take-off and landing times, duration, aircraft, purpose, location with GPS, airspace, authorization, max altitude and distance, flight mode (VLOS/EVLOS/BVLOS/FPV), weather, batteries, pre-flight checklist, incidents and notes.
- **Aircraft**: make, model, serial number, weight, registration and its expiry, status (Active / In maintenance / Retired), and hours per aircraft.
- **Dashboard**: total hours, hours this month, flights in the last 90 days, time per aircraft, and warnings when your certificate, insurance or a drone registration is about to expire.
- **Search and filter** flights, grouped by month.
- **Export**: a CSV of your flights for spreadsheets or regulators, plus a full JSON backup and restore.
- **Offline**: a service worker caches the app shell, and data is saved in `localStorage` with persistent storage requested.

There's no build step: it's plain HTML, CSS and JavaScript.

## Run locally

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

## Deploy and install on your phone

A PWA has to be served over HTTPS. The included workflow deploys it to GitHub Pages:

1. In the repo, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
2. Push to `main` or the default branch, or run the *Deploy to GitHub Pages* workflow by hand.
3. Open `https://<user>.github.io/<repo>/` on your phone:
   - **Android (Chrome):** menu → *Install app*, or use the *Install Hawke* button on the Pilot tab.
   - **iPhone (Safari):** Share → *Add to Home Screen*.

Any static host also works, such as Netlify, Cloudflare Pages or Vercel.

## Your data

Data lives only in the browser on that device. Use **Pilot → Backup (JSON)** regularly, and **Restore backup** to move your data to a new phone.
