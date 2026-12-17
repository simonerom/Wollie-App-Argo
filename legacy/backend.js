// Read-only didUP adapter. The host holds the OAuth and private provider sessions.
const { tool, context, input, read } = api;

function check(condition) {
  if (!condition) throw new Error('Invalid school response');
}

function label(value, limit = 200) {
  check(typeof value === 'string' && value.trim().length > 0 && value.length <= limit);
  return value.trim();
}

function rows(value) {
  check(Array.isArray(value) && value.length <= 200);
  return value;
}

// A native host revalidates the school and class for each calendar read.
// The offline SDK and older direct broker adapters still need explicit bootstrap.
const scoped = context.hostValidatesScope === true;
if (!scoped) {
  const profile = await read('profile', {});
  check(profile.success === true && !('error' in profile));
  check(profile.codcli === context.schoolCode && Number(profile.annoScolastico) === context.schoolYear);
}
let classroom;
if (tool === 'classes' || !scoped) {
  const dashboard = await read('classes', { data: context.date });
  check(dashboard.success === true && !('error' in dashboard));

  const byId = new Map();
  for (const row of rows(dashboard.data.classi)) {
    const id = label(row.pk);
    const record = {
      id,
      name: label(String(row.desDenominazione ?? '')) + label(row.desSezione),
      subject: row.specializzazione == null ? '' : label(row.specializzazione),
    };
    check(!byId.has(id) || JSON.stringify(byId.get(id)) === JSON.stringify(record));
    byId.set(id, record);
  }
  if (tool === 'classes') return { date: context.date, classes: [...byId.values()] };

  check(tool === 'events' && byId.has(input.class_id));
  classroom = byId.get(input.class_id);
} else {
  check(tool === 'events');
  classroom = {id: label(input.class_id)};
}
const calendar = await read('calendar', {
  classiMaterie: [{ pk: classroom.id, pkMateria: null }],
  data: context.date,
  mostraTutti: true,
});
check(calendar.success === true && !('error' in calendar));
const events = rows(calendar.data).map(row => {
  let start = label(row.startDate);
  check(/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(start) && Number.isFinite(Date.parse(start)));
  if (/(Z|[+-]\d\d:\d\d)$/.test(start)) {
    const parts = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date(start));
    const clock = Object.fromEntries(parts.map(p => [p.type, p.value]));
    start = clock.year+'-'+clock.month+'-'+clock.day+'T'+clock.hour+':'+clock.minute+':'+clock.second;
  }
  return {
    id: label(row.id, 2048), start, title: label(row.title, 2048),
    description: typeof row.description === 'string' ? row.description.slice(0, 1000) : '',
    author: typeof row.docente === 'string' ? row.docente.slice(0, 100) : '',
    families: row.flgVisibileFamiglia === 'S' ? true : row.flgVisibileFamiglia === 'N' ? false : null,
  };
});
check(new Set(events.map(e => e.id)).size === events.length);
// Provider keys are required for de-duplication, never for a read-only calendar view.
return { classroom, events: events.sort((a, b) => a.start.localeCompare(b.start)).map(({id, ...item}) => item) };
