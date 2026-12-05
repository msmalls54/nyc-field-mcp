"""Run the actual buyer demo against an isolated Stripe CLI stand-in."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


def stripe_fixture(args):
    assert args[:2] == ["--project-name", "nyc-hackathon"]
    if args[2:] == ["get", "/v1/account"]:
        return {"id": "acct_1UicIgD0C3QSk8On"}
    assert args[2:5] == ["payment_intents", "create", "--idempotency"]
    fields = dict(args[i + 1].split("=", 1) for i, arg in enumerate(args) if arg == "-d")
    metadata = {k[9:-1]: v for k, v in fields.items() if k.startswith("metadata[")}
    assert metadata["buyer_order_id"] == args[5]
    with open(os.environ["PAYMENT_TEST_LOG"], "a") as log:
        print(args[5], file=log)
    return {"status": "succeeded", "livemode": False, "id": "pi_offline",
            "latest_charge": "ch_offline", "amount_received": int(fields["amount"]),
            "currency": fields["currency"], "metadata": metadata}


class BuyerSettlement(unittest.TestCase):
    def test_delivery_consent_and_replay(self):
        with tempfile.TemporaryDirectory() as directory:
            stub = Path(directory) / "stripe"
            stub.write_text("#!" + sys.executable + "\n" + Path(__file__).read_text())
            stub.chmod(0o700)
            calls = Path(directory) / "calls"
            env = {**os.environ, "PATH": directory + os.pathsep + os.environ["PATH"],
                   "PAYMENT_TEST_LOG": str(calls)}
            output = subprocess.check_output(
                [shutil.which("node"), "buyer-agent.js", "demo-with-payable"],
                env=env, cwd=ROOT, text=True)
            demo = json.loads(output)
            self.assertEqual(demo["waiting"]["status"], "awaiting_delivery")
            self.assertEqual(demo["denied_without_rights"]["status"], "awaiting_buyer_rights")
            self.assertEqual(calls.read_text().splitlines(), [demo["paid"]["order_id"]])
            self.assertEqual(demo["paid"]["amount_cents"], 800)
            self.assertEqual(demo["replay"]["stripe_payment_intent_id"], "pi_offline")
            self.assertTrue(demo["replay"]["replayed"])
            self.assertEqual(demo["runner_payable"]["payable_id"], demo["runner_payable_replay"]["payable_id"])


if __name__ == "__main__":
    if Path(sys.argv[0]).name == "stripe":
        print(json.dumps(stripe_fixture(sys.argv[1:])))
    else:
        unittest.main()
