"""Opt-in assignment bridge for an existing authenticated runner phone service."""

import hashlib
import json
import os
import re
import sqlite3
import time
import unicodedata
import uuid
from contextlib import closing
from pathlib import Path

SITES = json.loads((Path(__file__).resolve().parent / "runner-sites.json").read_text())
DEFAULT_PATH = Path.home() / ".local/share/neon-fielddesk/runner.sqlite3"
SLOTS = {"Mike": "runner-a", "Will": "runner-b"}
CLAIM = re.compile(r"FIELD\s+(\d{6})[.!]?", re.I)
COUNT = re.compile(r"(?:FIELD\s+)?COUNT\s+(\d{1,3})[.!]?", re.I)
NOTICE = re.compile(r"NOTICE\s+(\d{6})\s+(NONE|VISIBLE)[.!]?", re.I)
SHARE = re.compile(r"SHARE\s+(\d{6})[.!]?", re.I)


def sign_matches(attachment, site):
    # Both imports are provided by the signed AgentPhone worker, not the MCP client.
    from fordham_runner import get_photo_bytes
    from call_mail import verify_photo

    accepted, note = verify_photo(get_photo_bytes({"url": attachment}))
    if not accepted:
        return False
    # Match only the visible lettering extracted by the existing photo reviewer.
    letters = re.match(r'^I can read [“"](.+?)[”"]', note)
    if not letters:
        return False
    observed = re.sub(
        r"[^a-z0-9]+", " ", unicodedata.normalize("NFKC", letters.group(1)).casefold()
    ).strip()
    return any(
        re.search(r"\b" + re.escape(alias) + r"\b", observed)
        for alias in site["sign_names"]
    )


def assignment_text(row):
    site = SITES[row["site_id"]]
    if site.get("site_type") == "bike_station":
        return (
            f"At {site['address']}, take a photo from the sidewalk showing the Citi Bike station sign. "
            "Include any posted status notice you see at the approach. If you don't see one, just tell me."
        )
    request = f"At {site['label']}, {site['address']}, send a photo of the store sign from the sidewalk."
    if row["kind"] == "entrance_queue":
        request += " How many people are in the entrance line when you take it?"
    return request


def norm(value):
    return value.lower().replace("’", "'").strip()


def intent(text):
    if re.search(
        r"\b((?:can'?t|cannot|won'?t|unable to|can not|not able to) (?:do|take|go|make|come|cover|swing|help)|pass on|no thanks|not going|not available)\b",
        text,
    ):
        return "decline"
    if re.search(r"\b(?:if|maybe|might|unless)\b", text) and re.search(
        r"\b(?:go|take|do it|cover|swing|can|could|check)\b", text
    ):
        return "ask"
    if re.search(
        r"\b(?:stock|portfolio|shares|bond|balance|trade|payment|stripe|paid|email|call me)\b",
        text,
    ):
        return None
    if re.search(
        r"\b(do you (?:need|want) me|should i|would you (?:like|want) me|are you asking|am i supposed)\b",
        text,
    ):
        return "ask"
    if re.search(
        r"\b(i(?:'ll|ll| will| can| could| can def| can definitely) (?:take|do|handle|cover|go|swing|stop by|help|get|check)|can i (?:get|take|do|claim|cover)|(?:i'?m |im )?(?:on my way|heading (?:there|over|out)|headed (?:there|over))|(?:count|sign) me (?:in|up)|i'?m in|im in|i got(?:chu| you|cha)|gotchu|i volunteer|i can swing by|i can do it|i can make it|i'?ll do it|i'?m down)\b",
        text,
    ):
        return "accept"
    if re.search(
        r"\b(where(?: exactly| am i| is (?:it|the (?:job|station|store))| do i| should i| was it| did you| are we)|which (?:corner|entrance|side|sidewalk)|what(?:'s| is) (?:the|my) (?:job|task|assignment)|what (?:should|do|am) i|what (?:do you need|do you want|exactly)|remind me|what address|directions|where exactly|who (?:got|claimed)|is it (?:open|taken|available)|did i get|rsvp|luma)\b",
        text,
    ):
        return "ask"
    return None


