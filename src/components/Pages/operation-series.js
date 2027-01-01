// Shared staff workspace for Field Companion and the main website. All durable
// state, including the timer, comes from the authenticated event service.
import { mountBriefingMap } from './round-briefing-map.js';
import { defaultObjectives, isPlaytestMode, layoutModes, objectivePoints, resolveLayoutMode, validObjectives } from './skirmesh-layouts.js';
import { SKIRMESH_ROUND_MISSIONS } from './skirmesh-round-rules.js';
import { cashLabel, cashMeters, heistCash, heistTotals, roundCash } from './heist-cash.js';
const layoutId=r=>resolveLayoutMode(r.modeId,r.title);
const playtests=layoutModes.filter(mode=>isPlaytestMode(mode.id));
const playtest=r=>playtests.find(mode=>mode.id===layoutId(r));
const skirmeshMode=r=>SKIRMESH_ROUND_MISSIONS.find(m=>m.id===layoutId(r));
const getawayId='heist-last-getaway';
const mapHint=id=>id===getawayId?'Confirm the four starting bags. Map edits do not move readers in Skirmesh.':isPlaytestMode(id)?'Box playtest · Staff score manually. No automated missions or patches.':
  'Check the objective locations before the briefing. Only verified Skirmesh actions count toward missions.';
const playerOutcome={camo:'Camo wins',solid:'Solid wins',both_win:'Both teams win',both_loss:'Both teams lose'};
const sides = {camo:'Camo',solid:'Solid',draw:'Draw',skip:'Skipped'};
const phases = {planned:'Planned',live:'Live',finished:'Final',cancelled:'Cancelled'};
const views = {events:'Event desk',rounds:'Event round controls',hivefall:'Hivefall controls',history:'Series history'};
const seriesTV = 'https://app.usairsoftfield.com/operation-series-tv.html';
const heistDemo = seriesTV+'?demo=1&event=countdown-heist';
const heistLogo = 'https://app.usairsoftfield.com/assets/series/countdown-heist.png';
const isHeist = item=>item?.format==='heist';
// Previously played heists have no jackpot draw. Keep their saved scoring rules.
const cashEvent = item=>isHeist(item)&&Number.isInteger(item.jackpotJob);
const lastJob = 5;
// A cash finale has its own layout. Never submit it as a mission or a regular game.
const eventLayout=(plan,i,round=plan.rounds[i])=>isHeist(plan) && plan.date===heistDate && i===lastJob &&
  round.title==='The Last Getaway' && !round.modeId ? getawayId : layoutId(round);
