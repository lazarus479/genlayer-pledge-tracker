# PledgeTracker — accountability for public roadmap promises

An Intelligent Contract for [GenLayer](https://genlayer.com) that turns public promises
("v2.0 ships with dark mode by March") into verifiable on-chain records, and lets anyone
check them against real evidence on the web.

## Why it needs GenLayer

Deciding whether a promise was kept means reading a release page, a changelog or a
registry entry and judging it against a natural-language claim. A normal smart contract
cannot do that without a trusted oracle. PledgeTracker asks GenLayer validators to fetch
the evidence page themselves, judge it with an LLM, and agree on a yes/no verdict
(Equivalence Principle with a custom validator: the boolean must match, the wording of
the reason may differ).

## How it works

| Method | Kind | What it does |
| --- | --- | --- |
| `create_pledge(project, claim, evidence_url, deadline)` | write | Records a promise, the URL where proof will appear, and a unix deadline |
| `resolve(pledge_id)` | write | Validators render the evidence page, judge the claim, and agree on `fulfilled` |
| `get_pledge(pledge_id)` | view | JSON with status (`open` / `kept` / `broken`), verdict reason, timestamps |
| `get_project_score(project)` | view | Kept vs resolved pledges and the kept-rate for a project |
| `pledge_count()` | view | Number of pledges |

Rules that keep the score fair:

- Before the deadline a pledge can only become **kept**; a negative early check leaves it
  `open` (with the reason recorded), so projects are never punished early.
- After the deadline the verdict is final either way (`kept` or `broken`).
- Page content is treated as untrusted input and truncated; the prompt tells the model to
  ignore instructions inside the page and to answer `false` when evidence is ambiguous.
- Inputs are validated (non-empty text, length limits, http(s) URL, future deadline).

## Live deployment (Studionet)

See `deployment.json` for the contract address and transactions. A demo pledge
("genlayer-js version 2.2.1 is published on npm", evidence: the npm registry entry) was
created and resolved as **kept** by validator consensus.

## Development

```bash
pip install -r requirements.txt
genvm-lint check contracts/pledge_tracker.py   # lint + SDK validation
pytest tests/direct -v                          # direct-mode tests with mocked web/LLM
npm install && node deploy_studionet.mjs        # deploy to Studionet and run the demo
```

Use cases: DAO roadmap accountability, grant milestone tracking, vendor SLA promises,
public-good funding that releases trust (or funds) only after delivery.
