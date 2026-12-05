"""Ask Gemini to inspect the published offer and place the fixed internal sandbox order."""
import json
import os
from pathlib import Path
import urllib.request

from msg_camera_watch import tool

ROOT = Path(__file__).resolve().parents[1]
MODEL = 'gemini-4-hydrogen'
TOOL = 'buy_published_msg_wait_pair'


def run():
    offer = json.loads((ROOT / 'demo/keg-wait-product.json').read_text())
    key = os.environ.get('GEMINI_API_KEY') or Path(os.environ['GEMINI_API_KEY_FILE']).read_text().strip()
    prompt = {
        'role': 'Internal hackathon research buyer, field-desk-internal.',
        'order': 'Purchase the factual wait estimates for two at the same venue during and after the game, if the offer meets the criteria. Limit exactly one USD in Stripe test mode. Select the provided tool to approve. Decline by returning text if any criterion fails.',
        'offer': {k: offer[k] for k in ('buyer_id', 'scope', 'price_usd_cents', 'venue', 'party_size', 'snapshot_sha256')},
        'observations': [{k: row[k] for k in ('phase', 'observed_at', 'question', 'staff_estimate_minutes', 'staff_estimate_range_minutes')} for row in offer['observations']],
    }
    body = {'contents':[{'parts':[{'text':json.dumps(prompt)}]}],
            'tools':[{'functionDeclarations':[{'name':TOOL,'description':'Verify the pinned field evidence and settle this single idempotent $1 sandbox order.',
                      'parameters':{'type':'OBJECT','properties':{'confirm_stripe_test_payment':{'type':'BOOLEAN'}},'required':['confirm_stripe_test_payment']}}]}],
            'generationConfig':{'temperature':0,'thinkingConfig':{'thinkingLevel':'LOW'},'maxOutputTokens':4096}}
    req = urllib.request.Request('https://generativelanguage.googleapis.com/v1beta/models/'+MODEL+':generateContent',
                                 data=json.dumps(body).encode(),headers={'Content-Type':'application/json','x-goog-api-key':key})
    with urllib.request.urlopen(req, timeout=90) as response:
        decision = json.load(response)
    calls = [part['functionCall'] for part in decision['candidates'][0]['content']['parts'] if 'functionCall' in part]
    if len(calls) != 1 or calls[0]['name'] != TOOL or calls[0]['args'] != {'confirm_stripe_test_payment':True}:
        raise ValueError('The buyer did not authorize the published sandbox order.')
    receipt = tool(TOOL, calls[0]['args'])['structuredContent']
    replay = tool(TOOL, calls[0]['args'])['structuredContent']
    if not replay['replayed'] or replay['stripe_payment_intent_id'] != receipt['stripe_payment_intent_id'] or replay['stripe_charge_id'] != receipt['stripe_charge_id']:
        raise ValueError('The settlement replay did not match the original receipt.')
    return {'buyer_model':decision['modelVersion'], 'approved_mcp_tool':TOOL, 'purchase':receipt,
            'replay':{k:replay[k] for k in ('replayed','order_id','stripe_payment_intent_id','stripe_charge_id')}}


if __name__ == '__main__':
    print(json.dumps(run(), indent=2, ensure_ascii=False))
