"use strict";
const assert = require("assert").strict;
const H = require("../src/model.js");
let passed = 0;
function test(name, callback) {
  try { callback(); passed++; console.log("PASS " + name); }
  catch (error) { console.error("FAIL " + name); throw error; }
}
function plan(overrides={}) {
  return Object.assign(H.newPlan("Test home"), {
    price:350000, down:70000, rate:6, years:30, insurance:1920, tax:7540,
    incomeMode:"salary", salary:96000, deductions:2200, closing:4200,
    cash:80000, credit:1250, expenses:[
      {name:"Electricity",group:"utilities",enabled:true,amount:110},
      {name:"Groceries",group:"living",enabled:true,amount:450},
      {name:"Vehicle loan",group:"debt",enabled:true,amount:380}
    ]
  },overrides);
}
test("Starting plan leaves missing estimates unknown",()=>{
  const r=H.calculate(H.newPlan("New"));
  for (const k of ["loan","piti","housing","takeHome","left","nonHousing","upfront","savingsLeft"])
    assert.equal(r[k],null,k);
});
test("Illinois IDFPR and federal CFPB fixed-payment examples",()=>{
  assert.equal(H.fixedPayment(100000,6,360),599.55);
  assert.equal(H.fixedPayment(100000,4,360),477.42);
  assert.equal(H.fixedPayment(100000,0,0),null);
  assert.equal(H.fixedPayment(100000,null,360),null);
});
test("The loan, rate and term each drive principal and interest",()=>{
  const r=H.calculate(plan());
  assert.equal(r.share,20);
  assert.equal(r.loan,280000);
  assert.equal(r.pi,1678.74);
  assert.equal(r.firstInterest,1400);
  assert.equal(r.firstPrincipal,278.74);
  assert.equal(H.calculate(plan({years:15})).pi,2362.80);
  assert.equal(H.calculate(plan({down:0})).pi,2098.43);
  assert.ok(H.calculate(plan({rate:7})).pi>r.pi);
});
test("Cash purchases ignore loan-only costs",()=>{
  const p=plan({downUnit:"pct",down:100,rate:null,years:null,pmi:99,extra:50,hoa:80});
  assert.equal(H.calculate(p).housing,868.33);
  assert.deepEqual(H.schedule(p).rows,[]);
  assert.equal(H.calculate(plan({down:400000})).housing,null);
});
test("Illinois counties and local assessment inputs",()=>{
  assert.equal(new Set(H.counties).size,102);
  const a=plan({county:"Cook",taxMode:"eav",tax:1234,eav:110000,exemptions:6000,localRate:7.25});
  assert.deepEqual(H.taxes(a),{base:104000,annual:7540,monthly:628.33});
  assert.equal(H.calculate({...a,county:"DuPage"}).piti,H.calculate(plan()).piti);
  assert.equal(H.taxes({...a,eav:5500}).annual,0);
  assert.equal(H.taxes({...a,exemptions:null}).annual,null);
  assert.equal(H.taxes({...a,localRate:null}).monthly,null);
  assert.equal(H.taxes({...a,taxMode:"bill"}).annual,1234);
  assert.equal(H.taxes({...a,localRate:0}).monthly,0);
});
test("PITI and optional costs remain separate",()=>{
  const r=H.calculate(plan({extra:75,maintenance:100,hoa:50,pmi:85}));
  assert.equal(r.piti,2467.07);
  assert.equal(r.extras,310);
  assert.equal(r.housing,2777.07);
  assert.equal(H.calculate(plan({insurance:null})).housing,null);
  assert.equal(H.calculate(plan({pmi:null})).left,null);
});
test("Pay stub, overtime, monthly expenses and deficit",()=>{
  const r=H.calculate(plan());
  assert.equal(r.takeHome,5800); assert.equal(r.nonHousing,940);
  assert.equal(r.left,2392.93);
  assert.equal(H.calculate(plan({deductions:null})).left,null);
  assert.equal(H.calculate(plan({deductions:0})).takeHome,8000);
  assert.equal(H.calculate(plan({deductions:8500})).takeHome,null);
  assert.equal(H.calculate(plan({otMode:"hours",hourly:40,hours:10,multiplier:1.25,other:55})).takeHome,6355);
  assert.equal(H.calculate(plan({overtime:250})).gross,8250);
  const deficit=H.calculate(plan({incomeMode:"net",net:0,deductions:null}));
  assert.equal(deficit.left,-3407.07);assert.equal(deficit.housingShare,null);
});
test("Disabled rows, unknown amounts and confirmed zero expenses",()=>{
  const a=plan();a.expenses[1].amount=null;
  assert.equal(H.calculate(a).nonHousing,null);
  a.expenses[1].enabled=false;
  assert.equal(H.calculate(a).nonHousing,490);
  a.expenses=[];
  assert.equal(H.calculate(a).nonHousing,null);
  a.noExpenses=true;
  assert.equal(H.calculate(a).nonHousing,0);
});
test("Upfront cash handles credits, assistance, moving costs and funding gaps",()=>{
  const r=H.calculate(plan({assistance:2000,moving:4000,cash:74000}));
  assert.equal(r.atClosing,70950);
  assert.equal(r.upfront,74950);
  assert.equal(r.savingsLeft,-950);
  assert.equal(H.calculate(plan({credit:90000})).atClosing,null);
  assert.equal(H.calculate(plan({closing:null})).upfront,null);
  assert.equal(H.calculate(plan({closing:0})).upfront,68750);
});
test("Zero interest and final payment rounding",()=>{
  const a=plan({price:100000,down:0,years:10,rate:0}),s=H.schedule(a);
  assert.equal(s.interest,0);assert.equal(s.rows.length,120);
  assert.equal(s.rows[0].payment,833.33);
  assert.equal(s.rows[119].payment,833.73);
  assert.equal(s.paid,100000);
});
test("Payment ledger balances at monthly and annual granularity",()=>{
  for (const years of [1,15,25,30,40]) for (const rate of [0,0.1,4,6.125,8.3]) for (const extra of [0,178.31,999999]) {
    const a=plan({years,rate,extra}),r=H.calculate(a),s=H.schedule(a);
    assert.equal(s.rows[0].interest,r.firstInterest);
    assert.equal(s.rows[0].payment,H.add(r.pi,r.extra));
    assert.equal(s.rows[s.rows.length-1].balance,0);
    assert.equal(s.years.length,Math.ceil(s.rows.length/12));
    for (const rows of [s.rows,s.years]) {
      let opening=r.loan;
      for (const row of rows) {
        assert.ok(row.principal>=0&&row.interest>=0&&row.balance>=0);
        assert.equal(H.subtract(opening,row.principal),row.balance);
        assert.equal(H.add(row.principal,row.interest),row.payment);
        opening=row.balance;
      }
      assert.equal(H.add(...rows.map(x=>x.principal)),r.loan);
      assert.equal(H.add(...rows.map(x=>x.interest)),s.interest);
      assert.equal(H.add(...rows.map(x=>x.payment)),s.paid);
    }
    if (extra>0 && rate>0) assert.ok(s.interest<H.schedule(a,r,0).interest);
  }
});
test("Target price is the last whole dollar that fits and leaves the original intact",()=>{
  for (const settings of [{},{down:20,downUnit:"pct"},{rate:0,extra:200},{rate:7.375,hoa:41.22}]) {
    const a=plan(settings);
    const result=H.targetPrice(a,2000);
    assert.ok(result.result.left>=2000);
    assert.ok(H.calculate({...a,price:result.price+1}).left<2000);
    assert.equal(a.price,350000);
  }
  const test=H.targetPrice(plan({down:20,downUnit:"pct"}),2000);
  assert.equal(test.price,431922);assert.equal(test.result.savingsLeft,-9334.4);
  assert.ok(H.targetPrice(plan(),6000).reason);
  assert.equal(H.targetPrice(plan({deductions:null}),50),null);
});
test("Currency, percentages and invalid entries",()=>{
  const a=plan();
  assert.equal(H.parseInput("$410,500.25","price",a).value,410500.25);
  assert.equal(H.parseInput("6.125%","rate",a).value,6.125);
  assert.equal(H.parseInput("","rate",a).value,null);
  for (const v of ["abc","-99","10%","1,23","0.999","1e6","Infinity","$"])
    assert.ok(H.parseInput(v,"price",a).error,v);
  assert.ok(H.parseInput("51","years",a).error);
  assert.ok(H.parseInput("20.5","years",a).error);
  assert.ok(H.parseInput("101","down",{downUnit:"pct"}).error);
});
test("Household copies are independent, backup round-trip preserves blanks and zeros",()=>{
  const a=plan(),b=H.newPlan("Second home",a);
  b.expenses[0].amount=0;
  assert.equal(a.expenses[0].amount,110);
  assert.equal(b.price,null);assert.equal(b.salary,a.salary);
  assert.deepEqual(H.readBackup(H.backup([a,b],1)),{plans:[a,b],active:1});
});
test("Invalid or incompatible backup files are rejected",()=>{
  for (const data of ["not json","{}",H.backup([],0),H.backup([plan()],5),
    H.backup([plan({rate:"6%"})],0),H.backup([plan({expenses:[null]})],0),
    H.backup([plan({county:"Unknown"})],0),H.backup([plan({years:5.4})],0)])
    assert.throws(()=>H.readBackup(data));
});
console.log(passed+" model tests passed.");
