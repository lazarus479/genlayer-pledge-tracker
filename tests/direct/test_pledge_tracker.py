import json
import time

CONTRACT = "contracts/pledge_tracker.py"
URL = "https://example.org/releases/v2"


def _deploy(direct_vm, direct_deploy, sender):
    contract = direct_deploy(CONTRACT)
    direct_vm.sender = sender
    return contract


def _mock(direct_vm, fulfilled: bool, reason: str):
    direct_vm.clear_mocks()
    direct_vm.mock_web(r".*example\.org/releases.*", {"status": 200, "body": "Release v2.0 is out with dark mode."})
    direct_vm.mock_llm(r".*impartial auditor.*", json.dumps({"fulfilled": fulfilled, "reason": reason}))


def test_create_and_read(direct_vm, direct_deploy, direct_alice):
    c = _deploy(direct_vm, direct_deploy, direct_alice)
    pid = c.create_pledge("Acme", "Ship v2.0 with dark mode", URL, int(time.time()) + 3600)
    assert pid == 0
    assert c.pledge_count() == 1
    p = json.loads(c.get_pledge(0))
    assert p["project"] == "acme"
    assert p["status"] == "open"


def test_rejects_bad_input(direct_vm, direct_deploy, direct_alice):
    c = _deploy(direct_vm, direct_deploy, direct_alice)
    with direct_vm.expect_revert("evidence_url must be an http(s) URL"):
        c.create_pledge("Acme", "claim", "ftp://x", int(time.time()) + 3600)
    with direct_vm.expect_revert("deadline must be in the future"):
        c.create_pledge("Acme", "claim", URL, 1)
    with direct_vm.expect_revert("claim must not be empty"):
        c.create_pledge("Acme", "   ", URL, int(time.time()) + 3600)


def test_kept_before_deadline(direct_vm, direct_deploy, direct_alice):
    c = _deploy(direct_vm, direct_deploy, direct_alice)
    c.create_pledge("Acme", "Ship v2.0 with dark mode", URL, int(time.time()) + 3600)
    _mock(direct_vm, True, "Release notes show v2.0 with dark mode.")
    assert c.resolve(0) == "kept"
    p = json.loads(c.get_pledge(0))
    assert p["status"] == "kept" and p["checks"] == 1
    score = json.loads(c.get_project_score("ACME"))
    assert score == {"project": "acme", "kept": 1, "resolved": 1, "kept_rate_percent": 100.0}
    with direct_vm.expect_revert("already resolved"):
        c.resolve(0)


def test_early_negative_stays_open(direct_vm, direct_deploy, direct_alice):
    c = _deploy(direct_vm, direct_deploy, direct_alice)
    c.create_pledge("Acme", "Ship v3.0", URL, int(time.time()) + 3600)
    _mock(direct_vm, False, "Page only mentions v2.0.")
    assert c.resolve(0) == "open"
    p = json.loads(c.get_pledge(0))
    assert p["status"] == "open"
    assert p["reasoning"].startswith("not yet:")
    assert json.loads(c.get_project_score("acme"))["resolved"] == 0


def test_broken_after_deadline(direct_vm, direct_deploy, direct_alice):
    c = _deploy(direct_vm, direct_deploy, direct_alice)
    c.create_pledge("Acme", "Ship v3.0", URL, int(time.time()) + 60)
    direct_vm.warp(int(time.time()) + 120) if hasattr(direct_vm, "warp") else None
    _mock(direct_vm, False, "No v3.0 release on the page.")
    status = c.resolve(0)
    if hasattr(direct_vm, "warp"):
        assert status == "broken"
        assert json.loads(c.get_project_score("acme")) == {
            "project": "acme", "kept": 0, "resolved": 1, "kept_rate_percent": 0.0,
        }
    else:
        assert status == "open"


def test_unknown_id(direct_vm, direct_deploy, direct_alice):
    c = _deploy(direct_vm, direct_deploy, direct_alice)
    with direct_vm.expect_revert("unknown pledge id"):
        c.resolve(5)
