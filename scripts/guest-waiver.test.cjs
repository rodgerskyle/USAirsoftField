'use strict';
// Run from the project root with node --test scripts/guest-waiver.test.cjs.
// The tests do not read site environment files, load Firebase or contact Google.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = file => fs.readFileSync(path.resolve(process.env.USAW_WEB_ROOT || '.', file), 'utf8');
const guest = 'G'.repeat(40), shared = 'S'.repeat(40);
const pin = 'd3a17d800651b66450a91076e6ef424dbf6e4386158b2e766416e3ec790644df';
const env = {
  REACT_APP_PROJECT_ID: 'usairsoftfield', REACT_APP_RECAPTCHA_V3_SITE_KEY: shared,
  REACT_APP_USAW_GUEST_SITE_KEY: guest, REACT_APP_USAW_GUEST_V2: 'true'
};
const config = source('scripts/check-guest-waiver-key.cjs');
const script = source('scripts/build-companion-verify.js');
const template = source('scripts/companion-verify.html');
const entry = source('src/index.js');
const component = source('src/components/Pages/Waiver.js');
const logic = source('src/guestWaiverV2.js').replace(/export function /g, 'function ');

function pinned(useFixture) {
  const module = { exports: {} };
  const fixture = createHash('sha256').update(guest).digest('hex');
  vm.runInNewContext(useFixture ? config.replace(pin, fixture) : config, {
    module, require(id) { assert.equal(id, 'node:crypto'); return { createHash }; }
  });
  return module.exports;
}
function build(values) {
  const outputs = {};
  const root = path.resolve('synthetic-build');
  const mocks = {
    'react-scripts/config/env': {},
    fs: {
      mkdirSync() {},
      readFileSync(name) { assert.equal(path.basename(name), 'companion-verify.html'); return template; },
      writeFileSync(name, data) { outputs[path.relative(root, name).split(path.sep).join('/')] = data; }
    },
    path, './check-guest-waiver-key.cjs': pinned(true)
  };
  vm.runInNewContext(script, {
    process:{env:{...values,BUILD_PATH:root}},__dirname:'/synthetic',
    require(id){assert.ok(Object.hasOwn(mocks,id));return mocks[id];},
    console:{warn(){}}
  });
  return outputs;
}
function load(values) {
  return vm.runInNewContext(logic+'\n({waiverRoute,submitGuest,guestFrameKey})', {process:{env:values}});
}
test('both build stages check the pin and no test key works with the production pin', () => {
  const {scripts}=JSON.parse(source('package.json'));
  assert.equal(scripts.build,'node scripts/check-guest-waiver-key.cjs');
  assert.match(scripts.postbuild,/build-companion-verify\.js/);
  assert.ok(config.includes(pin));
  assert.throws(()=>pinned(false).guestKey(env),/not approved/);
  assert.equal(pinned(true).guestKey(env),guest);
  assert.equal(pinned(false).guestKey({}), '');
});
test('bad configuration fails before either page is emitted', () => {
  for(const changes of [
    {REACT_APP_PROJECT_ID:'other'}, {REACT_APP_USAW_GUEST_V2:'TRUE'},
    {REACT_APP_USAW_GUEST_SITE_KEY:''}, {REACT_APP_USAW_GUEST_SITE_KEY:'X'.repeat(40)},
    {REACT_APP_USAW_GUEST_SITE_KEY:'<script>'}, {REACT_APP_RECAPTCHA_V3_SITE_KEY:guest},
    {REACT_APP_RECAPTCHA_V3_SITE_KEY:''}
  ])assert.throws(()=>build({...env,...changes}));
});
test('disabled site uses legacy callable and never silently substitutes a guest key',async()=>{
  let calls=0;
  for(const flag of [undefined,'false','TRUE']){
    const {waiverRoute,submitGuest}=load({...env,REACT_APP_USAW_GUEST_V2:flag});
    const r=waiverRoute(null,null);
    assert.equal(r.sitekey,shared);
    await submitGuest({submitWaiver:()=>async()=>calls++},r,{});
  }
  assert.equal(calls,3);
  for (const change of [{REACT_APP_USAW_GUEST_SITE_KEY:shared},{REACT_APP_PROJECT_ID:'wrong'}]) {
    const {waiverRoute,submitGuest}=load({...env,...change});
    assert.throws(()=>submitGuest({},waiverRoute(null,null),{}),/unavailable/);
  }
});
test('guest V2 has no fallback to the old callable after uncertain submission',async()=>{
  const {waiverRoute,submitGuest}=load(env);
  const route=waiverRoute(null,null);
  let old=0,next=0;
  const api={submitWaiver:()=>async()=>old++,submitGuestWaiverV2:()=>async()=>{next++;throw Error('unknown');}};
  await assert.rejects(submitGuest(api,route,{}),/unknown/);
  assert.equal(old,0);
  assert.equal(next,1);
  assert.match(source('src/components/Firebase/firebase.js'),/submitGuestWaiverV2 = \(\) => httpsCallable\(this\.func, 'submitGuestWaiverV2'\)/);
  assert.match(component,/key=\{route\.v2 \? 'guest-v2' : 'shared'\}/);
  assert.match(component,/sitekey=\{route\.sitekey\}/);
});
async function simulate({uid=null,party=false,desk=false,embedded=false,retry=false,change=false}){
  const calls=[];
  const mock=(name)=>async()=>{calls.push(name);return {data:{success:true}};};
  const member=retry?'pending-member':uid;
  const widget={current:{reset(){}}};
  const context={
    process:{env}, sending:{current:false},retryMember:retry,
    pending:{current:retry?{uid:member,id:'same',waiver:{name:'Test Person'}}:null},
    selfUid:uid,memberId:member,active:{current:true},participantImg:'fixture',pgImg:null,
    guardianManaged:false,acceptEmailSubscription:false,recaptchaRef:widget,
    formState:{values:{fname:'Test',lname:'Person',dob:'2000-01-01'}},
    account:{name:'Test Person'},props:{signPartyWaiver:party?mock('party'):null,
      onSigned:embedded?()=>calls.push('embedded'):null,deskToken:desk?'desk':null},
    firebase:{auth:{currentUser:{uid:member}},submitGuestWaiverV2:()=>mock('v2'),submitWaiver:()=>mock('old')},
    setLoading(){},setErrorWaiver(msg){if(msg)calls.push('error');},validateForm:()=>true,
    participantAge:()=>25,executeRecaptcha:async()=>{if(change)widget.current={};return 'test';},
    memberToken:async()=>'fixture',marketingConsent:()=>false,newSubmissionId:()=>'new',
    submitMemberSignature:mock('member'),notifyDesk:async()=>{if(desk)calls.push('receipt');},
    setShowSuccessScreen(){},setRetryMember(){},setLinked(){}
  };
  const declaration=component.match(/const route = waiverRoute\([^\n]+\);/)[0];
  const handler=component.slice(component.indexOf('const handleSubmit ='),component.indexOf('const updateForm ='));
  const route=await vm.runInNewContext(logic+'\n'+declaration+'\n'+handler+
    '\nhandleSubmit({preventDefault(){}}).then(()=>route)',context);
  return {calls,sitekey:route.sitekey};
}
for(const [name,options,expected,sitekey] of [
  ['guest',{},['v2'],guest],
  ['desk guest',{desk:true},['v2','receipt'],guest],
  ['embedded guest',{embedded:true},['v2','embedded'],guest],
  ['party guest',{party:true},['party'],shared],
  ['party member',{party:true,uid:'member'},['party'],shared],
  ['member',{uid:'member'},['member'],shared],
  ['member retry',{retry:true},['member'],shared],
  ['widget changed mid-request',{change:true},['error'],guest]
]) test(name+' pairs the signing route and widget',async()=>{
  assert.deepEqual(await simulate(options),{calls:expected,sitekey});
});

