# Taskify Public API

A read-only feed of Taskify tasks for bots and integrations, such as a Discord quest board. No key or sign-in needed. CORS is open.

## Endpoint

```
GET https://www.taskifybounties.com/api/public/v1/tasks
```

Pick one of three ways to ask:

| Request | Returns |
|---|---|
| `/api/public/v1/tasks` | The newest listed tasks, newest first. |
| `/api/public/v1/tasks?updated_since=<unix>` | Every task that changed after that time (strictly later), oldest change first. Use this to stay in sync. |
| `/api/public/v1/tasks?ids=1,2,3` | Exactly those tasks (up to 100 ids). Unknown ids are left out. |

Options for any of them:

| Parameter | Meaning |
|---|---|
| `status` | Only these statuses, comma-separated, any case: `status=open` or `status=funds_released,cancelled`. |
| `limit` | 1 to 200. Default 50. Ignored for `ids`. |
| `cursor` | Next page of an `updated_since` request. Pass `nextCursor` from the previous response, unchanged. |

`ids` can't be combined with `updated_since` or `cursor`. A bad parameter returns `400` with a message saying what's wrong.

Responses are cached for about 60 seconds, so polling every 1–2 minutes is plenty. If the chain can't be read, you get `503`; try again on the next poll.

## Response

```json
{
  "version": 1,
  "generatedAt": 1796195232,
  "tasks": [
    {
      "id": 12,
      "title": "Post your best Valor gameplay run on X",
      "kind": "community",
      "status": "OPEN",
      "listed": true,
      "funded": true,
      "acceptingEntries": true,
      "reward": "10.31",
      "rewardNet": "10.0007",
      "rewardPerWinner": "2.00014",
      "token": "MUSD",
      "winners": 5,
      "deadline": 1796515200,
      "createdAt": 1795703765,
      "updatedAt": 1795703765,
      "creator": "Valor",
      "snippet": "Follow Valor, sign up, post a gameplay clip…",
      "url": "https://www.taskifybounties.com/tasks/12",
      "paidTo": null,
      "paidEach": null,
      "payoutTx": null
    }
  ],
  "nextCursor": null
}
```

| Field | Meaning |
|---|---|
| `id` | Task number. Stable; use it as your key. |
| `title` | Task title. `null` when `listed` is `false`. |
| `kind` | `community` (anyone can join with a proof link) or `development` (one contributor, experience-gated). |
| `status` | See [Statuses](#statuses). |
| `listed` | `true` when the task is visible on Taskify. `false` while it's held for review, after an admin removes it, and for the first 2 minutes after creation while its description is screened. |
| `funded` | `true` when the reward is locked in the Taskify contract. Self-funded and community tasks are funded the moment they're created. A grant task is `false` until its community vote passes. |
| `acceptingEntries` | `true` when the task is `OPEN` and its deadline hasn't passed. Refreshed about once a minute. |
| `reward` | Total the creator locked, before Taskify's fee, as a decimal string. |
| `rewardNet` | Total that will be paid out, after the fee (3% for self-funded tasks, 5% for grant tasks). |
| `rewardPerWinner` | Community tasks: `rewardNet` split evenly across all `winners` slots. Development tasks: same as `rewardNet`. If the creator picks fewer winners than `winners`, each one gets more; `paidEach` has the real amount after payout. |
| `token` | `MUSD` or `MEZO`. |
| `winners` | Community tasks: the most people who can be paid. `null` for development tasks. |
| `deadline` | Unix seconds. See [Deadlines](#deadlines). |
| `createdAt` | Unix seconds, from the chain. |
| `updatedAt` | Unix seconds: when any other field of this task last changed, including title, description, status, payout, `listed` and `acceptingEntries`. |
| `creator` | Creator's display name, on-chain username, or short address. `null` when `listed` is `false`. |
| `snippet` | Plain-text start of the description (up to about 200 characters). Can be empty. `null` when `listed` is `false`. |
| `url` | Link to the task. Discord shows a preview card for it automatically. |
| `paidTo` | Once paid: who received the reward, as names or short addresses. Otherwise `null`. |
| `paidEach` | Once paid: amount each person actually received, after the fee. Otherwise `null`. |
| `payoutTx` | Once paid: explorer link to the payout transaction, when recorded. Otherwise `null`. |
| `nextCursor` | Only for `updated_since`: set when more tasks matched than `limit`; pass it as `cursor` to get the rest. Otherwise `null`. |

Closed tasks stay in the feed with their final status. Nothing is ever deleted from it.

## Statuses

Every status a task can have:

| Status | Meaning | Final? |
|---|---|---|
| `OPEN` | Taking applicants (development) or entries (community) | No |
| `ASSIGNED` | Development task: the creator picked a contributor | No |
| `IN_PROGRESS` | Development task: the contributor started work | No |
| `SUBMITTED` | Development task: work submitted, waiting for the creator | No |
| `GRANT_PENDING` | Grant task: waiting on the community vote; not funded yet | No |
| `FUNDS_RELEASED` | Paid out | Yes |
| `CANCELLED` | Cancelled by the creator, reward refunded | Yes |
| `EXPIRED` | Deadline passed and the task was closed, reward refunded | Yes |
| `GRANT_REJECTED` | Grant task: the community voted it down; never funded | Yes |

A community task goes straight from `OPEN` to `FUNDS_RELEASED`, `CANCELLED` or `EXPIRED`.

## Deadlines

- Every self-funded and community task has a deadline. The contract won't create one without a deadline in the future.
- `deadline` is `null` only for grant tasks whose vote hasn't passed (`GRANT_PENDING`, `GRANT_REJECTED`). Once the vote passes, the work deadline is set.
- A community task stops taking entries at its deadline, but its status stays `OPEN` until the creator picks winners or someone closes it as `EXPIRED`. Use `acceptingEntries` to tell "open for entries" apart from "judging".

## Suggested bot loop

1. Start with `updated_since=0` and follow `nextCursor` until it's `null`. Remember the largest `updatedAt` you saw.
2. Every 1–2 minutes, request `updated_since=<largest updatedAt − 120>`. The small overlap guards against clock edges between servers; skip any task whose `id` and `updatedAt` you've already handled.
3. For each task returned:
   - **Announce** it when `listed`, `funded`, `acceptingEntries` are all `true` and you haven't posted it yet.
   - **Payout**: when `status` becomes `FUNDS_RELEASED`, post a message with `paidTo`, `paidEach`, `token` and `payoutTx`, then close the quest post.
   - **Close** the post when `listed` becomes `false`, `acceptingEntries` becomes `false`, or the status becomes `CANCELLED` or `EXPIRED`.
   - **Edit** the post when it's still up and `title`, `snippet` or `deadline` changed.

Anyone can post a funded task, so you may also want a minimum `reward` before announcing.

## Notes

- `paidTo` is always filled for paid development tasks. For community tasks, the winner list and `payoutTx` come from Taskify's records of the payout. If those are missing, `paidTo` is `null` even though the status is `FUNDS_RELEASED`. Fall back to a plain "this task has been paid out" message with the task `url`.
- The feed contains only public information: on-chain task data, the task description and display names.
- The original unversioned endpoint, `/api/public/tasks`, still works for existing integrations. It shows listed tasks only and has no paging. New integrations should use v1.
