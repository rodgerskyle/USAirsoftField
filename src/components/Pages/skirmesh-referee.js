import { scoringPairs, switchbackCalls } from './skirmesh-layouts.js';

// Staff scratchpad. Only a deliberate change of briefing call leaves this component.
const teams = ['Camo', 'Solid'];
const markers = ['A', 'B', 'C', 'D'];
const lights = [...teams, 'Neither'];
const calls = mode => mode === 'crosswire' ? scoringPairs : mode === 'switchback' ? switchbackCalls.map(s => [...s]) : null;
const instructions = {
  crosswire: 'At each call, each matching pair of steady lights earns one point. Choose Neither for flashing or neutral.',
  switchback: 'One point for each called box showing a steady team color. Choose Neither for flashing or neutral.',
  'crown-jewel': 'Enter the final Skirmesh objective totals including the 2× value of D. Enter 0 for a confirmed zero.',
  'full-sweep': 'Enter verified collections per box, once per player per box. Enter 0 for a confirmed zero.',
  failsafe: 'Record the first detonation per category before each 10-minute horn. Use elapsed M:SS or choose None. Reset between attacks. If both teams get two, the faster finish wins.'
};

function parse(mode, raw) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  if (mode === 'failsafe') {
    if (text === 'none') return -1;
    if (!/^0?[0-9]:[0-5][0-9]$/.test(text)) return NaN;
    const [min,sec] = text.split(':');
    return 60*Number(min)+Number(sec);
  }
  const valid = mode === 'crown-jewel' ? /^\d{1,10}(?:[.,]\d{1,4})?$/ : /^\d{1,8}$/;
  return valid.test(text) ? Number(text.replace(',','.')) : NaN;
}

function tally(mode, values) {
  const points = [0,0], invalid = [], schedule = calls(mode);
  let seen = 0, total = 0, tiebreak = 0, detail = '';
  if (schedule) {
    schedule.forEach((groups,i) => groups.forEach(group => {
      const entries = [...group].map(k => values[i+k]);
      total += entries.length;
      seen += entries.filter(v => lights.includes(v)).length;
      const team = teams.indexOf(entries[0]);
      if (team >= 0 && entries.every(v => v === teams[team])) points[team]++;
    }));
  } else {
    const finishes = [0,0];
    const rows = mode === 'full-sweep' ? markers : mode === 'failsafe' ? ['conex','field'] : ['points'];
    rows.forEach(row => teams.forEach((_,j) => {
      const key = row+j, entry = parse(mode,values[key]);
      total++;
      if (entry === null) return;
      if (!Number.isFinite(entry)) { invalid.push(key); return; }
      seen++;
      if (mode !== 'failsafe') points[j] += entry;
      else if (entry >= 0) { points[j]++; finishes[j] = Math.max(finishes[j],entry); }
    }));
    if (mode === 'failsafe' && points.every(n => n === 2)) {
      tiebreak = finishes[1]-finishes[0];
      detail = finishes.map((n,j) => teams[j]+' '+Math.floor(n/60)+':'+String(n%60).padStart(2,'0')).join(' / ');
    }
  }
  const difference = points[0]-points[1] || tiebreak;
  const outcome = seen < total ? seen+' of '+total+' recorded' : difference === 0 ? 'Draw' : teams[difference>0?0:1]+' wins';
  const error = mode === 'failsafe' ? 'Use 0:00–9:59, or None.' : mode === 'full-sweep' ?
    'Use a nonnegative whole number of up to 8 digits.' : 'Use a positive score or 0, up to 10 digits and 4 decimal places.';
  return { points, invalid, message: invalid.length ? error : [outcome,detail].filter(Boolean).join(' · ') };
}

