"use strict";
const assert = require("assert").strict;
const path = require("path");
const fs = require("fs");
const vm = require("vm");
const H = require("../src/model");
const createStore = require("../src/desktop");
const wait = () => new Promise(resolve=>setImmediate(resolve));

async function testQueue() {
  const writes=[], states=[];
  let release;
  const store=createStore(async (cmd,args)=>{
    if (cmd==="load_budget") return {revision:6,document:"previous"};
    assert.equal(cmd,"save_budget");
    writes.push({...args});
    if (writes.length===1) await new Promise(resolve=>{release=resolve;});
    return {revision:args.expectedRevision+1,backupWarning:false};
  },state=>states.push(state));
  assert.equal(await store.load(),"previous");
  store.write("first");
  store.write("midway");
  store.write("final");
  let finished=false;
  const closing=store.flush().then(success=>{finished=true;return success;});
  await wait();
  assert.equal(finished,false);
  assert.deepEqual(states,["saving"]);
  assert.equal(writes.length,1);
  release();
  assert.equal(await closing,true);
  assert.deepEqual(writes,[
    {document:"first",expectedRevision:6},
    {document:"final",expectedRevision:7}
  ]);
  assert.deepEqual(states,["saving","saved"]);
  store.write("final");
  await store.flush();
  assert.equal(writes.length,2);
}

async function testFailure() {
  const states=[], writes=[];
  const store=createStore(async (cmd,args)=>{
    if (cmd==="load_budget") return {revision:8,document:"old"};
    writes.push(args);
    if (writes.length===1) throw Error("disk full");
    return {revision:9,backupWarning:true};
  },state=>states.push(state));
  await store.load();
  store.write("first");
  assert.equal(await store.flush(),false);
  store.write("newer");
  assert.equal(writes.length,1);
  store.retry();
  assert.equal(await store.flush(),true);
  assert.deepEqual(writes[1],{document:"newer",expectedRevision:8});
  assert.deepEqual(states,["saving","error","saving","backup"]);
}

// Run the packaged JS against a simulated Tauri bridge, with no browser storage.
// Native transactions are separately tested using real on-disk SQLite databases.
async function testRelease() {
  const file=name=>fs.readFileSync(path.join(__dirname,"..","dist",name),"utf8");
  const html=file("index.html");
  assert.ok(html.includes('data-runtime="desktop"'));
  assert.ok(!html.includes("unsafe-inline"));
  const scripts=Array.from(html.matchAll(/<script src="([^"]+)"/g),m=>m[1]);
  assert.deepEqual(scripts,["model.js","desktop.js","app.js"]);
  const nodes=new Map(),events={},commands=[];
  const legacy=fs.readFileSync(path.join(__dirname,"fixtures","browser-v1.json"),"utf8");
  let closeHandler;
  const modal={
    open:false,innerHTML:"",
    querySelector(){return null;},
    addEventListener(name,handler){this[name]=handler;},
    showModal(){this.open=true;},
    close(){this.open=false;}
  };
  nodes.set("#modal",modal);
  const document={
    documentElement:{dataset:{runtime:"desktop"}},body:{inert:false},
    querySelector(sel){
      if (sel==="#cashLive"||sel.startsWith("#planActions ")) return null;
      if (!nodes.has(sel)) nodes.set(sel,{innerHTML:"",addEventListener(){}});
      return nodes.get(sel);
    },
    querySelectorAll(){return [];},
    addEventListener(name,handler){events[name]=handler;}
  };
  const sample=Object.assign(H.newPlan("Illinois fixture"),{price:310000,rate:5.775});
  const state=H.backup([sample],0);
  const window={
    addEventListener(){},scrollTo(){},scrollY:0,
    __TAURI__:{
      event:{async listen(name,handler){assert.equal(name,"hearth-before-quit");closeHandler=handler;}},
      core:{async invoke(command,args){
        commands.push({command,args});
        if (command==="load_budget") return {document:state,revision:42};
        if (command==="save_budget") return {revision:args.expectedRevision+1,backupWarning:false};
        if (command==="import_backup") return legacy;
        if (command==="export_file") return true;
      }}
    }
  };
  const ctx=vm.createContext({window,document,setTimeout(){},clearTimeout(){}});
  for (const script of scripts) vm.runInContext(file(script),ctx,{timeout:3500});
  await wait();
  assert.deepEqual(commands.map(c=>c.command),["load_budget","renderer_ready"]);
  assert.ok(nodes.get("#toolbar").innerHTML.includes("Illinois fixture"));
  assert.ok(nodes.get("#files").innerHTML.includes("Import recovery copy"));
  assert.ok(nodes.get("#files").innerHTML.includes("Show data folder"));
  const click=action=>events.click({target:{closest:()=>({dataset:{action}})}});
  click("example");
  await wait();
  click("import");
  await wait();
  assert.equal(modal.open,true);
  assert.ok(modal.innerHTML.includes("15 year test"));
  assert.equal(commands.filter(c=>c.command==="save_budget").length,1);
  modal.submit({preventDefault(){}});
  await wait();
  click("backup");
  await wait();
  await closeHandler();
  const saved=commands.find(c=>c.command==="save_budget");
  assert.equal(saved.args.expectedRevision,42);
  const decoded=H.readBackup(saved.args.document);
  assert.equal(decoded.plans.length,2);
  assert.deepEqual(decoded.plans[0],sample);
  const second=commands.filter(c=>c.command==="save_budget")[1];
  assert.equal(second.args.expectedRevision,43);
  const merged=H.readBackup(second.args.document);
  assert.equal(merged.active,3);
  assert.deepEqual(merged.plans.slice(0,2),decoded.plans);
  assert.deepEqual(merged.plans.slice(2),H.readBackup(legacy).plans);
  const exported=commands.find(c=>c.command==="export_file");
  assert.equal(exported.args.kind,"backup");
  assert.deepEqual(H.readBackup(exported.args.data),merged);
  assert.equal(commands[commands.length - 1].command,"finish_quit");
  assert.equal(commands[commands.length - 1].args.saved,true);
  assert.equal(document.body.inert,false);
}
(async()=>{
  await testQueue();
  await testFailure();
  await testRelease();
  console.log("PASS desktop save ordering, retry, quit, SQLite bridge, browser import and exported backup");
})().catch(error=>{console.error(error);process.exitCode=1;});
