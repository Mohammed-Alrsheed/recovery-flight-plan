# Recovery Flight Plan

An offline tabletop simulator for a practical cyber-resilience question: **Which recovery order and affordable changes get critical services back within their downtime and data-loss targets?**

A service can be late even if the overall recovery finishes sooner. Recovery Flight Plan compares those outcomes, shows the jobs and specialists underneath them, and checks which modeled investments change the answer. It uses a finite, exact scheduler, not a dashboard of manually entered results.

## Open the simulator

Extract the ZIP and double-click **Recovery-Flight-Plan.html**. It opens in a modern browser. No Python, Node, internet connection, server, or accounts are needed to use it.

| Control | What changes |
| --- | --- |
| **Protect targets / Finish fastest** | Changes what the scheduler optimizes while keeping the same recovery inputs. |
| **Investment budget** | Recommends the best affordable bundle, including doing nothing. The manual plan can be compared without applying the recommendation. |
| **Compare interventions** | Tests the effect of one change or a combination: more specialist capacity, a faster recovery step, or a fresher recoverable snapshot. |
| **Task duration stress** | Increases every task duration after applying interventions and re-runs the plan. Backup age is unchanged. |
| **Recovery timeline** | Replays start/end times on each lane. The schedule table gives exact prerequisite and timing details. |
| **Import JSON / Export plan** | Loads a local scenario or saves the selected plan, recommendation, and assumptions. Nothing is sent anywhere. |

## What the fictional scenarios show

### Checkout and dispatch outage

| Plan | All jobs complete | Checkout restore time | Checkout backup | Result |
| --- | ---: | ---: | ---: | --- |
| Finish fastest, no investment | 90 min | 90 min | 40 min old | Checkout misses its 65-minute time target and 15-minute data-loss target. |
| Protect targets, no investment | 120 min | 60 min | 40 min old | Checkout's time target is met. Dispatch and checkout's data-loss target still miss. |
| Protect targets, 5 units | 115 min | 55 min | 10 min old | A checkout rehearsal plus improved backup freshness meets all applicable targets in the model. |
| Same bundle, tasks 10% longer | 132 min | 61 min | 10 min old | Dispatch misses by 17 minutes. There was no time margin in the base plan. |

Adding a platform lane by itself changes neither target performance nor total finish time in the baseline. The 5-unit bundle uses the existing crews. Adding an application lane plus the backup improvement also meets the targets at base estimates, but costs 6 units. The units are fictional planning weights, not dollars or staffing quotes.

At 25% longer durations, required work on the checkout dependency chain alone takes 70 minutes, exceeding its 65-minute RTO. An extra specialist cannot eliminate that prerequisite work.

### Case journal without a verified restore point

All modeled services can return on time even though the journal's data-loss result is **unknown**. A faster application rehearsal does not improve that separate result. A second intervention models a successful backup verification exercise and its assumed measured recovery point; the simulator does not perform the exercise.

## Model and verification

- [Model, schema, and exact scheduling method](RECOVERY-MODEL.md)
- [Checkout scenario input](scenarios/checkout-and-dispatch.json)
- [Unknown backup scenario input](scenarios/unverified-recovery-point.json)

For development, Node.js is only needed to rebuild or run tests:

    node build.js
    node --test tests/engine.test.js tests/bundle.test.js

The tests independently enumerate small schedules from start times, check crew capacity and prerequisites for every bundled plan, reproduce the budget and stress results, and exercise the standalone HTML scripts through a small DOM test harness. The source was prepared with AI assistance.

All inputs are invented. This is decision support for tabletop scenarios, not a prediction or an automated disaster recovery system. Use measured durations and verified recovery points before relying on a real plan.
