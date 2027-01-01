# 9. In the demo, visitors become made-up people without a code

**Status:** accepted, 1 January 2027

**Context.** The demo sends no real SMS, so a visitor can never receive a code. And the story needs three people, one of them from our support, who would also need an authenticator app. Shared accounts with a known password would let visitors spoil each other's story, and see what others typed.

**Decision.** With `DEMO=on`, one click makes a **cast** for the visitor: a farmer, two neighbours, a buyer and a support person, all new and all made up. A signed cookie says which cast is theirs, and the visitor can become the farmer, the buyer or the support person of that cast, and nobody else.

- It is off unless it is switched on, and then it refuses to start with anything but the fake SMS and the fake M-Pesa.
- Harvests of a cast are found only by that cast, and are not on the harvest map.
- The support person of a cast sees the disputes of that cast. Every other staff route refuses them, also routes that do not exist yet.
- Everything else is the real app: the same routes, rules, ledger and worker. Only three things are helped along: the neighbours answer by themselves, their offers are ready at the start, and the day of the second pickup comes at once.

**Cost.** Each visitor adds five users and about twenty rows, which are never deleted, because the ledger and the audit log are never deleted. A limit for each hour (`demo_visitors_per_hour`) keeps this small.
