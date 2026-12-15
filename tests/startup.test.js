"use strict";
// Execute the actual release scripts without a browser or real user storage.
// This intentionally small fixture checks startup and initial page rendering.
// It complements interactive browser checks. It does not emulate layout or focus.
const assert = require("assert").strict;
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const html = fs.readFileSync(path.join(__dirname,"..","Hearth.html"),"utf8");
const scripts=Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g),m=>m[1]);
assert.equal(scripts.length,2);
const markup=html.split('<script>')[0];
const nodes=new Map();
const events={};
const storage=new Map();
const document={
  querySelector(selector) {
    const match='id="'+selector.slice(1)+'"';
    if (!selector.startsWith("#") || !(markup.includes(match) ||
        Array.from(nodes.values()).some(n=>n.innerHTML.includes(match)))) return null;
    if (!nodes.has(selector)) nodes.set(selector,{innerHTML:"",addEventListener(){}});
    return nodes.get(selector);
  },
  querySelectorAll() {return [];},
  addEventListener(type,listen) {events[type]=listen;}
};
const env=vm.createContext({
  document,window:{addEventListener(){},scrollTo(){},scrollY:0},
  localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},
  setTimeout(){},clearTimeout(){}
});
for (const script of scripts) vm.runInContext(script,env,{timeout:3000});
const page=()=>document.querySelector("#page").innerHTML;
const click=dataset=>events.click({target:{closest:()=>({dataset})}});
const state=()=>JSON.parse(storage.get("hearth.illinois.v1"));
assert.ok(page().includes("Purchase price") && page().includes("Illinois property tax"));
assert.equal(state().plans[0].price,null);
click({action:"example"});
assert.equal(state().plans.length,2);
assert.equal(state().active,1);
click({page:"loan"});
assert.ok(page().includes("Total interest") && page().includes("Loan balance"));
click({page:"compare"});
assert.ok(page().includes("Compare plans") && page().includes("Example home"));
click({page:"money"});
assert.ok(page().includes("Monthly take-home pay"));
click({toggle:"incomeMode",value:"salary"});
assert.ok(page().includes("Monthly deductions") && page().includes("Groceries"));
click({page:"home"});
click({toggle:"taxMode",value:"eav"});
assert.ok(page().includes("EAV before exemptions"));
assert.equal(state().plans[0].taxMode,"bill");
assert.equal(state().plans[1].taxMode,"eav");
console.log("PASS release startup, page rendering, plan isolation and local saving");
