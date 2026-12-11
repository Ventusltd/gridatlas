import assert from "node:assert/strict";
import test from "node:test";
import {reconcile} from "./reconcile.mjs";
const cases = [
  [
    "green",
    {
      "key": "native",
      "repo": "Ventusltd/gridatlas",
      "head": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "event": "pull_request",
      "run": 1,
      "jobs": [
        "chromium",
        "webkit"
      ]
    },
    [
      {
        "repo": "Ventusltd/gridatlas",
        "run": {
          "id": 1,
          "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          "event": "pull_request",
          "run_attempt": 2,
          "status": "completed",
          "conclusion": "success"
        },
        "jobs": [
          {
            "name": "chromium",
            "id": 10,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "success"
          },
          {
            "name": "webkit",
            "id": 11,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "success"
          }
        ]
      }
    ],
    "PASS"
  ],
  [
    "missing",
    {
      "key": "native",
      "repo": "Ventusltd/gridatlas",
      "head": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "event": "pull_request",
      "run": 1,
      "jobs": [
        "chromium",
        "webkit"
      ]
    },
    [],
    "UNVERIFIED"
  ],
  [
    "skipped",
    {
      "key": "native",
      "repo": "Ventusltd/gridatlas",
      "head": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "event": "pull_request",
      "run": 1,
      "jobs": [
        "chromium",
        "webkit"
      ]
    },
    [
      {
        "repo": "Ventusltd/gridatlas",
        "run": {
          "id": 1,
          "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          "event": "pull_request",
          "run_attempt": 2,
          "status": "completed",
          "conclusion": "success"
        },
        "jobs": [
          {
            "name": "chromium",
            "id": 10,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "success"
          },
          {
            "name": "webkit",
            "id": 11,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "skipped"
          }
        ]
      }
    ],
    "UNVERIFIED"
  ],
  [
    "cancelled",
    {
      "key": "native",
      "repo": "Ventusltd/gridatlas",
      "head": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "event": "pull_request",
      "run": 1,
      "jobs": [
        "chromium",
        "webkit"
      ]
    },
    [
      {
        "repo": "Ventusltd/gridatlas",
        "run": {
          "id": 1,
          "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          "event": "pull_request",
          "run_attempt": 2,
          "status": "completed",
          "conclusion": "success"
        },
        "jobs": [
          {
            "name": "chromium",
            "id": 10,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "success"
          },
          {
            "name": "webkit",
            "id": 11,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "cancelled"
          }
        ]
      }
    ],
    "FAIL"
  ],
  [
    "stale head",
    {
      "key": "native",
      "repo": "Ventusltd/gridatlas",
      "head": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "event": "pull_request",
      "run": 1,
      "jobs": [
        "chromium",
        "webkit"
      ]
    },
    [
      {
        "repo": "Ventusltd/gridatlas",
        "run": {
          "id": 1,
          "head_sha": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          "event": "pull_request",
          "run_attempt": 2,
          "status": "completed",
          "conclusion": "success"
        },
        "jobs": [
          {
            "name": "chromium",
            "id": 10,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "success"
          },
          {
            "name": "webkit",
            "id": 11,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "success"
          }
        ]
      }
    ],
    "UNVERIFIED"
  ],
  [
    "different attempt",
    {
      "key": "native",
      "repo": "Ventusltd/gridatlas",
      "head": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "event": "pull_request",
      "run": 1,
      "jobs": [
        "chromium",
        "webkit"
      ]
    },
    [
      {
        "repo": "Ventusltd/gridatlas",
        "run": {
          "id": 1,
          "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          "event": "pull_request",
          "run_attempt": 2,
          "status": "completed",
          "conclusion": "success"
        },
        "jobs": [
          {
            "name": "chromium",
            "id": 10,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "success"
          },
          {
            "name": "webkit",
            "id": 11,
            "run_id": 1,
            "run_attempt": 1,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "success"
          }
        ]
      }
    ],
    "UNVERIFIED"
  ],
  [
    "pending",
    {
      "key": "native",
      "repo": "Ventusltd/gridatlas",
      "head": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "event": "pull_request",
      "run": 1,
      "jobs": [
        "chromium",
        "webkit"
      ]
    },
    [
      {
        "repo": "Ventusltd/gridatlas",
        "run": {
          "id": 1,
          "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          "event": "pull_request",
          "run_attempt": 2,
          "status": "in_progress",
          "conclusion": null
        },
        "jobs": [
          {
            "name": "chromium",
            "id": 10,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "success"
          },
          {
            "name": "webkit",
            "id": 11,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "success"
          }
        ]
      }
    ],
    "PENDING"
  ],
  [
    "duplicate",
    {
      "key": "native",
      "repo": "Ventusltd/gridatlas",
      "head": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "event": "pull_request",
      "run": 1,
      "jobs": [
        "chromium",
        "webkit"
      ]
    },
    [
      {
        "repo": "Ventusltd/gridatlas",
        "run": {
          "id": 1,
          "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          "event": "pull_request",
          "run_attempt": 2,
          "status": "completed",
          "conclusion": "success"
        },
        "jobs": [
          {
            "name": "chromium",
            "id": 10,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "success"
          },
          {
            "name": "webkit",
            "id": 11,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "success"
          },
          {
            "name": "webkit",
            "id": 11,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "success"
          }
        ]
      }
    ],
    "UNVERIFIED"
  ],
  [
    "failed run",
    {
      "key": "native",
      "repo": "Ventusltd/gridatlas",
      "head": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "event": "pull_request",
      "run": 1,
      "jobs": [
        "chromium",
        "webkit"
      ]
    },
    [
      {
        "repo": "Ventusltd/gridatlas",
        "run": {
          "id": 1,
          "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          "event": "pull_request",
          "run_attempt": 2,
          "status": "completed",
          "conclusion": "failure"
        },
        "jobs": [
          {
            "name": "chromium",
            "id": 10,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "success"
          },
          {
            "name": "webkit",
            "id": 11,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "success"
          }
        ]
      }
    ],
    "FAIL"
  ],
  [
    "no assignment",
    {
      "key": "native",
      "repo": "Ventusltd/gridatlas",
      "head": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "event": "pull_request",
      "run": null,
      "jobs": [
        "chromium",
        "webkit"
      ]
    },
    [],
    "UNVERIFIED"
  ],
  [
    "wrong event",
    {
      "key": "native",
      "repo": "Ventusltd/gridatlas",
      "head": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "event": "pull_request",
      "run": 1,
      "jobs": [
        "chromium",
        "webkit"
      ]
    },
    [
      {
        "repo": "Ventusltd/gridatlas",
        "run": {
          "id": 1,
          "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          "event": "push",
          "run_attempt": 2,
          "status": "completed",
          "conclusion": "success"
        },
        "jobs": [
          {
            "name": "chromium",
            "id": 10,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "success"
          },
          {
            "name": "webkit",
            "id": 11,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "success"
          }
        ]
      }
    ],
    "UNVERIFIED"
  ],
  [
    "different repo",
    {
      "key": "native",
      "repo": "Ventusltd/gridatlas",
      "head": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "event": "pull_request",
      "run": 1,
      "jobs": [
        "chromium",
        "webkit"
      ]
    },
    [
      {
        "repo": "Ventusltd/roads-local",
        "run": {
          "id": 1,
          "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          "event": "pull_request",
          "run_attempt": 2,
          "status": "completed",
          "conclusion": "success"
        },
        "jobs": [
          {
            "name": "chromium",
            "id": 10,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "success"
          },
          {
            "name": "webkit",
            "id": 11,
            "run_id": 1,
            "run_attempt": 2,
            "head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "status": "completed",
            "conclusion": "success"
          }
        ]
      }
    ],
    "UNVERIFIED"
  ]
];
for (const [name,p,s,expected] of cases) test(name,()=>{const result=reconcile([p],s);assert.equal(result.rows[0].status,expected);assert.equal(result.status,expected==="PASS"?"PASS":"BLOCKED");});
test("empty plan rejected",()=>assert.throws(()=>reconcile([],[])));
test("duplicate requirement rejected",()=>assert.throws(()=>reconcile([cases[0][1],cases[0][1]],[])));
