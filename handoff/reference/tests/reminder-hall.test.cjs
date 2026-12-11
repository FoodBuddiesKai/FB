const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const test=require('node:test');
const {localService,httpService,memoryStorage}=require('../dist/reminder-hall.js');
const scope={campus:'umn',runId:'umn-afternoon',day:'2026-12-11'};
const action=(text,extra={})=>({operationId:randomUUID(),text,...extra});

test('an empty hall accepts student messages, then highlights the latest admin arrival and keeps each thread together',async()=>{
  let now=Date.parse('2026-12-11T14:18:00Z');
  const storage=memoryStorage(),a=localService(storage,()=>now++);
  const initial=await a.getSnapshot(scope);
  assert.deepEqual(initial.notices,[]);assert.deepEqual(initial.messages,[]);
  const message=action('先到南门等大家。',{authorRole:'admin',authorName:'伪造',createdAt:1});
  const chatted=await a.postMessage(scope,message);
  assert.equal(chatted.messages[0].authorRole,'student');
  assert.equal(chatted.messages[0].authorName,'我');
  assert.ok(chatted.messages[0].createdAt>1);
  const arrival=action('请来取餐。',{pickup:' Coffman 南门 '});
  const posted=await a.postArrival(scope,arrival);
  assert.equal(posted.notices[0].authorRole,'admin');
  assert.equal(posted.notices[0].pickup,'Coffman 南门');
  const later=action('第二车已到。',{pickup:'7 West'});
  await a.postArrival(scope,later);
  const reply=action('我来取餐。',{noticeId:arrival.operationId,role:'admin'});
  const replied=await a.postReply(scope,reply);
  assert.deepEqual(replied.notices.map(n=>n.id),[later.operationId,arrival.operationId]);
  assert.equal(replied.notices[1].replies[0].authorRole,'student');
  assert.equal(replied.notices[0].replies.length,0);
  assert.equal(replied.messages.length,1);
  assert.deepEqual(await localService(storage).getSnapshot(scope),replied);
});

test('different tabs and repeated operations preserve messages and keep campuses, runs and dates isolated',async()=>{
  const storage=memoryStorage(),a=localService(storage),b=localService(storage);
  const arrival=action('到了',{pickup:'Coffman 南门'});
  await a.postArrival(scope,arrival);
  const one=action('一'),two=action('二');
  await Promise.all([a.postMessage(scope,one),b.postMessage(scope,two),b.postMessage(scope,one)]);
  assert.equal((await b.getSnapshot(scope)).messages.length,2);
  await assert.rejects(b.postMessage(scope,{...one,text:'不同内容'}),{code:'operation_conflict'});
  const reply=action('收到',{noticeId:arrival.operationId});
  await Promise.all([a.postReply(scope,reply),b.postReply(scope,reply)]);
  assert.equal((await b.getSnapshot(scope)).notices[0].replies.length,1);
  for(const other of [{...scope,day:'2026-12-12'},{...scope,campus:'other'},{...scope,runId:'other-run'}]){
    assert.deepEqual((await a.getSnapshot(other)).notices,[]);
    assert.deepEqual((await a.getSnapshot(other)).messages,[]);
    await assert.rejects(b.postReply(other,reply),{code:'not_found'});
  }
});

test('invalid messages do not publish, denied writes fail, and an explicit retry succeeds once',async()=>{
  const storage=memoryStorage();const service=localService(storage);
  await assert.rejects(service.getSnapshot({...scope,day:'2026-02-30'}),{code:'invalid_reminder'});
  await assert.rejects(service.getSnapshot({day:scope.day}),{code:'invalid_reminder'});
  await assert.rejects(service.postMessage(scope,action('  ')),{code:'invalid_reminder'});
  await assert.rejects(service.postMessage(scope,action('x'.repeat(301))),{code:'invalid_reminder'});
  await assert.rejects(service.postArrival(scope,action('到',{pickup:''})),{code:'invalid_reminder'});
  await assert.rejects(service.postArrival(scope,action('x'.repeat(241),{pickup:'南门'})),{code:'invalid_reminder'});
  await assert.rejects(service.postReply(scope,action('Hi',{noticeId:'foreign'})),{code:'not_found'});
  const realWrite=storage.setItem,arrival=action('来取餐',{pickup:'A'});
  storage.setItem=()=>{throw new Error('quota');};
  await assert.rejects(service.postArrival(scope,arrival),{code:'local_storage_unavailable'});
  storage.setItem=realWrite;
  assert.equal((await service.getSnapshot(scope)).notices.length,0);
  assert.equal((await service.postArrival(scope,arrival)).notices.length,1);
});

