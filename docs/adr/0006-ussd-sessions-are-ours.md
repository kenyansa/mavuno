# 6. The state of a USSD session is kept in our database

**Status:** accepted, 1 January 2027

**Context.** Africa's Talking sends one request for each answer, with everything typed since dialling, such as `1*2*40`. Many examples work out the screen from that text alone. But a session lasts only a minute or two, lists change while someone reads them, and a request may arrive twice.

**Decision.** Each session has a row in `ussd_sessions` with the step, the answers and the last screen.

- Only answers that are new since the last request are dealt with. A repeated request gets the same screen again.
- A choice is saved as the ID of what was chosen, not as its number in a list that may change.
- Someone who was listing a harvest when the line dropped can go on from there for 24 hours.
- A buyer's handover code is asked for last and used at once, so it is never saved.
- Wrong handover codes are counted as on the web, and lock at the same number.

The phone number comes from the network, so there is no sign-in. The address that Africa's Talking calls is therefore a secret: whoever knows it can speak for any phone. It is made from `SECRET_KEY`, like the one for M-Pesa.

**The simulator.** `npm run ussd -- <phone>` sends the same requests from the terminal. A web page would be nicer to show, but anyone could then act as any farmer.

**Cost.** Every screen reads and writes the database, and each step has to cope with things that have gone since it was saved.
