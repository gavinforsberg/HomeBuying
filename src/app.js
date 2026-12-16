/* Live updates replace calculated slots, preserving the focused field and selection. */
(() => {
  "use strict";
  const H = Hearth;
  const desktop = window.HearthDesktop;
  const nativeMode = document.documentElement?.dataset.runtime === "desktop";
  let desktopStore, quitting = false;
  const $ = sel => document.querySelector(sel);
  const $$ = sel => Array.from(document.querySelectorAll(sel));
  const esc = value => String(value).replace(/[&<>"']/g, c => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[c]);
  const icon = (name,size=18) =>
    `<svg aria-hidden="true" class="icon" width="${size}" height="${size}"><use href="#i${name}"/></svg>`;
  const currency = new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"});
  const rounded = new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",minimumFractionDigits:0,maximumFractionDigits:0});
  const known = Number.isFinite;
  const usd = n => known(n) ? currency.format(n) : "—";
  const simple = n => known(n) ? rounded.format(n) : "—";
  const num = (n,d=2) => known(n) ? n.toLocaleString("en-US",{maximumFractionDigits:d}) : "";
  const pct = n => known(n) ? num(n,3)+"%" : "—";
  const mark = n => known(n) && n<0 ? "bad" : "";
  const time = n => n == null ? "—" : [Math.floor(n/12) ? Math.floor(n/12)+" yr" : "", n%12 ? n%12+" mo" : ""].filter(Boolean).join(" ") || "0 mo";
  const slot = (key,cls="",tag="span") => `<${tag} class="${cls}" data-out="${key}"></${tag}>`;
  const set = (key,html) => {
    for (const el of $$(`[data-out="${key}"]`)) if (el.innerHTML!==html) el.innerHTML=html;
  };
  const line = (label,value,cls="") => `<div class="line ${cls}"><span>${label}</span><strong>${value}</strong></div>`;
  const button = (action,label,ico,cls="btn",attrs="") =>
    `<button type="button" class="${cls}" data-action="${action}" ${attrs}>${ico?icon(ico,cls==="link"?16:17):""}${label}</button>`;
  const link = (action,label) => button(action,label+icon("ArrowRight",15),null,"link");
  const outside = (url,label) => nativeMode
    ? button("resource",esc(label)+icon("ArrowUpRight",14),null,"link outside",
        `data-resource="${Object.keys(refs).find(key=>refs[key]===url)}"`)
    : `<a target="_blank" rel="noopener noreferrer" href="${url}">${label}${icon("ArrowUpRight",14)}</a>`;
  const idor = "https://tax.illinois.gov/";
  const refs = {
    county:idor+"individuals/illinoiscounties.html",
    rate:idor+"questionsandanswers/answer.318.html",
    eav:idor+"content/dam/soi/en/web/tax/localgovernments/property/documents/ptax-1-t.pdf#page=42",
    loan:"https://idfpr.illinois.gov/finlit101/calculators/basic-mortgage-payment.html",
    ihda:"https://www.ihda.org/lenders-realtors/lending-programs/",
    cfpb:"https://www.consumerfinance.gov/owning-a-home/loan-estimate/"
  };
  const pages = {
    home:["LayoutDashboard","Overview"], money:["Wallet","Income & expenses"],
    loan:["ChartSpline","Loan schedule"], compare:["Columns2","Compare"]
  };
  const storageKey = "hearth.illinois.v1";
  let plans = [H.newPlan("My home budget")], active = 0, page = "home", period = "years";
  let canSave = true, savedText = null, toastTimer, openMenu, pendingImport;
  const touched = new Set();
  const parseErrors = new Map();
  const plan = () => plans[active];
  const locationName = p => p.county ? esc(p.county)+" County, IL" : "Illinois";
  const blank = p => p.price===null && p.rate===null && p.tax===null && p.eav===null && !p.expenses.length && p.salary===null && p.net===null;
  function notice(message) {
    $("#toast").textContent = message;
    $("#toast").hidden = false;
    clearTimeout(toastTimer);
    toastTimer=setTimeout(() => $("#toast").hidden=true,3200);
  }
  function storageOff(message) {
    canSave=false;
    $("#saveStatus").innerHTML = icon("CircleAlert",16)+"Session only";
    $("#warning").hidden=false;
    $("#warning").textContent = message+" Use File → Export backup to keep changes.";
  }
  function load() {
    try {
      savedText = localStorage.getItem(storageKey);
      if (savedText!==null) ({plans,active} = H.readBackup(savedText));
    } catch {
      storageOff("Browser storage is unavailable or the saved data could not be read. Existing saved data will be left alone.");
    }
  }
  function save() {
    if (!canSave) return;
    if (nativeMode) {
      const document = H.backup(plans,active);
      if (document!==savedText) {
        savedText=document;
        desktopStore.write(document);
      }
      return;
    }
    try {
      if (localStorage.getItem(storageKey)!==savedText)
        return storageOff("Another tab changed this budget. Reopen after exporting your edits.");
      savedText=H.backup(plans,active);
      localStorage.setItem(storageKey,savedText);
      $("#saveStatus").innerHTML=icon("CircleCheck",16)+"Saved locally";
    } catch { storageOff("Your browser could not save these changes."); }
  }
  function saveStatus(state,message) {
    const warning=$("#warning");
    const pending=state==="saving";
    const failed=state==="error";
    $("#saveStatus").innerHTML = icon(failed?"CircleAlert":pending?"Save":"CircleCheck",16)+
      (failed?"Unsaved":pending?"Saving…":"Saved locally");
    warning.hidden=!(failed||state==="backup");
    if (failed) {
      warning.innerHTML=esc(message)+" Export a backup before closing. "+
        button("retry","Retry save",null,"link");
    } else if (state==="backup") {
      warning.textContent="Saved to SQLite. The automatic copy failed. Use File → Export backup to keep a separate copy.";
    }
  }

  async function quitDesktop() {
    if (quitting) return;
    quitting=true;
    document.body.inert=true;
    try {
      const saved=canSave && await desktopStore.flush();
      await desktop.invoke("finish_quit",{saved});
    } catch {
      notice("Hearth could not close. Check your backup and try again.");
    } finally {
      document.body.inert=false;
      quitting=false;
    }
  }
  async function startDesktop() {
    canSave=false;
    if (!desktop) {
      storageOff("The desktop connection is unavailable. Reopen the installed app.");
      return;
    }
    desktopStore=desktop.createStore(saveStatus);
    try {
      const document=await desktopStore.load();
      if (document!==null) ({plans,active}=H.readBackup(document));
      // Opening the app must never rewrite a previously saved budget.
      savedText=H.backup(plans,active);
      saveStatus("saved");
      canSave=true;
    } catch (error) {
      storageOff(String(error)+" Existing data will be left alone.");
    }
    render(true);
    try { await desktop.onQuit(quitDesktop); }
    catch { notice("Wait for Saved locally before closing."); }
  }

  function example() {
    const p = Object.assign(H.newPlan("Example home"), {
      price:320000,down:20,downUnit:"pct",rate:6.25,years:25,tax:6240,insurance:1680,
      maintenance:225,closing:7200,moving:1800,cash:92000,incomeMode:"net",net:6650
    });
    p.expenses = [["Electricity",115,"utilities"],["Water",45,"utilities"],["Internet",60,"utilities"],
      ["Natural gas",85,"utilities"],["Groceries",510,"living"],["Transportation",220,"living"],
      ["Personal",280,"living"],["Car loan",365,"debt"]].map(([name,amount,group]) => ({name,amount,group,enabled:true}));
    return p;
  }
  function uniqueName(base,skip=-1) {
    const taken = s => plans.some((p,i)=> i!==skip && p.name.toLowerCase()===s.toLowerCase());
    let name=base.slice(0,64), n=2;
    while (taken(name)) name=base.slice(0,59)+" ("+(n++)+")";
    return name;
  }
  function closeMenu(focus=false) {
    if (!openMenu) return;
    const opener = $(`[data-menu="${openMenu}"]`);
    const menu = $("#"+openMenu);
    if (menu) menu.hidden=true;
    if (opener) opener.setAttribute("aria-expanded","false");
    if (focus && opener) opener.focus();
    openMenu=null;
  }
  function top() {
    const p=plan();
    $("#nav").innerHTML=Object.entries(pages).map(([key,[ico,name]]) =>
      `<button type="button" data-page="${key}" ${key===page?'aria-current="page"':""}>${icon(ico,17)}${name}</button>`).join("");
    $("#fileToggle").innerHTML=icon("FolderOpen",17)+"File"+icon("ChevronDown",15);
    $("#files").innerHTML = button("backup","Export backup","Download","item")+
      button("import","Import plans","Upload","item")+
      (nativeMode?button("auto","Import recovery copy","ListRestart","item")+button("folder","Show data folder","FolderOpen","item"):"")+
      button("print","Print summary","Printer","item")+
      "<hr>"+button("example","Try example","FlaskConical","item")+button("help","How it works","CircleHelp","item");
    $("#toolbar").innerHTML = `<div class="pop chooser">
      <h1><button type="button" data-menu="switcher" aria-label="Switch or manage plans, current plan ${esc(p.name)}" aria-controls="switcher" aria-expanded="false">
        <span>${esc(p.name)}</span>${icon("ChevronDown",22)}</button></h1>
      <div class="menu planmenu" id="switcher" hidden>
        <div class="caption">Your plans</div><div class="planlist">
        ${plans.map((item,i)=>button("open",esc(item.name),i===active?"Check":"House","item "+(i===active?"selected":""),`data-index="${i}"`)).join("")}</div>
        <hr>${button("rename","Rename plan","Pencil","item")}
        ${button("duplicate","Duplicate plan","Copy","item")}
        ${button("delete",plans.length===1?"Clear plan":"Delete plan","Trash2","item danger")}</div>
      </div>
      <div class="actions" id="planActions">
        ${planActions()}
      </div>`;
  }
  function planActions() {
    return (blank(plan())&&page==="home" ? button("example","Try example","FlaskConical") : button("duplicate","Duplicate","Copy"))+
      button("new","New plan","Plus","btn primary");
  }

  function field(k,label,opts={}) {
    const {prefix="$",suffix="",placeholder="0",hint="",aux="",wide=false} = opts;
    const p=plan();
    const places=H.limits(k,p)[1];
    const val=opts.expense ? p.expenses[opts.index].amount : p[k];
    const id="f-"+k;
    return `<div class="field ${wide?"full":""}" data-field="${k}">
      <div class="label"><label class="${opts.expense?"sr":""}" for="${id}">${label}</label>${aux}</div>
      <div class="inputbox">${prefix?`<span>${prefix}</span>`:""}
      <input type="text" id="${id}" data-key="${k}" inputmode="${places?"decimal":"numeric"}" autocomplete="off"
        aria-describedby="error-${k}" value="${num(val,places)}" placeholder="${placeholder}" maxlength="22">
      ${suffix?`<span>${suffix}</span>`:""}</div>
      <div class="error" id="error-${k}" hidden></div>${hint?`<div class="hint">${hint}</div>`:""}
    </div>`;
  }
  const toggle=(key,options,desc,small=false) => `<div class="seg ${small?"small":""}" role="group" aria-label="${desc}">
    ${options.map(([k,name])=>`<button type="button" data-toggle="${key}" data-value="${k}" aria-pressed="${(key==="period"?period:plan()[key])===k}">${name}</button>`).join("")}
  </div>`;
  const head=(title,ico,action="")=>`<div class="heading"><h2>${ico?icon(ico,21):""}${title}</h2>${action}</div>`;
  const card=(title,ico,body,action="",id="")=>`<section class="card" ${id?'id="'+id+'"':""}>${head(title,ico,action)}${body}</section>`;
  function hero() {
    return `<section class="hero">
      <div class="landscape">${$("#art").innerHTML}
        <div class="hero-copy"><div class="place">${icon("MapPin",15)}${slot("place")}</div>
        ${slot("estimate","","div")}</div>
      </div>${slot("parts","","div")}
    </section>`;
  }
  function homeFields() {
    const asPercent=plan().downUnit==="pct";
    const other=toggle("downUnit",[["usd","$"],["pct","%"]],"Down payment unit",true);
    const downOptions=asPercent ? {prefix:"",suffix:"%"} : {};
    return card("Home & loan","House",`<div class="grid">
      ${field("price","Purchase price",{placeholder:"Enter price"})}
      ${field("down","Down payment",{...downOptions,aux:other,placeholder:"Enter amount"})}
      ${field("rate","Fixed interest rate",{prefix:"",suffix:"%",placeholder:"Annual rate"})}
      ${field("years","Loan term",{prefix:"",suffix:"years",placeholder:"1–50"})}
    </div>
    <div class="tally">${line("Loan amount",slot("loan"))}${line("Down payment",slot("share"))}</div>
    ${slot("mortgageNote","","div")}`, "", "financing");
  }

  function taxes() {
    const p=plan(),bill=p.taxMode==="bill";
    const county=`<div class="field"><div class="label"><label for="county">Illinois county</label></div>
      <div class="inputbox select"><select id="county"><option value="">Choose county</option>
        ${H.counties.map(name=>`<option ${p.county===name?"selected":""}>${name}</option>`).join("")}
      </select>${icon("ChevronDown",16)}</div></div>`;
    return card("Taxes & insurance","Landmark",`<div class="grid">
      ${county}${field("insurance","Home insurance",{suffix:"/ year",placeholder:"Annual premium"})}
      <div class="full subrow"><h3>Illinois property tax</h3>
        ${toggle("taxMode",[["bill","Annual bill"],["eav","Use EAV"]],"Property tax method")}</div>
      ${bill ? field("tax","Annual property tax",{placeholder:"Full year",suffix:"/ year"})+`<div class="calcbox">Monthly tax<strong>${slot("tax")}</strong></div>` :
        `<p class="full tip">Use the parcel’s equalized assessed value (EAV) before exemptions. Enter only exemptions you expect to receive and the combined local tax rate per $100 of taxable EAV.</p>
        ${field("eav","EAV before exemptions",{placeholder:"Equalized value"})}
        ${field("exemptions","Exemptions in EAV dollars")}
        ${field("localRate","Aggregate local tax rate",{prefix:"",suffix:"%",placeholder:"From county bill"})}
        <div class="calcbox">Annual property tax<strong>${slot("annualTax")}</strong></div>
        <div class="full compact">${line("Taxable EAV",slot("base"))}${line("Monthly property tax",slot("tax"))}</div>`}
      <div class="full note">${icon("Info",16)}<div>${bill?
        "Use the full annual bill or estimate. Check whether the seller’s exemptions will still apply.":
        "EAV already includes the equalization factor. No assessment percentage or state multiplier is applied here."}
        ${outside(refs.county,"Find county records")}</div></div>
    </div>`, "", "taxes");
  }
  function optionsCard() {
    return card("Other monthly costs","Coins",`<div class="grid">
      ${field("hoa","HOA dues") }${field("pmi","Mortgage insurance (PMI)")}
      ${field("maintenance","Maintenance reserve") }${field("extra","Extra principal")}
      <p class="tip full">Enter a monthly amount for each cost you expect. Mortgage insurance and extra principal are excluded on cash purchases.</p>
    </div>`,"","extras");
  }
  function budgetCard() {
    return `<section class="card budget" id="budget">${head("Monthly budget","ChartPie",page==="home"?link("money","Edit"):"")}
      ${slot("budget","","div")}</section>`;
  }
  function upfrontCard() {
    return card("Upfront cash","PiggyBank",`<div class="lines">
      ${line("Down payment",slot("down"))}
      ${line("Closing costs & prepaids",slot("closing"))}
      ${line("Credits & assistance",slot("credits"))}
      ${line("Moving & initial repairs",slot("moving"))}
      </div>${slot("cashTotals","","div")}
      ${button("cash","Edit upfront costs","Pencil","btn stretch")}`, "", "upfront");
  }
  function overview() {
    return `<div class="columns">
      <div class="stack">${hero()}${homeFields()}${taxes()}${optionsCard()}</div>
      <div class="stack">${budgetCard()}${upfrontCard()}
        ${card("Illinois resources","MapPin",`<div class="resources">
          ${outside(refs.county,"County tax offices")}
          ${outside(refs.ihda,"IHDA homebuyer assistance")}
          ${outside(refs.loan,"Illinois mortgage calculator")}
        </div>`)}</div>
    </div>`;
  }

  function renderHero(p,r) {
    set("place",locationName(p));
    const ready=known(r.housing);
    const amount=ready?r.housing:r.pi;
    if (!known(amount)) {
      set("estimate",`<h2 class="intro">Monthly housing cost</h2>
        <p>Enter your price and loan terms below to see your monthly estimate.</p>`);
      set("parts","");
    } else {
      const label=ready?"Monthly housing cost":"Principal & interest only";
      set("estimate",`<div class="big ${amount>99999?"smaller":""}">${usd(amount)}<small> / mo</small></div>
        <div class="subtitle">${ready?button("details",label+icon("Info",14),null,"details"):label}</div>${ready ?
          (r.loan>0?link("loan","View loan schedule"):"") : link(known(r.tax.monthly)&&known(r.insurance)?"extras":"taxes","Finish housing costs")}`);
      const parts=[["Principal & interest",r.pi],["Property tax",r.tax.monthly],["Home insurance",r.insurance]];
      if (r.extras>0) parts.push(["Other costs",r.extras]);
      set("parts",`<div class="parts">${parts.map(([name,amt])=>`<div>${name}<strong>${usd(amt)}</strong></div>`).join("")}</div>`);
    }
    set("loan",usd(r.loan));
    set("share",p.downUnit==="pct"?usd(r.down):pct(r.share));
    set("tax",usd(r.tax.monthly));
    set("annualTax",usd(r.tax.annual));
    set("base",usd(r.tax.base));
    set("mortgageNote",r.loan===0?'<p class="tip space">Cash purchase. Loan charges are excluded.</p>':
      known(r.share)&&r.share<20&&!p.pmi ? `<p class="tip space">Check whether your lender requires mortgage insurance. ${link("extras","Add PMI")}</p>`:"");
    set("down",usd(r.down));
    set("closing",p.closing===null?button("cash","Add estimate",null,"link"):usd(p.closing));
    set("credits",r.credits===0?"$0.00":usd(known(r.credits)?-r.credits:null));
    set("moving",usd(p.moving));
    set("cashTotals",line("Total upfront",usd(r.upfront),"total")+
      (known(p.cash)?line(r.savingsLeft<0?"Cash shortfall":"Savings left",usd(r.savingsLeft<0?-r.savingsLeft:r.savingsLeft),mark(r.savingsLeft)):"")+
      (r.issues.credit?`<p class="error">${r.issues.credit}</p>`:""));
  }
  const palette=["#16604f","#76ae98","#eba84c","#9a91c9"];
  function donut(r) {
    const groups=[["Housing",r.housing],["Living",r.byGroup.living],["Utilities",r.byGroup.utilities],["Debt",r.byGroup.debt]];
    let offset=0;
    const segments=groups.map(([,amount],i)=>{
      if (!amount || !r.spent) return "";
      const len=amount/r.spent*100;
      const gap=len===100?0:Math.min(.65,len*.18);
      const circle=`<circle cx="60" cy="60" r="51" pathLength="100" stroke="${palette[i]}"
        stroke-dasharray="${len-gap} 100" stroke-dashoffset="${-offset}" />`;
      offset+=len;
      return circle;
    }).join("");
    return `<div class="chart">
      <div class="ring"><svg viewBox="0 0 120 120" aria-hidden="true" fill="none" stroke-width="14">
        ${segments||'<circle cx="60" cy="60" r="51" stroke="#ebefec"/>'}</svg>
        <div class="ringtext"><strong>${simple(r.spent)}</strong>per month</div>
      </div>
      <div class="legend">${groups.map(([name,amount],i)=>line(`<i style="background:${palette[i]}"></i>${name}`,usd(amount))).join("")}</div>
    </div>`;
  }
  function budget(p,r) {
    const rows=[
      ["House","Home & loan",r.pi,"financing","Price, down payment and rate"],
      ["ShieldCheck","Taxes & insurance",H.add(r.tax.monthly,r.insurance),"taxes","Annual property costs"],
      ["Wallet","Take-home pay",r.takeHome,"income","Monthly net income"],
      ["ReceiptText","Other expenses",r.nonHousing,"expenses","Utilities, living costs and debt"]
    ];
    if (known(r.pi)&&r.extras===null) rows.splice(2,0,["Coins","Other housing costs",null,"extras","Check your monthly costs"]);
    const done=rows.filter(row=>known(row[2])).length;
    let body;
    if (!known(r.spent)) {
      body=`<div class="progress-title"><span>Budget setup</span><b>${done} of ${rows.length} complete</b></div>
        <div class="progress">${rows.map((row,i)=>`<i class="${i<done?"filled":""}"></i>`).join("")}</div>
        <div class="steps">${rows.map(([ico,name,amt,action,description],i)=>
          `<button type="button" class="step" data-action="${action}">
            <span class="tile tile${i%4}">${icon(ico,19)}</span>
            <span>${name}<small>${known(amt)?usd(amt)+" / mo":description}</small></span>
            ${icon(known(amt)?"CircleCheck":"ChevronRight",18)}
          </button>`).join("")}</div>`;
    } else {
      body=donut(r)+`<div class="lines ruled">
        ${line("Take-home pay",known(r.takeHome)?usd(r.takeHome):link("income","Add income"))}
        ${line("Monthly expenses",usd(-r.spent||0))}</div>`;
    }
    const foot=known(r.left)?`<div class="balance ${mark(r.left)}">${line(r.left<0?"Monthly shortfall":"Left each month",usd(r.left))}
      ${known(r.housingShare)?`<small>Housing takes ${num(r.housingShare,1)}% of take-home pay.</small>`:""}</div>`:
      `<div class="balance empty">${icon("Calculator",19)}<span>${known(r.spent)?"Add take-home pay":"Complete your budget"} to see what’s left each month.</span></div>`;
    const target=known(r.left)&&r.loan>0?button("target","Find a price for my budget","Calculator","btn stretch"):"";
    set("budget",body+foot+target);
  }
  function income() {
    const p=plan(),salary=p.incomeMode==="salary";
    const inputs=salary ? `<div class="grid">
      ${field("salary","Gross annual salary",{placeholder:"Before deductions"})}
      ${field("deductions","Monthly deductions",{placeholder:"From pay stub",hint:"Include federal and Illinois withholding, benefits and retirement."})}
      <div class="full subrow"><h3>Overtime</h3>
      ${toggle("otMode",[["fixed","Monthly pay"],["hours","Rate × hours"]],"Overtime method")}</div>
      ${p.otMode==="fixed"?field("overtime","Gross monthly overtime"):
        field("hourly","Base hourly wage")+field("multiplier","Overtime multiplier",{prefix:"",suffix:"×"})+
        field("hours","Average overtime hours",{prefix:"",suffix:"/ mo"})+
        `<div class="calcbox">Monthly overtime<strong>${slot("ot")}</strong></div>`}
      <div class="calcbox">Gross monthly pay<strong>${slot("gross")}</strong></div>
      ${field("other","Other monthly take-home pay")}</div>`:
      `<div class="grid">${field("net","Monthly take-home pay",{placeholder:"After deductions"})}
        ${field("other","Other monthly take-home pay")}
        <p class="tip full">Include overtime in your take-home pay. Enter only additional after-tax income in the second field.</p></div>`;
    return card("Income","Wallet",inputs+`<div class="tally single">${line("Total take-home pay",slot("takeHome"))}</div>`,
      toggle("incomeMode",[["salary","From salary"],["net","Take-home pay"]],"Income source"),"income");
  }
  const suggestions={
    utilities:["Electricity","Water & sewer","Natural gas","Internet","Trash"],
    living:["Groceries","Dining out","Gasoline","Hobbies","Dental & vision","Vehicle insurance","Health deductible","Savings"],
    debt:["Student loan","Credit card","Vehicle loan"]
  };
  function expenseSection(group,title) {
    const p=plan();
    const rows=p.expenses.map((item,i)=>item.group!==group?"":`<div class="expense ${item.enabled?"":"off"}">
      <input type="checkbox" aria-label="Include expense ${i+1}" data-include="${i}" ${item.enabled?"checked":""}>
      <input type="text" class="name" maxlength="64" data-name="${i}" aria-label="Expense name ${i+1}" value="${esc(item.name)}" placeholder="Expense name">
      ${field("row"+i,"Monthly amount for expense "+(i+1),{expense:true,index:i,placeholder:"Amount"})}
      ${button("remove","", "Trash2","iconbtn",`aria-label="Remove expense ${i+1}" data-index="${i}"`)}
    </div>`).join("");
    const chips=suggestions[group].filter(s=>!p.expenses.some(e=>e.group===group && e.name===s));
    return `<div class="category" id="group-${group}">
      <div class="subrow"><h3>${title}</h3>${slot(group,"sum")}</div>
      ${rows}<div class="chips">
      ${chips.map(s=>button("add",esc(s),"Plus","chip",`data-group="${group}" data-suggestion="${esc(s)}"`)).join("")}
      ${button("add","Custom","Plus","chip custom",`data-group="${group}"`)}
      </div></div>`;
  }
  function moneyPage() {
    const p=plan();
    const expenses=card("Monthly expenses","ReceiptText",`<p class="tip">Choose a suggestion or add a custom expense. Uncheck a row to exclude it. Count purchases just once if you also pay a credit card bill.</p>
      ${p.expenses.some(item=>item.enabled)?"":`<label class="check"><input type="checkbox" id="noExpenses" ${p.noExpenses?"checked":""}>I have no other monthly expenses.</label>`}
      ${Object.entries(H.groups).map(([g,title])=>expenseSection(g,title)).join("")}
      <div class="tally single">${line("Total excluding housing",slot("nonHousing"))}</div>`,"","expenses");
    return `<div class="columns"><div class="stack">${income()}${expenses}</div><div class="stack sticky">
      ${budgetCard()}${card("Housing","House",line("Monthly cost",slot("housing")),link("home","Edit"))}
      </div></div>`;
  }

  function summary(items) {
    return `<div class="stats">${items.map(([label,v])=>`<div><span>${label}</span><strong>${v}</strong></div>`).join("")}</div>`;
  }
  function curve(loan,ledger) {
    const n=ledger.rows.length;
    const points=[0,...ledger.rows.map((_,i)=>i+1)];
    const x=i=>i/n*700;
    const y=i=>i===0?5:5+160*(1-ledger.rows[i-1].balance/loan);
    const path=points.map(i=>(i?"L":"M")+x(i).toFixed(2)+" "+y(i).toFixed(2)).join(" ");
    return `<div class="plot"><div class="ylabels">${[loan,loan/2,0].map(v=>`<span>${simple(v)}</span>`).join("")}</div>
      <svg viewBox="0 0 700 170" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#80c7ad" stop-opacity=".52"/><stop offset="1" stop-color="#a4d5c2" stop-opacity=".09"/></linearGradient></defs>
        <path d="M0 5h700M0 85h700M0 165h700" stroke="#d6dfdc" stroke-dasharray="4 4"/>
        <path d="${path} L0 165 Z" fill="url(#fill)"/>
        <path d="${path}" fill="none" stroke="#17745c" stroke-width="3" vector-effect="non-scaling-stroke"/>
      </svg>
      <div class="xlabels"><span>Start</span><span>${time(Math.floor(n/2))}</span><span>${time(n)}</span></div>
    </div>`;
  }
  function loanPage() {
    const p=plan(),r=H.calculate(p),ledger=H.schedule(p,r);
    if (!ledger || !ledger.rows.length) {
      const message=r.loan===0?"This purchase is paid in cash. There is no loan to repay.":
        "Enter the home price, down payment, interest rate and loan term to see the repayment schedule.";
      return card("Loan schedule","ChartSpline",`<p>${message}</p>${button(r.extra===null&&known(r.pi)?"extras":"financing","Edit loan details","ArrowRight","btn primary")}`);
    }
    const baseline=r.extra?H.schedule(p,r,0):ledger;
    const savings=H.subtract(baseline.interest,ledger.interest);
    const principal=card("Loan balance","ChartSpline",curve(r.loan,ledger)+
      `<div class="tip space">The balance reaches zero after ${ledger.rows.length} payment${ledger.rows.length===1?"":"s"}. The last payment adjusts for rounding.</div>`,link("financing","Edit loan"));
    const start=card("First payment","Banknote",`<div class="lines">
      ${line("Regular principal",usd(r.firstPrincipal))}
      ${line("Interest",usd(r.firstInterest))}
      ${line("Extra principal",usd(r.extra))}
      ${line("Total to loan",usd(ledger.rows[0].payment),"total")}</div>
      ${r.extra?`<p class="tip">Extra payments save ${usd(savings)} in interest and shorten the term by ${time(baseline.rows.length-ledger.rows.length)}.</p>`:""}
      ${link("extra","Adjust extra principal")}`);
    const annual=period==="years";
    const detail=`<div class="scroll"><table><thead><tr>
      <th>${annual?"Year":"Month"}</th><th>Payments</th><th>Principal</th><th>Interest</th><th>Balance</th></tr></thead>
      <tbody>${ledger[period].map(row=>`<tr><th>${row.period}</th><td>${usd(row.payment)}</td><td>${usd(row.principal)}</td><td>${usd(row.interest)}</td><td>${usd(row.balance)}</td></tr>`).join("")}
      </tbody></table></div>`;
    return `<div class="stack">
      ${summary([["Original loan",usd(r.loan)],["Time to payoff",time(ledger.rows.length)],["Total interest",usd(ledger.interest)],["Total loan payments",usd(ledger.paid)]])}
      <div class="columns">${principal}${start}</div>
      ${card("Loan schedule","Rows3",detail,`<div class="actions">
        ${toggle("period",[["years","Yearly"],["rows","Monthly"]],"Schedule detail")}
        ${button("csv","Monthly CSV","Download")}</div>`,"schedule")}
    </div>`;
  }
  function comparison() {
    const columns=plans.map((p,i)=>{
      const r=H.calculate(p), s=H.schedule(p,r);
      return {i,p,r,s};
    });
    columns.unshift(...columns.splice(active,1));
    const rows=[
      ["Location",({p})=>locationName(p)],["Purchase price",({p})=>usd(p.price)],
      ["Down payment",({r})=>usd(r.down)],["Loan amount",({r})=>usd(r.loan)],
      ["Fixed rate",({p,r})=>r.loan===0?"—":pct(p.rate)],["Monthly principal & interest",({r})=>usd(r.pi)],
      ["Monthly property tax",({r})=>usd(r.tax.monthly)],["Monthly insurance",({r})=>usd(r.insurance)],
      ["Other housing costs",({r})=>usd(r.extras)],["Monthly housing",({r})=>usd(r.housing),true],
      ["Other monthly expenses",({r})=>usd(r.nonHousing)],["Monthly take-home pay",({r})=>usd(r.takeHome)],
      ["Left each month",({r})=>usd(r.left),true],["Cash needed upfront",({r})=>usd(r.upfront)],
      ["Savings after purchase",({r})=>usd(r.savingsLeft)],["Time to payoff",({s})=>time(s?.rows.length)],
      ["Total loan interest",({s})=>usd(s?.interest)]
    ];
    const table=`<div class="scroll compare"><table><thead><tr><th>Plan</th>
      ${columns.map(({p,i})=>`<th>${button("open",esc(p.name)+(i===active?icon("Check",15):icon("ArrowUpRight",15)),null,"link",`data-index="${i}"`)}</th>`).join("")}</tr></thead>
      <tbody>${rows.map(([label,fn,total])=>`<tr class="${total?"em":""}"><th>${label}</th>${columns.map(c=>`<td>${fn(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    return card("Compare plans","Columns2",
      `<p class="tip">${plans.length===1?"Duplicate this plan to test a different price, rate or down payment side by side.":"Your active plan appears first. Choose any plan name to edit it."} Dashes mark missing or inapplicable amounts.</p>` + table);
  }
  function showErrors(r) {
    for (const input of $$("input[data-key]")) {
      const key=input.dataset.key;
      const row=key.startsWith("row")?plan().expenses[Number(key.slice(3))]:null;
      const needsValue = row && row.enabled && row.amount===null;
      const issue = parseErrors.get(key) || (needsValue && touched.has(key)?"Enter an amount.":"") ||
        (r.issues[key] && (touched.has(key)||known(plan()[key])) ? r.issues[key] : "");
      const text=$("#error-"+key);
      text.hidden=!issue;
      text.textContent=issue;
      input.setAttribute("aria-invalid",String(Boolean(issue)));
      input.closest(".inputbox").classList.toggle("invalid",Boolean(issue));
    }
  }
  function update() {
    const p=plan(),r=H.calculate(p);
    if (page==="home") renderHero(p,r);
    if (page==="money") {
      for (const key of ["ot","gross","takeHome","housing","nonHousing"]) set(key,usd(r[key]));
      for (const key of Object.keys(H.groups)) set(key,usd(r.byGroup[key]));
    }
    if (page==="home"||page==="money") budget(p,r);
    const tryExample=page==="home"&&blank(p);
    if (Boolean($("#planActions [data-action='example']"))!==tryExample) $("#planActions").innerHTML=planActions();
    showErrors(r);
    if ($("#cashLive")) calculateCash();
  }
  function render(scroll=false) {
    closeMenu();
    const y=window.scrollY;
    parseErrors.clear();
    top();
    $("#page").innerHTML=({home:overview,money:moneyPage,loan:loanPage,compare:comparison})[page]();
    update();
    save();
    window.scrollTo(0,scroll?0:y);
  }
  function go(next,section,fieldKey) {
    if (next!==page || !section) {
      page=next;
      render(true);
    }
    if (section) {
      const target=$("#"+section);
      if (target) {
        target.scrollIntoView({block:"start"});
        const field=fieldKey ? $("#f-"+fieldKey) : target.querySelector("input,select,button");
        if (field) field.focus({preventScroll:true});
      }
    }
  }

  const modal=$("#modal");
  let onConfirm, cashDraft;
  const cashKeys=["closing","credit","assistance","moving","cash"];
  function dialog(title,body,submit,callback,destructive=false) {
    closeMenu();
    onConfirm=callback;
    modal.innerHTML=`<form id="modalForm" novalidate>
      <div class="heading"><h2 id="modalTitle">${title}</h2>
      ${button("cancel","","X","iconbtn",'aria-label="Close"')}</div>
      ${body}
      <p class="error" id="modalError" role="alert" hidden></p>
      <div class="actions end">${submit?button("cancel","Cancel")+`<button type="submit" class="btn ${destructive?"remove":"primary"}">${submit}</button>`:button("cancel","Done",null,"btn primary")}</div>
      </form>`;
    modal.showModal();
    const first=modal.querySelector("input");
    if (first) { first.focus(); first.select(); }
  }
  function dialogError(text) {
    $("#modalError").textContent=text;
    $("#modalError").hidden=false;
  }
  function setActive(index) {
    active=index;
    touched.clear();
    page="home";
    render(true);
  }
  function insertPlan(p) {
    if (plans.length>=H.maxPlans) return notice("Export and remove a plan before adding more.");
    p.name=uniqueName(p.name);
    plans.push(p);
    setActive(plans.length-1);
  }
  function nameDialog(action) {
    const p=plan(), renaming=action==="rename", copying=action==="duplicate";
    const title=renaming?"Rename plan":copying?"Duplicate plan":"New plan";
    const name=renaming?p.name:uniqueName(copying?p.name.slice(0,56)+" copy":"New home");
    if (!renaming&&plans.length>=H.maxPlans) return notice("Export and remove a plan before adding more.");
    dialog(title,`<label for="planName">Plan name</label><input type="text" id="planName" maxlength="64" value="${esc(name)}">
      ${copying?'<p>Changes to this copy will leave your original plan intact.</p>':
        renaming?"":`<label class="check"><input type="checkbox" id="copyIncome"> Copy income and expenses from ${esc(p.name)}</label>`}`,
      renaming?"Save name":"Create plan",()=>{
        const name=$("#planName").value.trim();
        if (!name) return dialogError("Enter a plan name.");
        if (uniqueName(name,renaming?active:-1)!==name) return dialogError("This name is taken. Choose another.");
        if (renaming) {
          p.name=name; modal.close(); render();
        } else {
          const next=copying?H.deepCopy(p):H.newPlan(name,$("#copyIncome").checked?p:null);
          next.name=name;
          modal.close();
          insertPlan(next);
        }
      });
  }
  function calculateCash() {
    const r=H.calculate(cashDraft);
    $("#cashLive").innerHTML=line("Down payment",usd(r.down))+line("Estimated cash to close",usd(r.atClosing))+
      line("Total with move-in costs",usd(r.upfront),"total")+line("Savings after purchase",usd(r.savingsLeft),mark(r.savingsLeft))+
      (r.issues.credit?`<p class="error">${r.issues.credit}</p>`:"");
  }
  function cashDialog() {
    cashDraft=H.deepCopy(plan());
    dialog("Upfront cash",`<div class="grid">
      ${field("closing","Closing costs & prepaids",{placeholder:"Before credits"})}
      ${field("credit","Seller & lender credits")}
      ${field("assistance","Confirmed assistance")}
      ${field("moving","Moving & initial repairs")}
      ${field("cash","Available savings",{placeholder:"Optional",wide:true})}</div>
      <p class="tip space">Include any agreed property tax credit once. Use the full down payment before deposits, and savings before paying them. Add payments on any assistance loan under debt.</p>
      <div id="cashLive" class="lines ruled"></div>`,"Save costs",()=>{
        if (cashKeys.some(k=>parseErrors.has(k))) return dialogError("Check the highlighted amounts.");
        if (H.calculate(cashDraft).issues.credit) return dialogError("Check the credits before saving.");
        if (["credit","assistance","moving"].some(k=>cashDraft[k]===null)) return dialogError("Enter 0 for any unused credits, assistance or moving costs.");
        for (const k of cashKeys) plan()[k]=cashDraft[k];
        modal.close(); save(); update();
      });
    calculateCash();
  }
  function paymentDetails() {
    const p=plan(),r=H.calculate(p);
    dialog("Monthly housing costs",`<div class="lines">
      ${line("Principal & interest",usd(r.pi))}
      ${line("Property tax",usd(r.tax.monthly))}
      ${line("Homeowners insurance",usd(r.insurance))}
      ${line("PITI subtotal",usd(r.piti),"total")}
      ${line("Mortgage insurance",usd(r.pmi))}
      ${line("HOA dues",usd(p.hoa))}
      ${line("Maintenance reserve",usd(p.maintenance))}
      ${line("Extra principal",usd(r.extra))}
      ${line("Total monthly housing",usd(r.housing),"total")}
      </div><p class="space tip">PITI includes principal, interest, property tax and homeowners insurance. This budget adds the other monthly costs shown above.</p>`);
  }
  function targetDialog() {
    const p=plan();
    const down=p.downUnit==="pct"?pct(p.down):usd(p.down);
    dialog("Find a purchase price",`<p class="tip">Choose the amount you want left each month after housing and other expenses. This estimate keeps your ${down} down payment, loan terms and all other monthly costs fixed.</p>
      <div class="space">${field("target","Target left each month",{placeholder:"Enter your goal"})}</div>
      <div id="targetLive" aria-live="polite"></div>
      <p class="space tip">This estimate uses your monthly budget alone. Check upfront cash separately and update property tax, insurance, PMI and fees for each home.</p>`,
      "Save as new plan",()=>{
        const input=$("#f-target");
        const result=H.targetPrice(p,H.parseInput(input.value,"target",p).value);
        if (!result?.price) return dialogError("Enter a target that leaves room for loan payments.");
        if (plans.length>=H.maxPlans) return dialogError("Export and remove a plan before adding more.");
        const next=H.deepCopy(p);
        next.price=result.price;
        next.name="Target at "+simple(result.price);
        modal.close();insertPlan(next);
      });
    modal.querySelector("button[type=submit]").disabled=true;
  }
  function updateTarget(input) {
    const parsed=H.parseInput(input.value,"target",plan());
    const result=H.targetPrice(plan(),parsed.value);
    const r=result?.result;
    const error=parsed.error||result?.reason;
    input.closest(".inputbox").classList.toggle("invalid",!!error);
    input.setAttribute("aria-invalid",String(!!error));
    $("#modalError").hidden=!error;
    if (error) dialogError(error);
    modal.querySelector("button[type=submit]").disabled=!r;
    $("#targetLive").innerHTML=r?`<div class="balance">
      ${line("Purchase price",simple(result.price))}
      </div><div class="lines space">
      ${line("Monthly housing",usd(r.housing))}
      ${line("Left each month",usd(r.left))}
      ${line("Down payment",usd(r.down))}
      ${line("Cash needed upfront",usd(r.upfront))}
      ${known(r.savingsLeft)?line(r.savingsLeft<0?"Cash shortfall":"Savings left",usd(Math.abs(r.savingsLeft)),mark(r.savingsLeft)):
        `<p class="tip">${r.issues.credit||"Add closing costs and available savings to check the cash required."}</p>`}
      </div>`:"";
  }
  function help() {
    dialog("How Hearth works",`<div class="help">
      <h3>Your files</h3>
      ${nativeMode?
        "<p>Hearth saves each plan to SQLite on this computer. File → Show data folder opens its location. The Backups folder keeps up to seven daily recovery copies, refreshed on a normal quit. File → Import recovery copy adds the saved plans without replacing your current ones.</p><p>To move plans between computers or from the browser version, use File → Export backup on the original device and File → Import plans here. The database and JSON backups are unencrypted. Only reference links open a browser.</p>":
        "<p>Plans save in this browser when storage is available. Moving the HTML file, using private browsing or clearing browser data may hide or erase them. Use File → Export backup to save all plans or move them to another device. Backup files contain unencrypted financial data.</p>"}
      <h3>Fixed-rate loan</h3>
      <p>Hearth subtracts your down payment, then amortizes the loan using the annual interest rate divided by 12. A zero-rate loan divides evenly over its term. Monthly interest uses the opening balance. The last payment clears any rounding difference.</p>
      <p>Monthly housing includes principal and interest, property tax, homeowners insurance, mortgage insurance, HOA dues, maintenance and extra principal. Enter insurance premiums separately. Extra principal shortens the loan schedule. Other costs stay at the amounts you enter.</p>
      <h3>Illinois property taxes</h3>
      <p>Use the parcel’s annual bill or multiply its taxable EAV by the aggregate local rate. Taxable EAV is equalized assessed value minus eligible exemptions, down to zero. A county name identifies your plan. Rates vary by taxing district.</p>
      <p>Enter the current full-year bill or verify your expected assessment and exemptions with the county. Monthly estimates set aside one twelfth of annual costs.</p>
      <h3>Monthly and upfront budgets</h3>
      <p>Find a price for my budget calculates the highest whole-dollar price that meets your monthly target under the current assumptions. Percentage down payments scale with the price. Check local costs and available cash before relying on a price estimate.</p>
      <p>Income uses actual take-home pay or gross monthly pay less your deductions. Enter 0 to confirm none. Unanswered items show a dash. Upfront cash adds moving costs to the down payment and closing costs after credits. Figures are planning estimates.</p>
      <div class="resources">
      ${outside(refs.rate,"Illinois property tax rates")}
      ${outside(refs.eav,"Illinois tax calculation, page 42")}
      ${outside(refs.loan,"Illinois mortgage calculator")}
      ${outside(refs.cfpb,"CFPB Loan Estimate guide")}
      </div></div>`);
  }
  async function nativeCommand(command,args) {
    try { return await desktop.invoke(command,args); }
    catch (error) { notice(String(error)); }
  }
  async function download(filename,data,type) {
    if (nativeMode) {
      const kind=type==="application/json"?"backup":"schedule";
      if (await nativeCommand("export_file",{filename,data,kind})) notice("File saved.");
      return;
    }
    const a=document.createElement("a");
    const url=URL.createObjectURL(new Blob([data],{type}));
    a.href=url; a.download=filename;
    document.body.append(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  function scheduleCSV() {
    const ledger=H.schedule(plan());
    if (!ledger) return;
    const rows=ledger.rows.map(r=>[r.period,...[r.payment,r.principal,r.interest,r.balance].map(n=>n.toFixed(2))].join(","));
    download("Hearth-loan.csv",["Month,Payment,Principal,Interest,Balance",...rows].join("\r\n"),"text/csv;charset=utf-8");
  }
  $("#openBackup").addEventListener("change",async e=>{
    const file=e.target.files[0];
    if (!file) return;
    e.target.value="";
    if (file.size>5000000) return notice("Choose a backup smaller than 5 MB.");
    try { reviewImport(await file.text()); }
    catch { notice("Could not read that backup."); }
  });
  async function chooseImport(automatic=false) {
    if (!nativeMode) return $("#openBackup").click();
    const text=await nativeCommand("import_backup",{automatic});
    if (typeof text==="string") reviewImport(text);
  }
  function reviewImport(text) {
    try {
      pendingImport=H.readBackup(text);
      const n=pendingImport.plans.length;
      const emptyStart=nativeMode&&plans.length===1&&
        JSON.stringify(plans[0])===JSON.stringify(H.newPlan("My home budget"));
      if (!emptyStart && plans.length+n>H.maxPlans) throw Error("There is room for "+(H.maxPlans-plans.length)+" more plans. Export and remove unused plans first.");
      dialog("Import plans",`<p>Add ${n} plan${n===1?"":"s"} from this backup? Existing plans stay unchanged. Matching names get a number.</p>
        <ul>${pendingImport.plans.map(p=>`<li>${esc(p.name)}</li>`).join("")}</ul>`,"Import",()=>{
          if (emptyStart) plans=[];
          const next=plans.length+pendingImport.active;
          for (const p of pendingImport.plans) { p.name=uniqueName(p.name); plans.push(p); }
          modal.close(); setActive(next); notice("Backup imported.");
        });
    } catch (err) { dialog("Could not import",`<p>${esc(err.message)}</p>`); }
  }
  function paper() {
    const p=plan(), r=H.calculate(p), s=H.schedule(p,r);
    const printBlock=(label,rows)=>`<section><h2>${label}</h2>${rows.map(([name,amt])=>line(name,typeof amt==="string"?amt:usd(amt))).join("")}</section>`;
    $("#paper").innerHTML=`<h1>${esc(p.name)}</h1><p>Hearth &nbsp; / &nbsp; ${locationName(p)} &nbsp; / &nbsp; ${new Date().toLocaleDateString("en-US")}</p>
      ${summary([["Monthly housing",usd(r.housing)],["Monthly spending",usd(r.spent)],["Left per month",usd(r.left)],["Upfront cash",usd(r.upfront)]])}
      <div class="papergrid"><div>
      ${printBlock("Home & loan",[["Purchase price",p.price],["Down payment",r.down],["Loan amount",r.loan],["Rate",r.loan===0?"—":pct(p.rate)],["Payoff",time(s?.rows.length)],["Total interest",s?.interest]])}
      ${printBlock("Monthly housing",[["Principal & interest",r.pi],["Illinois property tax",r.tax.monthly],["Home insurance",r.insurance],["Mortgage insurance",r.pmi],["HOA dues",p.hoa],["Maintenance",p.maintenance],["Extra principal",r.extra]])}
      ${p.taxMode==="eav"?printBlock("Illinois assessment",[["EAV",p.eav],["Exemptions",p.exemptions],["Local rate",pct(p.localRate)],["Annual tax",r.tax.annual]]):""}
      ${printBlock("Upfront cash",[["Down payment",r.down],["Closing costs",p.closing],["Credits and assistance",r.credits],["Cash to close",r.atClosing],["Moving and repairs",p.moving],["Available savings",p.cash],["Savings left",r.savingsLeft]])}
      </div><div>
      ${printBlock("Monthly income",p.incomeMode==="salary"?[["Gross pay",r.gross],["Deductions",p.deductions],["Other net income",p.other],["Take-home pay",r.takeHome]]:[["Net pay",p.net],["Other net income",p.other],["Take-home pay",r.takeHome]])}
      ${Object.entries(H.groups).map(([key,label])=>printBlock(label,p.expenses.filter(x=>x.enabled&&x.group===key).map(x=>[esc(x.name||"Unnamed expense"),x.amount]).concat([["Subtotal",r.byGroup[key]]]))).join("")}
      ${printBlock("Monthly budget",[["Take-home pay",r.takeHome],["Housing",r.housing],["Other expenses",r.nonHousing],["Left each month",r.left]])}
      </div></div><p>Estimates in USD. A dash indicates an unknown or inapplicable amount.</p>`;
  }
  window.addEventListener("beforeprint",paper);

  function toggleMode(key,value) {
    const p=plan();
    if (key==="period") {
      period=value;
      render();
      $("#schedule").scrollIntoView({block:"start"});
      return;
    }
    if (p[key]===value) return;
    if (key==="downUnit" && p.down) {
      const r=H.calculate(p);
      if (!known(r.share)) return notice("Enter a valid price and down payment first.");
      p.down=value==="pct"?Number(r.share.toFixed(8)):r.down;
    }
    p[key]=value;
    render();
    const selected=$(`[data-toggle="${key}"][data-value="${value}"]`);
    if (selected) selected.focus({preventScroll:true});
  }
  function act(action,el) {
    const p=plan();
    const i=Number(el.dataset.index);
    switch (action) {
      case "cancel": modal.close(); break;
      case "home": case "money": case "loan": go(action);break;
      case "financing": {
        const r=H.calculate(p);
        go("home","financing",["price","down","rate","years"].find(k=>r.issues[k])||"price");break;
      }
      case "taxes": go("home","taxes",p.insurance===null?"insurance":p.taxMode==="bill"?"tax":"eav");break;
      case "extras": go("home","extras","pmi");break;
      case "extra": go("home","extras","extra");break;
      case "income": go("money","income",p.incomeMode==="net"?"net":p.salary===null?"salary":"deductions");break;
      case "expenses": go("money","expenses");break;
      case "new": case "duplicate": case "rename": nameDialog(action);break;
      case "delete": {
        const only=plans.length===1;
        dialog(only?"Clear plan?":"Delete plan?",`<p>This removes all entries in <b>${esc(p.name)}</b>. You can recover them only from a backup.</p>`,
          only?"Clear plan":"Delete plan",()=>{
            plans.splice(active,1);
            if (!plans.length) plans.push(H.newPlan("My home budget"));
            modal.close(); setActive(Math.max(0,active-1));
          },true);
        break;
      }
      case "open":setActive(i);break;
      case "example":
        if (plans.length>=H.maxPlans) return notice("Export and remove a plan before adding more.");
        insertPlan(example());notice("Fictional example added as a separate plan.");break;
      case "add":{
        if (p.expenses.length>=H.maxRows) return notice("This plan already has 200 expense rows.");
        const {group,suggestion=""}=el.dataset;
        const index=p.expenses.length;
        p.expenses.push({group,name:suggestion,amount:null,enabled:true});
        p.noExpenses=false;
        render();
        const input=suggestion?$("#f-row"+index):$(`[data-name="${index}"]`);
        input.focus(); input.scrollIntoView({block:"nearest"});break;
      }
      case "remove":{
        const item=p.expenses[i];
        const remove=()=>{
          p.expenses.splice(i,1);
          for (const k of touched) if (k.startsWith("row")) touched.delete(k);
          render();
        };
        if (!item.amount) remove();
        else dialog("Remove expense?",`<p>Remove ${esc(item.name||"this expense")} (${usd(item.amount)} per month)?</p>`,"Remove",()=>{modal.close();remove();},true);
        break;
      }
      case "backup":download("Hearth-"+new Date().toLocaleDateString("sv-SE")+".hearth.json",H.backup(plans,active),"application/json");break;
      case "import":chooseImport();break;
      case "auto":chooseImport(true);break;
      case "folder":nativeCommand("show_data_folder");break;
      case "resource":nativeCommand("open_resource",{resource:el.dataset.resource});break;
      case "retry":desktopStore.retry();break;
      case "csv":scheduleCSV();break;
      case "cash":cashDialog();break;
      case "target":targetDialog();break;
      case "details":paymentDetails();break;
      case "print":
        paper();
        if (nativeMode && /Mac/.test(navigator.platform)) nativeCommand("print_summary");
        else window.print();
        break;
      case "help":help();break;
    }
  }
  document.addEventListener("click",e=>{
    const el=e.target.closest("button");
    if (el?.dataset.menu) {
      const id=el.dataset.menu, opening=openMenu!==id;
      closeMenu();
      if (opening) {openMenu=id;$("#"+id).hidden=false;el.setAttribute("aria-expanded","true");}
      return;
    }
    closeMenu();
    if (!el) return;
    const {action,page:next,toggle,value}=el.dataset;
    if (next) go(next);
    else if (toggle) toggleMode(toggle,value);
    else if (action) act(action,el);
  });
  modal.addEventListener("submit",e=>{
    e.preventDefault();
    if (onConfirm) onConfirm();
  });
  modal.addEventListener("close",()=>{
    for (const k of cashKeys) parseErrors.delete(k);
    cashDraft=null;
    modal.innerHTML="";
  });
  document.addEventListener("keydown",e=>{
    if (e.key==="Escape"&&openMenu) closeMenu(true);
    if (e.key==="Enter"&&e.target.matches("input")&&!modal.open) e.target.blur();
  });
  document.addEventListener("focusin",e=>{
    if (openMenu&&!e.target.closest(".pop")) closeMenu();
    if (e.target.matches("input[data-key]")&&!parseErrors.has(e.target.dataset.key)) {
      e.target.value=e.target.value.replace(/,/g,"");
      e.target.select();
    }
  });
  document.addEventListener("input",e=>{
    const input=e.target;
    const {key,name}=input.dataset;
    const p=plan();
    if (name!==undefined) {
      p.expenses[Number(name)].name=input.value; save(); return;
    }
    if (!key) return;
    if (key==="target") return updateTarget(input);
    const row=key.startsWith("row");
    const isCash=cashKeys.includes(key);
    const target=isCash?cashDraft:p;
    const parsed=H.parseInput(input.value,key,p);
    touched.add(key);
    if (parsed.error) parseErrors.set(key,parsed.error); else parseErrors.delete(key);
    if (row) target.expenses[Number(key.slice(3))].amount=parsed.value??null;
    else target[key]=parsed.value??null;
    if (!isCash) save();
    update();
  });
  document.addEventListener("focusout",e=>{
    const input=e.target,key=input.dataset.key;
    if (!key || parseErrors.has(key)) return;
    if (key==="target") {
      const parsed=H.parseInput(input.value,key,plan());
      if (known(parsed.value)) input.value=num(parsed.value);
      return;
    }
    const p=plan(),source=cashKeys.includes(key)?cashDraft:p;
    if (!source) return;
    const n=key.startsWith("row")?p.expenses[Number(key.slice(3))]?.amount:source[key];
    input.value=num(n,H.limits(key,p)[1]);
  });
  document.addEventListener("change",e=>{
    const el=e.target,p=plan();
    if (el.id==="county") {
      p.county=el.value; save(); update();
    } else if (el.id==="noExpenses") {
      p.noExpenses=el.checked; save(); update();
    } else if (el.dataset.include!==undefined) {
      p.expenses[Number(el.dataset.include)].enabled=el.checked;
      p.noExpenses=false;
      render();
    }
  });
  if (nativeMode) startDesktop();
  else { load(); render(true); }
})();
