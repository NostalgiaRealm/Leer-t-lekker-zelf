// Interface text only. Each title, activity and voice comes from its own release.
const keys='name series search issue issues none previous next close edition partial review unavailable unbuilt guest play loading home pause resume sound full skip quit yes no cancel retry language editions details recommended restored missing unlock problem absent cd collection digital server download'.split(' ');
const words={
  'nl':["Nederlands","Leer ’t lekker zelf","Zoeken","Deel","Delen","Geen delen gevonden","Vorige","Volgende","Sluiten","Uitgave","Onvolledig","Controle nodig","Geen speler beschikbaar","Deze uitgave is nog niet gebouwd.","Speel als gast zonder op te slaan","Spelen","Laden…","Terug naar de verzameling","Pauzeren","Verder spelen","Geluid","Volledig scherm","Overslaan","Stoppen met spelen?","Ja","Nee","Annuleren","Opnieuw","Taal","Uitgaven","Bijzonderheden","Aanbevolen","Hersteld","Ontbrekende opnamen","Geluid aanzetten","Het spel kon niet starten","Deze uitgave is niet beschikbaar.","Losse cd","Verzameling","Digitale uitgave","Wachten op de server…","{file} kon niet worden gedownload (HTTP {status})."],
  'en':["English","Learning Land","Search","Issue","Issues","No issues found","Previous","Next","Close","Edition","Incomplete","Needs review","Player unavailable","This edition has no compiled player yet.","Play as a guest without saving","Play","Loading…","Back to the collection","Pause","Resume","Sound","Full screen","Skip","Leave this issue?","Yes","No","Cancel","Retry","Language","Editions","Details","Recommended","Restored","Missing recordings","Enable sound","Unable to start the game","This edition is unavailable.","Single CD","Collection","Digital edition","Waiting for the server…","Could not download {file} (HTTP {status})."],
  'es':["Español","Aprendilandia","Buscar","Número","Números","Sin resultados","Anterior","Siguiente","Cerrar","Edición","Incompleto","Pendiente de revisión","Reproductor no disponible","Esta edición aún no está compilada.","Jugar como invitado sin guardar","Jugar","Cargando…","Volver a la colección","Pausa","Continuar","Sonido","Pantalla completa","Saltar","¿Salir del juego?","Sí","No","Cancelar","Reintentar","Idioma","Ediciones","Detalles","Recomendada","Restaurada","Grabaciones ausentes","Activar sonido","No se pudo iniciar el juego","Esta edición no está disponible.","CD individual","Colección","Edición digital","Esperando al servidor…","No se pudo descargar {file} (HTTP {status})."],
  'it':["Italiano","Gioco e imparo","Cerca","Numero","Numeri","Nessun risultato","Indietro","Avanti","Chiudi","Edizione","Incompleto","Da verificare","Lettore non disponibile","Questa edizione non è ancora compilata.","Gioca come ospite senza salvare","Gioca","Caricamento…","Torna alla raccolta","Pausa","Continua","Audio","Schermo intero","Salta","Uscire dal gioco?","Sì","No","Annulla","Riprova","Lingua","Edizioni","Dettagli","Consigliata","Ripristinata","Registrazioni mancanti","Attiva audio","Impossibile avviare il gioco","Questa edizione non è disponibile.","CD singolo","Raccolta","Edizione digitale","In attesa del server…","Impossibile scaricare {file} (HTTP {status})."],
  'ru':["Русский","Страна знаний","Поиск","Выпуск","Выпуски","Ничего не найдено","Назад","Вперёд","Закрыть","Издание","Неполный комплект","Требует проверки","Плеер недоступен","Для этого издания ещё нет сборки.","Играть без сохранения","Играть","Загрузка…","К коллекции","Пауза","Продолжить","Звук","На весь экран","Пропустить","Выйти из игры?","Да","Нет","Отмена","Повторить","Язык","Издания","Подробнее","Рекомендуем","Восстановлено","Отсутствующие записи","Включить звук","Не удалось запустить игру","Это издание недоступно.","Отдельный диск","Сборник","Цифровое издание","Ожидание сервера…","Не удалось загрузить {file} (HTTP {status})."],
  'el':["Ελληνικά","Η χώρα των γνώσεων","Αναζήτηση","Τεύχος","Τεύχη","Δεν βρέθηκαν τεύχη","Προηγούμενο","Επόμενο","Κλείσιμο","Έκδοση","Ελλιπές","Χρειάζεται έλεγχο","Μη διαθέσιμο","Αυτή η έκδοση δεν έχει μεταγλωττιστεί ακόμη.","Παιχνίδι χωρίς αποθήκευση","Παίξε","Φόρτωση…","Στη συλλογή","Παύση","Συνέχεια","Ήχος","Πλήρης οθόνη","Παράλειψη","Έξοδος από το παιχνίδι;","Ναι","Όχι","Ακύρωση","Επανάληψη","Γλώσσα","Εκδόσεις","Λεπτομέρειες","Προτεινόμενη","Αποκαταστάθηκε","Ηχογραφήσεις που λείπουν","Ενεργοποίηση ήχου","Το παιχνίδι δεν ξεκίνησε","Αυτή η έκδοση δεν είναι διαθέσιμη.","Μεμονωμένο CD","Συλλογή","Ψηφιακή έκδοση","Αναμονή για τον διακομιστή…","Δεν ήταν δυνατή η λήψη του {file} (HTTP {status})."],
  'pl':["Polski","Przyjaciele z Krainy Wiedzy","Szukaj","Numer","Numery","Brak wyników","Wstecz","Dalej","Zamknij","Wydanie","Niekompletne","Do sprawdzenia","Brak odtwarzacza","Brak kompilacji dla tego wydania.","Graj jako gość bez zapisywania","Graj","Ładowanie…","Wróć do kolekcji","Pauza","Wznów","Dźwięk","Pełny ekran","Pomiń","Zakończyć grę?","Tak","Nie","Anuluj","Ponów","Język","Wydania","Szczegóły","Polecane","Przywrócone","Brakujące nagrania","Włącz dźwięk","Nie udało się uruchomić gry","To wydanie jest niedostępne.","Pojedyncza płyta","Kolekcja","Wydanie cyfrowe","Oczekiwanie na serwer…","Nie udało się pobrać {file} (HTTP {status})."],
  'pt-PT':["Português · PT","Aprendilândia","Pesquisar","Número","Números","Sem resultados","Anterior","Seguinte","Fechar","Edição","Incompleta","Por verificar","Indisponível","Esta edição ainda não foi compilada.","Jogar como convidado sem guardar","Jogar","A carregar…","Voltar à coleção","Pausa","Continuar","Som","Ecrã inteiro","Saltar","Sair do jogo?","Sim","Não","Cancelar","Repetir","Idioma","Edições","Detalhes","Recomendada","Restaurada","Gravações em falta","Ativar som","Não foi possível iniciar o jogo","Esta edição não está disponível.","CD individual","Coleção","Edição digital","A aguardar o servidor…","Não foi possível transferir {file} (HTTP {status})."],
  'pt-BR':["Português · BR","Aprendilândia","Buscar","Número","Números","Sem resultados","Anterior","Próximo","Fechar","Edição","Incompleta","Por verificar","Indisponível","Esta edição ainda não foi compilada.","Jogar como convidado sem salvar","Jogar","Carregando…","Voltar à coleção","Pausa","Continuar","Som","Tela cheia","Pular","Sair do jogo?","Sim","Não","Cancelar","Tentar de novo","Idioma","Edições","Detalhes","Recomendada","Restaurada","Gravações ausentes","Ativar som","Não foi possível iniciar o jogo","Esta edição não está disponível.","CD individual","Coleção","Edição digital","Aguardando o servidor…","Não foi possível baixar {file} (HTTP {status})."]
};
export const languages=Object.fromEntries(Object.entries(words).map(([k,row])=>
  [k,Object.fromEntries(keys.map((name,i)=>[name,row[i]]))]));

