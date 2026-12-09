# Limehouse Dashboard

Node server (`server/index.js`) and the dashboard in `Limehouse Revamp/`.

## Setup

Copy `.env.example` to `.env` and fill in the values. Do not commit `.env`.

`DASHBOARD_PASSWORD` gates the dashboard. If it is unset, client sign-in stays locked.

`RTCS_STAFF_PASSWORD` is optional. When it is set, the sign-in page adds a username field. Username `rtcs` and that password open a full session: every tab and action, including CEO View and Team Performance. When it is unset or empty, staff sign-in is disabled and the page stays password-only.

`CEO_VIEW_PASSWORD` is an optional override for the CEO View and Team Performance unlock. When it is unset, the server keeps the current unlock password.

## Run

```
npm install
npm start
```

## Test

```
npm test
```

## After deploy

Add `RTCS_STAFF_PASSWORD` to `.env` on the server (do not commit it), then `git pull`, `npm install`, and restart the Node process.
