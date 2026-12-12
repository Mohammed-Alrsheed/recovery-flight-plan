# Model, input schema, and limits

## What is being decided

The outage starts at minute zero. Jobs use one specialist lane of a specific type for their entire duration. Several lanes of the same crew are interchangeable. A job can start only after its declared prerequisites finish. A service returns when its designated restore job finishes.

- **Recovery time objective (RTO):** the time target for restoring a service. Modeled downtime is the service's restore-job finish time.
- **Recovery point objective (RPO):** the target for how recent the recovered data must be. In this scenario model, the age of the last **assumed recoverable** snapshot at outage start is compared with the target. A 40-minute-old snapshot may imply up to a 40-minute gap relative to outage start, not actual measured data loss. A null backup age under an applicable RPO is unknown, never met.
- Both comparisons are inclusive: a recovery exactly at the target is modeled as met.

Background: [NIST RTO glossary](https://csrc.nist.gov/glossary/term/recovery_time_objective), [NIST RPO glossary](https://csrc.nist.gov/glossary/term/recovery_point_objective), [NIST contingency planning guide](https://csrc.nist.gov/pubs/sp/800/34/r1/final). This proof of concept is not a compliance mapping or a claim that it implements the guide.

## Exact scheduling for a small instance

1. Enumerate the order and lane assignment of every job within each specialist crew. Interchangeable lanes are ordered by their first job ID to avoid counting equivalent label permutations. Empty lanes do not affect feasibility.
2. For a proposed lane ordering, add an edge between every consecutive pair on the same lane, then combine with the declared prerequisites. A cycle makes that ordering infeasible. Otherwise, a topological traversal computes the earliest start as the maximum finish among all incoming edges.
3. Compare the resulting finish times under two policies. **Protect targets** minimizes the sum of weights for missed time targets, then weighted late minutes, then total recovery time. **Finish fastest** puts total recovery time first, then missed time target weight, then weighted late minutes. A stable task/lane order breaks ties.
4. Calculate RPO separately; crew order cannot change snapshot age. **Best within budget** evaluates all predefined intervention subsets. It minimizes the total priority weight of missed or unknown targets under the selected scheduling policy, then weighted late minutes, cost, and total recovery time. A service that misses both independent targets contributes weight twice. Unknown and missed stay separate on screen; neither is treated as passing.
5. The no-crew-wait floor for a service is the length of its longest declared prerequisite path after duration changes. If the floor exceeds the target, more crews alone cannot meet that target.

**Why the result is exact under these assumptions:** Any feasible non-preemptive schedule induces an order on each identical crew lane. That ordering is among the ones considered. With only finish-to-start constraints and fixed positive durations, taking the earliest feasible start for each job in that order can never delay any finish compared with another schedule using the same ordering. Both policy objectives are non-decreasing in finish times, so considering these earliest realizations is enough. This also covers cases where deliberately leaving a lane idle allows a more important job to start as soon as its prerequisite finishes.

**Duration stress:** Applied after duration-changing interventions. Each task duration is rounded up to the next whole minute after multiplication (an exact integer product may stay unchanged). This is deterministic sensitivity analysis, not a probability or confidence interval.

## JSON input

The root is an object with these required fields. Extra fields are rejected.

| Field | Form |
| --- | --- |
| version | Integer 1 |
| id, title, summary | Unique scenario label; keep all text generic and fictional |
| crews | 1–4 objects, each with id, label, lanes (1–3) |
| jobs | 1–8 objects with id, label, crew (crew ID), minutes (1–180), after (array of unique job IDs) |
| services | 1–6 objects with id, label, restoreJob (job ID), weight (1–20), rto (1–1440 min), rpo (0–1440 min or null), backupAge (0–1440 min or null) |
| options | Up to 5 objects, each with id, label, description, cost (1–20 units), and effect with kind, target, value |

IDs are lowercase and use letters, digits, and hyphens, starting with a letter. An option's effect is exactly one of: increase lanes for a crew; reduce minutes for a job; reduce backup age or replace an unknown point with a stated assumed age for a service. Use at most one effect for each kind/target pair. A service with no RPO target must have a null backup age. Example files are supplied in the scenarios directory. The browser accepts a local JSON file up to 64 KB.

To keep the page responsive, the engine rejects dependency cycles and scenarios requiring more than 180,000 distinct lane-ordering evaluations across the intervention bundles. It reports the count and does not silently fall back to a heuristic.

## Trust boundary and limitations

- Job durations, setbacks, recoverability, weights, and intervention costs are inputs, not measurements. All lanes start available at minute zero; shifts, task interruption, travel, multi-skill jobs, common-cause failures, and uncertain backup integrity are not simulated.
- Backup data recovery is not performed or verified. A modeled backup improvement represents a separate investment or test result, not a new backup this tool creates.
- The file works offline. It does not alter systems, schedule staff, run recovery commands, or connect to a service. Imported text is rendered as text, and the offline HTML disallows network connections. Export only approved scenario inputs because the JSON report repeats them.
