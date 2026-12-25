// No school identifiers or credentials are accepted from the page URL.
const $ = id => document.getElementById(id);
const school = $('school'), section = $('class'), when = $('date'), status = $('status'), view = $('view');
const nav = document.querySelector('nav'), popup = document.querySelector('dialog'), form = document.querySelector('form');
const fields = $('fields'), submit = $('submit'), feedback = $('feedback');
const classes = 'classes', entries = 'create_entry', grading = 'record_grades';
const pages = {journal:'Registro',attendance:'Appello',events:'Agenda',assessments:'Voti',lessons:'Storico',
  students:'Alunni',class_teachers:'Docenti',timetable:'Orario',receptions:'Ricevimento',noticeboard:'Bacheca'};
const wholeSchool = ['timetable','receptions','noticeboard'];
let page='journal', period=1, group=[], catalogLive=false, busy=false;
const api = window.Wollie, can = action => api.actions(school.value).includes(action);
const selected = el => el.selectedOptions[0]?.textContent;
const join = (...parts) => parts.filter(Boolean).join(' · ');
const label = r => (r.desDenominazione ?? r.numClasse ?? '') + String(r.desSezione ?? '');
const name = r => [r.cognome,r.nome].filter(Boolean).join(' ');
const subject = r => r.desMateria || r.materia;
const day = text => String(text || '').slice(0,10);
const stamp = text => day(text).split('-').reverse().join('/');
const clock = value => {
  if (!value) return '';
  if (/(Z|[+-]\d\d:\d\d)$/.test(value)) {
    const d = new Date(value), timeZone='Europe/Rome';
    return d.toLocaleDateString('sv-SE',{timeZone})+' '+d.toLocaleTimeString('it',{timeZone,hour:'2-digit',minute:'2-digit'});
  }
  return value.slice(0,16).replace('T',' ');
};
const today = () => api.connections.find(c=>c.id===school.value)?.date || new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Rome'});
const base = () => ({class_id:section.value,date:when.value});
function node(root,tag,text='',cls='') {
  const x = document.createElement(tag);
  x.textContent = text ?? '';
  x.className = cls;
  root.append(x);
  return x;
}
const row=root=>node(root,'div','','wrap');
const mark=(root,text,cls)=>node(root,'b',text,cls);
function button(root,title,fn,cls) {
  const btn=node(root,'button',title,cls);
  btn.type='button';
  btn.onclick=fn;
  return btn;
}
function card(title,meta,body) {
  const box=node(view,'article');
  if (meta) node(box,'small',meta);
  node(box,'h3',title);
  if (body) node(box,'p',body);
  return box;
}
function options(input,items) {
  input.replaceChildren(...items.map(([id,text])=>new Option(text,id)));
}
const header = document.querySelector('header');
const unavailable = 'Lettura non disponibile. Riprova o controlla il collegamento in Wollie.';
async function wait(run) {
  if (busy) return;
  const prior=status.textContent;
  busy = header.inert = nav.inert = view.inert = true;
  status.textContent='Aggiorno…';
  try {
    await run();
    if(status.textContent==='Aggiorno…')status.textContent=prior;
  } catch {
    status.textContent=unavailable;
  } finally {busy = header.inert = nav.inert = view.inert = false;}
}
async function query(route,body={},id=school.value){
  const res = await api.query(id,route,body);
  if(route==='school_schedule')return res.schedule;
  if (!['live','saved'].includes(res.source) || !res.data) throw Error();
  let start=0,next=res.next_offset;
  while (next!=null) {
    if (!Array.isArray(res.data) || next<=start || next>20000) throw Error();
    const part=await api.query(id,route,{...body,offset:next});
    if (part.source!==res.source || !Array.isArray(part.data) || part.school?.schoolCode!==res.school?.schoolCode || part.school?.schoolYear!==res.school?.schoolYear) throw Error();
    res.data.push(...part.data);
    start=next;
    next=part.next_offset;
  }
  return res;
}
function origin(res) {
  const live = res.source==='live';
  status.textContent=join(live?'Da didUP':'Copia salvata',clock(live?res.checkedAt:res.capturedAt),!api.actions(school.value).length?'Sola lettura':'');
  if (!live || (!catalogLive && !wholeSchool.includes(page))) {
    node(view,'aside','Dati da una copia salvata. Aggiorna prima di proporre modifiche.');
    return false;
  }
  return true;
}
function field(title,key,type='text',required=true,value='',root=fields) {
  const l=node(root,'label',title);
  const el=node(l,Array.isArray(type)?'select':type==='area'?'textarea':'input');
  if(Array.isArray(type))options(el,type);
  else if(type!=='area')el.type=type;
  el.name=key;
  el.required=required;
  if(value!==''||!Array.isArray(type))el.value=value;
  return el;
}
const yesno=[['','Scegli…'],['yes','Sì'],['no','No']];
const visibility = () => field('Visibile alle famiglie','visible',yesno);
const note = text => node(fields,'aside',text);
function ensure(ok,message='Controlla i campi prima di procedere.') {
  if(!ok)throw Error(message);
}
// Save an exact context before editing. A stale selection never gets rebound to a different school.
function edit(title,action,args,build) {
  const ref = school.value, classId=section.value, date=when.value;
  if(!can(action)||popup.open)return;
  fields.replaceChildren();
  $('heading').textContent=title;
  $('target').textContent=join(selected(school),args.class_id&&selected(section),stamp(args.date));
  feedback.textContent='Dovrai confermare in Wollie.';
  submit.disabled=false;
  fields.inert=false;
  submit.hidden=false;
  const read=build();
  let waiting=false;
  popup.oncancel=e=>{if(waiting)e.preventDefault()};
  $('close').onclick=()=>{if(!waiting)popup.close()};
  submit.type='button';
  submit.onclick=async e=>{
    e.preventDefault();
    if (!form.reportValidity() || waiting || submit.disabled || !e.isTrusted || !popup.open || ref!==school.value || classId!==section.value || date!==when.value || !can(action))return;
    let input;
    try {
      const pairs = [...new FormData(form)].map(([key,v])=>[key,v.trim()]);
      input={...args,...read(Object.fromEntries(pairs))};
    } catch(err){feedback.textContent=err.message;return}
    waiting=fields.inert=submit.disabled=true;
    feedback.textContent='Preparo il riepilogo…';
    try {
      const r=await api.proposeService(ref,action,input);
      if(r?.status!=='pending_confirmation'||r.saved!==false||r.operation!==action)throw Error();
      submit.hidden=true;
      fields.replaceChildren();
      feedback.textContent='Proposta in attesa. Chiudi questa scheda e tocca «Esamina» in Wollie per controllarla e confermare.';
    } catch {
      feedback.textContent='Proposta non verificata. Prima di riprovare, controlla le approvazioni in Wollie e il registro.';
    } finally {waiting=false;feedback.scrollIntoView({block:'nearest'});}
  };
  popup.showModal();
  popup.scrollTop=0;
}
popup.onclose=()=>{submit.onclick=null;fields.replaceChildren()};
function addHour(num,lesson){
  const action=lesson?'switch_lesson':'add_signed_lesson';
  const args={...base(),period:num};
  return wait(async()=>{
    const res=await query('signature_subjects',args);
    if(res.source!=='live')throw Error();
    if(!res.data.length){status.textContent='Nessuna materia aggiuntiva disponibile.';return}
    if(lesson)args.lesson_id=lesson.pk;
    edit(lesson?'Cambia firma':'Aggiungi e firma',action,args,()=>{
      note(join(num+'ª ora in presenza',lesson&&'Rimuovi la firma di '+subject(lesson)+' solo dopo la verifica della nuova firma.'));
      field('Materia da firmare','subject_id',[['','Scegli…'],...res.data.map(m=>[m.subject_id,m.subject])]);
      return f=>f;
    });
  });
}
function lesson(r,live){

  const title=join(r.numOra+'ª ora',subject(r));
  const box=card(title,r.lezioneDocente===false?r.nominativoDocente||'Collega':null,r.desArgomento);
  const signed=r.flgPresente==='S';
  mark(row(box),signed?'Firmata':r.flgPresente==='N'?'Non firmata':'Firma da verificare',signed?'green':'');
  for(const suffix of ['','2','3']){
    const homework=r['desCompiti'+suffix];
    if(homework)node(box,'p',join('Compiti '+suffix,stamp(r['datCompiti'+suffix]),homework));
  }
  if(r.desArgomentoProf||r.desCompitiProf){
    const priv=node(box,'details');
    node(priv,'summary','Registro del professore · Solo tu');
    if(r.desArgomentoProf)node(priv,'p',r.desArgomentoProf);
    if(r.desCompitiProf)node(priv,'p','Compiti · '+r.desCompitiProf);
  }
  if(!live||!r.pk||r.lezioneDocente!==true)return;
  const toggle=signed?'unsign_lesson':'sign_lesson';
  if(can(toggle)&&(signed||r.flgPresente==='N')){
    if([r.desArgomento,r.desArgomentoProf,r.desCompiti,r.desCompitiProf,r.desCompiti2,r.desCompiti3].some(Boolean)){
      node(box,'small','Per proteggere i contenuti, modifica la firma in didUP.');
    }else{
      const controls=row(box), label=signed?'Togli firma':'Firma';
      button(controls,label,()=>edit(label,toggle,{...base(),period:r.numOra,lesson_id:r.pk},()=>{
        note(join(title,signed&&'La lezione resta nel registro.'));
        return ()=>({});
      }));
      if(signed&&can('switch_lesson'))button(controls,'Cambia firma',()=>addHour(r.numOra,r));
    }
  }
  if(!signed)return;
  const args={...base(),lesson_id:r.pk};
  const bar=row(box);
  const scopeMode=()=>field('Modalità','mode',[['append','Aggiungi al testo'],['replace','Sostituisci il testo']]);
  if(can('lesson_topic'))for(const privateOnly of [false,true]){
    const label=privateOnly?'Nota privata':'Attività svolta';
    button(bar,label,()=>edit(label,'lesson_topic',args,()=>{
      note(title);
      scopeMode();
      field(privateOnly?'Registro del professore · Solo tu':'Registro di classe · Condiviso','text','area');
      if(!privateOnly)field('Nota privata aggiuntiva · Solo tu (facoltativa)','extra','area',false);
      return f=>{
        ensure(f.text);
        return {scope:privateOnly?'teacher':'class',description:f.text,mode:f.mode,
          ...(!privateOnly&&f.extra?{private_description:f.extra}:{})};
      };
    }),privateOnly?'':'primary');
  }
  if(can('lesson_homework'))button(bar,'Compiti',()=>edit('Compiti','lesson_homework',args,()=>{
    note(title);
    const slot=field('Destinazione','slot',[['1','Classe · 1'],['2','Classe · 2'],['3','Classe · 3'],['teacher','Professore · Solo tu']]);
    scopeMode();
    const due=field('Nuova consegna (vuoto per mantenere)','due','date',false);
    const clear=field('Rimuovi la scadenza','clear',yesno.slice(1).reverse());
    const body=field('Compiti','text','area');
    body.maxLength=500;
    slot.onchange=()=>{
      if (body.value) { slot.value=slot.dataset.previous||'1'; feedback.textContent='Svuota il testo prima di cambiare registro.';return; }
      slot.dataset.previous=slot.value;
      due.disabled=clear.disabled=slot.value==='teacher';
    };
    return f=>{
      ensure(f.text&&!(f.due&&f.clear==='yes')&&(!f.due||f.due>=args.date));
      return {scope:f.slot==='teacher'?'teacher':'class',slot:Number(f.slot)||1,mode:f.mode,description:f.text,
        ...(f.due?{due_date:f.due}:{}),...(f.clear==='yes'?{clear_due_date:true}:{})};
    };
  }));
  if(can(entries))button(bar,'Ingresso',()=>entry(args,title));
  if(can(grading))button(bar,'Voti',()=>grades(args,title));
  return bar;
}
async function entry(args,title){
  await wait(async()=>{
    const students=await query('students',base()), reasons=await query('entry_reasons');
    if(students.source!=='live'||reasons.source!=='live')throw Error();
    edit('Nuovo ingresso',entries,args,()=>{
      note(title);
      field('Alunno','student',[['','Scegli…'],...students.data.map(r=>[r.pk,name(r)])]);
      field('Ora di ingresso','time','time');
      field('Motivo','reason',[['','Scegli…'],...reasons.data.map(r=>[r.codAssenza,r.desDescrizione])]);
      field('Da giustificare','justification',yesno);
      return f=>({student_id:f.student,time:f.time,reason_code:f.reason,needs_justification:f.justification==='yes'});
    });
  });
}
function grades(args,title){
  edit('Nuovi voti',grading,args,()=>{
    note(title);
    const type=field('Prova','type',[['written','Scritta'],['practical','Pratica'],['oral','Orale']]);
    const text=field('Descrizione · Per gli orali, commento alle famiglie','text');
    text.maxLength=250;
    type.onchange=()=>{text.required=type.value!=='oral'};
    visibility();
    field('Fa media','average',yesno);
    field('Un voto per riga · Cognome Nome e voto separati da |','marks','area').placeholder='Rossi Anna | 8\nVerdi Leo | 7,5';
    return f=>{
      const list=f.marks.split('\n').map(s=>{
        const parts=s.split(/[|;\t]/).map(v=>v.trim());
        ensure(parts.length===2&&parts.every(Boolean),'Scrivi ogni nome e voto su una riga, separati da |');
        return {name:parts[0],grade:parts[1]};
      });
      ensure(list.length<=60&&(f.text||f.type==='oral'));
      ensure(new Set(list.map(s=>s.name.toLowerCase())).size===list.length,'Controlla i nomi duplicati.');
      return {assessment_type:f.type,grades:list,visible_to_families:f.visible==='yes',
        counts_for_average:f.average==='yes',...(f.text?{description:f.text}:{})};
    };
  });
}