const style = `
.skm-ref{margin:.6rem 0;color:#f3f8fc;background:#132537;padding:.45rem .7rem;border-radius:.6rem;font-size:1rem;line-height:1.4;min-width:0}
.skm-ref[hidden]{display:none!important}
.skm-ref summary{font-weight:750;cursor:pointer;min-height:44px;padding:.6rem 0}
.skm-ref [data-note]{color:#cbd9e9;margin:.3rem 0;font-size:.9rem}
.skm-ref [data-tally],.skm-ref [data-choices],.skm-ref [data-fields],.skm-ref [data-time]{display:flex;gap:.35rem;flex-wrap:wrap;margin:.4rem 0}
.skm-ref [data-tally] span,.skm-ref [data-choices] button,.skm-ref [data-fields] > div,.skm-ref [data-time] button{flex:1 1 0;min-width:0;overflow-wrap:anywhere}
.skm-ref [data-tally] span{border-radius:.4rem;padding:.4rem;text-align:center;font-weight:800}
.skm-ref [data-result]{font-weight:750;margin:.45rem 0}
.skm-ref [data-result][data-error="true"]{color:#ffbcad}
.skm-ref label{font-weight:650;color:inherit;display:block}
.skm-ref strong{overflow-wrap:anywhere}
.skm-ref button,.skm-ref input{appearance:none;font:inherit;border:1px solid #8298ad;border-radius:.4rem;color:#f6fbff;background:#213b55;padding:.4rem;min-height:44px}
.skm-ref button{font-weight:700;cursor:pointer;font-size:.92rem}
.skm-ref button:hover:enabled{border-color:white}
.skm-ref input{display:block;color:#132537;background:white;width:100%;margin:.25rem 0}
.skm-ref input[aria-invalid=true]{outline:3px solid #fd7c6d}
.skm-ref [data-time] button{flex-basis:43px}
.skm-ref [data-fields] button{width:100%}
.skm-ref button[aria-pressed=true],.skm-ref button[aria-current=true]{background:#eff6ff;color:#132537}
.skm-ref [data-tally] span:first-child,.skm-ref [data-choices] button:first-child[aria-pressed=true]{background:#ffdf50;color:#132537}
.skm-ref [data-tally] span:last-child,.skm-ref [data-choices] button:nth-child(2)[aria-pressed=true]{background:#1263be;color:#fff}
.skm-ref button[aria-pressed=true]{box-shadow:0 0 0 2px #fff}
.skm-ref button:disabled{opacity:.5;cursor:default}
.skm-ref [data-clear]{margin:.5rem 0}
`;

