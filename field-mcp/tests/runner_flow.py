"""Exercise the MCP/phone handoff with isolated storage. No provider calls or messages."""

import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import unittest
import sqlite3
import threading
from concurrent.futures import ThreadPoolExecutor

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from runner_phone import handle_runner_message

# Exercise the actual registered tool callbacks; the HTTP server is separately smoke-tested.
JS = """
import {registerRunnerTools,getConsentedRunnerObservation} from './runner.js';
import {registerBuyerTools} from './buyer-agent.js';
const callbacks = new Map();
const registry = {tool:(schema, fn)=>callbacks.set(schema.name,fn)};
registerRunnerTools(registry);
registerBuyerTools(registry);
const [name, payload]=process.argv.slice(1); const data=JSON.parse(payload);
const out = name==='consent' ? getConsentedRunnerObservation(data.id) : (await callbacks.get(name)(data)).structuredContent;
console.log(JSON.stringify(out));
"""


def tool(name, **p):
    text = subprocess.check_output(
        ["node", "--input-type=module", "-e", JS, name, json.dumps(p)],
        cwd=ROOT,
        text=True,
    )
    return json.loads(text)


class Flow(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.old = os.environ.get("FIELD_RUNNER_DB")
        os.environ["FIELD_RUNNER_DB"] = str(Path(tmp.name) / "runner.sqlite3")
        self.addCleanup(
            lambda: (
                os.environ.pop("FIELD_RUNNER_DB", None)
                if self.old is None
                else os.environ.__setitem__("FIELD_RUNNER_DB", self.old)
            )
        )
        self.seq = 0

    def inbound(self, who, body, urls=(), match=True, event=None):
        self.seq += 1
        return handle_runner_message(
            event or str(self.seq),
            who,
            body,
            urls,
            time.time(),
            reviewer=lambda u, site: match,
        )

    def test_queue_and_consent(self):
        params = dict(
            site_id="lulu-flatiron",
            measurement="entrance_queue",
            client_request_id="stable",
        )
        req = tool("request_runner_observation", **params)
        code = req["claim_code"]
        query = dict(request_id=req["request_id"])
        self.assertEqual(
            req["request_id"],
            tool("request_runner_observation", **params)["request_id"],
        )
        self.assertIsNone(req["evidence_id"])
        self.assertFalse(req["outbound_contact_sent"])
        self.assertIsNone(self.inbound("stranger", "FIELD " + code))
        self.inbound("Will", "FIELD " + code)
        self.assertIn("already claimed", self.inbound("Mike", "FIELD " + code))
        self.assertIn("couldn’t verify", self.inbound("Will", "", ["reject"], False))
        self.assertEqual(
            tool("get_runner_observation", **query)["status"], "awaiting_matching_photo"
        )
        receipt = self.inbound("Will", "COUNT 0", ["attachment"], event="repeat")
        self.assertIn("authorized MCP clients", receipt)
        self.assertIn("nyc-field-evidence", receipt)
        self.assertEqual(
            receipt, self.inbound("Will", "COUNT 0", ["attachment"], event="repeat")
        )
        finished = tool("get_runner_observation", **query)
        self.assertEqual(finished["status"], "completed")
        evidence = tool("get_runner_evidence", evidence_id=finished["evidence_id"])
        self.assertEqual(evidence["count"], 0)
        self.assertFalse(evidence["count_verified_from_photo"])
        self.assertIsNone(tool("consent", id=finished["evidence_id"]))
        self.inbound("Mike", "SHARE " + code)
        self.assertIsNone(tool("consent", id=finished["evidence_id"]))
        self.inbound("Will", "SHARE " + code)
        allowed = tool("consent", id=finished["evidence_id"])
        self.assertEqual(
            set(allowed),
            {
                "schema",
                "evidence_id",
                "site_id",
                "submitted_at",
                "count",
                "interval_seconds",
                "method",
                "consent",
                "consent_scope",
            },
        )
        self.assertEqual(allowed["consent_scope"], "private_archil_field_evidence")

    def test_station_sign(self):
        req = tool(
            "request_runner_observation",
            site_id="citibike-w21-6ave",
            measurement="station_sign",
            source_evidence_id="d" * 64,
        )
        code = req["claim_code"]
        self.assertIn("Citi Bike", self.inbound("Mike", "FIELD " + code))
        self.inbound("Mike", "NOTICE " + code + " NONE")
        partial = tool("get_runner_observation", request_id=req["request_id"])
        self.assertIsNone(partial["evidence_id"])
        self.assertFalse(partial["notice_independently_verified"])
        self.inbound("Mike", "", ["sign"])
        req = tool("get_runner_observation", request_id=req["request_id"])
        e = tool("get_runner_evidence", evidence_id=req["evidence_id"])
        self.assertEqual(e["measurement"], "station_sign")
        self.assertEqual(e["source_evidence_id"], "d" * 64)
        self.assertNotIn("count", e)
        self.assertIsNone(tool("consent", id=req["evidence_id"]))
        self.assertEqual(e["runner_reported_notice"], "no_notice_visible")

    def offers(self, req, *slots):
        with sqlite3.connect(os.environ["FIELD_RUNNER_DB"]) as db:
            for slot in slots:
                db.execute(
                    "INSERT INTO runner_invitation_deliveries VALUES(?,?,?,?)",
                    (req["request_id"], slot, 0, req["request_id"] + slot),
                )

    def test_buyer_consent_is_bound_to_named_buyer_and_submitting_runner(self):
        def delivered_job(client_key):
            buyer = tool(
                "request_buyer_observation",
                client_key=client_key,
                site_id="citibike-w21-6ave",
                measurement="station_sign",
                amount_cents=100,
            )
            self.offers(buyer, "runner-a", "runner-b")
            self.assertIn("You’ve got it", self.inbound("Will", "I’ll take the bike station"))
            self.assertIn("Flatiron Research", self.inbound("Will", "", ["fixture"]))
            delivery = tool("get_runner_observation", request_id=buyer["request_id"])
            return buyer, delivery

        def grant(request_id):
            with sqlite3.connect(os.environ["FIELD_RUNNER_DB"]) as db:
                return db.execute(
                    "SELECT evidence_id,buyer_id,scope,source FROM buyer_observation_grants WHERE request_id=?",
                    (request_id,),
                ).fetchone()

        refused, _ = delivered_job("buyer-refusal")
        self.inbound("Mike", "Yes, go ahead")
        self.assertIsNone(grant(refused["request_id"]))
        self.assertIn("keep your observation private", self.inbound("Will", "No, keep it private"))
        self.inbound("Will", "Yes, go ahead")
        self.assertIsNone(grant(refused["request_id"]))
        withheld = tool(
            "settle_buyer_observation_sandbox",
            order_id=refused["order_id"],
            confirm_stripe_test_payment=True,
        )
        self.assertEqual(withheld["status"], "awaiting_buyer_rights")

        with sqlite3.connect(os.environ["FIELD_RUNNER_DB"]) as db:
            db.execute("DELETE FROM runner_invitation_deliveries WHERE request_id=?", (refused["request_id"],))
        accepted, delivery = delivered_job("buyer-acceptance")
        self.inbound("Mike", "Yes, go ahead")
        self.assertIsNone(grant(accepted["request_id"]))
        self.assertIn("may buy this observation", self.inbound("Will", "Yes, go ahead"))
        self.assertEqual(grant(accepted["request_id"]), (
            delivery["evidence_id"], "flatiron-research-buyer",
            "private_buyer_observation_research", "verified_runner_sms",
        ))
        self.assertIsNone(tool("consent", id=delivery["evidence_id"]))

    def test_simultaneous_natural_claim(self):
        job = tool(
            "request_runner_observation",
            site_id="citibike-w21-6ave",
            measurement="station_sign",
        )
        self.offers(job, "runner-a", "runner-b")
        self.assertIn("open", self.inbound("Will", "Do you want me to go?"))
        self.assertIn("West 21st", self.inbound("Mike", "Where exactly?"))
        self.assertIn("open", self.inbound("Will", "I’ll take a look if Will can’t"))
        self.assertIn("sent you", self.inbound("Will", "Can I do the Shake Shack one?"))
        self.assertEqual(
            tool("get_runner_observation", request_id=job["request_id"])["status"],
            "awaiting_runner",
        )
        self.assertIn("available", self.inbound("Will", "I can't do it"))
        gate = threading.Barrier(2)

        def claim(name):
            gate.wait()
            return self.inbound(
                name,
                "yeah i gotchu" if name == "Will" else "I can swing by",
                event="compete-" + name,
            )

        with ThreadPoolExecutor(max_workers=2) as pool:
            a, b = pool.map(claim, ["Mike", "Will"])
        self.assertEqual(sum("You’ve got it" in reply for reply in (a, b)), 1)
        self.assertEqual(sum("already claimed" in reply for reply in (a, b)), 1)
        winner = "Mike" if "You’ve got it" in a else "Will"
        self.assertIn("recorded", self.inbound(winner, "Didn't see any posted notice"))
        self.assertIn("Citi Bike sign", self.inbound(winner, "", ["fixture"]))
        evidence = tool("get_runner_observation", request_id=job["request_id"])
        self.assertEqual(evidence["runner_reported_notice"], "no_notice_visible")
        self.assertEqual(evidence["status"], "completed")

    def test_specific_invitation_ambiguity_and_photo_first(self):
        bike = tool(
            "request_runner_observation",
            site_id="citibike-w21-6ave",
            measurement="station_sign",
        )
        store = tool(
            "request_runner_observation",
            site_id="lulu-flatiron",
            measurement="entrance_queue",
        )
        self.offers(bike, "runner-a")
        self.offers(store, "runner-a")
        self.assertIsNone(self.inbound("Will", "I'll take it"))
        self.assertIn("Which check", self.inbound("Mike", "I'm on my way"))
        self.assertIn("You’ve got it", self.inbound("Mike", "the bike one"))
        self.assertIn("opened", self.inbound("Mike", "I can't make it"))
        self.assertIn("You’ve got it", self.inbound("Mike", "Can I do the bike one?"))
        self.assertIn("Citi Bike sign", self.inbound("Mike", "", ["photo"]))
        self.assertIn("recorded", self.inbound("Mike", "I saw a status notice"))
        self.offers(store, "runner-b")
        self.assertIn("How many", self.inbound("Will", "", ["storephoto"]))
        consent = self.inbound("Will", "twenty-five people are waiting")
        self.assertIn("recorded 25", consent)
        self.assertIn("nyc-field-evidence", consent)
        evidence = tool("get_runner_observation", request_id=store["request_id"])[
            "evidence_id"
        ]
        self.assertIsNone(tool("consent", id=evidence))
        self.inbound("Mike", "yes")
        self.assertIsNone(tool("consent", id=evidence))
        self.assertIn("approved", self.inbound("Will", "yeah, you can share it"))
        self.assertEqual(tool("consent", id=evidence)["count"], 25)


if __name__ == "__main__":
    unittest.main()