def referenced(rows, text):
    keywords = {
        "citibike-w21-6ave": ("bike", "dock", "station", "21st", "sixth"),
        "lulu-flatiron": ("flatiron", "114"),
        "lulu-meatpacking": ("meatpacking", "408"),
        "shak-madison-square-park": ("shake", "shack", "madison"),
        "esrt-observatory": ("empire", "observatory"),
    }
    specific = [
        r
        for r in rows
        if any(
            re.search(r"\b" + w + r"\b", text) for w in keywords.get(r["site_id"], ())
        )
    ]
    if specific:
        return specific
    if re.search(r"\blulu(?:lemon)?\b", text):
        return [r for r in rows if r["site_id"].startswith("lulu-")]
    return []


def reported_notice(text):
    if "?" in text or re.search(
        r"\b(?:maybe|might|not sure|probably|think|if|suppose|guess|unclear)\b", text
    ):
        return None
    subject = r"(?:(?:status |posted |service |closure )(?:sign|signage|notice|notices|warning|poster)|notice|notices|warning)"
    if re.search(
        r"\b(?:no|zero|without|no visible) "
        + subject
        + r"\b|(?:don'?t|didn'?t|cannot|can'?t|couldn'?t|did not|do not) see (?:any |a |the )?"
        + subject
        + r"\b|"
        + subject
        + r" (?:is )?not visible",
        text,
    ):
        return "no_notice_visible"
    if re.search(
        r"(?:there(?:'s| is| was)|i (?:see|saw|found)|i can see) (?:a |the |one )?"
        + subject
        + r"\b|(?:posted |status )notice (?:is )?visible",
        text,
    ):
        return "notice_visible"
    return None


def queue_value(text):
    if "?" in text or re.search(
        r"\b(maybe|about|around|probably|at least|roughly|think|more than|or|between|less than)\b",
        text,
    ):
        return None
    text = re.sub(
        r"\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[ -](one|two|three|four|five|six|seven|eight|nine)\b",
        lambda m: str(
            (
                2
                + "twenty thirty forty fifty sixty seventy eighty ninety".split().index(
                    m[1]
                )
            )
            * 10
            + 1
            + "one two three four five six seven eight nine".split().index(m[2])
        ),
        text,
    )
    if re.search(r"\bhundred|\d[.]\d|\d\s*[-–]\s*\d", text):
        return None
    words = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split()
    number = r"(\d{1,3}|" + "|".join(words) + r")"
    m = re.fullmatch(number + r"[.! ]*", text) or re.search(
        r"(?<![-.\d])\b"
        + number
        + r" (?:people|folks|customers|in (?:the )?line|waiting)\b",
        text,
    )
    if m:
        return int(m[1]) if m[1].isdigit() else words.index(m[1])
    if re.search(r"\b(no one|nobody|no people|no line|line is empty)\b", text):
        return 0
    return None


def finish(c, row, now):
    if row["matched_ms"] is None:
        return "Got the count. Can you send a photo showing the store sign?"
    if row["kind"] == "entrance_queue" and row["queue_count"] is None:
        return "I can read the store sign. How many people are in the entrance line right now?"
    evidence = "re_" + uuid.uuid4().hex
    c.execute(
        "UPDATE runner_requests SET finished_ms=?,evidence_id=? WHERE id=? AND finished_ms IS NULL",
        (now, evidence, row["id"]),
    )
    if c.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='buyer_observation_orders'"
    ).fetchone() and c.execute(
        """SELECT 1 FROM buyer_observation_orders WHERE request_id=? AND buyer_id=?
           AND site_id=?""", (row["id"], "flatiron-research-buyer", row["site_id"]),
    ).fetchone():
        c.execute(
            "INSERT OR REPLACE INTO runner_dialog_context VALUES(?,?,?,?)",
            (row["slot"], row["id"], "buyer_share", now),
        )
        return (
            "Thanks, I have your observation. May we sell the site, time, measurement and how it was "
            "checked to the Flatiron Research demo buyer for its private research? Your photo, number "
            "and messages stay private. You can say no."
        )
    if SITES[row["site_id"]].get("site_type") == "bike_station":
        notice = c.execute(
            "SELECT notice_report FROM runner_context WHERE request_id=?", (row["id"],)
        ).fetchone()
        return (
            "I can read the Citi Bike sign. Thanks for checking."
            if notice and notice[0]
            else "I can read the Citi Bike sign. Did you see a posted status notice when you approached?"
        )
    if row["kind"] == "storefront_sign":
        return "I can read the store sign. Thanks, that completes the check."
    c.execute(
        "INSERT OR REPLACE INTO runner_dialog_context VALUES(?,?,?,?)",
        (row["slot"], row["id"], "share", now),
    )
    return (
        f"I recorded {row['queue_count']} in line. Is it okay to save just this site, count, and time on Mike’s private "
        "nyc-field-evidence Archil disk so authorized MCP clients can retrieve it for investment research? "
        "Your photo and messages stay private. It’s fine to say no."
    )


