// Vérifie que le détail de chaque chiffre de « Mon mois » retombe exactement sur le chiffre affiché.
// Usage : servir le dossier (python3 -m http.server 8766), puis : node tests/detail-check.cjs chemin/vers/foyer.json
const { chromium } = require('playwright'); const fs=require('fs'); const D=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
(async()=>{ const b=await chromium.launch(); const p=await b.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message)); await p.route(/gstatic\.com/, r=>r.abort());
 await p.goto('http://localhost:8766/index.html'); await p.waitForSelector('#main'); await p.waitForTimeout(800);
 const r = await p.evaluate((D)=>{ F = F || { S:null }; state.hid='audit'; state.user={uid:D.household.members[0]}; state.meta={...state.meta, ...D.household}; state.payments={}; state.deposits={}; state.lines=D.lines;
  const fails=[]; let n=0;
  for(const start of [null,{sav:20000,debt:0},{sav:0,debt:1500}]){ state.meta.start=start; yearCache.k=''; modeCache.k=''; serreCache.k='';
   for(let off=0; off<=11; off++){ const MP=monthPlan(off); const scopes=['tout',...MP.accounts.map(a=>a.key)];
    scopes.forEach(sc=>{ const T=moisTotals(MP,sc); ['inc','pay','side','rest'].forEach(k=>{ const G=moisDetail(MP,sc,k); n++;
      const tot = k==='rest' ? G[0]?.v ?? 0 : sum(G,g=>g.v); if(Math.abs(tot-T[k])>1.5) fails.push(`${MP.MI.key} +${off} ${sc} ${k}: détail ${Math.round(tot)} ≠ case ${Math.round(T[k])}`);
      G.forEach(g=>{ n++; if(k!=='rest' && Math.abs(sum(g.items,x=>x.v)-g.v)>1.5) fails.push(`${sc} ${k} ${g.t}: lignes ${Math.round(sum(g.items,x=>x.v))} ≠ groupe ${Math.round(g.v)}`); }); }); }); } }
  return {n,fails};
 }, D);
 console.log(`${r.n} vérifications du détail, ${r.fails.length} échec(s)`); r.fails.slice(0,20).forEach(f=>console.log(' ✗ '+f)); if(errs.length) console.log(errs); await b.close(); })();
