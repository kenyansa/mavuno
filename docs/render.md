# The demo on Render

[`render.yaml`](../render.yaml) describes everything: one container with the site, the API and the worker, and one PostgreSQL database. It is the demo only: SMS and M-Pesa are fakes, and `DEMO=on`.

## Put it there

1. Sign in at [dashboard.render.com](https://dashboard.render.com) and connect your GitHub account.
2. Choose **New**, then **Blueprint**, and pick this repository. Render reads `render.yaml`.
3. Look at what it will make, a web service and a database, both on the free plan, and choose **Apply**.
4. The first build takes some minutes. Then open the address that Render gives, and follow the story at `/demo`.

Render makes up the passwords and the secret key by itself. From then on, every change on `main` that passes its checks on GitHub is put online.

## What the free plan means

- **It sleeps** after 15 minutes without visitors. The next visitor waits about a minute.
- **The database ends after 30 days.** Render deletes it 14 days later. Delete it in the dashboard, and sync the blueprint again: a new one is made, and the app fills it by itself when it starts. Only the stories of visitors are lost.
- **Files are lost** at each start: photos that visitors added, and the files of the fake SMS and the fake M-Pesa.

A paid web service does not sleep, and a paid database does not end. Change `plan` in `render.yaml` for that.

## How it starts

[`together.ts`](../apps/api/src/together.ts) makes the database ready, and then starts the three parts. If one stops, all stop, and Render starts them again. The database's owner is used only for the migrations. The API and the worker get a user with fewer rights, as everywhere else.

To try the same on your own computer, with as little memory as the free plan gives:

```sh
docker compose -f infra/render/check.yaml up --build --wait   # http://localhost:8091
docker compose -f infra/render/check.yaml down
```

## If it does not start

Look at **Logs** in the dashboard. "The database could not be prepared" with code `42501` means that the owner may not do something: make a user, or add PostGIS.
