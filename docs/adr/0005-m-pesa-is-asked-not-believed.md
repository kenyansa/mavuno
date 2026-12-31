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

**The fake.** Everything succeeds after 3 seconds, except for phone numbers that end in 0000, which always say no. It is the default, and the tests use it.

**Daraja.** With `MPESA_PROVIDER=daraja`, buyers' payments go through Safaricom's sandbox (STK push). It differs from the fake in ways that matter:

- It finds a prompt only by its own reference, which comes in the answer to our request. If that answer is lost, we do not send the prompt again, because the buyer could pay twice. We wait for the callback: its address holds our reference, and it brings M-Pesa's.
- Only a refusal that says that nothing was sent (`NotSent`) lets us send again.
- The status says whether it succeeded, but not the receipt. The callback brings that, before or after. We keep it to trace a payment, and decide nothing with it.
- A result code that we do not know decides nothing. A person has to look.
- Our accounts have made-up numbers, which may belong to real people. So only `DARAJA_TEST_PHONE` is ever asked, for one shilling.

**Not yet through Daraja.** Payouts and refunds (B2C) still use the fake. Daraja reports their end only by callback, so they need a public address, and also Safaricom's certificate and a shortcode for B2C. The nightly comparison is skipped with Daraja: the list of transactions is for live accounts only.

**Cost.** Without a callback, a buyer waits a few seconds longer. If the answer to a prompt is lost and there is no callback either, the payment stays open until staff look at it, and the order runs out of time.