def handle_runner_message(
    event_id, who, body, attachments, received_at, reviewer=sign_matches
):
    """Return a reply for a field-job turn, or None to continue Gemini's normal conversation.

    Entrypoint must follow provider signature verification and sender allowlisting.
    The timestamp is the provider's original event receipt time in UTC epoch seconds.
    """
    slot = SLOTS.get(who)
    database = Path(os.environ.get("FIELD_RUNNER_DB") or DEFAULT_PATH)
    if not slot or not database.is_file():
        return None
    text = (body or "").strip()
    claim, count, share = (
        CLAIM.fullmatch(text),
        COUNT.fullmatch(text),
        SHARE.fullmatch(text),
    )
    notice = NOTICE.fullmatch(text)
    normal = norm(text)
    parsed = intent(normal)
    no_view = normal == "no view" or bool(
        re.search(
            r"(?:can'?t|cannot|couldn'?t) (?:get|take) (?:a |the )?(?:photo|picture)",
            normal,
        )
    )
    natural_count = queue_value(normal)
    natural_notice = reported_notice(normal)
    key = hashlib.sha256(("neon-runner:" + event_id).encode()).hexdigest()
    event_ms = int(received_at * 1000)
    now = int(time.time() * 1000)
    with closing(sqlite3.connect(database, timeout=8)) as c:
        c.row_factory = sqlite3.Row
        if not c.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='runner_requests'"
        ).fetchone():
            return None

        def previous():
            result = c.execute(
                "SELECT reply FROM runner_phone_events WHERE event_key=?", (key,)
            ).fetchone()
            return result["reply"] if result else None

        def done(reply):
            c.execute(
                "INSERT INTO runner_phone_events(event_key,reply) VALUES(?,?)",
                (key, reply),
            )
            c.commit()
            return reply

        def active():
            return c.execute(
                """SELECT * FROM runner_requests WHERE slot=? AND finished_ms IS NULL
                                AND claimed_ms<=? AND expires_ms>=? ORDER BY claimed_ms DESC LIMIT 1""",
                (slot, event_ms, now),
            ).fetchone()

        c.execute("BEGIN IMMEDIATE")
        old = previous()
        if old is not None:
            return old
        photo_matches = False
        context = c.execute(
            "SELECT * FROM runner_dialog_context WHERE slot=?", (slot,)
        ).fetchone()
        fresh_context = (
            context and 0 <= event_ms - context["prompt_ms"] <= 20 * 60 * 1000
        )
        current = active()
        if not (claim or share or notice):
            offers = c.execute(
                """SELECT r.* FROM runner_requests r JOIN runner_invitation_deliveries i ON i.request_id=r.id
                         WHERE i.slot=? AND i.delivered_ms<=? AND r.created_ms<=? AND r.expires_ms>=?
                         ORDER BY i.delivered_ms DESC""",
                (slot, event_ms, event_ms, now),
            ).fetchall()
            specific = referenced(offers, normal)
            if fresh_context and context["purpose"] == "buyer_share":
                allow = re.fullmatch(
                    r"(?:yes|yep|yeah|sure|okay|ok|absolutely|go ahead|that's fine)(?:[ ,]+(?:go ahead|that(?:'s| is) fine|you can (?:sell|share) (?:it|that)(?: with them)?))?[. !]*",
                    normal,
                )
                deny = re.search(r"\b(?:no|nope|don'?t|keep it private)\b", normal)
                if allow or deny:
                    c.execute("DELETE FROM runner_dialog_context WHERE slot=?", (slot,))
                    if deny:
                        return done("Okay, I’ll keep your observation private.")
                    granted = c.execute(
                        """INSERT INTO buyer_observation_grants
                           (request_id,evidence_id,buyer_id,scope,granted_ms,source)
                           SELECT r.id,r.evidence_id,b.buyer_id,'private_buyer_observation_research',
                                  ?,'verified_runner_sms'
                           FROM runner_requests r JOIN buyer_observation_orders b ON r.id=b.request_id
                           WHERE r.id=? AND r.slot=? AND r.finished_ms<=? AND b.site_id=r.site_id
                             AND b.buyer_id='flatiron-research-buyer'
                           ON CONFLICT(request_id) DO NOTHING""",
                        (event_ms, context["request_id"], slot, event_ms),
                    ).rowcount
                    return done("Thanks. Flatiron Research may buy this observation for its private research."
                                if granted else "I couldn’t record a new sharing permission for that check.")
                if text or attachments:
                    if not parsed and not attachments and not natural_notice and natural_count is None:
                        return done("Your observation is private. Is it okay to sell the site, time, measurement and method to Flatiron Research for private research? You can say no.")
                    c.execute("DELETE FROM runner_dialog_context WHERE slot=?", (slot,))
                    c.commit()
                    c.execute("BEGIN IMMEDIATE")
            if fresh_context and context["purpose"] == "share":
                allow = re.fullmatch(
                    r"(?:yes|yeah|yep|sure|okay|ok|absolutely|go ahead|that's fine)(?:[ ,]+(?:please |you can |go ahead and )?(?:save|share|store|archive)(?: (?:it|that|the count|that count))?)?[.! ]*|(?:you can |please )(?:save|share|store|archive) (?:it|that|the count)[.! ]*",
                    normal,
                )
                deny = re.search(r"\b(?:no|nope|don'?t|keep it private)\b", normal)
                if allow or deny:
                    job = c.execute(
                        "SELECT * FROM runner_requests WHERE id=? AND slot=? AND kind='entrance_queue' AND finished_ms<=?",
                        (context["request_id"], slot, event_ms),
                    ).fetchone()
                    c.execute("DELETE FROM runner_dialog_context WHERE slot=?", (slot,))
                    if job and allow:
                        c.execute(
                            "UPDATE runner_requests SET consent_ms=COALESCE(consent_ms,?) WHERE id=?",
                            (event_ms, job["id"]),
                        )
                        return done(
                            "Thanks. You’ve approved saving just this site, count and time on the private disk."
                        )
                    return done("Okay, I’ll keep this count out of the archive.")
                if text or attachments:
                    c.execute("DELETE FROM runner_dialog_context WHERE slot=?", (slot,))
                    c.commit()
                    c.execute("BEGIN IMMEDIATE")
            if not current and natural_notice:
                recent = c.execute(
                    "SELECT * FROM runner_requests WHERE slot=? AND site_id='citibike-w21-6ave' AND claimed_ms<=? AND expires_ms>=? ORDER BY claimed_ms DESC LIMIT 1",
                    (slot, event_ms, now),
                ).fetchone()
                if recent:
                    current = recent
            if (
                not any(
                    (
                        parsed,
                        claim,
                        share,
                        notice,
                        natural_notice,
                        natural_count is not None,
                        no_view,
                        attachments,
                        fresh_context,
                    )
                )
                and normal
                and (current or offers)
            ):
                c.commit()
                try:
                    from runner_language import interpret_runner_text

                    parsed = interpret_runner_text(
                        text,
                        [SITES[r["site_id"]]["label"] for r in offers]
                        or [SITES[current["site_id"]]["label"]],
                        bool(current),
                    )
                except (ImportError, TimeoutError, OSError, ValueError):
                    parsed = None
                c.execute("BEGIN IMMEDIATE")
                prior = previous()
                if prior is not None:
                    return prior
                current = active()
                offers = c.execute(
                    """SELECT r.* FROM runner_requests r JOIN runner_invitation_deliveries i ON i.request_id=r.id
                     WHERE i.slot=? AND i.delivered_ms<=? AND r.created_ms<=? AND r.expires_ms>=? ORDER BY i.delivered_ms DESC""",
                    (slot, event_ms, event_ms, int(time.time() * 1000)),
                ).fetchall()
                specific = referenced(offers, normal)
            known = [{"site_id": site} for site in SITES]
            if (
                not specific
                and referenced(known, normal)
                and parsed in ("accept", "decline", "ask")
                and offers
            ):
                return done(
                    "I haven’t sent you a check at that site. Did you mean "
                    + " or ".join(
                        dict.fromkeys(SITES[r["site_id"]]["label"] for r in offers)
                    )
                    + "?"
                )
            if (
                parsed
                or (fresh_context and context["purpose"] == "choose" and specific)
                or (attachments and not current)
            ):
                eligible = (
                    specific
                    or (
                        [current]
                        if current
                        else [
                            r
                            for r in offers
                            if r["slot"] is None and r["finished_ms"] is None
                        ]
                    )
                    or offers
                )
                if not eligible:
                    return None
                if len(eligible) > 1:
                    labels = list(
                        dict.fromkeys(SITES[r["site_id"]]["label"] for r in eligible)
                    )
                    if parsed == "accept":
                        c.execute(
                            "INSERT OR REPLACE INTO runner_dialog_context VALUES(?,?,?,?)",
                            (slot, "", "choose", event_ms),
                        )
                    return done(
                        "Which check did you mean — " + " or ".join(labels) + "?"
                    )
                offer = eligible[0]
                if parsed == "decline":
                    if offer["slot"] == slot and not offer["finished_ms"]:
                        if (
                            not offer["photo_attempt_ms"]
                            and offer["queue_count"] is None
                            and not c.execute(
                                "SELECT 1 FROM runner_context WHERE request_id=? AND notice_ms IS NOT NULL",
                                (offer["id"],),
                            ).fetchone()
                        ):
                            c.execute(
                                "UPDATE runner_requests SET slot=NULL,claimed_ms=NULL WHERE id=?",
                                (offer["id"],),
                            )
                            return done("Understood. I’ve opened the check up again.")
                        return done(
                            "Understood. I have part of your observation, so I’ll keep it marked incomplete."
                        )
                    return done("No problem. I’ll leave this one available.")
                if offer["finished_ms"]:
                    return done("That check is complete. Thanks for checking in.")
                if offer["slot"] not in (None, slot):
                    return done(
                        "Someone else already claimed that one. You don’t need to go."
                    )
                if current and offer["id"] != current["id"]:
                    return done(
                        "You already have a check in progress. Want the details on that one?"
                    )
                if parsed == "ask":
                    return done(
                        assignment_text(offer)
                        + (
                            " It’s yours."
                            if offer["slot"] == slot
                            else " It’s open if you’d like to take it."
                        )
                    )
                natural_accept = parsed == "accept" or (
                    fresh_context and context["purpose"] == "choose" and bool(specific)
                )
                if not natural_accept and attachments and not current:
                    # An uncaptioned photo could be for a call, payment, or another job.
                    # Require a visible match before associating it with this invitation.
                    c.commit()
                    try:
                        photo_matches = any(
                            reviewer(url, SITES[offer["site_id"]])
                            for url in attachments[:3]
                        )
                    except ValueError:
                        photo_matches = False
                    if not photo_matches:
                        return None
                    c.execute("BEGIN IMMEDIATE")
                    prior = previous()
                    if prior is not None:
                        return prior
                    offer = c.execute(
                        "SELECT * FROM runner_requests WHERE id=?", (offer["id"],)
                    ).fetchone()
                    if (
                        offer["slot"] not in (None, slot)
                        or offer["finished_ms"]
                        or offer["expires_ms"] < int(time.time() * 1000)
                    ):
                        return done(
                            "That assignment has already been claimed or closed."
                        )
                    if active() and active()["id"] != offer["id"]:
                        return done("You already have a different check in progress.")
                    natural_accept = True
                if natural_accept:
                    acquired = c.execute(
                        "UPDATE runner_requests SET slot=?,claimed_ms=COALESCE(claimed_ms,?) WHERE id=? AND (slot IS NULL OR slot=?) AND finished_ms IS NULL AND expires_ms>=?",
                        (slot, event_ms, offer["id"], slot, int(time.time() * 1000)),
                    ).rowcount
                    if not acquired:
                        return done(
                            "That assignment has already been claimed or closed."
                        )
                    c.execute(
                        "DELETE FROM runner_dialog_context WHERE slot=? AND purpose='choose'",
                        (slot,),
                    )
                    if not attachments:
                        return done("You’ve got it. " + assignment_text(offer))
                    current = active()
            if current and natural_notice and current["site_id"] == "citibike-w21-6ave":
                c.execute(
                    "INSERT INTO runner_context(request_id,notice_report,notice_ms) VALUES(?,?,?) ON CONFLICT(request_id) DO UPDATE SET notice_report=excluded.notice_report,notice_ms=excluded.notice_ms",
                    (current["id"], natural_notice, event_ms),
                )
                if not attachments:
                    return done(
                        (
                            "Thanks. I’ve recorded that you didn’t see a posted notice."
                            if natural_notice == "no_notice_visible"
                            else "Thanks. I’ve recorded that you saw a posted notice."
                        )
                        + (
                            " Can you send the station sign photo too?"
                            if not current["matched_ms"]
                            else ""
                        )
                    )
        if claim or share or notice:
            code = (claim or share or notice).group(1)
            row = c.execute(
                "SELECT * FROM runner_requests WHERE claim_code=?", (code,)
            ).fetchone()
            if notice:
                if (
                    not row
                    or row["slot"] != slot
                    or row["site_id"] != "citibike-w21-6ave"
                    or row["expires_ms"] < now
                    or row["claimed_ms"] > event_ms
                ):
                    return done(
                        "I don't have a matching active or recently completed station job for you with that code."
                    )
                value = (
                    "no_notice_visible"
                    if notice.group(2).lower() == "none"
                    else "notice_visible"
                )
                c.execute(
                    "INSERT INTO runner_context(request_id,notice_report,notice_ms) VALUES(?,?,?) ON CONFLICT(request_id) DO UPDATE SET notice_report=excluded.notice_report,notice_ms=excluded.notice_ms",
                    (row["id"], value, event_ms),
                )
                return done(
                    "Your observation about the posted notice is recorded as runner-reported. No conclusion about dock operation was added."
                )
            if share:
                if (
                    not row
                    or row["slot"] != slot
                    or row["kind"] != "entrance_queue"
                    or not row["finished_ms"]
                    or row["finished_ms"] > event_ms
                ):
                    return done(
                        "I don’t have a completed queue observation for you with that code."
                    )
                c.execute(
                    "UPDATE runner_requests SET consent_ms=COALESCE(consent_ms,?) WHERE id=?",
                    (event_ms, row["id"]),
                )
                return done(
                    "Your permission to archive this site, count and timestamp on Mike’s private nyc-field-evidence Archil disk is recorded."
                )
            if (
                not row
                or row["created_ms"] > event_ms
                or row["expires_ms"] < now
                or row["finished_ms"] is not None
            ):
                return done(
                    "That field job is unavailable. Check the code or request a fresh job."
                )
            current = active()
            if row["slot"] not in (None, slot) or (
                current and current["id"] != row["id"]
            ):
                return done(
                    "That job is already claimed, or you have another field job in progress."
                )
            c.execute(
                "UPDATE runner_requests SET slot=?,claimed_ms=COALESCE(claimed_ms,?) WHERE id=?",
                (slot, event_ms, row["id"]),
            )
            return done(assignment_text(row))
        row = active()
        if not row:
            return None
        if no_view:
            c.execute(
                "UPDATE runner_requests SET photo_attempt_ms=? WHERE id=?",
                (event_ms, row["id"]),
            )
            return done(
                "Recorded that you could not see the sign. The site remains unverified and you can still send a follow-up photo."
            )
        if (
            (count or natural_count is not None)
            and row["kind"] == "entrance_queue"
            and not attachments
        ):
            c.execute(
                "UPDATE runner_requests SET queue_count=?,count_ms=? WHERE id=?",
                (int(count.group(1)) if count else natural_count, event_ms, row["id"]),
            )
        elif attachments:
            # No SQLite writer lock while Gemini downloads and reviews a photo.
            c.commit()
            try:
                matched = photo_matches or any(
                    reviewer(url, SITES[row["site_id"]]) for url in attachments[:3]
                )
            except ValueError as error:
                if str(error) not in ("unreadable image", "photo too large"):
                    raise
                matched = False
            c.execute("BEGIN IMMEDIATE")
            old = previous()
            if old is not None:
                return old
            after = active()
            if not after or after["id"] != row["id"]:
                return done("That assignment has already finished or expired.")
            if (count or natural_count is not None) and row["kind"] == "entrance_queue":
                c.execute(
                    "UPDATE runner_requests SET queue_count=?,count_ms=? WHERE id=?",
                    (
                        int(count.group(1)) if count else natural_count,
                        event_ms,
                        row["id"],
                    ),
                )
            c.execute(
                "UPDATE runner_requests SET photo_attempt_ms=?,matched_ms=COALESCE(matched_ms,?) WHERE id=?",
                (event_ms, event_ms if matched else None, row["id"]),
            )
            if not matched and after["matched_ms"] is None:
                return done(
                    "I couldn’t verify the requested lettering in that photo. Could you send a closer photo of the lettering on the sign?"
                )
        else:
            return None
        updated = c.execute(
            "SELECT * FROM runner_requests WHERE id=?", (row["id"],)
        ).fetchone()
        return done(finish(c, updated, now))
