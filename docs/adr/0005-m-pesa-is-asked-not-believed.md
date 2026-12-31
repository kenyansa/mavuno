# 5. M-Pesa is asked, not believed

**Decision.** Only the worker talks to M-Pesa. The API saves what should happen, in the same transaction as the change that caused it. The worker sends it, and then asks M-Pesa what became of it until there is a clear answer. A callback only makes the worker ask sooner.

**Why.**

- Anyone who learns the callback address could claim that they paid. An answer to our own question cannot be forged that way.
- Callbacks arrive twice, late or never. If they decide nothing, none of that matters.
- There is one way for a payment, payout or refund to end, so there is one place to get right.

**Rules that follow.**

- An error or a silence is never a failure. The row stays `pending`, and we ask again: after 4 seconds, then more and more slowly.
- Our own reference is saved before anything is sent. If M-Pesa has never heard of it, nothing moved, and sending it again is safe.
- If M-Pesa moved another amount than we asked for, nothing is booked. A person has to look.

**For now.** `fakePaymentProvider` stands in for M-Pesa. Everything succeeds after 3 seconds, except for phone numbers that end in 0000, which always say no. The Daraja sandbox needs keys of its own, and a place behind the same two functions, `send` and `find`.

**Cost.** Without a callback, a buyer waits a few seconds longer.