// Keep playback warnings legible in the chosen language. Exact matches keep a
// new or changed preservation note visible until it has its own translation.
const mixedClips={
  el:'Υπάρχουν ηχογραφήσεις σε διάφορες γλώσσες. Δεν γνωρίζουμε πότε ακούγονται στο παιχνίδι.',
  nl:'Er zijn opnamen in verschillende talen. Het is onbekend wanneer je die hoort.',
  es:'Hay grabaciones en varios idiomas. No se sabe cuándo se reproducen.',
  ru:'Есть записи на разных языках. Неизвестно, в каких сценах они звучат.'
};
const notes={
  'Restored 20 damaged common recordings from other Greek discs. Eight missing issue 29 cues use Spanish recordings.':
    'Αποκαταστάθηκαν 20 κοινές ηχογραφήσεις από άλλα ελληνικά τεύχη. Οκτώ ηχογραφήσεις του τεύχους 29 που λείπουν ακούγονται στα ισπανικά.',
  'One damaged Greek issue 7 recording uses the matching Dutch cue.':
    'Στο τεύχος 7 μία κατεστραμμένη ηχογράφηση αντικαταστάθηκε από την αντίστοιχη ολλανδική.',
  'Two damaged catalogue prompts restored from another Russian disc.':
    'Две повреждённые подсказки в каталоге восстановлены из другого русского выпуска.',
  'One damaged recording restored from another copy of Russian issue 40.':
    'Одна повреждённая запись восстановлена из другого экземпляра русского выпуска 40.',
  'Restored 95 damaged recordings and one missing module from the Dutch issue 39 jewel case.':
    '95 beschadigde opnamen en een ontbrekend programmaonderdeel zijn hersteld met de losse Nederlandse uitgave van deel 39.',
  'Damaged WMF viewer restored from another Spanish issue 24 disc.':
    'El visor de imágenes WMF se ha restaurado con otra copia española del número 24.',
  'One damaged shared recording restored from another Portuguese disc.':
    'Uma gravação danificada foi recuperada de outra edição portuguesa.',
  'mixed Russian and English dialogue confirmed':'Диалоги на русском и английском языках.',
  'Invalid 25-byte Autorun.inf. Separate compilation player matches by hash.':
    'Het oorspronkelijke startbestand was beschadigd. Het spel is hetzelfde als in de verzameling.',
  'INF names Aprendilândia33.exe. Actual file is Aprendilandia33.exe.':
    'O atalho original indicava um nome diferente. O jogo abre diretamente.'
};
export function translateNote(r,text) {
  if (text==='Multiple languages in individual clips. Playback context unknown.') return mixedClips[r.language]||text;
  if (text==='autorun unresolved' || text==='At least three individual recordings support the listed language.') return '';
  if (r.language==='es' && text==='Original player completed with the matching edition 2 disc files in the same language.')
    return 'El programa original se ha completado con los archivos de la segunda edición española.';
  if (r.language==='pt-PT' && /^Truncated files restored from the complete Portuguese issue \d+\.$/.test(text))
    return 'Os ficheiros incompletos foram recuperados da edição portuguesa completa do número '+r.issue+'.';
  return Object.hasOwn(notes,text)?notes[text]:text;
}
export function audioCaveat(r) {
  if (r.id===0 && r.repaired) return '8 ηχογραφήσεις στα ισπανικά';
  if (r.id===204 && r.repaired) return '1 ηχογράφηση στα ολλανδικά';
  if (r.id===475 && r.repaired) return 'Includes Dutch and Greek speech';
  if (r.notes?.includes('mixed Russian and English dialogue confirmed')) return 'Русский и английский';
  return '';
}