export function mountReferee(host,{scoreKey,objectives,names,onCall}) {
  const root = document.createElement('details');
  root.className = 'skm-ref';
  root.innerHTML = '<style>'+style+'</style><summary>Referee scorekeeper · staff only</summary>'+
    '<div data-note data-place></div><div data-tally><span></span><span></span></div>'+
    '<div data-result role="status"></div><div data-note data-guide></div><div data-body></div>'+
    '<button type="button" data-clear>Clear this tally</button>';
  const el = selector => root.querySelector(selector);
  const body = el('[data-body]');
  const memory = new Map();
  let key, mode, values, call, labels = [], canStore = Boolean(scoreKey);
  function recall() {
    if (memory.has(key)) return memory.get(key);
    const entries = Object.create(null);
    if (canStore) {
      try {
        const data = JSON.parse(window.localStorage.getItem(key));
        for (const [k,v] of Object.entries(data || {})) {
          if (typeof v === 'string' && v.length<=24) entries[k] = v;
        }
      } catch { canStore = false; }
    }
    memory.set(key,entries);
    return entries;
  }
  function refresh() {
    const {points,invalid,message} = tally(mode,values);
    const result = el('[data-result]');
    result.textContent = message;
    result.dataset.error = String(Boolean(invalid.length));
    root.querySelectorAll('[data-tally] span').forEach((s,j) => {
      s.textContent = teams[j]+' · '+(invalid.length ? '—' : points[j]);
    });
    root.querySelectorAll('input').forEach(n => n.setAttribute('aria-invalid',String(invalid.includes(n.dataset.key))));
    root.querySelectorAll('[data-pick]').forEach(n => n.setAttribute('aria-pressed',String(values[n.dataset.key] === n.dataset.pick)));
    el('[data-clear]').disabled = !Object.keys(values).length;
    el('[data-place]').textContent = (canStore ? 'This device and layout only.' : 'Memory only. Keep this tab open.')+
      ' Tallies stay off TV and do not update official results.';
  }
  function save() {
    if (canStore) {
      try { window.localStorage.setItem(key,JSON.stringify(values)); }
      catch { canStore = false; }
    }
    refresh();
  }
  function add(parent,tag,text,attrs={}) {
    const node = document.createElement(tag);
    node.textContent = text;
    for (const [name,v] of Object.entries(attrs)) node.setAttribute(name,v);
    parent.append(node);
    return node;
  }
  function draw() {
    body.replaceChildren();
    const schedule = calls(mode);
    if (schedule) {
      add(body,'div','Elapsed minutes · selecting a call changes the briefing map',{'data-note':''});
      const tabs = add(body,'div','',{'data-time':''});
      schedule.forEach((_,i) => add(tabs,'button',5*(i+1)+' min',
        {type:'button','data-minute':i,'aria-current':i===call}));
      const active = schedule[call];
      if (mode==='crosswire') add(body,'strong',active.map(g=>[...g].join(' + ')).join('  /  '));
      for (const k of [...active.join('')].sort()) {
        const name = k+' · '+labels[markers.indexOf(k)];
        add(body,'strong',name);
        const row = add(body,'div','',{'data-choices':'',role:'group','aria-label':name});
        for (const light of lights) add(row,'button',light,{type:'button','data-key':call+k,'data-pick':light});
      }
    } else {
      const timed = mode==='failsafe';
      const rows = timed ? ['conex','field'] : mode==='full-sweep' ? markers : ['points'];
      for (const row of rows) {
        const heading = timed ? (row==='conex'?'Site A or B':'Site C or D') :
          row==='points' ? 'Objective points' : row+' · '+labels[markers.indexOf(row)];
        add(body,'strong',heading);
        const group = add(body,'div','',{'data-fields':'',role:'group','aria-label':heading});
        for (const [j,team] of teams.entries()) {
          const key = row+j, name = team+' · '+heading;
          const column = add(group,'div','');
          const label = add(column,'label',team+(timed?' attack':''));
          const input = add(label,'input','',{type:'text',inputmode:timed?'text':row==='points'?'decimal':'numeric',
            placeholder:timed?'M:SS':'—',autocomplete:'off',maxlength:24,'aria-label':name,'data-key':key});
          input.value = timed && values[key]==='none' ? '' : values[key] || '';
          if (timed) add(column,'button','None',{type:'button','data-pick':'none','data-key':key,'aria-label':name+' · no detonation'});
        }
      }
    }
    refresh();
  }
  function update(next,nextNames) {
    const nextMode = next?.modeId?.replace(/^skirmesh-/,'');
    if (!Object.hasOwn(instructions,nextMode)) { root.hidden = true; return; }
    root.hidden = false;
    // Keep tallies saved before the Conex readers became movable.
    const layout = [scoreKey,next.modeId,next.c,next.d];
    if (next.a !== undefined || next.b !== undefined) layout.push(next.a,next.b);
    const nextKey = 'usaw.skm.ref.v1.'+JSON.stringify(layout);
    const nextCall = next.call ?? 0;
    if (key===nextKey && call===nextCall && labels.every((n,i)=>n===nextNames[i])) return;
    key = nextKey;
    call = nextCall;
    mode = nextMode;
    labels = [...nextNames];
    values = recall();
    el('[data-guide]').textContent = instructions[mode];
    draw();
  }
  root.addEventListener('input',event=>{
    const input = event.target;
    if (input.tagName !== 'INPUT') return;
    if (input.value) values[input.dataset.key] = input.value;
    else delete values[input.dataset.key];
    save();
  });
  root.addEventListener('click',event=>{
    const action = event.target.closest('button');
    if (!action) return;
    const {key:field,pick,minute,clear} = action.dataset;
    if (minute!==undefined) {
      const i = Number(minute);
      if (i!==call) onCall?.(i);
      el('[data-minute="'+i+'"]')?.focus({preventScroll:true});
    } else if (pick!==undefined) {
      if (values[field]===pick) delete values[field];
      else values[field] = pick;
      if (pick==='none') el('input[data-key="'+field+'"]').value = '';
      save();
    } else if (clear!==undefined && window.confirm('Clear scores for this round and layout on this device?')) {
      values = Object.create(null);
      memory.set(key,values);
      save();
      draw();
    }
  });
  host.append(root);
  update(objectives,names);
  return {update,destroy(){root.remove();memory.clear();}};
}