function times(required=true) {
  const block=row(fields);
  field('Inizio','start','time',required,'',block);
  field('Fine','end','time',required,'',block);
}
function agenda(events,live) {
  const bar=row(view);
  const owners=field('Autore','mine',[['all','Tutti'],['me','Solo io']],true,'',bar);
  const audience=field('Famiglie','visibility',[['all','Tutti'],['true','Visibili'],['false','Nascosti'],['null','Da verificare']],true,'',bar);
  function eventForm(e) {
    const old=e?day(clock(e.startDate)):when.value;
    edit(e?'Modifica evento':'Nuovo evento',e?'update_event':'create_event',{...base(),date:old,...(e?{event_id:e.id}:{})},()=>{
      if(e)note(join(clock(e.startDate),e.description||e.title));
      field(e?'Nuova data':'Data','target','date',true,old);
      field(e?'Nuova descrizione (facoltativa)':'Descrizione','description','area',!e);
      const visibilityControl=visibility();
      if(e){ visibilityControl.options[0].text='Invariata'; visibilityControl.required=false; }
      times(false);
      note(e?'Lascia vuoti entrambi gli orari per mantenerli.':'Lascia vuoti entrambi gli orari per l’intera giornata.');
      return f=>{
        ensure(!f.start&&!f.end||f.start&&f.end&&f.start<f.end);
        const result={...(e?f.target!==old?{target_date:f.target}:{}:{date:f.target}),
          ...(f.description?{description:f.description}:{}),
          ...(f.visible?{visible_to_families:f.visible==='yes'}:{}),
          ...(f.start?{start_time:f.start,end_time:f.end}:{})};
        ensure(Object.keys(result).length&&(e||f.description));
        return result;
      };
    });
  }
  if(live&&can('create_event'))button(view,'+ Nuovo evento',()=>eventForm(), 'primary');
  const list=node(view,'section');
  function filter() {
    list.replaceChildren();
    for(const e of events) {
      const shown=e.visible_to_families??null;
      if(owners.value==='me'&&e.owner!==true || audience.value!=='all'&&audience.value!==String(shown))continue;
      const start=clock(e.startDate),end=clock(e.endDate);
      const box=card(e.title||'Evento',join(stamp(start),!e.allDay&&start.slice(11)+(end?' – '+end.slice(11):''),e.docente),e.description!==e.title&&e.description);
      list.append(box);
      const tags=row(box);
      mark(tags,shown===true?'Visibile alle famiglie':shown===false?'Nascosto alle famiglie':'Visibilità da verificare',shown===true?'green':shown===false?'':'gold');
      if(!live||e.owner!==true||String(e.calendarId)!=='2'||!e.id||!day(start))continue;
      if(can('update_event'))button(tags,'Modifica',()=>eventForm(e));
      if(can('delete_event'))button(tags,'Elimina',()=>edit('Elimina evento','delete_event',{...base(),event_id:e.id,date:day(start)},()=>{
        note(join(start,e.title,e.description));
        return ()=>({});
      }),'danger');
    }
    if(!list.children.length)node(list,'p','Nessun evento per questi filtri.');
  }
  events.sort((a,b)=>clock(a.startDate).localeCompare(clock(b.startDate)));
  owners.onchange=audience.onchange=filter;
  filter();
}
function receptions(items,live) {
  if(live&&can('create_reception'))button(view,'+ Nuovo ricevimento',()=>edit('Ricevimento','create_reception',{},()=>{
    note('Per tutte le classi della scuola. Email del docente nascosta.');
    field('Data iniziale','date','date',true,when.value);
    times();
    field('Prenotazioni','type',[['slot_minutes','Minuti per colloquio'],['capacity','Numero di posti']]);
    field('Minuti o posti','quantity','number').min=1;
    field('Luogo (facoltativo)','location','text',false);
    field('Apertura · Giorni prima','opens','number').min=0;
    field('Chiusura · Giorni prima','closes','number').min=0;
    field('Ora di apertura','clock','time');
    field('Ripeti ogni settimana fino al (facoltativo)','until','date',false);
    const days=field('Giorni di ripetizione · 1 lunedì, 6 sabato','days','text',false);
    days.placeholder='1, 3';
    return f=>{
      const weekdays=f.days.split(',').map(Number);
      ensure(f.start<f.end&&+f.opens>=+f.closes&&(!f.until&&!f.days || f.until>=f.date&&weekdays.every(d=>Number.isInteger(d)&&d>=1&&d<=6)));
      return {date:f.date,start_time:f.start,end_time:f.end,[f.type]:+f.quantity,booking_time:f.clock,
        opens_days_before:+f.opens,closes_days_before:+f.closes,...(f.until?{until:f.until,weekdays}:{}),
        ...(f.location?{location:f.location}:{})};
    };
  }),'primary');
  for(const r of items){
    const c=card(join(stamp(r.date),r.start+' – '+r.end),r.location,join(r.bookings+' prenotati su '+r.capacity,r.periodic?'Periodico':'Singolo',r.closes_on&&'Chiusura '+stamp(r.closes_on)));
    mark(row(c),r.active?'Attivo':'Inattivo',r.active?'green':'');
  }
}
async function timetable(data) {
  const bells=await query('school_schedule');
  const times=bells?.bells||[];
  const table=times.map(b=>b.first+(b.last===b.first?'':'-'+b.last)+' '+b.start+' '+b.end);
  const box=card('Campanelle',bells?.timezone,table.join('\n')||'Nessuna fascia configurata.');
  if(can('set_school_schedule'))button(box,'Modifica orari di Wollie',()=>edit('Campanelle','set_school_schedule',{},()=>{
    note('Orari locali di Wollie. Mantieni tutte le fasce che usi.');
    field('Ora, inizio e fine · Una fascia per riga','hours','area',true,table.join('\n')).placeholder='1 08:30 09:20\n2 09:20 10:10';
    field('Giorni senza lezione · AAAA-MM-GG','closed','area',false,(bells?.closed||[]).join('\n'));
    return f=>({bells:f.hours.split('\n').map(line=>{
      const match=line.trim().match(/^(\d+)(?:-(\d+))?\s+(\d\d:\d\d)\s+(\d\d:\d\d)$/);
      ensure(match);
      return {first:+match[1],last:+(match[2]||match[1]),start:match[3],end:match[4]};
    }),timezone:bells?.timezone||'Europe/Rome',closed:f.closed?f.closed.split(/\s+/):[]});
  }));
  for (const p of data) {
    const title=join(p.descrizione,stamp(p.dtInizio)+' – '+stamp(p.dtFine));
    const lines=p.lessons.slice().sort((a,b)=>a.numGiorno-b.numGiorno||a.numOra-b.numOra);
    card(title,p.provvisorio===true||p.provvisorio==='S'?'Provvisorio':'Orario previsto',lines.map(r=>join(
      ['','Lun','Mar','Mer','Gio','Ven','Sab','Dom'][r.numGiorno],r.numOra+'ª',label(r),subject(r))).join('\n'));
  }
}
function attendance(items) {
  const picker=field('Ora di registro','period',Array.from({length:24},(_,i)=>[i+1,(i+1)+'ª ora']),true,period,view);
  picker.onchange=()=>{period=+picker.value;load()};
  node(view,'small','Per aggiungere un ingresso apri l’ora firmata in Registro.');
  for(const r of items) {
    const a=r.assenzeGiorno;
    const c=card(name(r),null,a?.listaAssenze?.map(x=>join(x.descrizioneEventoCompleto||x.descrizioneEvento||x.codEvento,x.oraAssenza)).join('\n'));
    const flag=r.hourly_attendance?.find(h=>h.period===period)?.status;
    const state=!r.attendance_available?'Non disponibile':flag==='present'?'Presente nell’ora':flag==='absent'?'Assente nell’ora':a?.assente===true?'Assenza registrata':'Presenza da verificare';
    mark(row(c),state,flag==='present'?'green':'gold');
    if(a?.listaFuoriClasse?.length)node(c,'small',a.listaFuoriClasse.map(v=>join(v.desDescrizione,v.oraDa,v.oraA)).join('\n'));
  }
}
function more(root,title,route,render){
  const btn=button(root,title,()=>wait(async()=>{
    const res=await query(route,base());
    if(res.source!=='live')throw Error();
    if(!res.data.length)node(view,'aside',title+' · Nessun dato visibile.');
    else render(res.data);
    btn.remove();
  }));
}
function marks(data,shared=false) {
  if(!shared){
    const controls=row(view);
    more(controls,'Prove dei colleghi','shared_assessments',list=>marks(list,true));
    more(controls,'Orali del giorno','oral_marks',list=>{
      for(const r of list)card(join(r.surname+' '+r.name,r.code),join(r.subject,r.own?'Tu':r.teacher||'Autore non indicato'));
    });
    node(view,'small','Prove scritte e pratiche entro la data scelta. Sono visibili solo i dati condivisi da didUP.');
  }else node(view,'h2','Prove dei colleghi');
  for(const r of data) {
    const box=card(r.description||r.subject,join(stamp(r.date),r.subject,r.type==='written'?'Scritta':'Pratica',shared&&(r.teacher||'Collega')));
    button(box,'Vedi voti',()=>wait(async()=>{
      const res=await query(shared?'shared_grades':'assessment_grades',{...base(),subject_id:r.subject_id,assessment_id:r.pk});
      if(res.source!=='live')throw Error();
      const names=res.data.students.map(v=>join(v.surname+' '+v.name,v.grade_status==='recorded'?v.grade.code:v.grade_status==='ungraded'?'Senza voto':'Dato non restituito'));
      node(box,'p',names.join('\n')||'Nessun voto disponibile.');
      box.querySelector('button').remove();
    }));
  }
}
function notices(data){
  for(const r of data) {
    const box=card(r.desMittente||'Comunicazione',join(stamp(r.datPubblicazione),r.desCategoria,r.datScadenza&&'Scade il '+stamp(r.datScadenza)),r.desMessaggio);
    const tags=row(box);
    if(r.docentiPv)mark(tags,r.docentiPvConfermata===true?'Presa visione confermata':'Presa visione da controllare');
    if(r.docentiAd)mark(tags,r.docentiAdConfermata===true?'Adesione confermata':'Adesione da controllare');
    if(r.numAllegati)button(box,'Allegati · '+r.numAllegati,()=>wait(async()=>{
      const res=await query('notice_detail',{message_id:r.pk});
      node(box,'small',res.source==='live'?'Da didUP':'Copia salvata');
      node(box,'p',res.data.attachments.map(x=>x.desFile).join('\n'));
      try {
        await api.requestSettings(school.value,'attachments');
        node(box,'small','Tocca Allegati della bacheca in alto per aprirli in Wollie.');
      } catch {
        node(box,'small','Apri le impostazioni di Argo in Wollie e scegli Allegati della bacheca.');
      }
      box.querySelector('button').remove();
    }));
  }
}

