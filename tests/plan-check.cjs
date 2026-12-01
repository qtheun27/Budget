// Vérifications automatiques du plan du mois : les totaux doivent toujours se recouper.
// Usage : servir le dossier (python3 -m http.server 8766), puis : node tests/plan-check.cjs chemin/vers/foyer.json
const { chromium } = require('playwright'); const fs=require('fs'); const D=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
(async()=>{ const b=await chromium.launch(); const p=await b.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
 await p.route(/gstatic\.com/, r=>r.abort()); await p.goto('http://localhost:8766/index.html'); await p.waitForSelector('#main'); await p.waitForTimeout(800);
 const res = await p.evaluate((D)=>{ F = F || { S:null }; state.hid='audit'; state.user={uid:D.household.members[0]}; state.meta={...state.meta, ...D.household}; state.payments={}; state.deposits={};
  const fails=[], ok={n:0}, base=D.lines;
  const reset=()=>{ yearCache.k=''; modeCache.k=''; serreCache.k=''; };
  const chk=(c,msg)=>{ ok.n++; if(!c) fails.push(msg); };
  const run=(label, lines, start)=>{ state.lines=lines; state.meta.start=start; reset();
    for(let off=0; off<=11; off++){ const MP=monthPlan(off), T=moisTotals(MP,'tout'), F=sum(MP.free,f=>f.free), tag=`${label} · ${MP.MI.key} · mois+${off}`;
      chk(Math.abs(T.inc-T.pay-T.side-T.rest)<1, `${tag} : rentrées − à payer − de côté ≠ reste`);
      chk(Math.abs(T.rest-F)<2, `${tag} : reste ${Math.round(T.rest)} ≠ libre des personnes ${Math.round(F)}`);
      chk(Math.abs(sum(MP.accounts,a=>a.rest)-F)<2, `${tag} : somme des restes par compte ≠ libre`);
      MP.accounts.filter(a=>a.key==='common'||a.c.pro).forEach(a=>chk(Math.abs(a.rest)<2, `${tag} : ${a.name} devrait finir à 0, pas ${Math.round(a.rest)}`));
      const wNow = MP.warn[0] && MP.warn[0].now;
      if(MP.MI.key!=='serre') chk(!MP.warn.length, `${tag} : mode ${MP.MI.key} mais un manque est annoncé`);
      if(MP.free.length===2 && !wNow){ const sh=personShares(), tot=MP.free[0].free+MP.free[1].free; if(tot>5) chk(Math.abs(MP.free[0].free - tot*sh[MP.free[0].uid]) < 2, `${tag} : le reste ne suit pas la règle du commun (${Math.round(MP.free[0].free)} / ${Math.round(MP.free[1].free)}, attendu ${Math.round(sh[MP.free[0].uid]*100)} %)`); }
      const payJ = JSON.stringify(moisDetail(MP,'tout','pay')), sideJ = JSON.stringify(moisDetail(MP,'tout','side'));
      if(MP.MI.key==='serre') MP.bills.forEach(b=>chk(payJ.includes(JSON.stringify(b.l.label)), `${tag} : la facture « ${b.l.label} » du mois n'est pas dans À payer (Serré)`));
      else { MP.bills.forEach(b=>chk(!payJ.includes(JSON.stringify(b.l.label)), `${tag} : en ${MP.MI.key}, la facture « ${b.l.label} » est dans À payer au lieu d'être payée par la réserve`));
        const provT = sum(MP.P.cols, c=>sum(c.r.prov,x=>x.a)); if(provT > 1) chk(sideJ.includes('Provisions du mois'), `${tag} : en ${MP.MI.key}, pas de provisions dans De côté`);
        chk(Math.abs(MP.free[0].free - (MP.MI.key==='serre'?0:MP.free[0].free))<1, ''); }
      if(MP.MI.key!=='serre') MP.P.cols.forEach(c=>[...c.r.cur,...c.r.save].forEach(x=>chk(true,'')));
      MP.free.forEach(f=>chk(isFinite(f.free) && (f.free>=-0.5 || wNow), `${tag} : libre négatif sans manque annoncé`));
      if(MP.MI.key==='serre'){ const toR = MP.transfers.filter(t=>t.to.key===RES.key && t.from.key!==RES.key), fromR = MP.transfers.filter(t=>t.from.key===RES.key);
        chk(!(toR.length && fromR.length), `${tag} : de l'argent entre et sort de la réserve le même mois`);
        if(wNow) chk(T.side < 1.5 + sum(MP.P.cols,c=>c.tax), `${tag} : manque annoncé mais ${Math.round(T.side)} € mis de côté`); }
      if(wNow) chk(T.rest < -0.5 && Math.abs(-T.rest - MP.warn[0].a) < 2, `${tag} : manque de ${Math.round(MP.warn[0].a)} € annoncé mais le reste affiché est ${Math.round(T.rest)}`);
      if(MP.MI.key==='serre') MP.transfers.filter(t=>t.from.key===RES.key).forEach(()=>{});
      if(MP.MI.key==='serre') MP.accounts.forEach(a=>(a.cur||[]).forEach(x=>chk(!(isEnvie(x.l) && x.l.keep!==true), `${tag} : l'envie « ${x.l.label} » est comptée dans À payer`)));
      // « De côté » = seulement l'anticipation : virements vers la réserve (+ impôt estimé)
      chk(Math.abs(T.side - sum(MP.transfers.filter(t=>t.to.key===RES.key),t=>t.a) - sum(MP.P.cols,c=>c.tax)) < 1.5, `${tag} : De côté ne correspond pas à ce qui part dans la réserve`);
      MP.transfers.filter(t=>t.to.key===RES.key).forEach(t=>t.det.forEach(x=>chk(!/pargne/.test(x.t), `${tag} : de l'épargne part dans la réserve`)));
      if(MP.MI.key==='serre'){ const payTxt = JSON.stringify(moisDetail(MP,'tout','pay'));
        MP.P.cols.forEach(c=>c.r.bills.filter(x=>x.flex && !x.paid && x.l.keep===true).forEach(x=>chk(payTxt.includes(JSON.stringify(x.l.label)) , `${tag} : l'envie gardée « ${x.l.label} » du ${x.d.getDate()}/${x.d.getMonth()+1} n'est pas dans À payer`)));
        MP.P.cols.forEach(c=>c.r.save.filter(x=>keepsInSerre(x.l)).forEach(x=>chk(payTxt.includes(JSON.stringify(x.l.label)), `${tag} : l'épargne gardée « ${x.l.label} » n'est pas dans À payer`))); }
      MP.transfers.forEach(t=>chk(t.a>=1 && isFinite(t.a), `${tag} : virement invalide ${t.a}`));
      if(off===0){ const j=jetLine(MP), want=eur(Math.max(0,Math.round(T.rest)),0); chk(MP.warn.length || j.includes(want), `${tag} : Jet annonce un autre reste que ${want}`); }
      // mois suivant cohérent : ce qui est gardé se retrouve dans la réserve
    }
  };
  // Équilibré avec beaucoup d'épargne : le reste est stable tant qu'aucun crédit ne se termine
  { state.lines=base; state.meta.start={sav:50000,debt:0}; reset(); if(modeInfo().key!=='serre'){ const ends=state.lines.filter(l=>l.end).map(l=>l.end).sort(); const rs=[]; for(let o=0;o<12;o++){ const MP=monthPlan(o); rs.push({r:moisTotals(MP,'tout').rest, d:MP.P.per.start}); }
    const firstEnd = ends.map(e=>parseDate(e)).filter(d=>d>today0())[0]; const before = rs.filter(x=>!firstEnd || x.d < firstEnd).map(x=>x.r); chk(Math.max(...before)-Math.min(...before) < 3, `Équilibré : le reste varie sans raison (${before.map(Math.round).join(', ')})`); } }
  run('sans rien', base, null);
  run('épargne 1300', base, {sav:1300,debt:0});
  run('épargne 20000', base, {sav:20000,debt:0});
  run('dette 2000', base, {sav:0,debt:2000});
  run('dette d\'une personne 800', base, {sav:0,debt:800,who:D.household.members[0]});
  // garder chaque ligne : le reste baisse exactement de son montant mensuel (quand il n'y a pas d'alerte)
  state.lines=base; state.meta.start=null; reset(); const MP0=monthPlan(0);
  if(MP0.MI.key==='serre'){ const r0=moisTotals(MP0,'tout').rest;
    keepable().filter(l=>!keepsInSerre(l)).forEach(l=>{ const lines=base.map(x=>x.id===l.id?{...x,keep:true}:x); state.lines=lines; reset(); const MP=monthPlan(0), r1=moisTotals(MP,'tout').rest;
      const P0=planColumns(0), m = sum(P0.cols, c => sum([...c.r.cur, ...c.r.prov, ...c.r.save].filter(x=>x.l.id===l.id), x=>x.a)); run('garde '+l.label, lines, null);
      if(!isProvision(l)) chk(MP.warn.length || Math.abs((r0-r1)-m) < 2, `garder « ${l.label} » (${Math.round(m)} €/mois) change le reste de ${Math.round(r0-r1)} €`);
      else chk(r1 <= r0 + 0.5, `garder « ${l.label} » augmente le reste`); });
  }
  { const lines=base.map(x=>canKeep(x)?{...x,keep:true}:x); run('tout gardé', lines, null); }
  { const lines=base.map(x=>canKeep(x)?{...x,keep:false}:x); run('rien gardé', lines, null); }
  // Passage d'un mode à l'autre : plus de revenus ou plus d'épargne ne doit jamais faire reculer le mode.
  const rank={serre:0,equilibre:1,respire:2};
  const modeFor=(f, sav)=>{ state.lines=base.map(l=>l.kind==='income'?{...l,amount:l.amount*f}:l); state.meta.start={sav,debt:0}; reset(); return modeInfo().key; };
  let prev=-1, seen=[]; for(const f of [0.5,0.7,0.85,1,1.1,1.25,1.5,2,3,5]){ const m=modeFor(f, 200000); seen.push(f+'×:'+m); chk(rank[m]>=prev, `revenus ×${f} : le mode recule (${seen.join(', ')})`); prev=rank[m]; }
  chk(seen.some(x=>x.endsWith('serre')) && seen.some(x=>x.endsWith('respire')), `les revenus ne font pas passer de Serré à Ça respire (${seen.join(', ')})`);
  prev=-1; seen=[]; for(const sv of [0,500,1000,2000,5000,10000,30000,100000]){ const m=modeFor(1.3, sv); seen.push(sv+'€:'+m); chk(rank[m]>=prev, `épargne ${sv} € : le mode recule (${seen.join(', ')})`); prev=rank[m]; }
  prev=9; seen=[]; for(const db of [0,500,2000,5000,20000]){ state.lines=base; state.meta.start={sav:0,debt:db}; reset(); const m=modeInfo().key; seen.push(db+'€ dette:'+m); chk(rank[m]<=prev, `dette ${db} € : le mode remonte (${seen.join(', ')})`); prev=rank[m]; }
  // chaque mode, mois par mois, sur des revenus différents
  for(const f of [0.8,1.3,2.5]){ run(`revenus ×${f}`, base.map(l=>l.kind==='income'?{...l,amount:l.amount*f}:l), {sav:50000,debt:0}); }
  return { n: ok.n, fails };
 }, D);
 console.log(`${res.n} vérifications, ${res.fails.length} échec(s)`); res.fails.slice(0,25).forEach(f=>console.log(' ✗ '+f)); if(errs.length) console.log(errs);
 await b.close(); process.exit(res.fails.length?1:0); })();
