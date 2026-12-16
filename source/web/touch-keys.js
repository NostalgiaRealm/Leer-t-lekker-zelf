// Authorware key responses that a pointer alone cannot always reach. Keep the
// controls in the unused margin, opposite the player's existing toolbar.
const labels={
  en:['Keyboard','Left','Up','Down','Right','Backspace','Enter','Space'],
  nl:['Toetsenbord','Links','Omhoog','Omlaag','Rechts','Wissen','Enter','Spatie'],
  es:['Teclado','Izquierda','Arriba','Abajo','Derecha','Borrar','Intro','Espacio'],
  it:['Tastiera','Sinistra','Su','Giù','Destra','Cancella','Invio','Spazio'],
  pt:['Teclado','Esquerda','Cima','Baixo','Direita','Apagar','Enter','Espaço'],
  pl:['Klawiatura','W lewo','W górę','W dół','W prawo','Usuń','Enter','Spacja'],
  el:['Πληκτρολόγιο','Αριστερά','Πάνω','Κάτω','Δεξιά','Διαγραφή','Enter','Κενό'],
  ru:['Клавиатура','Влево','Вверх','Вниз','Вправо','Стереть','Ввод','Пробел']
};

export function attachKeys({profile,stage,key,active,signal}) {
  const {issue,language}=profile;
  const arrows=[3,10,20,35,42,44,49,50,53].includes(issue);
  const text=[14,37,52].includes(issue);
  const space=[5,7,9].includes(issue);
  if (!(arrows||text||space) || !(navigator.maxTouchPoints||matchMedia('(any-pointer:coarse)').matches)) return;
  const names=labels[language.split('-')[0]]||labels.en;
  const rail=document.createElement('div');
  rail.id='guestKeys';
  rail.setAttribute('role','group');
  rail.setAttribute('aria-label',names[0]);
  const pending=new Map();
  const events={signal},releases=[];
  const reset=()=>{
    for(const release of releases)release();
    for(const timer of pending.values())clearTimeout(timer);
    pending.clear();
    rail.querySelector('input')?.blur();
  };
  function stroke(code,letter='') {
    if(!active())return;
    if(pending.has(code)){
      clearTimeout(pending.get(code));
      key(false,code,letter);
    }
    key(true,code,letter);
    pending.set(code,setTimeout(()=>{
      pending.delete(code);
      if(active())key(false,code,letter);
    },75));
  }
  function button(code,glyph,index) {
    const b=document.createElement('button');
    b.type='button';b.textContent=glyph;b.dataset.key=code;
    b.setAttribute('aria-label',names[index]);b.title=names[index];
    let held,repeat;
    const release=()=>{
      if(held===undefined)return;
      clearTimeout(repeat);held=undefined;
      if(active())key(false,code);
    };
    const again=()=>{
      if(held===undefined||!active())return;
      key(true,code);
      repeat=setTimeout(again,110);
    };
    b.addEventListener('pointerdown',e=>{
      if(!active()||held!==undefined)return;
      e.preventDefault();b.setPointerCapture(e.pointerId);
      held=e.pointerId;key(true,code);
      if(arrows||code==='Backspace')repeat=setTimeout(again,420);
    },events);
    for(const ev of ['pointerup','pointercancel','lostpointercapture']){
      b.addEventListener(ev,e=>{if(held===e.pointerId)release();},events);
    }
    b.addEventListener('click',e=>{if(e.detail===0)stroke(code);},events);
    window.addEventListener('blur',release,events);
    releases.push(release);
    rail.append(b);
  }
  if(arrows) {
    button('ArrowLeft','←',1);button('ArrowUp','↑',2);
    button('ArrowDown','↓',3);button('ArrowRight','→',4);
  }
  if(space)button('Space','␣',7);
  if(text) {
    const input=document.createElement('input');
    input.type='text';input.inputMode=issue===37?'numeric':'text';
    input.placeholder=issue===37?'123':language==='ru'?'Аа':language==='el'?'Αα':'Aa';
    input.setAttribute('aria-label',names[0]);input.lang=language;
    input.autocomplete='off';input.autocapitalize='off';input.spellcheck=false;
    input.setAttribute('autocorrect','off');input.enterKeyHint='done';
    input.addEventListener('keydown',e=>{
      e.stopPropagation();
      if(!e.isComposing&&['Enter','Backspace'].includes(e.code)){
        e.preventDefault();stroke(e.code);
      }
    },events);
    input.addEventListener('keyup',e=>e.stopPropagation(),events);
    input.addEventListener('beforeinput',e=>{
      if(e.isComposing)return;
      if(e.inputType==='deleteContentBackward'){e.preventDefault();stroke('Backspace');}
      if(e.inputType==='insertLineBreak'){e.preventDefault();stroke('Enter');}
    },events);
    const commit=()=>{
      const value=input.value.normalize('NFC');input.value='';
      for(const ch of Array.from(value).slice(0,64)){
        const code=/^[a-z]$/i.test(ch)?'Key'+ch.toUpperCase():/^[0-9]$/.test(ch)?'Digit'+ch:ch===' '?'Space':'Char'+ch;
        stroke(code,ch);
      }
    };
    input.addEventListener('input',e=>{if(!e.isComposing)commit();},events);
    input.addEventListener('compositionend',()=>queueMicrotask(commit),events);
    rail.append(input);button('Backspace','⌫',5);button('Enter','↵',6);
  }
  stage.append(rail);
  signal.addEventListener('abort',()=>{
    reset();
    rail.remove();
  },{once:true});
  return reset;
}
