# Postmortem 01: requests hang for 19 seconds when Redis is down

Blameless. Status: fixed in #72. Author: Infra/SRE.

## Summary

While preparing the load tests on 13 Dec 2026 the local Redis was not running. Every request
that queues an e-mail (applying, changing an application status, registering) took about
19 seconds and then succeeded. Nothing else was slow, so averages hid it: only p99 showed it.
The same would happen in production whenever Redis restarts or fails over.

## Impact (if it had been production)

- Candidates applying and employers reviewing would wait ~19 s per action; gunicorn workers
  would be held the whole time, so 3 such requests at once block a pod (see the 1-pod
  capacity in `docs/load-testing/REPORT.md`) and the outage spreads to browsing.
- E-mails for those actions are not sent. The `EmailDelivery` row stays `pending`.

## Timeline (UTC)

| Time | Event |
|---|---|
| 13 Dec 15:00 | first 1K smoke run; k6 shows p99 19.2 s while p95 is 260 ms |
| 15:01 | the API log shows `Retry limit exceeded while trying to reconnect to the Celery result store` with `Connection refused` to Redis |
| 15:02 | Redis started; latencies normal. Load tests continue, issue noted in the load report |
| 14 Dec 21:24 | reproduced on purpose in the game day: 19.2 s on `main`, 0.03 s with the fix |

## Root cause

`queue_transactional_email` sends the Celery task in `transaction.on_commit` inside the request.
With the default settings Celery:

1. subscribes to the task's result in the Redis result backend, although no code reads task
   results, and
2. retries the Redis connection 20 times with back-off before giving up.

The `on_commit` hook is `robust=True`, so the error was logged and the request still returned 201,
but only after the retries.

## Why we did not see it earlier

All tests run with a working Redis, and the health check does not touch Redis. Nothing measured
how long a request takes when a dependency is down.

## What we changed

- `CELERY_TASK_IGNORE_RESULT = True`: no result subscription.
- Broker and result socket timeouts of 2 s, publish retried once.
- Game day scenario 3 (`docs/infra/chaos-game-day.md`) and the `redis-down` runbook.

## Action items

| Action | Owner | Issue |
|---|---|---|
| Bound Celery/Redis timeouts | Infra | #72 (done) |
| Re-send e-mails whose delivery stayed `pending` (store an outbox payload or re-render from the event, plus a periodic sweeper) | Full-Stack | to open |
| Alert on Redis: Celery queue length and worker heartbeat | Infra | with the cluster (#66) |
| Run scenario 3 in every game day | Infra | #72 |

## What went well

The `on_commit(robust=True)` choice meant the user's action was never lost, only slow. The JSON
logs carried the trace id, so the slow request and the Redis error were linked in a minute.