function getawayLocations(round) {
  const positions=round.briefingMap?.objectives ?? defaultObjectives(getawayId);
  if(!validObjectives(positions,getawayId))return '<small>Check the saved locations on the briefing map.</small>';
  const [a,b,c,d,west,east,...starts]=objectivePoints(positions).map(point=>e(point.name));
  return '<small><strong>Bank all game · $10,000</strong> A · Camo at '+a+' / B · Solid at '+b+'</small>'+
    '<small><strong>Extraction at 5:00 left · $20,000</strong> C · Camo at '+c+' / D · Solid at '+d+'</small>'+
    '<small><strong>Release at 5:00 left</strong> E · Bag 05 at '+west+' / F · Bag 06 at '+east+'</small>'+
    '<small><strong>Opening bags</strong> '+starts.map((name,i)=>'0'+(i+1)+' · '+name).join(' / ')+'</small>';
}
const tvDisclosure = 'Anyone with the TV link can see the event name and date, current and past round names, clock, points, results and all-time series wins and draws. During a map briefing, viewers also see objectives and map drawings. Staff notes and referee briefings stay private.';
const heistDisclosure = 'Anyone with the TV link can see the event, jobs, clock, results and vault totals. Barracks TV hides balances from 5:00 left in the Getaway until you confirm the event winner or draw. Map briefings show objectives and drawings. Staff notes, briefing text, slip numbers and the jackpot schedule stay private.';
const priorRules = 'Jobs 1–5 award 2 points each. The finale awards 4. Draws split the points equally. Skipped jobs score zero. The crew with the most event points wins the day.';
const cashRules = 'The crew with the most cash in its vault wins the day. Equal vaults are a draw. Skipped jobs pay nothing.';
const heistNotes = (text='')=>text.replace(priorRules,cashRules);
const heistBrief = (text='')=>text.replace('one three-point case','one case worth three packets');
function eventNotes(item) {
  const text=cashEvent(item)?heistNotes(item.notes):item.notes;
  if (isHeist(item) && item.date===heistDate && ['planned','live'].includes(item.status) &&
      text===templates.heist().notes.replace('Jobs 1–5 use A and B for the Blue Conexes and C and D for field readers. For the finale, follow its own map.',
        'A = Blue Conex 1, B = Blue Conex 2, C = Field 1, D = Field 2.')) return templates.heist().notes;
  return text;
}
// Some Jan 1 plans were saved before the packet count changed. Only adapt
// the original Job 4 text for staff, leaving custom briefings and history alone.
const previousSplitBriefing = 'Four caches contain six tagged packets each. Carry one to your crew’s Blue Conex. A is Camo, B is Solid. Scan and hand it to the ref. Set it down on a hit. Each accepted delivery counts once. Packet 24 counts as three only in the referee tally. The higher tally wins. Ties draw. If all 24 arrive early, hunt hidden cash until the horn.';
const previousGetawayBriefing='Four bags start at neutral sites. Take one visible bag. Set it down on a hit. Either crew can recover it. A handoff at your bank pays $10,000 all game. With 5:00 left, two more bags appear, one per Blue Conex, and the special extraction opens for $20,000 per bag. One handoff per ID. Slips and any gold bar go to your bank only. Unbanked bags score zero. No win bonus. The crew with the most total event cash wins.';
function scheduledBriefing(item,r) {
  if (item.rounds[lastJob]===r && (item.status==='planned'||item.status==='live') && !r.result &&
      r.briefing===previousGetawayBriefing && eventLayout(item,lastJob)===getawayId) {
    return templates.heist().rounds[lastJob].briefing;
  }
  if (isHeist(item) && item.date===heistDate && (item.status==='planned'||item.status==='live') &&
      item.rounds[3]===r && !r.result && r.title==='Split the Score' &&
      r.modeId==='skirmesh-dead-drop' && r.briefing===previousSplitBriefing) {
    return templates.heist().rounds[3].briefing;
  }
  return r.briefing;
}
const briefFor = (item,r)=>cashEvent(item)?heistBrief(scheduledBriefing(item,r)):scheduledBriefing(item,r);
const formatDay = new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const eventDate = item => formatDay.format(new Date(item.date+'T12:00:00Z'));
const escapeText = text => String(text??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const e = escapeText;
const blankRound = (title='',briefing='',points=1) => ({title,minutes:25,briefing,points});
const emptyPlan = () => ({title:'',date:'',notes:'',rounds:[blankRound()]});
const heistDate = '2027-01-01';
const heistJob = (title,modeId,briefing) => ({...blankRound(title,briefing,0),modeId});
const templates = {
  heist:()=>({format:'heist',title:'The Countdown Heist',date:heistDate,
    notes:'9 AM – 3 PM Pacific in Anderson, CA. HK Army raffle prize – Hostile Boogie Man Hi-Capa airsoft pistol. Camo is yellow. Solid is blue. Jobs 1–5 use A and B for the Blue Conexes and C and D for field readers. For the finale, follow its own map. Secure one safe per crew. Eight numbered cash packs per round. Hide the one gold bar only in the secret round picked by the desk. It pays $5,000 once at a crew bank before the horn, never double at extraction. Carry one item, drop on a hit. Skirmesh scores do not convert to cash. '+cashRules,
    rounds:[
      heistJob('Secure the Routes','skirmesh-gridlock',
        'Capture and hold both Blue Conexes and Field 1 and 2. All four are equal. Help teammates finish captures. Only steady lights earn hold points. Highest Skirmesh control score at 25 minutes wins. Equal scores draw. Hand numbered cash to your bank ref.'),
      heistJob('Crack the Vault','skirmesh-shield-down',
        'Hold A, B and C. At 10:00 left, freeze relays. The crew with more steady relays attacks. Break ties by control score. If still tied, draw. Attackers may engage only the linked target at D on the ref call. Confirmed break before the horn wins. Otherwise defenders win. Safes are never targets.'),
      heistJob('The Counter-Heist','skirmesh-vault-shift',
        'Capture either Blue Conex to take one RAID bundle while your color is steady. Scan at your crew rack and leave it there. C is Camo, D is Solid. Either crew can steal from the open racks. Only a confirmed deposit moves credit. Drop carried loot if hit. Highest Unique Loot score wins. Ties draw. The safes stay protected.'),
      heistJob('Split the Score','skirmesh-dead-drop',
        'Two caches each hold four tagged cash packets. Carry one to your crew’s Blue Conex. A is Camo, B is Solid. Scan and hand it to the ref. Set it down on a hit. Each accepted delivery counts once. Packet 24 counts as three only in the referee tally. The higher tally wins. Ties draw. If all eight arrive early, hunt hidden cash until the horn.'),
      heistJob('Beat the Lockdown','skirmesh-ghost-run',
        'Players vote on direction before setup. Both crews run the winning route, C to D or D to C. A tie goes C to D. Use the same band at entry, both different Blue Conexes in either order and exit. Finish within 20 minutes and before the horn. Hits do not reset the clock. Re-enter for another attempt. The crew with more confirmed finishes wins. Equal totals draw.'),
      {...blankRound('The Last Getaway',
        '15 minutes. Bags 01–04 start at G–J. Carry one visible bag. If hit, drop it where you fell. Either crew can recover it. Bank any bag all game for $10,000 at A (Camo) or B (Solid). With 5:00 left, release bags 05 and 06 at the Blue Conexes (E and F). Open extraction for $20,000 per bag at C (Camo) or D (Solid). Scan once at your crew’s reader and give the bag to the ref. Retire each accepted bag. Slips and the gold bar go to bank refs only. Bags in play at the horn pay zero. No win bonus. Most event cash wins.',0),minutes:15},
    ]}),
  cold:()=>({title:'Operation Cold Start',date:'',notes:'Track time advantages in the round notes. Confirm the overall winner after the finale.',
    rounds:[blankRound('Bottle Domination'),blankRound('Power Struggle','The winning team gets a 15-second advantage in the finale. A draw gives neither team an advantage.'),
      blankRound('Cold Start finale','Check the time advantages from earlier rounds before starting.')] }),
  hive:()=>({title:'Operation Hivefall',date:'',notes:'First team to three sectors wins. Use the Hivefall controls for the sector display.',
    rounds:Array.from({length:5},(_,i)=>blankRound('Sector '+(i+1)))}),
};
// Show the new Job 5 title on saved Jan 1 plans without rewriting any event.
function staffEvent(item) {
  if (!isHeist(item) || item.date!==heistDate || !['planned','live'].includes(item.status)) return item;
  const job=item.rounds[4];
  if (!job || job.modeId!=='skirmesh-ghost-run' || job.title!=='Player’s Choice Job') return item;
  const rounds=item.rounds.slice();
  rounds[4]={...job,title:templates.heist().rounds[4].title};
  return {...item,rounds};
}
function planOf(item) {
  const {title,date,notes}=item;
  return {title,date,notes:isHeist(item)?heistNotes(eventNotes(item)):notes,...(isHeist(item)?{format:'heist'}:{}),
    rounds:item.rounds.map(r=>{
      const {title,minutes,points,modeId,briefingMap}=r;
      const briefing=isHeist(item)?heistBrief(scheduledBriefing(item,r)):r.briefing;
      return {title,minutes,points,briefing,modeId,briefingMap};
    })};
}
function tally(item) {
  if(cashEvent(item))return heistTotals(item.rounds);
  const totals={camo:0,solid:0};
  for(const r of item.rounds) {
    if (r.result==='camo'||r.result==='solid') totals[r.result]+=r.points;
    else if (isHeist(item)&&r.result==='draw') {
      totals.camo+=r.points/2;
      totals.solid+=r.points/2;
    }
  }
  return totals;
}
const leader=score=>score.camo===score.solid?'draw':score.camo>score.solid?'camo':'solid';
const cashSummary=totals=>'Camo '+cashLabel(totals.camo)+' · Solid '+cashLabel(totals.solid);
const jobPay=(item,i)=>cashEvent(item)?(i===lastJob?'Bag deposits + side loot':'$25,000 mission + side loot'):pts(item.rounds[i].points);
const lootWinner=loot=>leader({camo:heistCash(loot.camo),solid:heistCash(loot.solid)});
const lootSummary=loot=>['camo','solid'].map(side=>{
  const bags=loot[side];
  return sides[side]+' '+cashLabel(heistCash(bags))+' ('+bags.bank+' banked, '+bags.extract+' extracted)';
}).join(' · ');
const byDate=(a,b)=>a.date.localeCompare(b.date)||a.title.localeCompare(b.title);
const isHistory = item=>item.status==='finished'||item.status==='cancelled';
const untouched = item=>item.rounds.every(round=>!round.result&&!round.startedAt);
const unit = (n,label)=>n+' '+label+(n===1?'':'s');
const pts = n=>n?unit(n,'pt'):'Unscored';
const two = n=>String(n).padStart(2,'0');
const clock = seconds=>two(Math.floor(seconds/60))+':'+two(seconds%60);
const button=(action,text,kind='',attrs='')=>'<button type="button" class="ops-btn '+kind+'" data-op="'+action+'" '+attrs+'>'+e(text)+'</button>';
const group=(...buttons)=>'<div class="ops-actions">'+buttons.join('')+'</div>';
const indexAttr=i=>'data-index="'+i+'"';
const notes=value=>value?'<p class="ops-notes">'+e(value)+'</p>':'';
const previewLink='<a class="ops-btn" href="'+e(heistDemo)+'" target="_blank" rel="noopener noreferrer">Preview Heist TV</a>';
const heistButton=()=>button('template','Countdown Heist','ops-gold','data-value="heist"');
function heistBanner(useTemplate) {
  return '<section class="ops-heist" aria-label="The Countdown Heist"><img src="'+heistLogo+'" alt="The Countdown Heist">'+
    '<div><strong>'+(useTemplate?eventDate({date:heistDate})+' · 9 AM – 3 PM':'9 AM – 3 PM · Five Skirmesh jobs + cash finale')+'</strong>'+
    '<small>Preview with sample scores. The live TV stays unchanged.</small><br>'+
    '<a class="ops-prize-link" href="/assets/series/heist-jan1-2027.jpg" target="_blank" rel="noopener noreferrer">Event poster · Sponsored by HK Army</a></div>'+
    group(useTemplate?heistButton():'',previewLink)+'</section>';
}
function scoreStrip(totals,series=false) {
  return '<div class="ops-score" aria-label="'+(series?'Series wins':'Event points')+'">'+
    ['camo','solid'].map(side=>'<div class="ops-'+side+'"><div><b>'+sides[side]+'</b><span>'+
      (series?'Event wins':'Event points')+'</span></div><strong>'+totals[side]+'</strong></div>').join('')+'</div>';
}
function hero(label,title,detail,action,photo,heist=false) {
  return '<div class="ops-hero'+(heist?' ops-heist-hero':'')+'"><img src="'+e(heist?heistLogo:photo)+'" alt=""><div><div class="ops-kicker">'+e(label)+
    '</div><h2>'+e(title)+'</h2><p>'+e(detail)+'</p>'+(action||'')+'</div></div>';
}
function hivefallTools(links) {
  const tools=[['hivefall','Open sector and winner desk'],['tv','Barracks TV with sectors'],['hivefallTV','Hivefall TV without sectors']];
  return '<section class="ops-block ops-tools"><h2>Operation Hivefall</h2><p>Use the sector board to mark captures and reveal the winners. Record round results separately in Event round controls.</p>'+
    group(...tools.filter(([key])=>links[key]).map(([key,label])=>'<a class="ops-btn" href="'+e(links[key])+
    '" target="_blank" rel="noopener noreferrer">'+label+'</a>'))+'</section>';
}
function television(item,otherLive,url=seriesTV,heist=false) {
  const onAir=item?.onAir===true;
  const live=item?.status==='live';
  const control=(mode,label,kind='')=>button('broadcast',label,kind,'data-id="'+e(item.id)+'" data-value="'+mode+'"');
  const link=(href,label)=>'<a class="ops-btn" href="'+e(href)+'" target="_blank" rel="noopener noreferrer">'+label+'</a>';
  const help=onAir?(live?'The public display follows the clock and results.':'The final result stays public for up to 60 minutes after the event ends.'):
    live?'Start TV to share this event publicly.':otherLive?'Select the live event to start TV.':'Activate an event, then choose Start TV to share it publicly.';
  return '<section class="ops-block ops-broadcast" aria-label="Operation Series TV"><div class="ops-flex"><h3>Operation Series TV</h3>'+
    '<span class="ops-air" data-on-air="'+onAir+'">'+(onAir?'On air':'Off')+'</span></div>'+
    '<p>'+(item?'<strong>'+e(item.title)+'</strong> · ':'')+help+'</p>'+
    group(onAir?control('stop','Stop TV','ops-primary'):live?control('start','Start TV','ops-primary'):'',
      onAir&&live?control('replay','Replay intro'):'',link(url,'Open TV'),heist?previewLink:link(url+'?demo=1','Local demo'))+
    '<small>Both links open in new tabs without changing the broadcast. The local demo uses sample scores.</small></section>';
}
function empty(photo,hasHistory) {
  return hero('USAW  /  Event planning',hasHistory?'Plan your next operation':'Plan your first operation','Set the round order, run the clock and track Camo vs. Solid.',
    button('new','New event','ops-primary'),photo)+
    '<section class="ops-block"><h3>Start with a series format</h3><p>Choose a starting point, then edit the rounds and pick a field date.</p>'+
    heistBanner(true)+'<div class="ops-formats">'+[['cold','Cold Start','Three rounds with a deciding finale'],['hive','Hivefall','Five sectors · First to three']].map(([key,title,detail])=>
      '<button type="button" data-op="template" data-value="'+key+'"><strong>'+title+'</strong><span>'+detail+'</span></button>').join('')+'</div></section>';
}
function listEvents(items,selected,history) {
  if (!items.length) return '';
  return '<section class="ops-block"><h3>'+(history?'Past events':'Event schedule')+'</h3><ul class="ops-list">'+items.map(item=>{
    const score=tally(item);
    const outcome=item.status==='finished'? (item.winner==='draw'?'Draw':sides[item.winner]+' won')+' · '+
      (cashEvent(item)?cashSummary(score):score.camo+' – '+score.solid):phases[item.status];
    return '<li><button type="button" data-op="open" data-id="'+e(item.id)+'" '+(selected===item.id?'aria-current="true"':'')+'><span><strong>'+e(item.title)+
      '</strong><small>'+eventDate(item)+' · '+unit(item.rounds.length,'round')+'</small></span><b>'+outcome+'</b></button></li>';
  }).join('')+'</ul></section>';
}
function historyScreen(events,photo) {
  const finals=events.filter(ev=>ev.status==='finished');
  const wins=side=>finals.filter(ev=>ev.winner===side).length;
  return hero('USAW  /  Series history','Series standings',
    finals.length?unit(finals.length,'completed event')+' · '+unit(wins('draw'),'draw')+' · Scores listed Camo first':'Completed events will appear here after you confirm a winner or draw.',
    '',photo)+scoreStrip({camo:wins('camo'),solid:wins('solid')},true)+listEvents(events,null,true);
}
function roundList(item,current,controls=false) {
  return '<section class="ops-block"><h3>Round order</h3><ol class="ops-rows">'+item.rounds.map((r,i)=>{
    const finale=isHeist(item)&&i===lastJob;
    const actions=controls && item.status==='live' && r.result && !r.playerResult && !finale?button('correct','Correct','ops-link',indexAttr(i)+' aria-label="Correct result for round '+(i+1)+'"'):'';
    const now=i===current && item.status==='live';
    return '<li '+(now?'aria-current="step"':'')+'><span class="ops-number">'+two(i+1)+'</span><div class="ops-line">'+
      '<strong>'+e(r.title)+'</strong><small>'+r.minutes+' min · '+jobPay(item,i)+'</small>'+
      (cashEvent(item)&&r.result?'<small>Job total · '+cashSummary(roundCash(r,i))+'</small>':'')+
      (cashEvent(item)&&r.stash?'<small>'+e(stashSummary(r.stash))+'</small>':'')+
      (finale&&r.loot?'<small>Getaway bags · '+e(lootSummary(r.loot))+'</small>':'')+
      (playtest(r)?'<small>Box playtest · '+e(playtest(r).name)+'</small>':'')+
      (skirmeshMode(r)?'<small>Skirmesh · '+e(skirmeshMode(r).name)+'</small>':'')+
      (r.playerResult&&r.credit?'<small>'+playerOutcome[r.playerResult]+' · '+r.credit.saved+' of '+(r.credit.camo+r.credit.solid)+' player records saved</small>':'')+
      (r.briefing?'<details><summary>Briefing</summary>'+notes(briefFor(item,r))+
        (finale && !r.result && ['planned','live'].includes(item.status) && eventLayout(item,i)===getawayId?getawayLocations(r):'')+'</details>':'')+'</div>'+
      '<div class="ops-outcome">'+(r.result?'<b data-side="'+r.result+'">'+sides[r.result]+'</b>':now?'<b>'+(r.startedAt?'Current':'Next')+'</b>':'')+actions+'</div></li>';
  }).join('')+'</ol></section>';
}
function resultOptions(index,correcting=false,choices=['camo','solid','draw','skip']) {
  return group(...choices.map(side=>button(correcting?'change':'result',side==='skip'?'Skip round':side==='draw'?'Draw':sides[side]+' wins',
    side==='skip'?'ops-link':'ops-'+side,indexAttr(index)+' data-value="'+side+'"')));
}
function jackpotLine(item) {
  const index=item.jackpotJob, job=item.rounds[index], owner=job.stash?.jackpot;
  const status=owner?sides[owner]+' banked it':job.result?'Unclaimed':job.startedAt?'In play':'Hide it for this job only';
  return '<small>Staff only · $5,000 Golden Jackpot · Job '+(index+1)+' · '+status+'</small>';
}
function eventScore(item) {
  if(!cashEvent(item))return scoreStrip(tally(item));
  return '<section class="ops-loot" aria-label="Secure vaults"><h4>Secure vaults · Day total</h4>'+
    '<div class="ops-tills">'+['camo','solid'].map(side=>'<div>'+sides[side]+' Crew<b data-cash="'+side+'"></b></div>').join('')+
    '</div>'+jackpotLine(item)+'</section>';
}
function stashSummary(stash) {
  const entries=['camo','solid'].map(side=>{
    const labels=stash.slips.flatMap((owner,i)=>owner===side?[two(i+1)]:[]);
    if(stash.jackpot===side)labels.push('Golden Jackpot');
    return labels.length?sides[side]+' '+labels.join(', '):'';
  }).filter(Boolean);
  return entries.length?'Side loot · '+entries.join(' · '):'No side loot banked';
}
function stashPanel(item,index) {
  const r=item.rounds[index];
  return '<div class="ops-loot ops-side"><div class="ops-flex"><h4>Job '+(index+1)+' · Side loot</h4>'+
    button('stash',r.stash?'Update slips':'Bank slips','ops-gold',indexAttr(index))+'</div>'+
    '<small>'+e(r.stash?stashSummary(r.stash):'Only count slips delivered to a secure vault.')+'</small>'+
    '<b>'+cashSummary(roundCash({stash:r.stash},index))+'</b></div>';
}
function stashFields(item,index) {
  const stash=item.rounds[index].stash;
  const row=(name,label,owner)=>'<div class="ops-slip" role="radiogroup" aria-label="'+label+'"><b>'+label+'</b>'+
    ['','camo','solid'].map(side=>'<label><input type="radio" name="'+name+'" value="'+side+'"'+
      ((owner||'')===side?' checked':'')+'><span>'+ (sides[side]||'None')+'</span></label>').join('')+'</div>';
  return '<div class="ops-stash">'+Array.from({length:8},(_,i)=>row('slip-'+i,
    two(i+1)+' · '+(i<6?'$1,000':'$2,000'),stash?.slips[i])).join('')+
    (item.jackpotJob===index?row('jackpot','Golden Jackpot · $5,000',stash?.jackpot):'')+
    '</div><strong data-stash-total aria-live="polite"></strong>';
}
function lootPanel(loot,cash) {
  return '<div class="ops-loot"><div class="ops-flex"><h4>Getaway bags</h4>'+
    button('loot',loot?'Update deposits':'Enter deposits','ops-gold',indexAttr(lastJob))+'</div>'+
    (cash?(loot?'<small>'+e(lootSummary(loot))+'</small>':''):'<div class="ops-tills">'+['camo','solid'].map(side=>{
      const counts=loot?.[side];
      return '<div>'+sides[side]+' Crew<b data-cash="'+side+'"></b><small>'+
        (counts?counts.bank+' banked · '+counts.extract+' extracted':'No deposits saved')+'</small></div>';
    }).join('')+'</div>')+'<small data-extraction></small>'+
    (loot?'':'<p>Save both crews’ counts, even if zero, before recording the finale.</p>')+
    '<small>Bank $10,000 per bag or extract $20,000 in the final five minutes.</small></div>';
}
function lootFields(loot) {
  return '<div class="ops-deposits">'+['camo','solid'].map(side=>
    '<fieldset><legend>'+sides[side]+'</legend>'+
    [['bank','Banked · $10,000 each'],['extract','Extracted · $20,000 each']].map(([key,label])=>
      '<label>'+label+'<input type="number" min="0" max="999" required inputmode="numeric" aria-label="'+sides[side]+' '+label+
      '" data-bag="'+key+'" name="'+side+'-'+key+'" value="'+e(loot?.[side][key]??0)+'"></label>').join('')+
    '<b data-sum="'+side+'"></b></fieldset>').join('')+'</div><small data-extraction></small>';
}
function lineup(round,index) {
  const stats=round.credit;
  if(!stats)return '<p class="ops-alert">No lineup was captured for this round. Only the series score will change.</p>';
  const rows=(players,op,label)=>players.map(p=>'<li><span>'+e(p.displayName)+' · '+sides[p.side]+(p.member?'':' · Guest')+'</span>'+
    button(op,label,'ops-link',indexAttr(index)+' data-value="'+e(p.playerId)+'" aria-label="'+label+' '+e(p.displayName)+'"')+'</li>').join('');
  return '<details class="ops-lineup ops-rule"><summary>Review lineup · '+unit(stats.camo+stats.solid,'member')+' · '+unit(stats.guests,'guest')+'</summary>'+
    '<p>Camo '+stats.camo+' · Solid '+stats.solid+' members. Remove anyone sitting out. Add late arrivals after check-in.</p>'+
    '<ul class="ops-list">'+rows(round.players||[],'exclude','Sit out')+'</ul>'+
    (round.candidates?.length?'<h4>Checked in, outside this lineup</h4><ul class="ops-list">'+rows(round.candidates,'include','Add')+'</ul>':'')+'</details>';
}
function pendingCredits(item) {
  const pending=item.rounds.map((r,i)=>{
    const stats=r.credit;
    if(!r.playerResult||!stats?.remaining)return '';
    const errors=stats.failures.map(f=>'<li>'+e(f.displayName)+' · '+e(f.error)+'</li>').join('');
    return '<div><h4>Round '+(i+1)+' · '+e(r.title)+'</h4><p>'+stats.saved+' saved · '+stats.remaining+' pending</p>'+
      (errors?'<ul>'+errors+'</ul>':'')+button('credit','Resume player credits','',indexAttr(i))+'</div>';
  }).join('');
  return pending?'<section class="ops-block ops-alert"><h3>Player credits pending</h3>'+pending+'</section>':'';
}
function roundMapControls(r,index,manual) {
  const message=r.startedAt?'The map is locked for this round.':r.briefingActive?'Briefing active. Saved map changes appear on Event TV when on air.':
    'Start briefing shows this map on Event TV when on air. Starting the round hides the map.';
  const label=r.startedAt?(manual?'Map and scorekeeper':'View briefing map'):'Briefing map';
  return '<p>'+message+'</p>'+group(button('open-map',label,'',indexAttr(index)));
}
function activeRound(item,index) {
  const cash=cashEvent(item);
  if(index<0) {
    const score=tally(item);
    const leading=cash?(leader(score)==='draw'?'The vaults are tied.':sides[leader(score)]+' leads by '+cashLabel(Math.abs(score.camo-score.solid))+'.'):
      score.camo===score.solid?'The points are tied.':(score.camo>score.solid?'Camo':'Solid')+' leads on points.';
    const choices=isHeist(item)?[leader(score)]:['camo','solid','draw'];
    return '<section class="ops-block"><h3>Confirm the event result</h3><p>'+leading+
      (cash?(item.onAir?' Confirm the day’s result to reveal the vault totals on Barracks TV.':' Confirm the day’s result from the vault totals.'):isHeist(item)?' Confirm the result from the event points.':' Choose the result under this operation’s rules, including any deciding finale.')+'</p>'+
      group(...choices.map(side=>button('finish',side==='draw'?'Draw':sides[side]+' wins','ops-'+side,'data-value="'+side+'"')))+'</section>';
  }
  const r=item.rounds[index],paused=r.pausedSeconds!=null, started=!!r.startedAt;
  const finale=isHeist(item)&&index===lastJob;
  const choices=finale?(r.loot?[cash?leader(roundCash(r,index)):lootWinner(r.loot),'skip']:['skip']):undefined;
  const mission=skirmeshMode(r),layout=playtest(r);
  const briefing=(r.briefing?'<div class="ops-brief"><h4>Referee briefing · Staff only</h4>'+notes(briefFor(item,r))+'</div>':'')+
    (eventLayout(item,index)===getawayId?'<div class="ops-brief"><h4>Skirmesh · The Last Getaway</h4>'+
      getawayLocations(r)+roundMapControls(r,index,false)+
      '<small>Run The Last Getaway in Skirmesh. Staff both extraction readers and keep them closed until 5:00. Collect each bag after one scan. Enter deposits by crew and destination here. Tag points do not set the cash payout.</small></div>':'')+
    (layout?'<div class="ops-brief"><h4>Box playtest · '+e(layout.name)+'</h4>'+
      roundMapControls(r,index,true)+
      '<small>Local scores stay on this device. Record the round result separately.</small></div>':'')+
    (mission?'<div class="ops-brief"><h4>Skirmesh · '+e(mission.name)+'</h4><p>'+e(mission.mission)+'</p>'+
      '<small>Run '+e(mission.name)+' in Skirmesh. Only verified actions count. Review the finished report below for daily and weekly goals.</small>'+
      roundMapControls(r,index,false)+'</div>':'');
  const prepare=group(button('break','Start 5-minute break','',indexAttr(index)),
    r.briefingActive?'':button('briefing','Start briefing','',indexAttr(index)),
    button('start','Start round','ops-primary',indexAttr(index)))+
    '<div class="ops-flex"><small>Starting captures the checked-in lineup.</small>'+
    button('result','Skip round','ops-link',indexAttr(index)+' data-value="skip"')+'</div>';
  const setup=cash&&!started?'<div class="ops-loot"><h4>Field setup · Staff only</h4><small>Hide slips 01–06 ($1,000 each) and 07–08 ($2,000 each). Players bank them in their crew’s secure vault.</small>'+
    (item.jackpotJob===index?'<p>Hide the $5,000 Golden Jackpot this job.</p>':'')+'</div>':'';
  const earn=cash?(finale?'<p>Getaway total · '+cashSummary(roundCash(r,index))+'</p><small>Bags and side loot decide this job. The full day’s cash decides the event.</small>':
    '<small>The winning crew earns $25,000. A draw pays $12,500 each. Bank all side loot before confirming.</small>'):'';
  return '<section class="ops-block ops-run" aria-label="Run the event round"><div class="ops-flex"><div><div class="ops-label">Round '+(index+1)+' of '+item.rounds.length+' · '+r.minutes+' min · '+jobPay(item,index)+'</div><h3>'+
    e(r.title)+'</h3></div><div class="ops-clock"><strong data-ops-clock role="timer">'+clock(r.minutes*60)+'</strong><span data-ops-state></span></div></div>'+
    briefing+(started?group(button(paused?'resume':'pause',paused?'Resume clock':'Pause clock','ops-primary',indexAttr(index)))+
      (cash?stashPanel(item,index):'')+(finale?lootPanel(r.loot,cash):'')+lineup(r,index)+
      '<div class="ops-rule"><h4>End round and record result</h4>'+earn+resultOptions(index,false,choices)+'</div>':setup+prepare)+'</section>';
}
function eventControls(item,otherLive,tv) {
  const live=item.status==='live',index=item.rounds.findIndex(r=>!r.result);
  const ready=otherLive?'<p>'+e(otherLive.title)+' is live. Finish it before activating this event.</p>'+
    group(button('open','Go to live event','ops-primary','data-id="'+e(otherLive.id)+'"')):
    '<p>Activate this event to run its rounds. The clock and TV stay off until you start them.</p>'+
    group(button('activate','Activate event','ops-primary'),button('events','Review plan'));
  return '<header class="ops-flex ops-match"><div><div class="ops-label">'+phases[item.status]+' · '+eventDate(item)+'</div><h2>'+e(item.title)+'</h2></div>'+
    '<span class="ops-air" data-on-air="'+!!item.onAir+'">'+(item.onAir?'Series TV on air':'Series TV off')+'</span></header>'+
    pendingCredits(item)+(live?(cashEvent(item)?eventScore(item)+activeRound(item,index):activeRound(item,index)+eventScore(item)):'<section class="ops-block">'+ready+'</section>')+
    tv+(item.notes?'<details class="ops-block"><summary>Event notes</summary>'+notes(eventNotes(item))+'</details>':'')+
    roundList(item,index,true)+'<small>Each confirmed round counts once for members in its lineup. The overall event result adds no extra game.</small>';
}
function detail(item,otherLive,photo,tv,tvHeist) {
  const planned=item.status==='planned',live=item.status==='live',completed=item.status==='finished';
  const index=item.rounds.findIndex(r=>!r.result), n=item.rounds.length, total=item.rounds.reduce((s,r)=>s+r.minutes,0);
  const outcome=completed?(item.winner==='draw'?'Draw':sides[item.winner]+' won')+' · ':'';
  const actions=[button('copy','Copy plan')];
  if (planned) actions.unshift(button('edit','Edit plan'));
  if (planned) actions.push(button('cancel','Cancel event','ops-link'));
  if (live&&untouched(item)) actions.push(button('deactivate','Return to planning'));
  if (planned) actions.push(button('rounds','Event round controls'));
  if (item.status==='cancelled') actions.unshift(button('restore','Restore plan'));
  if (completed && !otherLive) actions.push(button('reopen','Reopen for correction'));
  return hero(phases[item.status]+'  /  '+eventDate(item),item.title,outcome+unit(n,'round')+' · '+total+' min of play',
    group(planned&&!otherLive?button('activate','Activate event','ops-primary'):live?button('rounds','Open event round controls','ops-primary'):'',
      isHeist(item)&&(!tv||!tvHeist)?previewLink:''),photo,isHeist(item))+
    (otherLive&&(planned||completed)?'<p class="ops-alert">Finish '+e(otherLive.title)+' before '+(planned?'activating':'reopening')+' this event.</p>':'')+
    pendingCredits(item)+(live||completed?eventScore(item):planned&&cashEvent(item)?'<section class="ops-loot">'+jackpotLine(item)+'</section>':'')+tv+
    (item.notes?'<details class="ops-block" '+(planned?'open':'')+'><summary>Event notes</summary>'+notes(eventNotes(item))+'</details>':'')+
    group(...actions)+roundList(item,index);
}

function editor(plan,editing,conflicted) {
  const heist=isHeist(plan);
  const rows=plan.rounds.map((r,i)=>'<fieldset data-round><legend>Round '+(i+1)+'</legend>'+
    '<div class="ops-fields"><label>Round name<input name="roundTitle" required maxlength="80" value="'+e(r.title)+'"></label>'+
    '<label>Minutes<input type="number" name="minutes" min="1" max="180" required inputmode="numeric" value="'+e(r.minutes)+'"'+(heist&&i===lastJob?' readonly':'')+'></label>'+
    (heist?'':'<label>Points<input type="number" name="points" min="0" max="99" required inputmode="numeric" value="'+e(r.points)+'"></label>')+'</div>'+
    '<label>Skirmesh mode<select name="modeId"><option value="">'+(eventLayout(plan,i)===getawayId?'The Last Getaway · cash finale':'Detect from round name')+'</option>'+
    SKIRMESH_ROUND_MISSIONS.map(m=>'<option value="'+m.id+'" '+(r.modeId===m.id?'selected':'')+'>'+e(m.name)+'</option>').join('')+
    '<optgroup label="Box playtests · manual scoring">'+playtests.map(m=>'<option value="'+m.id+'" '+(r.modeId===m.id?'selected':'')+'>'+e(m.name)+'</option>').join('')+'</optgroup>'+
    '</select><small>For a custom event title, choose the game you’ll run in Skirmesh.</small></label>'+
    '<div data-layout '+(eventLayout(plan,i)?'':'hidden')+'>'+button('open-map','Briefing map','',indexAttr(i))+
      '<small>'+mapHint(eventLayout(plan,i))+'</small></div>'+
    '<div class="ops-adjust"><details '+(r.briefing?'open':'')+'><summary>Referee briefing</summary><textarea name="briefing" rows="2" aria-label="Briefing for round '+(i+1)+'" maxlength="600">'+e(r.briefing)+'</textarea></details>'+
    (heist?'':group(...[['up','Move up',i===0],['down','Move down',i===plan.rounds.length-1],['remove','Remove',plan.rounds.length===1]].map(([action,label,disabled])=>
      button(action,label,'ops-link',indexAttr(i)+' aria-label="'+label+' round '+(i+1)+'"'+(disabled?' disabled':'')))))+'</div></fieldset>').join('');
  return '<form class="ops-block ops-plan"'+(heist?' data-format="heist"':'')+'><div class="ops-flex"><h2>'+(editing?'Edit plan':'New event')+'</h2>'+button('discard','Cancel','ops-link')+'</div>'+
    (!editing?'<div class="ops-actions"><span>Quick start</span>'+(heist?'':heistButton())+button('template','Cold Start','','data-value="cold"')+button('template','Hivefall','','data-value="hive"')+'</div>':'')+
    (heist?heistBanner(false):'')+
    '<div class="ops-event-fields"><label>Event name<input name="title" maxlength="80" required value="'+e(plan.title)+'"></label>'+
    '<label>Field date (Pacific)<input type="date" required name="date" value="'+e(plan.date)+'"></label></div>'+
    '<label>Staff notes (optional)<textarea rows="2" name="notes" maxlength="1200">'+e(plan.notes)+'</textarea></label>'+
    '<h3>Round plan</h3><p>'+(heist?'Most cash wins. Jobs 1–5 pay $25,000 for a win or $12,500 per crew for a draw. The 15-minute Getaway pays $10,000 per banked bag or $20,000 per special extraction in the last five minutes.':'Enter the points for winning each round. Use 0 for a warm-up. Draws and skipped rounds give neither side points.')+'</p>'+
    (heist?'<p>Every job has six $1,000 slips and two $2,000 slips. When you save a new plan, one random job gets the $5,000 Golden Jackpot. Only staff see which job. Barracks TV hides balances for the last five minutes until you confirm the day’s result.</p>':'')+
    rows+'<div class="ops-flex">'+(heist?'':button('add-round','Add round','',plan.rounds.length>=24?'disabled':''))+'<b data-total></b></div>'+
    '<div class="ops-rule ops-actions"><button type="submit" class="ops-btn ops-primary">'+(conflicted?'Save as separate plan':editing?'Save changes':'Save event')+'</button>'+
    button('discard','Cancel','ops-link')+'</div></form>';
}
function readPlan(form,previous) {
  const value=(area,name)=>area.querySelector('[name="'+name+'"]').value;
  const number=(area,name)=>value(area,name)===''?'':Number(value(area,name));
  const meta={date:value(form,'date'),...(isHeist(form.dataset)?{format:'heist'}:{})};
  return {title:value(form,'title'),...meta,notes:value(form,'notes'),
    rounds:Array.from(form.querySelectorAll('[data-round]'),(r,i)=>{
      const round={title:value(r,'roundTitle'),minutes:number(r,'minutes'),points:isHeist(form.dataset)?0:number(r,'points'),briefing:value(r,'briefing'),
        ...(value(r,'modeId')?{modeId:value(r,'modeId')}:{})};
      const map=previous?.rounds[i]?.briefingMap;
      // A different game uses its own default objectives. Never move marks between games.
      if(map && eventLayout(meta,i,round)===map.objectives?.modeId)round.briefingMap=map;
      return round;
    })};
}
function updateTotal(form) {
  const plan=readPlan(form),rounds=plan.rounds;
  form.querySelectorAll('[data-layout]').forEach((node,i)=>{
    const modeId=eventLayout(plan,i);
    const selector=node.parentElement.querySelector('[name=modeId]');
    selector.options[0].textContent=modeId===getawayId?'The Last Getaway · cash finale':'Detect from round name';
    node.hidden=!modeId;
    node.querySelector('small').textContent=mapHint(modeId);
  });
  form.querySelector('[data-total]').textContent=unit(rounds.length,'round')+' · '+rounds.reduce((a,r)=>a+(r.minutes||0),0)+' min';
}
function championChoice(item,winner) {
  if(isHeist(item)||!['camo','solid'].includes(winner))return '';
  const nonPublic=/\b(?:private|practice|test|testing|playtest|rehearsal|demo|training|scrimmage|mock|staff only|non operation)\b/i;
  const enabled=item.championBanner ?? !nonPublic.test(item.title.replace(/[\W\d_]+/g,' '));
  return '<label class="ops-champion-choice"><input type="checkbox" data-champion-banner'+(enabled?' checked':'')+'>'+
    '<span>Show '+sides[winner]+'’s victory on Barracks TV'+
    '<small>Starting with Cold Start, the public banner shows the event name, date and winning team between games until the next operation has a winner.</small></span></label>';
}
function confirmCopy(item,action,index,value) {
  const round=item?.rounds[index];
  const subject=item?item.title+' · '+eventDate(item):'';
  switch(action) {
    case 'broadcast':
      if(value==='start')return ['Start a public broadcast?',subject+'. '+(cashEvent(item)?heistDisclosure:tvDisclosure)+' TV turns off 60 minutes after the event ends or when you stop it.','Start TV'];
      if(value==='replay')return ['Replay the intro?',subject+'. Every connected TV will play the intro again. The event clock and scores stay unchanged.','Replay intro'];
      return ['Stop the public broadcast?',subject+'. All connected TVs will return to standby. The event clock and results stay unchanged.','Stop TV'];
    case 'loot':return ['Getaway bags','Enter all bags so far, including earlier deposits. Saving replaces both crews’ bag counts. Keep side loot separate.','Save deposits'];
    case 'stash':return ['Job '+(index+1)+' · Side loot','Select the crew that banked each slip. Choose None for unbanked slips. You can correct these entries until you confirm the job.','Save slips'];
    case 'activate':return ['Activate this event?',subject+'. Choose Start round to start the first clock. Activation ends any previous broadcast and leaves TV off.','Activate event'];
    case 'deactivate':return ['Return to planning?',subject+'. You can edit the plan and activate it again later.'+(item.onAir?' This stops the public broadcast.':''),'Return to planning'];
    case 'cancel':return ['Cancel this event?',subject+'. It will move to Series history, where you can restore it.','Cancel event'];
    case 'restore':return ['Restore this event?',subject+'. It will return to your schedule as a plan.','Restore plan'];
    case 'reopen':return ['Reopen for correction?',subject+'. This removes the event from the series standings until you confirm its final result again. TV turns off.','Reopen event'];
    case 'finish': {
      const score=tally(item);
      const summary=cashEvent(item)?cashSummary(score):'Camo '+score.camo+' · Solid '+score.solid;
      return [value==='draw'?'Finish as a draw?':'Declare '+sides[value]+' the winner?',subject+'. '+summary+'. This result will count in Series history.'+(item.onAir?' The public final stays on TV for 60 minutes unless you stop it sooner.':''),'Finish event'];
    }
    case 'correct':return ['Correct round '+(index+1),round.title+' · Current result is '+sides[round.result]+'. Choose a replacement.'];
    case 'result':
    case 'change': {
      const result=value==='draw'?'Draw':value==='skip'?'Skip round':sides[value]+' wins';
      const affected=cashEvent(item)?(value==='skip'?'Skipping clears all deposits for this job.':
        'Job total · '+cashSummary(roundCash({...round,result:value},index))+'. Confirming locks this job’s deposits.'):
        (value==='camo'||value==='solid')?sides[value]+' receives '+unit(round.points,'point')+'.':
        isHeist(item)&&value==='draw'?'Each crew receives '+unit(round.points/2,'point')+'.':'Neither team receives points.';
      const loot=isHeist(item)&&!cashEvent(item)&&index===lastJob?(value==='skip'?' Skipping clears all finale loot.':
        ' '+lootSummary(round.loot)+'. Confirming locks the loot and finale result.'):'';
      const stats=round.credit;
      const records=action==='change'?' This changes only the event scoreboard.':
        value==='skip'?' No games, wins or losses will be recorded.':
        stats && stats.camo+stats.solid?
          ' Save one game for each of '+(stats.camo+stats.solid)+' members (Camo '+stats.camo+', Solid '+stats.solid+'). '+
          (value==='draw'?'Choose the player result below. The round stays a draw.':sides[value]+' players win and '+sides[value==='camo'?'solid':'camo']+' players lose.')+
          ' Confirming locks this round’s player results.':
          ' No members are in this lineup. Only the event score will change.';
      return [result+'?', 'Round '+(index+1)+' · '+round.title+'. '+(action==='change'?'Replaces the previous result. ':'')+affected+loot+records,
        action==='change'?'Save correction':value==='skip'?'Skip round':'Save result'];
    }
    case 'remove':return ['Remove round '+(index+1)+'?','This removes it from the plan you’re editing.','Remove round'];
    case 'discard':return ['Discard changes?','Your unsaved edits will be lost.','Discard edits'];
    case 'template':return ['Replace this plan?','This replaces the current draft with an editable template.','Use template'];
    default:return [];
  }
}

export function mountOperationSeries(root,{view='events',request,links={},onViewChange}) {
  const assetRoot=(links.tv||'').startsWith('/')?'https://app.usairsoftfield.com/assets/':'/assets/';
  const photo=assetRoot+'field-aerial.jpg';
  root.innerHTML='<section class="ops-series" aria-label="Operation Series staff workspace"><div class="ops-nav"></div>'+
    '<div class="ops-status" role="status" aria-live="polite"></div><div class="ops-body"></div><dialog class="ops-review" aria-label="Review event change"></dialog></section>';
  const shell=root.firstElementChild;
  const find=q=>shell.querySelector(q);
  const nav=find('.ops-nav'),body=find('.ops-body'),feedback=find('.ops-status'),dialog=find('dialog');
  let selection=null,events=[],draft=null,review=null,disposed=false,pending=null,loaded=false,blocked=false;
  let delta=0,returnFocus=null,dirty=false,conflicted=false,shownView;
  const event=()=>events.find(x=>x.id===selection);
  const live=()=>events.find(x=>x.status==='live');
  const nextRound=()=>event()?.rounds.find(r=>!r.result);
  const current=()=>!disposed&&root.isConnected;
  function message(text,error=false) {
    feedback.textContent=text;
    feedback.classList.toggle('ops-error',error);
  }
  function readLoot() {
    const counts={};
    let valid=true;
    for(const side of ['camo','solid']) {
      const bags={};
      for(const key of ['bank','extract']) {
        const input=dialog.querySelector('[name="'+side+'-'+key+'"]');
        bags[key]=input.disabled?0:input.valueAsNumber;
      }
      const ready=Object.values(bags).every(n=>Number.isInteger(n)&&n>=0&&n<=999);
      if(!ready)valid=false;
      dialog.querySelector('[data-sum="'+side+'"]').textContent=ready?'Cash · '+cashLabel(heistCash(bags)):'Enter 0–999';
      counts[side]=bags;
    }
    dialog.querySelector('[data-op="confirm"]').disabled=!valid;
    return valid?counts:null;
  }
  function readStash() {
    const owner=name=>dialog.querySelector('[name="'+name+'"]:checked')?.value||null;
    const stash={slips:Array.from({length:8},(_,i)=>owner('slip-'+i)),jackpot:owner('jackpot')};
    dialog.querySelector('[data-stash-total]').textContent=cashSummary(roundCash({stash},review.index));
    return stash;
  }
  function tick() {
    const target=find('[data-ops-clock]'),r=nextRound();
    if(!target||!r)return;
    const until=r.breakEndsAt||r.endsAt;
    const seconds=r.pausedSeconds??(until?Math.max(0,Math.ceil((Date.parse(until)-Date.now()-delta)/1000)):r.minutes*60);
    const state=r.breakEndsAt?(seconds?'Break':'Break over'):r.briefingActive?'Briefing':
      !r.startedAt?'Ready':r.pausedSeconds!=null?'Paused':seconds===0?'Time up':'Remaining';
    target.textContent=clock(seconds);
    find('[data-ops-state]').textContent=state;
    target.parentElement.classList.toggle('ops-expired',seconds===0);
    const pause=find('[data-op="pause"]');
    if(pause)pause.disabled=seconds===0;
    const rest=find('[data-op="break"]');
    if(rest)rest.disabled=!!r.breakEndsAt&&seconds>0;
    if(isHeist(event())&&r===event().rounds[lastJob]&&r.startedAt) {
      const extraction=seconds>300?'Special extractions open at 5:00.':
        !seconds?'Time up. Count only bags deposited by the horn.':
        r.pausedSeconds!=null?'Clock paused. Count deposits made before the pause.':'Special extractions are open. Each special extraction earns $20,000.';
      const line=extraction+(cashEvent(event())&&seconds<=300?' TV balances stay hidden until you confirm the event result.':'');
      shell.querySelectorAll('[data-extraction]').forEach(node=>{if(node.textContent!==line)node.textContent=line;});
      if(review?.action==='loot')dialog.querySelectorAll('[data-bag="extract"]').forEach(node=>{node.disabled=seconds>300;});
    }
  }
  const drawCash=cashMeters();
  function draw() {
    const history=view==='history',running=view==='rounds';
    const items=events.filter(x=>isHistory(x)===history).sort(byDate);
    if(history)items.reverse();
    if(!history&&!items.some(x=>x.id===selection))selection=live()?.id||items[0]?.id||null;
    if(history&&!items.some(x=>x.id===selection))selection=null;
    const item=event();
    nav.hidden=!!draft;
    nav.innerHTML=group(...Object.entries(views).map(([key,label])=>button(key,label,'ops-tab','aria-pressed="'+(view===key)+'"')))+
      (view==='hivefall'?'':group(button('refresh','Refresh','ops-link'),loaded&&!running&&(events.length||history)?button('new','New event','ops-primary'):''));
    if(draft) {
      body.innerHTML=editor(draft.plan,!!draft.revision,conflicted);
      updateTotal(find('form'));
    } else if(view==='hivefall') body.innerHTML=hivefallTools(links);
    else if(!loaded) body.replaceChildren();
    else {
      const other=live();
      // A final can remain public even after its event leaves the active desk.
      const airing=events.find(x=>x.onAir===true && (x.status==='live'||x.status==='finished'));
      const source=airing||(item?.status==='live'?item:null);
      const tv=(history&&!airing)||(view==='events'&&item?.status==='live')?'':television(source,other,links.seriesTV,isHeist(source||item));
      let html='';
      if(history&&!item)html=tv+historyScreen(items,photo);
      else if(item) {
        if(history)html+=group(button('history','All past events','ops-link'));
        else if(items.length>1)html+='<label class="ops-switch">Event<select data-event>'+items.map(ev=>'<option value="'+e(ev.id)+'" '+(ev.id===selection?'selected':'')+'>'+e(ev.title)+' · '+eventDate(ev)+' · '+phases[ev.status]+'</option>').join('')+'</select></label>';
        const otherLive=other?.id!==item.id?other:null;
        html+=running?eventControls(item,otherLive,tv):detail(item,otherLive,photo,tv,isHeist(source||item));
        if(view==='events'&&items.length>1)html+=listEvents(items,selection,false);
        if(view==='events'&&!isHeist(item))html+=heistBanner(true);
      } else if(running) {
        html=hero('Event round controls','No scheduled events','Create a plan in the Event desk to run your first round.',
          button('events','Open event desk','ops-primary'),photo)+tv;
      } else {
        const planning=empty(photo,events.length>0);
        html=airing?tv+planning:planning+tv;
      }
      if(view==='events'&&links.briefing)html+='<div class="ops-actions"><a class="ops-btn" href="'+e(links.briefing)+
        '" target="_blank" rel="noopener noreferrer">Rotation &amp; briefings</a></div>';
      body.innerHTML=html;
      const finale=isHeist(item)&&running&&item.rounds[lastJob];
      if(cashEvent(item))drawCash(item.id,tally(item),body);
      else drawCash(finale?.startedAt?item.id+'/'+finale.startedAt:null,finale?.loot,body);
      tick();
    }
    if(view!==shownView){shownView=view;onViewChange?.(view);}
  }
  function focusTop() {
    const target=body.querySelector('h2');
    if(target){target.tabIndex=-1;target.focus({preventScroll:true});}
    if(shell.getBoundingClientRect().top<0)shell.scrollIntoView?.({block:'start'});
  }
  function dismiss() {
    review?.mapView?.destroy();
    dialog.classList.remove('ops-map-review');
    dialog.setAttribute('aria-label','Review event change');
    review=null;
    if(dialog.open && typeof dialog.close==='function')dialog.close();
    else dialog.removeAttribute('open');
    dialog.replaceChildren();
    if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
    returnFocus=null;
  }
  function openMap(index) {
    const plan=draft ? readPlan(find('form'),draft.plan) : event();
    const round=plan.rounds[index],modeId=eventLayout(plan,index);
    if(!modeId)return;
    const started=!!round.startedAt,manual=isPlaytestMode(modeId);
    const map=round.briefingMap || {marks:[],view:{zoom:1,x:.5,y:.5},objectives:defaultObjectives(modeId)};
    returnFocus=document.activeElement;
    review={action:'map',index,plan,map};
    dialog.classList.add('ops-map-review');
    dialog.setAttribute('aria-label','Round '+(index+1)+' briefing map');
    const info=draft?'Apply your map, then save the event plan.':started?(manual?'Round underway. Scores stay on this device.':'Round underway. The map is locked.'):
      round.briefingActive?'Saving updates this briefing on Event TV when on air.':'Save the map, then start the briefing to show it on Event TV when on air.';
    dialog.innerHTML='<header><small>Round '+(index+1)+' · '+(modeId===getawayId?'Cash finale':e(layoutModes.find(mode=>mode.id===modeId).name))+'</small><h3>'+e(round.title||'Briefing map')+'</h3><p>'+info+'</p></header>'+
      '<div data-map-host></div>'+group(button('dismiss',started?'Close':'Cancel'),
        started?'':button('confirm',draft?'Apply to plan':round.briefingActive?'Update briefing map':'Save map','ops-primary'));
    if(typeof dialog.showModal==='function')dialog.showModal();
    else dialog.setAttribute('open','');
    dialog.scrollTop=0;
    review.mapView=mountBriefingMap(dialog.querySelector('[data-map-host]'),{
      imageUrl:assetRoot+'field-map.jpg',map,pins:{},modeId,editable:!started,
      heistDrop:isHeist(plan) && plan.date===heistDate && index===3 && !round.result && round.title==='Split the Score',
      scoreKey:draft||!manual?undefined:'event:'+plan.id+':'+index,
      onChange(next){review.map=next;review.changed=true;},
    });
  }
  function ask(action,index,value,target=event()) {
    if(!review)returnFocus=document.activeElement;
    review={action,index,value,target};
    const [title,text,ok]=confirmCopy(target,action,index,value);
    const draw=action==='result'&&value==='draw'&&target.rounds[index]?.gameId;
    const choice=draw?'<label>Player records<select data-draw-credit><option value="">Choose a result</option>'+
      '<option value="both_win">Both teams win</option><option value="both_loss">Both teams lose</option></select></label>':'';
    dialog.innerHTML='<h3>'+e(title)+'</h3><p>'+e(text)+'</p>'+choice+
      (action==='finish'?championChoice(target,value):'')+
      (action==='stash'?stashFields(target,index):'')+
      (action==='loot'?lootFields(target.rounds[index].loot):'')+(ok?'':resultOptions(index,true))+
      group(button('dismiss','Go back'),ok?button('confirm',ok,'ops-primary'):'');
    if(draw)dialog.querySelector('[data-op="confirm"]').disabled=true;
    if(!dialog.open) {
      if(typeof dialog.showModal==='function')dialog.showModal();
      else dialog.setAttribute('open','');
    }
    if(action==='loot'){
      tick();readLoot();
      dialog.querySelector('input').select();
    } else if(action==='stash'){
      readStash();
      dialog.querySelector('input:checked').focus();
    } else dialog.querySelector('[data-op="dismiss"]').focus();
  }
  function enable(enabled) {
    shell.setAttribute('aria-busy',String(!enabled));
    body.toggleAttribute('inert',!enabled);
    nav.toggleAttribute('inert',!enabled);
  }
  function clearDraft() { draft=null;dirty=false;conflicted=false; }
  function openPlan(plan,id=crypto.randomUUID(),revision=null) {
    message('');draft={plan,id,revision};dirty=false;conflicted=false;draw();
    find('[name="title"]').focus();
  }
  function adjust(action,index) {
    const plan=readPlan(find('form'),draft.plan);
    if(isHeist(plan))return;
    let to=index;
    if(action==='remove'&&plan.rounds.length>1) {
      plan.rounds.splice(index,1);to=Math.min(index,plan.rounds.length-1);
    } else if(action==='add-round'&&plan.rounds.length<24) {
      to=plan.rounds.length;plan.rounds.push(blankRound());
    } else if(action==='up'||action==='down') {
      to+=action==='up'?-1:1;
      if(!plan.rounds[to])return;
      [plan.rounds[index],plan.rounds[to]]=[plan.rounds[to],plan.rounds[index]];
    } else return;
    draft.plan=plan;dirty=true;draw();
    body.querySelectorAll('[name="roundTitle"]')[to]?.focus();
  }


  async function sync(command=null,quiet=false) {
    if(disposed || blocked || pending || (quiet&&(document.hidden||draft||review)))return;
    const controller=new AbortController();
    pending=controller;
    const posting=command?.action==='credit',scoring=posting||command?.action==='result';
    const earlier=posting?event()?.rounds[command.index]?.credit:null;
    const untried=stats=>stats?stats.remaining-stats.failed:0;
    const timeout=setTimeout(()=>controller.abort(),scoring?60000:18000);
    if(!quiet){enable(false);message(posting?'Saving player records · '+earlier.saved+' saved, '+earlier.remaining+' pending…':command?'Saving…':'Loading events…');}
    let stale=false,more=false;
    try {
      const response=await request(command,controller.signal);
      if(!current()||pending!==controller)return;
      if(!Array.isArray(response?.events)||!Number.isFinite(Date.parse(response.serverNow))||
          (command&&(response.changedId!==command.id||!response.events.some(x=>x.id===command.id))))throw Error('Invalid event response.');
      delta=Date.parse(response.serverNow)-Date.now();
      if(quiet&&(draft||review))return;
      const incoming=response.events.map(staffEvent);
      const changed=events.length!==incoming.length||incoming.some(x=>!events.some(v=>v.id===x.id&&v.revision===x.revision&&
        v.onAir===x.onAir&&JSON.stringify(v.rounds)===JSON.stringify(x.rounds)));
      events=incoming;
      loaded=true;
      if(quiet&&!changed){tick();if(feedback.dataset.delayed)message('');delete feedback.dataset.delayed;return;}
      delete feedback.dataset.delayed;
      const broadcast=command?.action==='broadcast';
      if(command&&!broadcast) {
        clearDraft();
        selection=response.changedId;
        view=isHistory(event())?'history':event().status==='live'?'rounds':'events';
      } else if(quiet&&live()&&view!=='history'&&event()?.status!=='planned')selection=live().id;
      const notice=broadcast&&(events.some(x=>x.id===command.id&&x.onAir===true)
        ?(command.mode==='replay'?'Intro replay requested.':'TV is on air.'):'This event is off air.');
      const playerResult=scoring&&event()?.rounds[command.index];
      const stats=playerResult?.credit;
      const updating=command?.action==='include'||command?.action==='exclude';
      if(playerResult?.playerResult && stats){
        more=untried(stats)>0&&(!posting||untried(stats)<untried(earlier));
        message(stats.remaining?'Round saved. '+stats.saved+' player records saved, '+stats.remaining+' pending.':
          'Round saved. '+unit(stats.saved,'player record')+' saved.',!more&&stats.remaining>0);
      } else message(notice||(command?.action==='stash'?'Side loot saved. Check both vault totals.':
        command?.action==='loot'?'Deposits saved. Review the cash totals before ending the finale.':
        updating?'Lineup updated.':command?'Saved.':quiet?'Updated from another staff device.':''));
      draw();
      if(updating&&find('.ops-lineup')) {
        find('.ops-lineup').open=true;
        find('.ops-lineup').scrollIntoView?.({block:'nearest'});
      } else if(command?.action==='loot'||command?.action==='stash') {
        find('[data-op="'+command.action+'"]')?.closest('.ops-loot')?.scrollIntoView?.({block:'nearest'});
      } else if(broadcast) {
        enable(true);
        const target=find('.ops-broadcast h3')||feedback;
        target.tabIndex=-1;
        target.focus();
      } else if(command&&!posting)focusTop();
    } catch(error) {
      if(!current()||pending!==controller)return;
      if([401,403].includes(error.status)) {
        blocked=true;dismiss();events=[];clearDraft();nav.replaceChildren();body.replaceChildren();
        message('Staff access expired. Unlock staff tools and reopen the event desk.',true);return;
      }
      if(quiet){feedback.dataset.delayed='true';message('Updates paused. Check your connection and refresh before scoring.',true);return;}
      if(error.status===409&&command?.action==='create'){
        clearDraft();selection=command.id;view='events';stale=true;
      } else if(error.status===409&&!draft)stale=true;
      else if(error.status===409&&draft) {
        conflicted=true;
        message('The saved event changed. Your edits are still here. Cancel to reload the saved version or save this as a separate plan.',true);
        const submit=find('[type="submit"]');
        submit.textContent='Save as separate plan';
      } else if(command?.action==='stash')message('Could not confirm these slips. Refresh before retrying. '+stashSummary(command.stash)+'.',true);
      else if(command?.action==='loot')message('Could not confirm these counts. Refresh before updating loot. Your entry was '+lootSummary(command.loot)+'.',true);
      else if(posting)message('The round result is saved. Refresh to check progress, then resume pending player credits.',true);
      else message(error.status?error.message:'Could not confirm the change. Check your connection and refresh the event desk.',true);
      feedback.scrollIntoView?.({block:'nearest'});
    } finally {
      clearTimeout(timeout);
      if(pending===controller) {
        pending=null;
        if(!disposed)enable(true);
      }
    }
    if(more&&current()&&!blocked){
      write('credit',{index:command.index});
    } else if(stale&&current()) {
      await sync();
      if(current()&&!blocked&&!feedback.classList.contains('ops-error'))message('The event changed. Review the latest event before trying again.'+
        (command?.action==='stash'?' Your unsaved entry was '+stashSummary(command.stash)+'.':
          command?.action==='loot'?' Your unsaved entry was '+lootSummary(command.loot)+'.':''),true);
    }
  }
  function write(action,extra={}) {
    const item=event();
    if(item)void sync({action,id:item.id,revision:item.revision,...extra});
  }
  function commitReview() {
    const {action,index,value,target}=review;
    if(action==='map'){
      const {plan,map}=review;
      dismiss();
      if(draft){
        // Pin a detected game when staff applies a map so renaming the round keeps the layout.
        if(eventLayout(plan,index)!==getawayId) {
          plan.rounds[index].modeId=layoutId(plan.rounds[index]);
          body.querySelectorAll('[name=modeId]')[index].value=plan.rounds[index].modeId;
        }
        plan.rounds[index].briefingMap=map;
        draft.plan=plan;dirty=true;
        message('Map applied. Save the plan to keep this change.');
      } else if(!plan.rounds[index].startedAt)write('map',{index,briefingMap:map});
      return;
    }
    if(action==='stash') {
      const stash=readStash();
      dismiss();write(action,{index,stash});return;
    }
    if(action==='loot') {
      const loot=readLoot();
      if(loot){dismiss();write(action,{index,loot});}
      return;
    }
    const decision=dialog.querySelector('[data-draw-credit]');
    if(decision&&!decision.value)return;
    const drawCredit=decision?.value;
    const banner=dialog.querySelector('[data-champion-banner]');
    const publication=banner?{championBanner:banner.checked}:{};
    dismiss();
    if(action==='remove')adjust(action,index);
    else if(action==='discard'){clearDraft();message('');draw();void sync();}
    else if(action==='template')openPlan(templates[value]());
    else if(action==='broadcast')void sync({action,id:target.id,revision:target.revision,mode:value});
    else if(action==='result'||action==='change')write(action==='change'?'correct':'result',{index,result:value,...(drawCredit?{drawCredit}:{})});
    else if(action==='finish')write(action,{winner:value,...publication});
    else write(action);
  }
  function input() {
    if(review?.action==='map')return;
    if(review?.action==='loot'){readLoot();return;}
    if(review?.action==='stash'){readStash();return;}
    const form=find('form');
    if(!draft||!form)return;
    dirty=true;updateTotal(form);
  }
  function submit(evt) {
    evt.preventDefault();
    if(!draft||pending||review)return;
    const plan=readPlan(evt.target,draft.plan);
    if(!plan.title.trim()||plan.rounds.some(r=>!r.title.trim())) {
      message('Enter a name for the event and every round.',true);
      body.querySelectorAll('input[name="title"],input[name="roundTitle"]').forEach(node=>{if(!node.value.trim())node.focus();});
      return;
    }
    if(conflicted){draft.id=crypto.randomUUID();draft.revision=null;conflicted=false;}
    const {id,revision}=draft;
    void sync({action:revision?'edit':'create',id,...(revision?{revision}:{}),...plan});
  }
  function change(evt) {
    if(draft && evt.target.matches('[name=modeId]')){input();return;}
    if(evt.target.matches('[data-draw-credit]')) {
      dialog.querySelector('[data-op="confirm"]').disabled=!evt.target.value;
      return;
    }
    if(!evt.target.matches('[data-event]')||review)return;
    if(pending){
      if(shell.getAttribute('aria-busy')==='true'){evt.target.value=selection;return;}
      pending.abort();pending=null;
    }
    selection=evt.target.value;message('');draw();
  }
  function click(evt) {
    const target=evt.target.closest('button[data-op]');
    if(!target||target.disabled||blocked)return;
    const {op,id,value}=target.dataset;
    const index=Number(target.dataset.index);
    if(pending) {
      if(shell.getAttribute('aria-busy')==='true')return;
      pending.abort();pending=null;
    }
    if(review) {
      if(op==='dismiss')dismiss();
      else if(op==='confirm')commitReview();
      else if(op==='change'&&review.action==='correct')ask('change',index,value);
      return;
    }
    const item=event();
    if(op==='open-map')openMap(index);
    else if(op==='new')openPlan(emptyPlan());
    else if(op==='broadcast') {
      const source=events.find(x=>x.id===id);
      if(source)ask(op,index,value,source);
    }
    else if(op==='refresh')void sync();
    else if(op==='credit')write('credit',{index});
    else if(op==='include'||op==='exclude')write(op,{index,playerId:value});
    else if(op==='edit')openPlan(planOf(item),item.id,item.revision);
    else if(op==='copy')openPlan({...planOf(item),date:''});
    else if(op==='template'&&!dirty)openPlan(templates[value]());
    else if(op==='discard'&&!dirty){clearDraft();message('');draw();}
    else if(['activate','deactivate','cancel','restore','finish','reopen','result','correct','remove','discard','template','loot','stash'].includes(op))ask(op,index,value);
    else if(['up','down','add-round'].includes(op))adjust(op,index);
    else if(['break','briefing','start','pause','resume'].includes(op))write(op,{index});
    else if(op==='open'){selection=id;message('');draw();focusTop();}
    else if(Object.prototype.hasOwnProperty.call(views,op)){
      if(op==='history'||view==='history')selection=null;
      view=op;message('');draw();if(!loaded)void sync();
      if(!target.classList.contains('ops-tab'))focusTop();
      else find('[aria-pressed="true"]')?.focus({preventScroll:true});
    }
  }
  function stopDialog(evt){evt.preventDefault();dismiss();}
  function check(){if(!document.hidden)void sync(null,true);}
  function warn(evt){if(dirty||review?.changed||review?.action==='loot'||review?.action==='stash'){evt.preventDefault();evt.returnValue='';}}
  shell.addEventListener('click',click);
  shell.addEventListener('submit',submit);
  shell.addEventListener('input',input);
  shell.addEventListener('change',change);
  dialog.addEventListener('cancel',stopDialog);
  window.addEventListener('beforeunload',warn);
  document.addEventListener('visibilitychange',check);
  const timer=setInterval(tick,500);
  const poll=setInterval(check,15000);
  draw();void sync();
  return ()=>{
    disposed=true;pending?.abort();clearInterval(timer);clearInterval(poll);
    window.removeEventListener('beforeunload',warn);
    document.removeEventListener('visibilitychange',check);
    dialog.removeEventListener('cancel',stopDialog);
    shell.removeEventListener('click',click);
    shell.removeEventListener('submit',submit);
    shell.removeEventListener('input',input);
    shell.removeEventListener('change',change);
    if(dialog.open)dismiss();
    shell.remove();
  };
}
