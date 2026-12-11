const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname,'../dist/chat-speech.js'),'utf8');
function setup() {
  const sessions=[], committed=[], failures=[];
  class Engine {
    constructor(){ sessions.push(this); }
    start(){ this.started=true; }
    stop(){ this.stopped=true; }
    abort(){ this.aborted=true; }
    result(text){ this.onresult({results:[Object.assign([{transcript:text}],{isFinal:true})]}); }
  }
  const document=Object.assign(new EventTarget(),{documentElement:{lang:'zh-CN'}});
  const window=Object.assign(new EventTarget(),{SpeechRecognition:Engine,setTimeout,clearTimeout});
  vm.runInNewContext(source,{window,document});
  const hold=new EventTarget();
  const speech=window.FoodBudiesSpeech.bind(hold,{
    listening(){}, enabled:()=>true,commit:text=>committed.push(text),fallback:()=>failures.push(true)
  });
  function key(type){hold.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),{key:' '}));}
  return {speech, sessions, committed, failures, key};
}
test('only a deliberate hold starts recognition and releasing during permission request still stops the microphone',()=>{
  const {sessions,key,speech,committed}=setup();assert.equal(sessions.length,0);
  key('keydown');const rec=sessions[0];assert.equal(rec.started,true);key('keyup');
  assert.equal(rec.stopped,undefined);rec.onstart();assert.equal(rec.stopped,true);
  rec.result('取饭');rec.result('取饭');assert.deepEqual(committed,[]);
  rec.onend();assert.deepEqual(committed,['取饭']);speech.dispose();
});
test('cancel and disposal ignore delayed transcripts from earlier sessions',()=>{
  const {sessions,key,speech,committed}=setup();key('keydown');const old=sessions[0];
  old.onstart();speech.cancel();key('keyup');assert.equal(old.aborted,true);
  key('keydown');const next=sessions[1];next.onstart();old.result('过期');old.onend();
  assert.deepEqual(committed,[]);assert.equal(speech.busy(),true);
  speech.dispose();next.result('已离开');next.onend();assert.deepEqual(committed,[]);
});
test('a permission error restores keyboard input only once and remains retryable',()=>{
  const {sessions,key,speech,failures,committed}=setup();key('keydown');
  const first=sessions[0];first.onerror({error:'not-allowed'});first.result('过期');first.onend();
  assert.deepEqual(committed,[]);assert.equal(failures.length,1);key('keyup');key('keydown');
  assert.equal(sessions.length,2);speech.dispose();
});