function frame(pathname,values,spa) {
  let receiver,seen=null,loaded=0,executed=0;
  const messages=[];
  const parent={postMessage:(msg,origin)=>messages.push([msg,origin])};
  const win={location:{pathname},parent,addEventListener:(type,fn)=>{receiver=fn;},removeEventListener(){}};
  const element=()=>({style:{},setAttribute(){},replaceChildren(){}});
  const document={createElement:element,getElementById:element,head:{appendChild(){loaded++;win.waiverApiReady();}}};
  win.grecaptcha={render(id,options){seen=options;return 1;},execute(){executed++;seen.callback('test-token');}};
  const context={window:win,document,process:{env:values},setTimeout:()=>1,clearTimeout(){}};
  if(spa){
    const routes=entry.slice(entry.indexOf('if (window.location.pathname'),entry.indexOf('} else {\n  render('));
    assert.ok(routes.length && routes.includes('/companion-verify/guest/'));
    vm.runInNewContext(logic+'\n'+routes+'\n}\n'+entry.slice(entry.indexOf('function showWaiverVerification(')),context);
  }else{
    const file=build(values)[pathname.slice(1)];
    vm.runInNewContext(file.match(/<script>([\s\S]*?)<\/script>/)[1],context);
  }
  const origin='https://app.usairsoftfield.com';
  const data={type:'usaw-waiver-request',id:'00000000-0000-4000-8000-000000000000',sitekey:'untrusted'};
  receiver({source:parent,origin:'https://example.test',data});
  receiver({source:{},origin,data});
  assert.equal(loaded,0);
  receiver({source:parent,origin,data});
  const replies=messages.filter(([m])=>m.type==='usaw-waiver-result');
  assert.equal(replies.length,1);
  assert.equal(replies[0][1],origin);
  assert.equal(replies[0][0].token,seen?'test-token':null);
  assert.equal(executed,seen?1:0);
  if(seen)assert.equal(seen.size,'invisible');
  return seen?.sitekey || null;
}
for(const spa of [false,true]){
  test((spa?'SPA fallback':'static page')+' isolates both frames, rejects unauthorised parents and ignores supplied keys',()=>{
    const legacy='/companion-verify/',next=legacy+'guest/';
    for(const suffix of spa?['index.html','']:['index.html']){
      assert.equal(frame(legacy+suffix,env,spa),shared);
      assert.equal(frame(next+suffix,env,spa),guest);
      assert.equal(frame(next+suffix,{...env,REACT_APP_USAW_GUEST_V2:'false'},spa),guest);
      assert.equal(frame(next+suffix,{REACT_APP_RECAPTCHA_V3_SITE_KEY:shared},spa),null);
    }
  });
}
test('legacy static page remains byte-for-byte unchanged',()=>{
  const legacy='companion-verify/index.html';
  assert.equal(build(env)[legacy],template.replace('%SITE_KEY%',shared));
  assert.equal(build({REACT_APP_RECAPTCHA_V3_SITE_KEY:shared})[legacy],build(env)[legacy]);
});

