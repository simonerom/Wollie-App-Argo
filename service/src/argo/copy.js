const words = {
    label: ['Argo', 'Argo', 'Argo', 'Argo', 'Argo'],
    blurb: ['Your schools, lessons and class calendar.', 'Le tue scuole, lezioni e il calendario delle classi.', 'Vos établissements, cours et calendriers de classe.', 'Deine Schulen, Stunden und Klassenkalender.', 'Tus centros, clases y calendarios.'],
    schools: ['Schools', 'Scuole', 'Établissements', 'Schulen', 'Centros'],
    connect: ['Connect a school', 'Collega una scuola', 'Connecter un établissement', 'Schule verbinden', 'Conectar un centro'],
    reconnect: ['Reconnect', 'Ricollega', 'Reconnecter', 'Erneut verbinden', 'Volver a conectar'],
    disconnect: ['Disconnect school', 'Scollega scuola', 'Déconnecter l’établissement', 'Schule trennen', 'Desconectar centro'],
    disconnected: ['School disconnected. Recovery copies retained.', 'Scuola scollegata. Le copie per il recupero sono conservate.', 'Établissement déconnecté. Copies de récupération conservées.', 'Schule getrennt. Wiederherstellungskopien bleiben erhalten.', 'Centro desconectado. Se conservan las copias de recuperación.'],
    disconnectConfirm: ['Disconnect this school from Wollie? Copies are retained and the school register stays unchanged.', 'Scollegare questa scuola da Wollie? Le copie sono conservate e i dati del registro restano invariati.', 'Déconnecter cet établissement de Wollie ? Les copies sont conservées et le registre reste inchangé.', 'Diese Schule von Wollie trennen? Kopien bleiben erhalten, das Register bleibt unverändert.', '¿Desconectar este centro de Wollie? Se conservan las copias y el registro no cambia.'],
    empty: ['Connect your first school.', 'Collega la tua prima scuola.', 'Connectez votre premier établissement.', 'Verbinde deine erste Schule.', 'Conecta tu primer centro.'],
    readOnly: ['Consultation only. School-register data cannot be changed here.', 'Solo consultazione. Da qui non è possibile modificare i dati del registro.', 'Consultation uniquement. Les données du registre ne peuvent pas être modifiées ici.', 'Nur Lesezugriff. Registerdaten können hier nicht geändert werden.', 'Solo consulta. Aquí no se pueden modificar los datos del registro.'],
    classes: ['Classes', 'Classi', 'Classes', 'Klassen', 'Clases'],
    timetable: ['Timetable', 'Orario', 'Emploi du temps', 'Stundenplan', 'Horario'],
    history: ['Completed lessons', 'Lezioni svolte', 'Cours effectués', 'Gehaltene Stunden', 'Clases impartidas'],
    events: ['Class events', 'Eventi della classe', 'Événements de classe', 'Klassentermine', 'Eventos de la clase'],
    copies: ['Recovery copies', 'Copie per il recupero', 'Copies de récupération', 'Wiederherstellungskopien', 'Copias de recuperación'],
    imported: ['Imported copy', 'Copia importata', 'Copie importée', 'Importierte Kopie', 'Copia importada'],
    captured: ['Copy read from Argo', 'Copia letta da Argo', 'Copie lue depuis Argo', 'Von Argo gelesene Kopie', 'Copia leída de Argo'],
    export: ['Export a copy', 'Esporta una copia', 'Exporter une copie', 'Kopie exportieren', 'Exportar una copia'],
    coverage: ['The export contains data read by Wollie. Recovery is local and does not write to Argo.', 'L’esportazione contiene i dati letti da Wollie. Il recupero è locale e non scrive su Argo.', 'L’export contient les données lues par Wollie. La récupération est locale et ne modifie pas Argo.', 'Der Export enthält von Wollie gelesene Daten. Die Wiederherstellung erfolgt lokal und schreibt nicht in Argo.', 'La exportación contiene datos leídos por Wollie. La recuperación es local y no modifica Argo.'],
    saved: ['Saved copy, not updated now', 'Copia salvata, non aggiornata ora', 'Copie enregistrée, non actualisée', 'Gespeicherte Kopie, derzeit nicht aktualisiert', 'Copia guardada, sin actualizar ahora'],
    unavailable: ['The read did not complete. Previous copies are retained.', 'La lettura non è riuscita. Le copie precedenti sono conservate.', 'La lecture a échoué. Les copies précédentes sont conservées.', 'Lesen fehlgeschlagen. Frühere Kopien bleiben erhalten.', 'La lectura falló. Se conservan las copias anteriores.'],
    updated: ['Read at', 'Letto il', 'Lu le', 'Gelesen am', 'Leído el'],
    none: ['No entries in this response.', 'Nessuna voce in questa risposta.', 'Aucune entrée dans cette réponse.', 'Keine Einträge in dieser Antwort.', 'No hay entradas en esta respuesta.'],
    date: ['Date', 'Data', 'Date', 'Datum', 'Fecha'],
    from: ['From', 'Dal', 'Du', 'Von', 'Desde'],
    to: ['To', 'Al', 'Au', 'Bis', 'Hasta'],
    show: ['Show', 'Mostra', 'Afficher', 'Anzeigen', 'Mostrar'],
    period: ['Lesson period', 'Ora di registro', 'Période de cours', 'Unterrichtsstunde', 'Periodo lectivo'],
    noTopic: ['No topic recorded.', 'Nessun argomento compilato.', 'Aucun sujet renseigné.', 'Kein Thema eingetragen.', 'No se ha registrado un tema.'],
    needsApp: ['Use the Argo connection button in the updated Wollie app.', 'Usa il pulsante di collegamento Argo nell’app Wollie aggiornata.', 'Utilisez le bouton de connexion Argo dans l’application Wollie à jour.', 'Nutze die Argo-Verbindung in der aktuellen Wollie-App.', 'Usa el botón de conexión Argo en la aplicación Wollie actualizada.'],
    connected: ['Connected', 'Collegata', 'Connecté', 'Verbunden', 'Conectado'],
    failed: ['Argo operation did not complete.', 'L’operazione Argo non è riuscita.', 'L’opération Argo a échoué.', 'Argo-Vorgang fehlgeschlagen.', 'La operación de Argo ha fallado.'],
    cancelled: ['Sign-in cancelled.', 'Accesso annullato.', 'Connexion annulée.', 'Anmeldung abgebrochen.', 'Acceso cancelado.'],
    mismatch: ['The sign-in response could not be verified.', 'Non è stato possibile verificare la risposta di accesso.', 'La réponse de connexion n’a pas pu être vérifiée.', 'Die Anmeldeantwort konnte nicht geprüft werden.', 'No se pudo verificar la respuesta de acceso.'],
};
const LANGS = ['en', 'it', 'fr', 'de', 'es'];
export function t(lang, key) { return words[key][Math.max(0, LANGS.indexOf(lang))]; }
export function weekday(lang, n) {
    const days = {
        en: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
        it: ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'],
        fr: ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'],
        de: ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'],
        es: ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'],
    };
    return days[lang][n - 1] ?? String(n);
}