const ago=(days)=>new Date(Date.parse(when.value)+86400000*days).toISOString().slice(0,10);
async function historyView(){
  const controls=row(view);
  const since=when.value.slice(0,4)-(when.value.slice(5,7)<'09'?1:0)+'-09-01';
  const from=field('Dal','from','date',true,since,controls);
  const search=field('Cerca argomento','filter','search',false,'',controls);
  const all=field('Classi','all',[['one','Classe selezionata'],['all','Tutte le mie classi']],true,'',controls);
  const summary=node(view,'h3');
  const list=node(view,'section');
  let rows=[];
  const filter=()=>{
    const result=rows.filter(r=>join(r.desArgomento,subject(r)).toLowerCase().includes(search.value.toLowerCase()));
    list.replaceChildren();
    summary.textContent=result.length+' ore di registro · '+new Set(result.map(r=>r.datGiorno)).size+' giorni';
    for (const r of result)list.append(card(join(r._label,subject(r)),join(stamp(r.datGiorno),r.numOra+'ª ora'),r.desArgomento||'Nessun argomento'));
  };
  async function loadRows(){
    list.replaceChildren();
    rows=[];
    summary.textContent='';
    if(!from.value||from.value>when.value)throw Error();
    const seen=new Set(), sources=[];
    for(const c of group.filter(x=>all.value==='all'||x.pk===section.value)){
      const res=await query('lessons',{class_id:c.pk,start:from.value,end:when.value});
      sources.push(res.source);
      for(const r of res.data) {
        const key=JSON.stringify([c.pk,r.pk||r]);
        if(r.flgPresente==='N'||seen.has(key))continue;
        seen.add(key);
        rows.push({...r,_label:label(c)});
      }
    }
    status.textContent=sources.includes('saved')?'Lo storico include copie salvate.':'Da didUP';
    rows.sort((a,b)=>b.datGiorno.localeCompare(a.datGiorno)||a.numOra-b.numOra);
    filter();
  }
  from.onchange=all.onchange=()=>wait(loadRows);
  search.oninput=filter;
  await loadRows();
}
function renderNav(){
  for (const btn of nav.children) {
    if(btn.dataset.page===page)btn.setAttribute('aria-current','page');
    else btn.removeAttribute('aria-current');
  }
}
function load(refresh=false,pick=''){
  return wait(async()=>{
    view.replaceChildren();
    const classPage=!wholeSchool.includes(page);
    section.disabled=!classPage;
    if(refresh||classPage&&!group.length){
      const previous=pick||section.value;
      section.replaceChildren();
      group=[];
      catalogLive=false;
      if(classPage){
        const res=await query(classes,{date:when.value});
        catalogLive=res.source==='live';
        group=res.data;
        options(section,group.map(r=>[r.pk,join(label(r),r.specializzazione)]));
        if(group.some(r=>r.pk===previous))section.value=previous;
        else if(pick){ section.selectedIndex=-1; node(view,'aside','Scegli una classe.'); return; }
      }
    }
    if(classPage&&!section.value){node(view,'aside','Nessuna classe disponibile.');return}

    const title=row(view);
    node(title,'h2',pages[page]);
    if(classPage)mark(title,label(group.find(r=>r.pk===section.value)));
    if(page==='lessons')return historyView();
    if(page==='receptions'){
      const end=field('Ricevimenti fino al','end','date',true,ago(14),view);
      async function slots(){
        while(end.parentElement.nextSibling)end.parentElement.nextSibling.remove();
        const res=await query('receptions',{start:when.value,end:end.value});
        receptions(res.data,origin(res));
        if(!res.data.length)node(view,'p','Nessun ricevimento nel periodo.');
      }
      end.onchange=()=>wait(slots);
      return slots();
    }
    const args=classPage?base():{};
    if(page==='attendance')args.period=period;
    const res=await query(page,args),data=res.data,live=origin(res);
    if(page==='journal'){
      if(live){
        const controls=row(view);
        more(controls,'Firme e argomenti dei colleghi','colleague_journal',list=>{
          node(view,'h2','Colleghi');
          for(const r of list)lesson(r,false);
        });
        if(can('add_signed_lesson')){
          const num=field('Ora','newPeriod',Array.from({length:24},(_,i)=>[i+1,(i+1)+'ª']),true,'',controls);
          button(controls,'Aggiungi e firma',()=>addHour(Number(num.value)));
        }
      }
      data.forEach(r=>lesson(r,live));
    }
    if(page==='events')agenda(data,live);
    if(page==='attendance')attendance(data);
    if(page==='assessments')marks(data);
    if(page==='students')for(const s of data)card(name(s),s.datIscrizione&&'Iscrizione · '+stamp(s.datIscrizione),s.datInterruzione&&'Interruzione · '+stamp(s.datInterruzione));
    if(page==='class_teachers')for(const s of data)card(name(s),null,s.classiEMaterie);
    if(page==='noticeboard')notices(data);
    if(page==='timetable')await timetable(data);
    if(!data.length&&page!=='events')node(view,'p','Nessun dato nel periodo selezionato.');
  });
}
for(const [id,title] of Object.entries(pages)){
  const btn=button(nav,title,()=>{
    page=id;
    renderNav();
    btn.scrollIntoView({block:'nearest',inline:'center'});
    load();
  });
  btn.dataset.page=id;
}
options(school,api.connections.map(s=>[s.id,s.name]));
school.onchange=()=>{section.replaceChildren();period=1;load(true)};
section.onchange=()=>{period=1;load()};
when.onchange=()=>{if(!when.value)when.value=today();period=1;load(true)};
$('refresh').onclick=()=>load(true);
// Select a lesson only when every linked school has a fresh, unambiguous timetable.
async function suggest(){
  const candidates=[],time=new Date(), now=clock(time.toISOString());
  for(const s of api.connections){
    if(s.date)return; // The offline examples use a fixed date.
    const bells=await query('school_schedule',{},s.id);
    if(!bells||bells.timezone!=='Europe/Rome'||!bells.bells.length)return;
    const table=await query('timetable',{},s.id);
    if(table.source!=='live')return;
    for(let i=0;i<8;i++){
      const date=ago(i);
      if(bells.closed.includes(date))continue;
      for(const range of table.data){
        if(date<day(range.dtInizio)||date>day(range.dtFine))continue;
        for(const hour of range.lessons){
          if(+hour.numGiorno!==(new Date(date).getUTCDay()||7))continue;
          const slot=bells.bells.find(b=>b.first===+hour.numOra&&b.last===b.first);
          if(!slot||range.provvisorio===true||range.provvisorio==='S'||!hour.pkClasse)return;
          if(date+' '+slot.end<=now)continue;
          candidates.push({school:s.id,date,period:+hour.numOra,cls:hour.pkClasse,
            start:date+' '+slot.start<=now?now:date+' '+slot.start});
        }
      }
    }
  }
  candidates.sort((a,b)=>a.start.localeCompare(b.start));
  if(candidates[0]?.start!==candidates[1]?.start)return candidates[0];
}
async function boot(){
  when.value=today();
  let next;
  await wait(async()=>{next=await suggest()});
  if(next) {
    school.value=next.school;
    when.value=next.date;
    period=next.period;
    page='attendance';
  }
  renderNav();
  await load(true,next?.cls);
  if(next&&section.value===next.cls)node($('view').firstElementChild,'small','Da orario · '+next.period+'ª ora');
}
boot();
