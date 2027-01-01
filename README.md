<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/logo-on-dark.svg">
  <img src="brand/logo.svg" alt="Mavuno" width="320">
</picture>

# Mavuno

A marketplace where Kenyan farmers list a harvest before it is ready, and buyers reserve it.

A portfolio project, being built in phases. All people and farms in it are made up, and no real money or SMS is used.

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

![The home page](docs/screenshots/home.png)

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

## Read more

- [Database design](docs/database.md), written to be learned from
- [Decisions](docs/adr)
- [Where the ward data comes from](apps/api/data/places/README.md)
