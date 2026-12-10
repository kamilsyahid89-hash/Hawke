# Hawke — Drone Pilot Logbook

> This repo also contains **IPOE Workspace**, an offline intelligence preparation of the operational environment PWA, in [`ipoe/`](ipoe/README.md). It is served at `/ipoe/`.

A drone pilot logbook you install on your phone (a PWA). Pilots sign in with a username and password, and their logbooks are stored on a server ([Supabase](https://supabase.com)). Each phone also keeps a copy, so pilots can log flights with no signal. The phone uploads them automatically when it's back online.

## Features

- **Accounts:** pilots register with a username and password. New accounts stay *pending* until an admin approves them.
- **Access rules enforced by the database:** pilots can see and edit only their own aircraft and flights. Admins can see every pilot's logbook. People who aren't signed in get nothing.
- **Admin area:** approve or reject new accounts, disable accounts, make other pilots admins, view any pilot's logbook and flights, and export CSVs for one pilot or for everyone.
- **Works offline:** flights are saved on the phone first and uploaded when there's signal. A badge in the top bar shows *Synced*, *N to upload* or *Offline*.
- **Several devices:** sign in on another phone and your logbook comes with you. Edits and deletions sync between devices.
- **Flight timer:** tap *Take off* in the field and *Land* when you're done. A new flight entry opens with the times, duration, aircraft and GPS position filled in.
- **Flight log:** date, times, duration, aircraft, purpose, location with GPS, airspace, authorization, max altitude and distance, flight mode, weather, batteries, pre-flight checklist, incidents and notes.
- **Aircraft:** make, model, serial number, weight, registration and its expiry, status, and hours per aircraft.
- **Dashboard:** total hours, hours this month, flights in the last 90 days, time per aircraft, and warnings when a certificate, insurance or registration is about to expire.
- **Export:** a CSV of flights, a JSON backup, and importing a backup file into your account.

It's plain HTML, CSS and JavaScript with no build step.

## Setup

### 1. Create the Supabase project (free)

1. Sign up at [supabase.com](https://supabase.com) and create a **new project**. Pick any name, set a database password and choose a region close to you.
2. Open **SQL Editor → New query**, paste in the whole of [`supabase/schema.sql`](supabase/schema.sql), and click **Run**.
3. Open **Authentication → Sign In / Providers → Email**:
   - turn **off** "Confirm email". Hawke uses usernames, not real email addresses, so confirmation emails can't be delivered.
   - leave "Allow new users to sign up" **on**.
4. Open **Project Settings → API** (or **Data API**) and copy:
   - the **Project URL**
   - the **anon / public** (or "publishable") key.

   Never use the `service_role` or secret key.

### 2. Connect the app

Put those two values in [`config.js`](config.js):

```js
window.HAWKE_CONFIG = {
  supabaseUrl: 'https://xxxxxxxx.supabase.co',
  supabaseAnonKey: 'eyJ...',
  usernameDomain: 'pilots.hawke.app',
};
```

The anon key is meant to be public. The database rules decide what each user can see.

### 3. Deploy

The workflow in `.github/workflows/pages.yml` publishes the site to GitHub Pages on every push to `main` or the default branch. Turn it on under **Settings → Pages → Source: GitHub Actions**. Any other static host works too.

### 4. Make yourself the admin

1. Open the site and **Register** your own account. It will say it's waiting for approval.
2. In Supabase **SQL Editor**, run the following, using your username:
   ```sql
   update public.profiles set role = 'admin', status = 'approved' where username = 'your-username';
   ```
3. In the app, tap **Check again**. You'll now see the **Admin** tab, where you can approve everyone else.

## Passwords

- **Change your own password:** go to the **Pilot** tab and tap **Change password**. You'll need your current password.
- **A pilot forgot their password:** an admin opens **Admin**, taps the pilot, then **Reset password**. Tap **Generate** for an easy temporary password (or type one), then **Set password** and give it to the pilot. They're signed out on their other devices and can change it from the Pilot tab.
- Passwords are stored encrypted, so nobody can look up an existing password, only set a new one.

## Install on your phone

- **Android (Chrome):** menu → *Install app*, or use the button on the **Pilot** tab.
- **iPhone (Safari):** Share → *Add to Home Screen*.

## How the data is stored

| Where | What |
| --- | --- |
| Supabase `profiles` | Username, role (`pilot` or `admin`), status (`pending`, `approved` or `disabled`), and the pilot's profile details |
| Supabase `drones`, `flights` | One row per record, owned by a pilot. Deletions are kept as "deleted" markers so they reach the pilot's other devices |
| Each phone | A copy of the signed-in pilot's own logbook, plus any changes not uploaded yet. Signing out removes it from the phone |

If someone edits the same flight on two phones, the most recent edit wins.

Logbooks saved by the earlier device-only version of Hawke are detected after signing in. The pilot is offered **Add to my account** to upload them.

## Run locally

```sh
python3 -m http.server 8000   # then open http://localhost:8000
```
