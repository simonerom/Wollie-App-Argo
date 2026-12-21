"""Portable validation and presentation rules. No network, storage or account access."""
import json
import re
from datetime import date
from typing import Annotated, Literal

from pydantic import AfterValidator, ConfigDict, Field, ValidationError, create_model


class Rejected(ValueError):
    """Fixed public failure code. No user-provided field values."""


def check(ok, code="forbidden"):
    if not ok:
        raise Rejected(code)


def encode(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, sort_keys=True,
                      separators=(",", ":")).encode()


def _day(value):
    if date.fromisoformat(value).isoformat() != value:
        raise ValueError("Invalid date")
    return value


def _text(limit):
    return Annotated[str, Field(min_length=1, max_length=limit, pattern=r"^[^\r\n\x00]+$"),
                     AfterValidator(_nonempty)]


def _nonempty(value):
    if not value.strip():
        raise ValueError("Empty value")
    return value


def _schema(name, required, optional=None):
    # Optional means omitted. Explicit nulls must never become erase instructions.
    fields = {k: (v, ...) for k, v in required.items()}
    fields.update({k: (v, None) for k, v in (optional or {}).items()})
    return create_model(name, __config__=ConfigDict(strict=True, extra="forbid"), **fields)


Day = Annotated[str, Field(pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$"), AfterValidator(_day)]
Clock = Annotated[str, Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")]
Period = Annotated[int, Field(ge=1, le=24)]
Record = _text(2048)
Prose = Annotated[str, Field(max_length=8000, pattern=r"^[^\x00\x08\x0b]+$"), AfterValidator(_nonempty)]
_CLASS = {"class_id": _text(200), "date": Day}
_RANGE = {"start": Day, "end": Day}
_EMPTY = _schema("Empty", {})
_CLASS_DAY = _schema("ClassDay", _CLASS)
_QUERIES = {
    "classes": _schema("Classes", {"date": Day}),
    "events": _CLASS_DAY,
    "students": _CLASS_DAY,
    "class_teachers": _CLASS_DAY,
    "assessments": _CLASS_DAY,
    "signature_subjects": _schema("Subjects", {**_CLASS, "period": Period}),
    "colleague_journal": _CLASS_DAY,
    "shared_assessments": _CLASS_DAY,
    "shared_grades": _schema("SharedGrades", {**_CLASS, "subject_id": Record, "assessment_id": Record}),
    "oral_marks": _CLASS_DAY,
    "journal": _schema("Journal", {"date": Day}, {"class_id": _text(200), "class_label": _text(200)}),
    "attendance": _schema("Attendance", _CLASS, {"period": Period}),
    "assessment_grades": _schema("Grades", {**_CLASS, "subject_id": Record, "assessment_id": Record}),
    "timetable": _EMPTY,
    "entry_reasons": _EMPTY,
    "noticeboard": _EMPTY,
    "notice_detail": _schema("Notice", {"message_id": Record}),
    "school_schedule": _EMPTY,
    "lessons": _schema("Lessons", {**_RANGE, "class_id": _text(200)}),
    "receptions": _schema("Receptions", _RANGE),
}
_EVENT = {"description": Prose, "visible_to_families": bool}
_TIMES = {"start_time": Clock, "end_time": Clock}
_LESSON = {**_CLASS, "lesson_id": Record}
_CONTENT = {**_LESSON, "scope": Literal["class", "teacher"], "description": Prose}
_MODE = {"mode": Literal["append", "replace"]}
Grade = _schema("Grade", {"name": _text(300), "grade": _text(30)})
Bell = _schema("Bell", {"first": Period, "last": Period, "start": Clock, "end": Clock})
Break = _schema("Break", {"start": Clock, "end": Clock}, {"resume_at": Clock})
Days = Annotated[int, Field(ge=0, le=365)]
Weekday = Annotated[int, Field(ge=1, le=6)]
_CHANGES = {
    "create_event": _schema("NewEvent", {**_CLASS, **_EVENT}, _TIMES),
    "update_event": _schema("UpdateEvent", {**_CLASS, "event_id": Record},
                            {**_EVENT, **_TIMES, "target_date": Day}),
    "delete_event": _schema("DeleteEvent", {**_CLASS, "event_id": Record}),
    "sign_lesson": _schema("SignLesson", {**_LESSON, "period": Period}),
    "unsign_lesson": _schema("UnsignLesson", {**_LESSON, "period": Period}),
    "add_signed_lesson": _schema("AddSigned", {**_CLASS, "period": Period, "subject_id": Record}),
    "switch_lesson": _schema("SwitchLesson", {**_LESSON, "period": Period, "subject_id": Record}),
    "lesson_topic": _schema("Topic", _CONTENT, {**_MODE, "private_description": Prose}),
    "lesson_homework": _schema("Homework", _CONTENT, {
        **_MODE, "slot": Annotated[int, Field(ge=1, le=3)], "due_date": Day, "clear_due_date": bool}),
    "create_entry": _schema("Entry", {**_LESSON, "student_id": Record, "time": Clock,
                                      "reason_code": _text(30), "needs_justification": bool}),
    "record_grades": _schema("NewGrades", {
        **_LESSON, "assessment_type": Literal["written", "practical", "oral"],
        "grades": Annotated[list[Grade], Field(min_length=1, max_length=60)],
        "visible_to_families": bool, "counts_for_average": bool}, {"description": _text(250)}),
    "create_reception": _schema("Reception", {
        **_TIMES, "date": Day, "opens_days_before": Days, "closes_days_before": Days, "booking_time": Clock}, {
        "until": Day, "weekdays": Annotated[list[Weekday], Field(min_length=1, max_length=6)],
        "capacity": Annotated[int, Field(ge=1, le=9999)], "slot_minutes": Annotated[int, Field(ge=1, le=1440)],
        "location": _text(250)}),
    "set_school_schedule": _schema("Schedule", {}, {
        "bells": Annotated[list[Bell], Field(min_length=1, max_length=24)], "start_time": Clock,
        "period_minutes": Annotated[int, Field(ge=1, le=180)], "period_count": Period,
        "breaks": Annotated[list[Break], Field(max_length=24)], "timezone": _text(100),
        "closed": Annotated[list[Day], Field(max_length=400)]}),
}
RESOURCE = "schools"
READS = frozenset(_QUERIES)
WRITES = frozenset(_CHANGES)


def _values(schemas, operation, body):
    check(type(operation) is str and operation in schemas and type(body) is dict)
    try:
        return schemas[operation].model_validate(body).model_dump(exclude_unset=True)
    except ValidationError:
        raise Rejected("invalid_fields") from None


def change(operation, body):
    check(len(encode(body)) <= 28672)
    v = _values(_CHANGES, operation, body)
    if operation in ("create_event", "update_event"):
        if operation == "update_event":
            check(v.keys() - _CLASS.keys() - {"event_id"})
        if "start_time" in v or "end_time" in v:
            check(_TIMES.keys() <= v.keys())
            check(v["start_time"] < v["end_time"] or v["start_time"] == v["end_time"] == "00:00")
    elif operation in ("lesson_topic", "lesson_homework"):
        if v["scope"] == "teacher":
            check(v.get("slot", 1) == 1 and not {"private_description", "due_date", "clear_due_date"} & v.keys())
        if "due_date" in v:
            check(not v.get("clear_due_date") and v["due_date"] >= v["date"])
    elif operation == "record_grades":
        check(v["assessment_type"] == "oral" or "description" in v)
    elif operation == "create_reception":
        check(("slot_minutes" in v) != ("capacity" in v) and ("until" in v) == ("weekdays" in v))
        check(v["start_time"] < v["end_time"] and v["opens_days_before"] >= v["closes_days_before"])
        if "until" in v:
            check(v["date"] <= v["until"] and len(set(v["weekdays"])) == len(v["weekdays"]))
    elif operation == "set_school_schedule":
        rules = {"start_time", "period_minutes", "period_count"}
        check(not (rules | {"breaks"}) & v.keys() if "bells" in v else rules <= v.keys())
    return v


# A future native field must not silently become part of a mini app's grant.
# In particular a saved classes response may include the teachers of an earlier query.
def _fields(names, **children):
    return {**dict.fromkeys(names.split()), **children}


_STUDENT = _fields("pk pkclasse cognome nome progressivo interruzioneFrequenza datInterruzione datIscrizione")
_LESSON_FIELDS = _fields("pk datGiorno numOra desMateria materia desArgomento desArgomentoProf desCompiti "
                         "desCompitiProf desCompiti2 desCompiti3 datCompiti datCompiti2 datCompiti3 "
                         "flgPresente lezioneDocente nominativoDocente previstaDaOrario")
_TEST = _fields("pk date class_label description subject_id subject type")
_NOTICE = _fields("pk datPubblicazione datGiorno desMessaggio desMittente desCategoria datScadenza numAllegati "
                  "docentiPv docentiPvConfermata dataConfermaPv docentiAd docentiAdConfermata dataConfermaAd "
                  "datScadenzaAdesione desClassiSingole")
_ABSENCE = _fields("assente assenteInOra ingressiUscite nota notaFuoriClasse",
    listaAssenze=[_fields("pk datAssenza codEvento codAssenza numOra oraAssenza oreAssenza "
                          "flgConsideraAssente flgDaGiustificare flgDeroga descrizioneEvento descrizioneEventoCompleto")],
    listaFuoriClasse=[_fields("pk datGiorno oraDa oraA desDescrizione flgConsideraPresente")])
_ROWS = {
    "classes": _fields("pk desDenominazione desSezione specializzazione"),
    "class_teachers": _fields("pk nome cognome classiEMaterie"),
    "events": _fields("id startDate endDate allDay calendarId title description docente owner "
                      "flgVisibileFamiglia visible_to_families"),
    "signature_subjects": _fields("subject_id subject"),
    "colleague_journal": _fields("datGiorno numOra desMateria materia flgPresente nominativoDocente "
                                 "previstaDaOrario desArgomento lezioneDocente"),
    "shared_assessments": {**_TEST, **_fields("own teacher")},
    "oral_marks": _fields("date surname name code subject own teacher"),
    "journal": _LESSON_FIELDS,
    "lessons": _LESSON_FIELDS,
    "students": _STUDENT,
    "attendance": {**_STUDENT, **_fields("attendance_available numOra isAssenzeOrarie maxOraFirmata",
        assenzeGiorno=_ABSENCE, assenzeOrarie=[None],
        listaOreClasse=[_fields("numOra lezioneDocente materia flgPresente")],
        hourly_attendance=[_fields("period status")])},
    "entry_reasons": _fields("codAssenza codTipo desDescrizione numOra oraAssenza"),
    "timetable": _fields("descrizione dtInizio dtFine provvisorio oreLezione",
                         lessons=[_fields("pkClasse numClasse desSezione desMateria numGiorno numOra")]),
    "receptions": _fields("id date start end capacity bookings cancelled_bookings active periodic location "
                          "opens_at closes_on restricted_classes shows_email"),
    "assessments": _TEST,
    "noticeboard": _NOTICE,
}
_OBJECTS = {
    "school_schedule": _fields("timezone", closed=[None], bells=[_fields("first last start end")]),
    "shared_grades": {"assessment": _ROWS["shared_assessments"], "students": [
        _fields("student_id surname name grade_status", grade=_fields("code type"))]},
    "assessment_grades": {"assessment": _TEST, "students": [
        _fields("student_id surname name grade_status", grade=_fields("code type"))]},
    "notice_detail": {"message": _NOTICE, "attachments": [_fields("pk desFile desAllegato datPubblicazione")]},
}
_LINK = re.compile(r"https?://[^\s<>]+", re.I)


def _project(schema, value):
    if value is None:
        return None
    if schema is None:
        check(type(value) in (str, int, float, bool), "resource_unavailable")
        # Links and attachment downloads belong to the native viewer.
        return _LINK.sub("[link]", value) if type(value) is str else value
    if isinstance(schema, list):
        check(type(value) is list and len(value) <= 20000, "resource_unavailable")
        return [_project(schema[0], row) for row in value]
    check(type(value) is dict, "resource_unavailable")
    return {name: _project(child, value[name]) for name, child in schema.items() if name in value}


def _page(operation, data, offset, result):
    # Keep notices and full-year histories within the bridge's 64 KiB response bound.
    check(type(data) is list and offset <= len(data) <= 20000, "resource_unavailable")
    page = []
    remaining = 60000
    for row in data[offset:]:
        check(type(row) is dict, "resource_unavailable")
        item = _project(_ROWS[operation], row)
        remaining -= len(encode(item)) + 1
        if remaining < 0:
            check(page, "too_large")
            result["next_offset"] = offset + len(page)
            break
        page.append(item)
    return page


def read_args(operation, body):
    check(type(operation) is str and type(body) is dict and len(encode(body)) <= 4096)
    args = dict(body)
    offset = args.pop("offset", 0) if operation in _ROWS else 0
    check(type(offset) is int and 0 <= offset <= 20000)
    values = _values(_QUERIES, operation, args)
    if operation in ("lessons", "receptions"):
        check(0 <= (date.fromisoformat(values["end"]) - date.fromisoformat(values["start"])).days <= 370)
    if operation == "journal":
        check("class_id" in values or "class_label" in values)
    return values, offset


def project(operation, offset, reply):
    result = {"school": _project(_fields("schoolCode schoolName schoolYear"), reply["school"])}
    if operation == "school_schedule":
        check("schedule" in reply, "resource_unavailable")
        result["schedule"] = _project(_OBJECTS[operation], reply["schedule"])
        return result
    kind = "lesson_history" if operation == "lessons" else operation
    check(reply.get("kind", kind) == kind and reply.get("source") in ("live", "saved", "unavailable"),
          "resource_unavailable")
    result.update(_project(_fields("source kind capturedAt checkedAt class_id class_label"), reply))
    data = reply.get("data")
    if result["source"] == "unavailable":
        result["data"] = None
    elif operation in _ROWS:
        result["data"] = _page(operation, data, offset, result)
    else:
        check(type(data) is dict, "resource_unavailable")
        result["data"] = _project(_OBJECTS[operation], data)
    return result
