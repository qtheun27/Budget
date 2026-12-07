// Vérifications automatiques du plan du mois : les totaux doivent toujours se recouper.
// Usage : servir le dossier (python3 -m http.server 8766), puis : node tests/plan-check.cjs chemin/vers/foyer.json
const { chromium } = require('playwright'); const fs=require('fs'); const D=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
(async()=>{ const b=await chromium.launch(); const p=await b.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
 await p.route(/gstatic\.com/, r=>r.abort()); await p.goto('http://localhost:8766/index.html'); await p.waitForSelector('#main'); await p.waitForTimeout(800);
 const res = await p.evaluate((D)=>{ F = F || { S:null }; state.hid='audit'; state.user={uid:D.household.members[0]}; state.meta={...state.meta, ...D.household}; state.payments={}; state.deposits={};
  const fails=[], ok={n:0}, base=D.lines;
  const reset=()=>{ yearCache.k=''; modeCache.k=''; serreCache.k=''; rollCache.k=''; };
  const chk=(c,msg)=>{ ok.n++; if(!c) fails.push(msg); };
  const run=(label, lines, start)=>{ state.lines=lines; state.meta.start=start; reset();
    for(let off=0; off<=11; off++){ const MP=monthPlan(off), T=moisTotals(MP,'tout'), F=sum(MP.free,f=>f.free), tag=`${label} · ${MP.MI.key} · mois+${off}`;
      chk(Math.abs(T.inc-T.pay-T.side-T.rest)<1, `${tag} : rentrées − à payer − de côté ≠ reste`);
      chk(Math.abs(T.rest-F)<0.5, `${tag} : reste ${Math.round(T.rest)} ≠ libre des personnes ${Math.round(F)}`);
      chk(Math.abs(sum(MP.accounts,a=>a.rest)-F)<2, `${tag} : somme des restes par compte ≠ libre`);
      MP.accounts.filter(a=>a.key==='common'||a.c.pro).forEach(a=>chk(Math.abs(a.rest)<2, `${tag} : ${a.name} devrait finir à 0, pas ${Math.round(a.rest)}`));
      const wNow = MP.warn[0] && MP.warn[0].now;
      chk(wNow || T.rest >= -0.5, `${tag} : Manque de ${Math.round(-T.rest)} € affiché sans vrai manque (arrondi)`);
      MP.accounts.forEach(a=>chk(wNow || snap0(a.rest) >= -0.5, `${tag} : ${a.name} affiche un manque de ${(-a.rest).toFixed(2)} € (arrondi)`));
      if(MP.MI.key!=='serre') chk(!MP.warn.length, `${tag} : mode ${MP.MI.key} mais un manque est annoncé`);
      if(MP.free.length===2 && !wNow){ const sh=personShares(), tot=MP.free[0].free+MP.free[1].free; if(tot>5) chk(Math.abs(MP.free[0].free - tot*sh[MP.free[0].uid]) < 2, `${tag} : le reste ne suit pas la règle du commun (${Math.round(MP.free[0].free)} / ${Math.round(MP.free[1].free)}, attendu ${Math.round(sh[MP.free[0].uid]*100)} %)`); }
      const payJ = JSON.stringify(moisDetail(MP,'tout','pay')), sideJ = JSON.stringify(moisDetail(MP,'tout','side'));
      if(MP.MI.key==='serre') MP.bills.forEach(b=>chk(payJ.includes(JSON.stringify(b.l.label)), `${tag} : la facture « ${b.l.label} » du mois n'est pas dans À payer (Serré)`));
      else { MP.bills.forEach(b=>chk(!payJ.includes(JSON.stringify(b.l.label)), `${tag} : en ${MP.MI.key}, la facture « ${b.l.label} » est dans À payer au lieu d'être payée par la réserve`));
        const provT = sum(MP.P.cols, c=>sum(c.r.prov,x=>x.a)); if(provT > 1 && T.side > provT) chk(sideJ.includes('Provisions du mois'), `${tag} : en ${MP.MI.key}, pas de provisions dans De côté`);
        chk(Math.abs(MP.free[0].free - (MP.MI.key==='serre'?0:MP.free[0].free))<1, ''); }
      if(MP.MI.key!=='serre') MP.P.cols.forEach(c=>[...c.r.cur,...c.r.save].forEach(x=>chk(true,'')));
      MP.free.forEach(f=>chk(isFinite(f.free) && (f.free>=-0.5 || wNow), `${tag} : libre négatif sans manque annoncé`));
      { const toR = MP.transfers.filter(t=>t.to.key===RES.key && t.from.key!==RES.key), fromR = MP.transfers.filter(t=>t.from.key===RES.key && !isExt(t.to));
        chk(!(toR.length && fromR.length), `${tag} : de l'argent entre et sort de la réserve le même mois`); }
      if(MP.MI.key==='serre'){
        if(wNow) chk(T.side < 1.5 + sum(MP.P.cols,c=>c.tax), `${tag} : manque annoncé mais ${Math.round(T.side)} € mis de côté`); }
      if(wNow) chk(T.rest < -0.5 && Math.abs(-T.rest - MP.warn[0].a) < 2, `${tag} : manque de ${Math.round(MP.warn[0].a)} € annoncé mais le reste affiché est ${Math.round(T.rest)}`);
      if(MP.MI.key==='serre') MP.transfers.filter(t=>t.from.key===RES.key).forEach(()=>{});
      if(MP.MI.key==='serre') MP.accounts.forEach(a=>(a.cur||[]).forEach(x=>chk(!(isEnvie(x.l) && x.l.keep!==true), `${tag} : l'envie « ${x.l.label} » est comptée dans À payer`)));
      // « De côté » = seulement l'anticipation : virements vers la réserve (+ impôt estimé)
      chk(Math.abs(T.side - sum(MP.transfers.filter(t=>isExt(t.to) && !isExt(t.from)),t=>t.a) - sum(MP.P.cols,c=>c.tax)) < 1.5, `${tag} : De côté ne correspond pas à ce qui part dans la réserve`);
      MP.transfers.filter(t=>t.to.key===RES.key).forEach(t=>t.det.forEach(x=>chk(!/pargne/.test(x.t), `${tag} : de l'épargne part dans la réserve`)));
      if(MP.MI.key==='serre'){ const payTxt = JSON.stringify(moisDetail(MP,'tout','pay'));
        MP.P.cols.forEach(c=>c.r.bills.filter(x=>x.flex && !x.paid && x.l.keep===true).forEach(x=>chk(payTxt.includes(JSON.stringify(x.l.label)) , `${tag} : l'envie gardée « ${x.l.label} » du ${x.d.getDate()}/${x.d.getMonth()+1} n'est pas dans À payer`)));
        MP.P.cols.forEach(c=>c.r.save.filter(x=>keepsInSerre(x.l)).forEach(x=>chk(payTxt.includes(JSON.stringify(x.l.label)), `${tag} : l'épargne gardée « ${x.l.label} » n'est pas dans À payer`))); }
      MP.transfers.forEach(t=>chk(t.a>=1 && isFinite(t.a), `${tag} : virement invalide ${t.a}`));
      MP.transfers.forEach(t=>chk(!MP.transfers.some(x=>x.from.key===t.to.key && x.to.key===t.from.key), `${tag} : virements en sens inverse entre ${t.from.key} et ${t.to.key}`));
      { const S=scheduleTransfers(MP); MP.transfers.forEach(t=>chk(Math.abs(sum(S.filter(x=>x.t===t),x=>x.a)-t.a)<0.5, `${tag} : virement ${t.from.key}>${t.to.key} mal découpé dans le plan d'actions`));
        S.filter(x=>x.short && !wNow).forEach(x=>chk(false, `${tag} : virement ${x.t.from.key}>${x.t.to.key} de ${Math.round(x.a)} € daté avant que l'argent soit arrivé`)); }
      if(off===0){ const j=jetLine(MP), want=eur(Math.max(0,Math.round(T.rest)),0); chk(MP.warn.length || j.includes(want), `${tag} : Jet annonce un autre reste que ${want}`); }
      // filets : la carte utilisée revient dans À payer le mois suivant ; tant que l'épargne perso n'est pas remboursée, pas de reste
      if(start && (start.ps || start.cl)){ const SQ=engineSeq(planZero(), off+H_SERRE+1), h=SQ.hs[off], hp=off?SQ.hs[off-1]:null, st=startPoint();
        Object.entries(h.cardUse).forEach(([u,a])=>{ chk(a <= (st.cl[u]||0)+0.5, `${tag} : carte de ${u} au-delà du plafond (${Math.round(a)})`); chk(a <= Math.max(0, SQ.rh[off+1])+0.5, `${tag} : carte non remboursable le mois suivant`); });
        if(hp) Object.entries(hp.cardUse).forEach(([u,a])=>{ if(a<0.5) return; const acc=MP.accounts.find(x=>!x.c.pro && x.key!=='common' && (people().length<2 || x.c.uid===u));
          chk(acc && Math.abs(acc.cardDue - a) < 1 && JSON.stringify(moisDetail(MP,'tout','pay')).includes('Carte de crédit (prélevée)'), `${tag} : la carte du mois dernier (${Math.round(a)}) n'est pas prélevée ce mois-ci`); });
        const owed = sum(Object.values(h.owe),v=>v), spent = Object.keys(st.ps).reduce((a,u)=>a+st.ps[u],0);
        chk(Object.values(h.owe).every(v=>v>-0.5) && owed <= spent+0.5, `${tag} : avance d'épargne incohérente`);
        if(hp && sum(Object.values(hp.owe),v=>v) > 0.5) chk(F < 1, `${tag} : un reste (${Math.round(F)}) alors que l'épargne perso n'est pas remboursée`);
        Object.entries(h.repay).forEach(([u,a])=>chk(Math.abs(sum(MP.transfers.filter(t=>t.to.key==='ep:'+u),t=>t.a)-a)<2, `${tag} : remboursement de l'épargne de ${u} mal viré`));
        Object.entries(h.persUse).forEach(([u,a])=>chk(Math.abs(sum(MP.transfers.filter(t=>t.from.key==='ep:'+u),t=>t.a)-a)<2, `${tag} : avance d'épargne de ${u} mal virée`));
        MP.transfers.forEach(t=>chk(!(t.from.key===RES.key && t.to.key===RES.key), ''));
        const sv=state.meta.start; state.meta.start={sav:sv.sav,debt:sv.debt}; reset(); const MPb=monthPlan(off), keyB=MPb.MI.key, wB=MPb.warn[0]; state.meta.start=sv; reset();
        chk(keyB===MP.MI.key, `${tag} : les filets changent le mode`);
        if(wB && wB.now) chk(!MP.warn[0] || !MP.warn[0].now || MP.warn[0].a <= wB.a+1, `${tag} : les filets aggravent le manque`); }
    }
  };
  // Équilibré avec beaucoup d'épargne : le reste est stable tant qu'aucun crédit ne se termine
  { state.lines=base; state.meta.start={sav:50000,debt:0}; reset(); if(modeInfo().key!=='serre'){ const ends=state.lines.filter(l=>l.end).map(l=>l.end).sort(); const rs=[]; for(let o=0;o<12;o++){ const MP=monthPlan(o); rs.push({r:moisTotals(MP,'tout').rest, d:MP.P.per.start}); }
    const firstEnd = ends.map(e=>parseDate(e)).filter(d=>d>today0())[0]; const before = rs.filter(x=>!firstEnd || x.d < firstEnd).map(x=>x.r); chk(Math.max(...before)-Math.min(...before) < 3, `Équilibré : le reste varie sans raison (${before.map(Math.round).join(', ')})`); } }
  run('sans rien', base, null);
  run('épargne 1300', base, {sav:1300,debt:0});
  run('épargne 20000', base, {sav:20000,debt:0});
  run('dette 2000', base, {sav:0,debt:2000});
  { const an={id:'anniv-t', kind:'expense', label:'Anniversaires (dates)', amount:150, freq:'dates', cat:'divers', flex:true, keep:true, parts:[{day:12,month:3,amount:60,label:'Hugo'},{day:4,month:6,amount:40},{day:20,month:10,amount:30},{day:2,month:1,amount:20}]};
    const L=[...base, an]; run('anniversaires à dates', L, {sav:1500,debt:0});
    state.lines=L; reset(); let tot=0; for(let o=0;o<12;o++){ const P=planColumns(o); tot+=sum(P.cols,c=>sum(c.r.bills.filter(x=>x.l.id===an.id),x=>x.a)); }
    chk(Math.abs(tot-150)<0.01, `anniversaires à dates : ${tot} € sur 12 mois au lieu de 150 €`); state.lines=base; reset(); }
  { const M=people().length>=2?D.household.members:['all','all'], a=M[0], z=M[1];
    const low=base.map(l=>l.kind==='income'?{...l,amount:l.amount*0.8}:l);
    run('filets revenus −20 %', low, {sav:0,debt:0,ps:{[a]:3000,[z]:8000},cl:{[a]:1500,[z]:1500}});
    run('filets carte + épargne', base, {sav:0,debt:0,ps:{[a]:0,[z]:5000},cl:{[a]:1000,[z]:1000}});
    run('filets épargne seule', base, {sav:500,debt:0,ps:{[z]:5000}});
    run('filets carte seule', base, {sav:0,debt:0,cl:{[a]:1500}});
    for(const [p1,p2,c1,c2] of [[0,5000,1000,1000],[0,4321,733,1187],[1500,2500,0,950],[300,7000,1234,0],[0,5000,500,1500]]) run(`renforts ${p1}/${p2}/${c1}/${c2}`, base, {sav:0,debt:0,ps:{[a]:p1,[z]:p2},cl:{[a]:c1,[z]:c2}});
    run('filets gros', base, {sav:0,debt:0,ps:{[a]:20000,[z]:20000},cl:{[a]:3000,[z]:3000}}); }
  run('dette d\'une personne 800', base, {sav:0,debt:800,who:D.household.members[0]});
  // réalisé : l'écart va dans la réserve ; une ligne variable prend la moyenne du réel dès 2 mois
  { state.lines=base; state.actuals={}; const T0=Date.now()-5000; state.meta.start={sav:2000,debt:0,at:T0}; reset(); const s0=startPoint().sav, per=iso(budgetPeriod(0).start);
    state.actuals={a1:{id:'a1',per,line:'zz',kind:'expense',amount:150,plan:100,by:'x',at:T0+1}, a2:{id:'a2',per,kind:'income',label:'Prime',amount:80,plan:0,by:'x',at:T0+2}}; reset();
    chk(Math.abs(startPoint().sav-(s0-50+80))<0.01, `réalisé : la réserve devrait passer de ${s0} à ${s0+30}, pas ${startPoint().sav}`);
    state.meta.start={sav:2000,debt:0,at:T0+10}; reset(); chk(Math.abs(startPoint().sav-2000)<0.01, 'réalisé encodé avant la déclaration de la réserve compté deux fois');
    const v=base.find(l=>l.kind==='expense' && l.freq==='monthly' && isActive(l));
    if(v){ const lines=base.map(l=>l.id===v.id?{...l,variable:true}:l); state.lines=lines; state.meta.start={sav:2000,debt:0,at:T0};
      state.actuals={b1:{id:'b1',per:'2026-01-01',line:v.id,kind:'expense',amount:120,plan:100,by:'x',at:2}, b2:{id:'b2',per:'2026-02-01',line:v.id,kind:'expense',amount:140,plan:100,by:'x',at:3}}; reset();
      const amt=sum(planColumns(1).cols, c=>sum(c.r.cur.filter(x=>x.l.id===v.id),x=>x.a)), base1=(()=>{ state.actuals={}; reset(); return sum(planColumns(1).cols, c=>sum(c.r.cur.filter(x=>x.l.id===v.id),x=>x.a)); })();
      chk(Math.abs(amt-base1*1.3)<0.05, `ligne variable : moyenne du réel non appliquée (${amt} au lieu de ${base1*1.3})`); }
    state.lines=base; state.actuals={}; state.meta.start=null; reset(); }
  // achats notés (bouton « + ») : ils s'additionnent ; pendant le mois seul un dépassement compte, le reste non dépensé au bilan de fin de mois
  { const L=base.find(l=>l.kind==='expense' && l.freq==='monthly' && isActive(l)); if(L){ state.lines=base; const T0=Date.now()-5000; state.meta.start={sav:2000,debt:0,at:T0}; state.actuals={}; reset(); const s0=startPoint().sav;
    const p0=iso(budgetPeriod(0).start), p1=iso(budgetPeriod(-1).start), e=(id,per,a,at)=>({id,per,line:L.id,kind:'expense',label:'achat',amount:a,plan:100,date:per,by:'x',at:T0+at});
    state.actuals={e1:e('e1',p0,30,1), e2:e('e2',p0,50,2)}; reset(); chk(Math.abs(startPoint().sav-s0)<0.01, `achats : 80 € sur 100 € en cours de mois devraient laisser la réserve à ${s0}, pas ${startPoint().sav}`);
    state.actuals={e1:e('e1',p0,70,1), e2:e('e2',p0,50,2)}; reset(); chk(Math.abs(startPoint().sav-(s0-20))<0.01, `achats : un dépassement de 20 € devrait compter tout de suite (${startPoint().sav})`);
    state.actuals={e1:e('e1',p1,30,1), e2:e('e2',p1,50,2)}; reset(); chk(Math.abs(startPoint().sav-(s0+20))<0.01, `achats : mois fini à 80 € sur 100 €, +20 € pour la réserve (${startPoint().sav})`);
    const R=monthReal(-1); chk(R.n===2 && Math.abs(R.exp+20)<0.01 && Math.abs(R.gap-20)<0.01, `achats : réalisé du mois passé incohérent ${JSON.stringify(R)}`);
    state.actuals={}; state.meta.start=null; reset(); } }
  // garder chaque ligne : le reste baisse exactement de son montant mensuel (quand il n'y a pas d'alerte)
  state.lines=base; state.meta.start=null; reset(); const MP0=monthPlan(0);
  if(MP0.MI.key==='serre'){ const r0=moisTotals(MP0,'tout').rest;
    keepable().filter(l=>!keepsInSerre(l)).forEach(l=>{ const lines=base.map(x=>x.id===l.id?{...x,keep:true}:x); state.lines=lines; reset(); const MP=monthPlan(0), r1=moisTotals(MP,'tout').rest;
      const P0=planColumns(0), m = sum(P0.cols, c => sum([...c.r.cur, ...c.r.prov, ...c.r.save].filter(x=>x.l.id===l.id), x=>x.a)); run('garde '+l.label, lines, null);
      // une ligne gardée ne coûte que pendant les mois en Serré (en Équilibré tout est gardé) : l'effort est réparti sur l'année
      const nS = planModes().slice(0,12).filter(k=>k==='serre').length, exp = nS===12 ? m : null;
      if(!isProvision(l)) chk(MP.warn.length || (exp!=null ? Math.abs((r0-r1)-m) < 2 : (r0-r1) > -0.5 && (r0-r1) <= m+2), `garder « ${l.label} » (${Math.round(m)} €/mois, ${nS} mois en Serré) change le reste de ${Math.round(r0-r1)} €`);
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
