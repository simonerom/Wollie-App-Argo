"""School-scoped queries and proposals through Wollie's existing teacher service."""
import json
from types import SimpleNamespace
import hashlib
from datetime import datetime
from zoneinfo import ZoneInfo


def bind(host, policy):
    """Bind the reviewed service to a trusted server. No import-time registration."""
    authz = host.authz
    boxhost_client = host.boxhost_client
    cloud_policy = host.cloud_policy
    identity = host.identity
    services = host.services
    db = host.db
    broker = host.broker
    check, call_policy = broker.check, broker.call_policy
    Refused = broker.Refused

    RESOURCE, READS, WRITES = policy.RESOURCE, policy.READS, policy.WRITES

    def _schools(owner):
        if (not authz.has_capability(owner, "read_argo")
                or (cloud_policy.managed() and not cloud_policy.connected("argo"))):
            return {}
        with db.session() as conn:
            # A new authorization can reuse the same row ID after disconnecting.
            results = conn.execute("""SELECT id, school_code, school_name, school_year, identity_key, updated_at
                FROM argo_connection WHERE owner_id=? AND state='connected' ORDER BY school_name,id""", (owner,))
            return {"s" + hashlib.sha256(broker.encode(list(row))).hexdigest()[:19]: dict(row) for row in results}

    def choices(owner):
        day = datetime.now(ZoneInfo("Europe/Rome")).date().isoformat()
        return [{"id": ref, "name": f"{row['school_name']} · {row['school_code']} · {row['school_year']}", "context": {
                 "schoolCode": row["school_code"], "schoolYear": row["school_year"], "date": day,
                 "hostValidatesScope": True}}
                for ref, row in _schools(owner).items()]

    def allowed_writes(owner):
        if cloud_policy.managed() or not all(authz.has_capability(owner, c) for c in ("read_argo", "write_argo")):
            return frozenset()
        return WRITES

    def validate_target(owner, ref, operation, connection_id):
        """Recheck the live authorization, including reconnections using the same row ID."""
        return (type(ref) is str and type(connection_id) is str and type(operation) is str
                and operation in allowed_writes(owner)
                and _schools(owner).get(ref, {}).get("id") == connection_id)

    def _school(owner, ref):
        row = _schools(owner).get(ref) if type(ref) is str else None
        check(row, "revoked")
        return row

    def _matches(school, row):
        return (type(school) is dict and school.get("connectionId") == row["id"]
                and school.get("schoolCode") == row["school_code"] and school.get("schoolYear") == row["school_year"])

    def school_matches(owner, ref, school):
        row = _schools(owner).get(ref) if type(ref) is str else None
        return bool(row and _matches(school, row))

    def bind_proposal(payload, grant, school, operation, connection_id, summary, expires_at):
        """Tie both the previous authorization and the returned school to the reviewed operation."""
        check(school_matches(payload["owner_id"], grant["connection"], school)
              and school["connectionId"] == connection_id, "stale")
        services.attach(payload, grant, "argo", operation, connection_id, summary, expires_at)

    def propose(owner, ref, operation, body, *, grant):
        """Return a review to the native host. Only its confirmation actuator can execute it."""

        check(type(operation) is str and operation in allowed_writes(owner), "revoked")
        check(type(grant) is dict and grant.get("service") == "argo"
              and grant.get("connection") == ref and grant.get("operation") == operation)
        row = _school(owner, ref)
        values = {**call_policy(policy.change, operation, body), "connection_id": row["id"]}
        try:
            if operation == "set_school_schedule":
                result = host.prepare_schedule(values, owner_id=owner, mini_grant=grant)
            else:
                result = host.prepare_change({**values, "kind": operation}, owner_id=owner, mini_grant=grant)
        except boxhost_client.HostError:
            raise Refused("resource_unavailable") from None
        check(validate_target(owner, ref, operation, row["id"]) and _matches(result.get("school"), row), "revoked")
        return result

    def read(owner, ref, operation, body):
        values, offset = call_policy(policy.read_args, operation, body)
        row = _school(owner, ref)
        user = identity.get_user(owner)
        check(user, "revoked")
        try:
            reply = boxhost_client.limb("argo", operation, {**values, "connection_id": row["id"]},
                                        uid=owner, lang=user.get("lang") or "en", timeout=160.0)
            if type(reply) is str:
                reply = json.loads(reply)
        except (boxhost_client.HostError, ValueError):
            raise Refused("resource_unavailable") from None
        check(row == _school(owner, ref) and type(reply) is dict and _matches(reply.get("school"), row), "revoked")
        return call_policy(policy.project, operation, offset, reply)

    return SimpleNamespace(
        RESOURCE=RESOURCE,
        READS=READS,
        WRITES=WRITES,
        choices=choices,
        allowed_writes=allowed_writes,
        validate_target=validate_target,
        school_matches=school_matches,
        bind_proposal=bind_proposal,
        propose=propose,
        read=read,
        _schools=_schools,
    )