test('USAW production builds pair the approved public widget with the guest function', () => {
  const values = { NODE_ENV:'production', REACT_APP_PROJECT_ID:'usairsoftfield', REACT_APP_RECAPTCHA_V3_SITE_KEY:shared };
  const publicId = pinned(false).guestKey(values);
  assert.equal(createHash('sha256').update(publicId).digest('hex'),pin);
  assert.equal(values.REACT_APP_USAW_GUEST_V2,'true');
  assert.equal(load(values).waiverRoute(null,null).sitekey,publicId);
  assert.equal(load(values).waiverRoute('member',null).sitekey,shared);
  assert.equal(load(values).waiverRoute(null,()=>{}).sitekey,shared);
  const off={...values,REACT_APP_USAW_GUEST_V2:'false'};
  assert.equal(pinned(false).guestKey(off),publicId);
  assert.equal(load(off).waiverRoute(null,null).sitekey,shared);
  assert.equal(load(off).guestFrameKey(),publicId);
});
test('non-production and demo builds do not opt into guest V2', () => {
  for(const extra of [{NODE_ENV:'development'},{REACT_APP_PROJECT_ID:'demo-usaw'},{REACT_APP_USAW_RENTAL_CARDS:'sandbox'}]){
    const values={NODE_ENV:'production',REACT_APP_PROJECT_ID:'usairsoftfield',REACT_APP_RECAPTCHA_V3_SITE_KEY:shared,...extra};
    assert.equal(pinned(false).guestKey(values),'');
    assert.equal(load(values).waiverRoute(null,null).v2,false);
  }
});
test('prebuild checks the public widget before invoking the React build',()=>{
  const module={exports:{}},loaded=[],values={REACT_APP_PROJECT_ID:'usairsoftfield',REACT_APP_RECAPTCHA_V3_SITE_KEY:shared};
  const req=id=>{loaded.push(id);if(id==='node:crypto')return {createHash};
    if(id==='react-scripts/scripts/build')assert.equal(values.REACT_APP_USAW_GUEST_V2,'true');};
  req.main=module;
  vm.runInNewContext(config,{module,require:req,process:{env:values}});
  assert.deepEqual(loaded,['node:crypto','react-scripts/config/env','react-scripts/scripts/build']);
});
