# Rules and their tests

Every rule in our [rules](rules.en.md) that the system enforces, and the test that proves it. `apps/api/test/rules.test.ts` fails if a rule is missing here, or if a test named here is gone.

Some rules also need a person. Nobody can test that a farmer is honest, only that a dishonest one can be reported, and what happens then.

| Rule | The test | In |
|---|---|---|
| G1 | the same ID in two accounts is flagged, and not refused (rule G1) | agents/agents.test.ts |
| G1 | one payout number for two accounts (rule G1), raised once, and not again after staff looked | trust/conduct.test.ts |
| G2 | once each, by the two sides only, and without contacts (rules G2 and G4) | trust/ratings.test.ts |
| G2 | a farmer also needs a farm that was checked, and loses the badge when it moves | agents/agents.test.ts |
| G3 | rule G3: nobody buys from themselves, or from whoever is paid on their number | orders/orders.test.ts |
| G3 | the same two people again and again (rule G3), and many cancellations after the numbers were shared (rule G5) | trust/conduct.test.ts |
| G4 | neither side is told who the other is before a deposit | orders/orders.test.ts |
| G4 | a name with a phone number cannot sign up | catalogue/catalogue.test.ts |
| G5 | the same two people again and again (rule G3), and many cancellations after the numbers were shared (rule G5) | trust/conduct.test.ts |
| G6 | about the other side of a booking, and staff do not see who sent it (rule G6) | trust/conduct.test.ts |
| G7 | the SMS is in the chosen language, and says not to share the code | accounts/accounts.test.ts |
| G7 | each SMS with a code says not to share it (rule G7) | notifications/templates.test.ts |
| F1 | it needs the declaration | listings/listings.test.ts |
| F2 | a farmer lists 40 sacks, and 32 can be booked before harvest | listings/listings.test.ts |
| F2 | a farmer is asked three days before, once more the next day, and then no more | orders/reminders.test.ts |
| F2 | reliability: what someone broke counts against them, and bad luck reported early does not | trust/ratings.test.ts |
| F3 | 50 buyers want the last 10 sacks at the same moment: 10 get one | orders/orders.test.ts |
| F3 | the database refuses it even if the code is wrong | listings/listings.test.ts |
| F4 | rule F4: a new price is for new orders, and asking for more brings a full refund | disputes/disputes.test.ts |
| F5 | from a report to the refund: the money waits until nobody can appeal | disputes/disputes.test.ts |
| F6 | a smaller harvest shrinks the deposit and the fee with it | orders/handover.test.ts |
| F7 | it needs the declaration | listings/listings.test.ts |
| F7 | unsafe food disappears at once, and comes back when every report was wrong (rule F7) | trust/conduct.test.ts |
| F8 | a buyer who takes none of the offers (rule B5), and copied photos (rule F8) | trust/conduct.test.ts |
| B1 | rules B1 and B6: only so many unpaid orders, and only so much at once | orders/orders.test.ts |
| B2 | the buyer cancels late: the farmer gets the deposit | orders/handover.test.ts |
| B2 | the buyer moves the pickup, within the days of the harvest | orders/handover.test.ts |
| B3 | rule B3: a buyer who pushed the price loses the deposit to the farmer | disputes/disputes.test.ts |
| B4 | the code completes the lot, and the farmer is paid once | orders/handover.test.ts |
| B5 | what cannot be asked for | requests/requests.test.ts |
| B5 | a buyer who takes none of the offers (rule B5), and copied photos (rule F8) | trust/conduct.test.ts |
| B6 | rules B1 and B6: only so many unpaid orders, and only so much at once | orders/orders.test.ts |
| B6 | rule B6: a better trust level allows larger orders | orders/orders.test.ts |
| B7 | a payment books the lot, and only then do both sides meet | orders/pay.test.ts |
| B7 | contacts disappear some time after the end | orders/pay.test.ts |
| S1 | staff can neither buy nor sell, whatever their work (rule S1) | agents/agents.test.ts |
| S2 | tells them by SMS that it is free, and who to call (rule S2) | agents/agents.test.ts |
| S3 | never by the agent who signed up the farmer (rule S3) | agents/agents.test.ts |
| S4 | rule S4: a refund above KES 10,000 needs a second person | disputes/disputes.test.ts |
| S4 | an appeal is decided by someone else, and is final | disputes/disputes.test.ts |
| S5 | personal details are opened with a reason, and every look is written down (rule S5) | trust/conduct.test.ts |
| S5 | only in the agent’s counties. Who and where is opened with a reason (rule S5) | agents/agents.test.ts |

## Trust levels and consequences

| Part | The test | In |
|---|---|---|
| Verified | a buyer is verified once their ID is checked, and can try again after a mistake | agents/agents.test.ts |
| Trusted | trusted after 10 bookings with 90% kept, and not below that | agents/agents.test.ts |
| Higher in search | then who can be relied on, and who has enough | matching/matching.test.ts |
| No rating in revenge | a rating stays hidden until both have rated (so nobody rates in revenge) | trust/ratings.test.ts |
| Minor | minor: a warning, then a limit of 7 days, then a suspension by an admin | trust/conduct.test.ts |
| Serious | serious: a strike, then a suspension, then a ban. What was agreed can still be finished | trust/conduct.test.ts |
| Severe | severe: suspended at once, and banned only after a second admin has looked | trust/conduct.test.ts |
| Honest reasons | an honest reason, reported early, brings no strike | trust/conduct.test.ts |
| A strike ends | a strike no longer counts after 6 months, and a limit ends by itself | trust/conduct.test.ts |
| Appeals | once, within 14 days, and decided by someone else, who can take the strike back | trust/conduct.test.ts |