test('shared transport uses authenticated same-origin requests and only transmits allowed action fields',async()=>{
  const requests=[],empty={viewer:{canPostArrival:false,canReply:true},notices:[],messages:[]};
  const wire=httpService(async(url,options)=>{requests.push({url,options});return Response.json(empty);});
  await wire.getSnapshot(scope);
  assert.equal(requests[0].url,'/api/runs/umn-afternoon/reminders?campus=umn&day=2026-12-11');
  assert.equal(requests[0].options.credentials,'same-origin');
  assert.equal(requests[0].options.method,'GET');
  const input=action('收到',{role:'admin',authorName:'伪造',createdAt:0,campus:'other',noticeId:'notice-id',pickup:'P'});
  await wire.postMessage(scope,input);await wire.postReply(scope,input);await wire.postArrival(scope,input);
  assert.deepEqual(JSON.parse(requests[1].options.body),{kind:'message',operationId:input.operationId,text:'收到'});
  assert.deepEqual(JSON.parse(requests[2].options.body),{kind:'reply',operationId:input.operationId,text:'收到',noticeId:'notice-id'});
  assert.deepEqual(JSON.parse(requests[3].options.body),{kind:'arrival',operationId:input.operationId,text:'收到',pickup:'P'});
  const denied=httpService(async()=>Response.json({error:'forbidden'},{status:403}));
  await assert.rejects(denied.postArrival(scope,input),{code:'forbidden'});
});

test('timeline interleaves notices, replies and chat; time and sender repeat only across gaps or different scoped identities',()=>{
  const {timeline}=require('../dist/reminder-hall.js');
  const record=(id,t,props={})=>({id,createdAt:t,authorRole:'student',authorName:'同学',...props});
  const same={authorKey:'peer-1'},different={authorKey:'peer-2'};
  const notice=record('notice',40,{authorRole:'admin',authorKey:'admin',pickup:'南门',replies:[record('reply',65,{isMine:true})]});
  const data={notices:[notice],messages:[
    record('first',10,same),record('second',20,same),record('third',30,different),
    record('before-reply',60,{isMine:true}),record('late',300065,{isMine:true}),
    record('unknown',300070),record('unknown2',300071)
  ]};
  const rows=timeline(data);
  assert.deepEqual(rows.map(r=>r.id),['first','second','third','notice','before-reply','reply','late','unknown','unknown2']);
  assert.deepEqual(rows.map(r=>r.showTime),[true,false,false,false,false,false,true,false,false]);
  assert.deepEqual(rows.map(r=>r.showSender),[true,false,true,true,true,false,true,true,true]);
  assert.equal(rows[5].kind,'reply');assert.equal(rows[5].parent.pickup,'南门');
  assert.equal(timeline({messages:[record('legacy',0,{authorName:'我'})]},true)[0].own,true);
  assert.equal(timeline({messages:[record('legacy',0,{authorName:'我'})]})[0].own,false);
});

