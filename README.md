<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/logo-on-dark.svg">
  <img src="brand/logo.svg" alt="Mavuno" width="320">
</picture>

# Mavuno

A marketplace where Kenyan farmers list a harvest before it is ready, and buyers reserve it. Several small farmers can fill one large order together.

This is a portfolio project. All people and farms in it are made up, and no real money or SMS is used.

## See it in two minutes

[**Watch the demo**](docs/demo.webm): Otieno needs 10 crates of mangoes, and no farmer has that many. Mavuno puts three neighbours together. He pays a deposit, they meet at the farm, and a code completes the order. Then a second order goes wrong, and support settles it.

| The story | One step of it | Several farmers for one order |
|---|---|---|
| ![The demo story, with a button for the next step](docs/screenshots/demo-story-phone.png) | ![Wanjiru checks her mangoes before publishing](docs/screenshots/demo-step-phone.png) | ![Three farmers near each other, with a price for all of it](docs/screenshots/demo-group-phone.png) |

[**Play it yourself**](https://mavuno-hi65.onrender.com/demo). You need no phone and no code. The site sleeps when nobody visits, so the first page can take about a minute.

Or run the app on your own computer with `DEMO=on` in `.env`, and open `/demo`.

## What is in it

- **For farmers:** list a harvest on the web, or by USSD from a button phone. Confirm it, accept orders, answer requests, see earnings.
- **For buyers:** search by place, date and quantity, combine farmers near each other, pay a deposit by M-Pesa, and ask for what is not listed.
- **For both:** ratings, badges, strikes, and disputes with photos and an appeal. In Swahili and English, on any phone.
- **For staff:** agents who verify farms, and screens for disputes, reports, ID checks and money.

## What was hard

| Problem | Answer |
|---|---|
| Two buyers want the last crates at the same moment | A row lock, and a database constraint behind it. A test lets 50 buyers order the last 10 sacks at once |
| M-Pesa is late, silent, or says the same thing twice | A timeout is not a failure: ask for the status first. Callbacks are safe to repeat |
| Every shilling must be somewhere | A ledger with two sides that can only be added to, compared with M-Pesa every night |
| Phone numbers must not leak before the deposit | The API never sends them early, nor the farm's pin, nor a distance measured from it |
| The booking is saved, but its SMS is lost | Both are written in one transaction, and a worker sends the SMS |

Built with TypeScript, React, Fastify, PostgreSQL with PostGIS, and Drizzle. Matching and the ledger are written in SQL.

## Run it

You need Node.js 24 and Docker.

```sh
npm ci
npm run setup        # writes .env with random passwords
npm run db           # starts PostgreSQL
npm run db:migrate   # makes the tables, loads counties and wards
npm run dev          # http://localhost:5180
npm run sms          # shows the newest fake SMS, with your sign-in code
npm run ussd -- 0712345678   # a button phone in the terminal, for a farmer who has signed up
```

The harvest map shows what can be booked, by county and week:

![The harvest map, with a circle for each county](docs/screenshots/harvest-map.png)

Or run everything in Docker, as it would be on a server, at http://localhost:8090:

```sh
npm run setup
npm run docker
npm run docker:sms   # the newest fake SMS
npm run docker:stop
```

SMS is a fake unless you choose the sandbox of Africa's Talking: put `SMS_PROVIDER=africastalking` and `AFRICASTALKING_API_KEY` in `.env`. Messages then appear in its simulator, never on a real phone.

M-Pesa is a fake unless you choose Safaricom's sandbox: put `MPESA_PROVIDER=daraja` and the `DARAJA_` values from `.env.example` in `.env`. Only the phone in `DARAJA_TEST_PHONE` is ever asked, for KES 1. Payouts and refunds still use the fake.

## Test it

```sh
npm test              # with a real PostgreSQL, in Docker
npm run test:e2e      # in a browser, with accessibility checks
```

[Every rule that the system enforces](docs/rule-tests.md) has a test.

## Read more

- [Putting the demo on Render](docs/render.md)
- [Database design](docs/database.md), written to be learned from
- [Decisions](docs/adr)
- [Where the ward data comes from](apps/api/data/places/README.md)
