/* Financial model. Inputs are dollars, percentage points and whole years.
   Null is unknown. Cash flows and amortization settle to integer cents. */
"use strict";
const Hearth = (() => {
  const counties = ("Adams|Alexander|Bond|Boone|Brown|Bureau|Calhoun|Carroll|Cass|Champaign|Christian|Clark|Clay|Clinton|Coles|Cook|Crawford|Cumberland|DeKalb|DeWitt|Douglas|DuPage|Edgar|Edwards|Effingham|Fayette|Ford|Franklin|Fulton|Gallatin|Greene|Grundy|Hamilton|Hancock|Hardin|Henderson|Henry|Iroquois|Jackson|Jasper|Jefferson|Jersey|Jo Daviess|Johnson|Kane|Kankakee|Kendall|Knox|Lake|LaSalle|Lawrence|Lee|Livingston|Logan|Macon|Macoupin|Madison|Marion|Marshall|Mason|Massac|McDonough|McHenry|McLean|Menard|Mercer|Monroe|Montgomery|Morgan|Moultrie|Ogle|Peoria|Perry|Piatt|Pike|Pope|Pulaski|Putnam|Randolph|Richland|Rock Island|Saline|Sangamon|Schuyler|Scott|Shelby|St. Clair|Stark|Stephenson|Tazewell|Union|Vermilion|Wabash|Warren|Washington|Wayne|White|Whiteside|Will|Williamson|Winnebago|Woodford").split("|");
  const groups = {utilities:"Utilities", living:"Living expenses", debt:"Debt payments"};
  const household = ["incomeMode","salary","otMode","overtime","hourly","hours","multiplier",
    "deductions","net","other","expenses","noExpenses"];
  const choices = {
    downUnit:["usd","pct"], taxMode:["bill","eav"], incomeMode:["salary","net"],
    otMode:["fixed","hours"], county:["", ...counties]
  };
  const maxPlans = 50;
  const maxRows = 200;
  const deepCopy = value => JSON.parse(JSON.stringify(value));
  const known = (...values) => values.every(Number.isFinite);
  const cents = v => Math.round(v * 100 + 1e-7);
  const dollars = v => cents(v) / 100;
  const add = (...values) => known(...values) ? values.reduce((a,v) => a + cents(v),0) / 100 : null;
  const subtract = (a,b) => known(a,b) ? (cents(a) - cents(b)) / 100 : null;

  function newPlan(name, source) {
    const p = {
      name, county:"", price:null, down:null, downUnit:"usd", rate:null, years:30,
      taxMode:"bill", tax:null, eav:null, exemptions:0, localRate:null,
      insurance:null, hoa:0, pmi:0, maintenance:0, extra:0,
      closing:null, credit:0, assistance:0, moving:0, cash:null,
      incomeMode:"salary", salary:null, otMode:"fixed", overtime:0, hourly:null,
      hours:null, multiplier:1.5, deductions:null, net:null, other:0,
      noExpenses:false, expenses:[]
    };
    if (source) for (const key of household) p[key] = deepCopy(source[key]);
    return p;
  }

  // Bounds and decimal precision are shared by the form parser and backup reader.
  function limits(key, p) {
    if (key === "years") return [50,0];
    if (key === "rate" || key === "localRate") return [100,6];
    if (key === "down" && p.downUnit === "pct") return [100,8];
    if (key === "hours") return [744,4];
    if (key === "multiplier") return [10,4];
    return [999999999,2];
  }
  function parseInput(text,key,p) {
    const [max,places] = limits(key,p);
    const percent = key === "rate" || key === "localRate" || (key === "down" && p.downUnit === "pct");
    if (text.includes("%") && !percent) return {error:"Choose a percentage field to use %."};
    if (text.includes("$") && (percent || ["years","hours","multiplier"].includes(key)))
      return {error:"This field does not take dollars."};
    const value = text.trim().replace(/^\$\s*/, "").replace(/\s*%$/, "");
    if (text.trim() === "") return {value:null};
    if (!/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)$/.test(value))
      return {error:"Enter a nonnegative number."};
    const n = Number(value.replace(/,/g,""));
    if (n > max) return {error:"Maximum " + max.toLocaleString("en-US") + "."};
    if ((value.split(".")[1] || "").length > places)
      return {error:places ? "Use up to "+places+" decimal places." : "Use whole years."};
    return {value:n};
  }

  function fixedPayment(loan, rate, months) {
    if (!known(loan,rate,months) || months <= 0) return null;
    const r = rate / 1200;
    return dollars(r === 0 ? loan / months : loan * r / -Math.expm1(-months * Math.log1p(r)));
  }
  function taxes(p) {
    // Illinois IDOR PTAX-1-T, p. 42. EAV is already equalized.
    const base = known(p.eav,p.exemptions) ? Math.max(0, subtract(p.eav,p.exemptions)) : null;
    const annual = p.taxMode === "bill" ? p.tax :
      known(base,p.localRate) ? dollars(base * p.localRate / 100) : null;
    return {base, annual, monthly:annual === null ? null : dollars(annual / 12)};
  }
  function calculate(p) {
    const issues = {};
    const need = (key,msg="Enter an amount or 0.") => {
      if (p[key] === null) issues[key] = msg;
    };
    const price = p.price > 0 ? p.price : null;
    if (!price) issues.price = "Enter a price above $0.";
    need("down");
    let down = p.downUnit === "usd" ? p.down :
      known(price,p.down) ? dollars(price * p.down / 100) : null;
    if (price && down > price) {
      issues.down = "Down payment exceeds the price.";
      down = null;
    }
    const loan = subtract(price,down);
    const share = known(price,down) ? down/price*100 : null;
    const months = p.years > 0 ? p.years * 12 : null;
    if (loan !== 0) {
      need("rate","Enter the fixed rate or 0.");
      if (!months) issues.years = "Enter 1 to 50 whole years.";
      need("pmi");
      need("extra");
    }
    const pi = loan === 0 ? 0 : fixedPayment(loan,p.rate,months);
    const firstInterest = loan === 0 ? 0 : known(loan,p.rate) ? dollars(loan * p.rate/1200) : null;
    const firstPrincipal = subtract(pi,firstInterest);
    // Do not budget more than the remaining principal on an accelerated payoff.
    const extra = loan === 0 ? 0 : known(firstPrincipal,p.extra)
      ? Math.min(p.extra, Math.max(0,subtract(loan,firstPrincipal))) : null;
    const pmi = loan === 0 ? 0 : p.pmi;
    const tax = taxes(p);
    if (p.taxMode === "bill") need("tax");
    else {
      need("eav","Enter equalized assessed value.");
      need("exemptions");
      need("localRate","Enter the aggregate rate.");
    }
    for (const k of ["insurance","maintenance","hoa"]) need(k);
    const insurance = p.insurance === null ? null : dollars(p.insurance / 12);
    const piti = add(pi,tax.monthly,insurance);
    const extras = add(pmi,p.hoa,p.maintenance,extra);
    const housing = add(piti,extras);

    const ot = p.otMode === "fixed" ? p.overtime :
      known(p.hourly,p.multiplier,p.hours) ? dollars(p.hourly * p.multiplier * p.hours) : null;
    const gross = p.salary === null ? null : add(dollars(p.salary / 12),ot);
    let income = null;
    if (p.incomeMode === "salary") {
      need("salary");
      if (p.otMode === "fixed") need("overtime");
      else for (const k of ["hourly","hours","multiplier"]) need(k);
      need("deductions","Use your pay stub, or enter 0 if none.");
      if (known(gross,p.deductions) && p.deductions > gross)
        issues.deductions = "Deductions exceed monthly gross pay.";
      else income = subtract(gross,p.deductions);
    } else {
      need("net","Enter your monthly take-home pay.");
      income = p.net;
    }
    need("other");
    const takeHome = add(income,p.other);
    const byGroup = {};
    for (const key of Object.keys(groups)) {
      const rows = p.expenses.filter(item => item.enabled && item.group === key);
      byGroup[key] = add(...rows.map(item => item.amount));
    }
    const hasExpenses = p.expenses.some(item => item.enabled);
    const nonHousing = hasExpenses || p.noExpenses ? add(...Object.values(byGroup)) : null;
    const spent = add(housing,nonHousing);
    const left = subtract(takeHome,spent);
    const housingShare = takeHome > 0 && known(housing) ? housing/takeHome*100 : null;
    const beforeCredits = add(down,p.closing);
    const credits = add(p.credit,p.assistance);
    const overCredit = known(credits,beforeCredits) && credits > beforeCredits;
    if (overCredit) issues.credit = "Credits and assistance exceed the down payment and closing costs.";
    const atClosing = overCredit ? null : subtract(beforeCredits,credits);
    const upfront = add(atClosing,p.moving);
    const savingsLeft = subtract(p.cash,upfront);
    return {issues,down,loan,share,months,pi,firstInterest,firstPrincipal,extra,pmi,tax,insurance,piti,
      extras,housing,ot,gross,takeHome,byGroup,nonHousing,spent,left,housingShare,credits,atClosing,upfront,savingsLeft};
  }

  // One monthly ledger powers both annual totals and the exported schedule.
  function schedule(p, result = calculate(p), extra = result.extra) {
    const {loan,pi,months} = result;
    if (loan === 0) return {rows:[],years:[],interest:0,paid:0};
    if (!known(loan,pi,months,extra)) return null;
    const payment = cents(pi) + cents(extra);
    let balance = cents(loan);
    let total = 0;
    const rows = [], years = [];
    for (let month=1; month<=months && balance>0; month++) {
      const interest = Math.round(balance * p.rate / 1200 + 1e-7);
      const principal = month === months ? balance : Math.min(balance,Math.max(0,payment - interest));
      balance -= principal;
      total += interest;
      const row = {period:month, principal:principal/100, interest:interest/100,
        payment:(principal+interest)/100, balance:balance/100};
      rows.push(row);
      if (month%12 === 1) years.push({period:years.length+1,principal:0,interest:0,payment:0});
      const year = years[years.length-1];
      for (const k of ["principal","interest","payment"]) year[k] = add(year[k],row[k]);
      year.balance = row.balance;
    }
    return {rows, years, interest:total/100, paid:(total + cents(loan))/100};
  }

  // Solve at whole-dollar purchase prices using the SAME cent-rounded P&I calculation.
  // Credit and savings affect upfront cash only, never the requested monthly target.
  function targetPrice(p, target) {
    const r = calculate(p);
    if (!known(r.left,target) || target < 0 || !r.loan) return null;
    const available = subtract(r.takeHome,add(target,r.nonHousing,r.tax.monthly,r.insurance,
      p.hoa,p.maintenance,p.pmi,p.extra));
    if (available<=0) return {available,reason:"The fixed costs and target leave no room for a loan payment."};
    const principalAt = price => subtract(price,p.downUnit==="pct"?dollars(price*p.down/100):p.down);
    const fits = price => fixedPayment(principalAt(price),p.rate,r.months)<=available;
    let lo=p.downUnit==="pct"?0:Math.floor(p.down);
    let hi=limits("price",p)[0];
    if (fits(hi)) return {available,reason:"The matching price exceeds the app’s supported range."};
    while (hi-lo>1) {
      const mid=Math.floor((lo+hi)/2);
      if (fits(mid)) lo=mid;
      else hi=mid;
    }
    if (principalAt(lo)<=0) return {available,reason:"No whole-dollar financed purchase fits this target."};
    const proposal = {...p,price:lo};
    return {available,price:lo,result:calculate(proposal)};
  }

  function backup(plans, active) {
    return JSON.stringify({format:"hearth-il",version:1,plans,active},null,2);
  }
  function readBackup(text) {
    const fail = () => { throw new Error("Select a valid Hearth Illinois backup (version 1)."); };
    if (typeof text !== "string" || text.length > 5000000) fail();
    let data;
    try { data = JSON.parse(text); } catch { fail(); }
    if (!data || data.format !== "hearth-il" || data.version !== 1 ||
        !Array.isArray(data.plans) || !data.plans.length || data.plans.length > maxPlans ||
        !Number.isInteger(data.active) || data.active<0 || data.active>=data.plans.length) fail();
    const isText = (v,max) => typeof v === "string" && v.length<=max;
    const validNum = (v,key,p) => {
      const [limit,places] = limits(key,p);
      return v===null || (Number.isFinite(v) && v>=0 && v<=limit && Number(v.toFixed(places))===v);
    };
    const plans = data.plans.map(item => {
      if (!item || !isText(item.name,64) || !item.name.trim() || typeof item.noExpenses !== "boolean" ||
          !Array.isArray(item.expenses) || item.expenses.length > maxRows) fail();
      const p = newPlan(item.name);
      for (const key of Object.keys(p)) {
        if (["expenses","name","noExpenses"].includes(key)) continue;
        if (choices[key] ? !choices[key].includes(item[key]) : !validNum(item[key],key,item)) fail();
        p[key] = item[key];
      }
      p.noExpenses = item.noExpenses;
      p.expenses = item.expenses.map(row => {
        if (!row || !isText(row.name,64) || !Object.keys(groups).includes(row.group) ||
            !validNum(row.amount,"amount",p) || typeof row.enabled !== "boolean") fail();
        return {name:row.name,amount:row.amount,group:row.group,enabled:row.enabled};
      });
      return p;
    });
    return {plans,active:data.active};
  }
  return {counties,groups,maxPlans,maxRows,deepCopy,newPlan,limits,parseInput,fixedPayment,taxes,
    calculate,schedule,targetPrice,backup,readBackup,add,subtract,dollars};
})();
if (typeof module !== "undefined" && module.exports) module.exports = Hearth;