test('photo-only and captioned actions persist across refresh without photo bytes in snapshots; retries compare media too',async()=>{
  const storage=memoryStorage(),one=localService(storage),photo={mime:'image/jpeg',data:'/9hh/9k='};
  const input=action('',{photo});const posted=await one.postMessage(scope,input);
  assert.equal(posted.messages[0].hasPhoto,true);assert.equal(posted.messages[0].text,'');
  assert.equal(JSON.stringify(posted).includes(photo.data),false);
  const again=localService(storage);
  assert.equal(again.getPhotoURL(scope,input.operationId),'data:image/jpeg;base64,'+photo.data);
  assert.equal(again.getPhotoURL({...scope,day:'2026-12-12'},input.operationId),null);
  assert.equal((await again.postMessage(scope,input)).messages.length,1);
  const other={mime:'image/jpeg',data:'/9hi/9k='};
  await assert.rejects(again.postMessage(scope,{...input,photo:other}),{code:'operation_conflict'});
  await assert.rejects(again.postMessage(scope,action('',{photo:{mime:'image/svg+xml',data:photo.data}})),{code:'invalid_photo'});
  await assert.rejects(again.postMessage(scope,action('',{photo:{mime:'image/jpeg',data:'abcd'}})),{code:'invalid_photo'});
  await assert.rejects(again.postMessage(scope,action('',{photo:{mime:'image/jpeg',data:'x'.repeat(500000)}})),{code:'invalid_photo'});
  const caption=await again.postMessage(scope,action('午饭',{photo}));
  assert.ok(caption.messages.find(m=>m.text==='午饭' && m.hasPhoto));
  const wire=httpService(async(url,opts)=>{
    assert.deepEqual(JSON.parse(opts.body),{kind:'message',operationId:input.operationId,text:'',photo});
    return Response.json(posted);
  });
  await wire.postMessage(scope,{...input,authorRole:'admin'});
});

test('storage failure between image and event writes cleans up and allows the same operation to retry',async()=>{
  const storage=memoryStorage(),service=localService(storage),input=action('',{photo:{mime:'image/jpeg',data:'/9hh/9k='}});
  const set=storage.setItem;
  storage.setItem=(k,v)=>{if(k.includes('reminders.v1.'))throw Error('quota');set(k,v);};
  await assert.rejects(service.postMessage(scope,input),{code:'local_storage_unavailable'});
  assert.equal(storage.length,0);
  storage.setItem=set;
  assert.equal((await service.postMessage(scope,input)).messages.length,1);
});

test('profile names follow the sending account and earlier demo messages stay with their original owner',async()=>{
  const storage=memoryStorage();
  await localService(storage).postMessage(scope,action('old'));
  let profile={accountId:'local-demo',nickname:'Lin'};
  const service=localService(storage,Date.now,()=>profile);
  await service.postMessage(scope,action('with profile'));
  profile={accountId:'second',nickname:'Lin'};
  const previous=await service.getSnapshot(scope);
  assert.equal(previous.messages.some(row=>row.isMine),false);
  assert.equal(previous.messages.find(row=>row.text==='with profile').authorName,'Lin');
  const next=await service.postMessage(scope,action('separate'));
  assert.deepEqual(next.messages.filter(row=>row.isMine).map(row=>row.text),['separate']);
  profile={accountId:'local-demo',nickname:'New name'};
  const own=await service.getSnapshot(scope);
  assert.deepEqual(own.messages.filter(row=>row.isMine).map(row=>row.text).sort(),['old','with profile']);
});

test('legacy unnamed local records belong only to the original local account, never to another matching display name',async()=>{
  const storage=memoryStorage(), seed=localService(storage), input=action('legacy before account IDs');
  await seed.postMessage(scope,input);
  const key=storage.key(0), record=JSON.parse(storage.getItem(key));
  delete record.authorKey;delete record.isMine;
  storage.setItem(key,JSON.stringify(record));
  let identity={accountId:'second',nickname:'我'};
  const service=localService(storage,Date.now,()=>identity);
  const other=(await service.getSnapshot(scope)).messages[0];
  assert.equal(other.isMine,false);
  assert.equal(other.authorName,'同学');
  await assert.rejects(service.postMessage(scope,input),{code:'operation_conflict'});
  identity={accountId:'local-demo',nickname:'我'};
  assert.equal((await service.getSnapshot(scope)).messages[0].isMine,true);
});

test('a pending reply cannot silently move from the submitting account to one selected during validation',async()=>{
  const storage=memoryStorage();
  let identity={accountId:'first',nickname:'Lin'};
  const service=localService(storage,Date.now,()=>identity);
  const n=(await service.postArrival(scope,action('取餐',{pickup:'南门'}))).notices[0];
  const pending=service.postReply(scope,action('A 的回复',{noticeId:n.id}));
  identity={accountId:'second',nickname:'Lin'};
  await assert.rejects(pending,{code:'operation_conflict'});
  assert.equal((await service.getSnapshot(scope)).notices[0].replies.length,0);
});
