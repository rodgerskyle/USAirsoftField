import { boundaries } from './skirmesh-boundaries.js';

// Offline baseline from Map Maker, USAW Modern Field Map (3000 × 1688), 23 December 2026.
// These numeric IDs are persisted in briefing JSON. Append new entries, never renumber.
// Location 25, Location 76 and Location 81 have no shape in Map Maker.
// Use an interior anchor for irregular outlines whose bounding center is outside.
const sites = [
  ["01 Alpha Spawn",76,494], // 0
  ["02 Foxtrot Spawn",2912,929], // 1
  ["03 Bravo spawn",881,1640], // 2
  ["04 Charlie spawn",1740,1640], // 3
  ["05 Stone's Slaughter House",1496,411], // 4
  ["06 Gun Store",1448,939], // 5
  ["09 Comm Center",516,1171], // 6
  ["10 Delta Spawn",68,1285], // 7
  ["8 West Blue Conex",1251,561], // 8
  ["7 East Blue Conex",1687,623], // 9
  ["Missile Silo",1469,557], // 10
  ["Police Station",781,1070], // 11
  ["Paint Shop",1037,1284], // 12
  ["Wash Room",1486,1274], // 13
  ["City Hall",1255,1256], // 14
  ["City Hall Locker Bay",1250,1274], // 15
  ["Meat Grinder Hallway",1254,1175], // 16
  ["UPS",1464,1151], // 17
  ["Movie Theater",1559,1117], // 18
  ["Sports Shop",1611,1266], // 19
  ["Church",1752,1311], // 20
  ["School House",1760,1188], // 21
  ["Gas Station",1762,1441], // 22
  ["Dune's Dinner",1575,1533], // 23
  ["West Side Snake",1175,1392], // 24
  ["East Side Snake",1332,1393], // 25
  ["Tire Shop",1026,1406], // 26
  ["US Airsoft Shop",939,1412], // 27
  ["Bank",1055,1556], // 28
  ["Fire Station",939,1538], // 29
  ["General Store (1st floor Inside)",958,1175], // 30
  ["General Store (Outside Side Door)",1047,1139], // 31
  ["General Store Stairway",824,1180], // 32
  ["General Store (Inside 2nd Floor)",958,1175], // 33
  ["Garage",942,1112], // 34
  ["Ticket Box",873,309], // 35
  ["Bridge",753,362], // 36
  ["Zulu",910,833], // 37
  ["Supply Depot/MCX",645,755], // 38
  ["BBQ",528,1012], // 39
  ["South Scorpion",376,1039], // 40
  ["North Scorpion",375,931], // 41
  ["Taco Bell",223,1391], // 42
  ["Power Hub",451,1393], // 43
  ["Power Hub Courtyard",453,1502], // 44
  ["Nathan's House",676,1399], // 45
  ["USPS",1301,1088], // 46
  ["Black Truck",1562,1030], // 47
  ["Aaron's Corner",1823,1034], // 48
  ["North Red City",2282,703], // 49
  ["South Red City",2272,888], // 50
  ["East Red City",2405,921], // 51
  ["Pallet Town",2280,1423], // 52
  ["Jail",1211,1478], // 53
  ["Sheriff Station",1245,1545], // 54
  ["Sheriff Station Locker Bay",1246,1521], // 55
  ["Bathroom's Hallway",1328,1544], // 56
  ["North Bathroom",1358,1554], // 57
  ["South Bathroom",1357,1584], // 58
  ["Storage Room",1358,1514], // 59
  ["West Wall",1380,759], // 60
  ["East Wall",1535,771], // 61
  ["West Cannon",1214,604], // 62
  ["East Cannon",1707,670], // 63
  ["Black SUV",1155,1029], // 64
  ["Jeep",854,992], // 65
  ["West Back Hallways",1032,1630], // 66
  ["East Back Hallways",1550,1627], // 67
  ["Police Station Spawn/FOB",825,1071], // 68
  ["Aaron's Corner Spawn/FOB",1822,1036], // 69
  ["Stone's Slaughter House FOB",1497,411], // 70
  ["Armory",449,616], // 71
  ["Dave's Dinner",305,1544], // 72
  ["Shane's Med Center",791,1228], // 73
  ["Hotel Bravo",793,1503], // 74
  ["Laundry",1113,924], // 75
  ["Hardware",1249,932], // 76
  ["Daily News",1215,1079], // 77
  ["Flourist",1360,934], // 78
  ["Sam's Club",1534,939], // 79
  ["Kyle's Pub",1620,937], // 80
  ["Deli",1873,710], // 81
  ["Bakery",2006,895], // 82
  ["Attorney's office",1147,1545], // 83
  ["Barber Shop",1727,1106], // 84
  ["Hotel Plaza",1467,1556], // 85
  ["Kill House",1120,1255], // 86
  ["Homested",912,1285], // 87
  ["Trevor's House",1215,376], // 88
  ["Cabin House",1776,463], // 89
  ["Utilities Building",1548,1394], // 90
];
// Only the original seed includes numeric reader prefixes.
for (const site of sites) site[0]=site[0].replace(/^\d+ /,'');
const manual = [
  {"id":"skirmesh-crosswire","name":"Crosswire","c":38,"d":49},
  {"id":"skirmesh-switchback","name":"Switchback","c":38,"d":47},
  {"id":"skirmesh-crown-jewel","name":"Crown Jewel","c":36,"d":47},
  {"id":"skirmesh-full-sweep","name":"Full Sweep","c":36,"d":52},
  {"id":"skirmesh-failsafe","name":"Failsafe","c":44,"d":52},
];
// The Skirmesh preset supplies reader locations. For a position absent from
// that preset, show a proposed placement to the referee for confirmation.
const original = [
  {id:'skirmesh-gridlock',name:'Gridlock',c:12,d:13,roles:['Capture','Capture','Capture','Capture']},
  {id:'skirmesh-dead-drop',name:'Dead Drop',c:38,d:49,e:44,f:52,
    roles:['Camo drop','Solid drop','Cache 1','Cache 2','Cache 3','Cache 4'],suggested:'cdef'},
  {id:'skirmesh-ghost-run',name:'Ghost Run',c:5,d:4,roles:['Stop','Stop','Entry','Exit']},
  {id:'skirmesh-last-reserves',name:'Last Reserves',c:38,d:49,
    roles:['Control','Control','Camo drop','Solid drop'],suggested:'cd'},
  {id:'skirmesh-vault-shift',name:'Vault Shift',c:38,d:49,
    roles:['Control','Control','Camo vault','Solid vault'],suggested:'cd'},
  {id:'skirmesh-shield-down',name:'Shield Down',c:47,d:10,
    roles:['Relay','Relay','Relay','Shield + checkpoint'],suggested:'c'},
  {id:'sticky-bomb',name:'Sticky Bomb',c:8,d:9,roles:['Site A','Site B']},
];
// This is a briefing for one cash finale. Keep it out of regular missions,
// playtests, quick briefings and detection by round name.
const getaway = {
  id:'heist-last-getaway',
  locations:{a:62,b:63,c:44,d:43,e:8,f:9,g:38,h:14,i:21,j:49},
  roles:['Camo bank','Solid bank','Camo extraction','Solid extraction',
    'Bag 05 · 5:00 left','Bag 06 · 5:00 left','Bag 01 · Start','Bag 02 · Start','Bag 03 · Start','Bag 04 · Start'],
  suggested:'ghij'
};
const presets = [...original,...manual];
export const layoutModes = presets.map(({id,name})=>({id,name}));
export const isLayoutMode = id => presets.some(p=>p.id===id);
export const isPlaytestMode = id => manual.some(p=>p.id===id);
export function resolveLayoutMode(modeId,title) {
  if (modeId) return isLayoutMode(modeId) ? modeId : null;
  const value = typeof title === 'string' ? title.trim().toLowerCase() : '';
  return presets.find(p=>p.name.toLowerCase()===value || p.id===value)?.id || null;
}
// Sticky Bomb already stores its two readers under c/d. Other modes used to
// imply both Conexes. Keep their old wire format until a reader moves.
const conexDefaults = {a:8,b:9};
export const locationKeys = id => id===getaway.id ? Object.keys(getaway.locations) :
  id==='sticky-bomb' ? ['c','d'] :
  id==='skirmesh-dead-drop' ? ['a','b','c','d','e','f'] : ['a','b','c','d'];
const locationId = (value,key) => value.modeId===getaway.id || Object.hasOwn(value,key) ? value[key] : conexDefaults[key];
export function defaultObjectives(modeId) {
  if (modeId===getaway.id) return {modeId,...getaway.locations,call:0};
  const preset = presets.find(a=>a.id===modeId);
  return preset ? {modeId,c:preset.c,d:preset.d,...(preset.e!=null?{e:preset.e,f:preset.f}:{}),call:0} : null;
}
const reserved = new Set([0,1,2,3,7,68,69,70]);
const isSpawn = (id,name) => reserved.has(id) || /spawn|\bf\.?\s*o\.?\s*b\b|forward operating base/i.test(name);
export const fieldLandmarks = [];
export const objectiveChoices = [];

// Consumers keep references to these arrays. Retired IDs continue to resolve
// in saved briefings, but are never offered for a new assignment.
function refreshChoices(active) {
  active.sort((a,b)=>a.name.localeCompare(b.name));
  const choices=active.filter(({id,name})=>!isSpawn(id,name)).map(({id,name})=>({id,name}));
  fieldLandmarks.splice(0,fieldLandmarks.length,...active);
  objectiveChoices.splice(0,objectiveChoices.length,...choices);
}
refreshChoices(sites.map(([name,x,y],id)=>({id,name,x,y})));

const listeners=new Set();
let revision=0;

export function subscribeFieldMap(callback) {
  listeners.add(callback);
  return ()=>{ listeners.delete(callback); };
}

// Accept only the absolute polygons and circular arcs used by Map Maker.
function validOutline(d) {
  if (typeof d!=='string' || d.length>32768 || !/^M[0-9., LA]+Z$/.test(d)) return false;
  const segments=d.slice(0,-1).split(/(?=[LA])/);
  if (segments.length<3) return false;
  return segments.every(segment=>{
    const arc=segment[0]==='A';
    const tokens=segment.slice(1).trim().split(/[ ,]+/);
    if (tokens.length!==(arc?7:2) || !tokens.every(s=>/^\d+(\.\d+)?$/.test(s))) return false;
    const [x,y]=tokens.slice(-2).map(Number);
    return x<=3000 && y<=1688 && (!arc || (Number(tokens[0])<=3000 && Number(tokens[1])<=1688 &&
      Number(tokens[2])<=360 && /^[01]$/.test(tokens[3]) && /^[01]$/.test(tokens[4])));
  });
}

export function installFieldMap(snapshot) {
  if (!Number.isSafeInteger(snapshot?.revision) || snapshot.revision<=revision) return false;
  const {locations}=snapshot;
  if (!Array.isArray(locations) || locations.length<sites.length || locations.length>512) return false;
  const next=[],shapes={},active=[],names=new Set();
  for (const row of locations) {
    if (!row || row.id!==next.length) return false;
    const {id,name,x,y,d,halfWidth,halfHeight,retired=false}=row;
    if (typeof name!=='string' || !name.trim() || name.length>96 || names.has(name.toLowerCase()) ||
        /[<>\u202a-\u202e\u2066-\u2069]/.test(name) || [...name].some(ch=>ch.charCodeAt(0)<32) ||
        typeof retired!=='boolean' ||
        ![x,y,halfWidth,halfHeight].every(Number.isFinite) ||
        x<0 || x>3000 || y<0 || y>1688 || halfWidth<=0 || halfWidth>3000 ||
        halfHeight<=0 || halfHeight>1688 || !validOutline(d)) return false;
    names.add(name.toLowerCase());
    next.push([name,x,y]);
    shapes[id]={d,halfWidth,halfHeight};
    if (!retired) active.push({id,name,x,y});
  }
  if (!active.length) return false;
  // Replace the complete snapshot only after every entry has passed validation.
  sites.splice(0,sites.length,...next);
  Object.assign(boundaries,shapes);
  refreshChoices(active);
  revision=snapshot.revision;
  for (const update of [...listeners]) {
    try { update(revision); } catch (error) { console.error('Unable to refresh field map',error); }
  }
  return true;
}

function watchFieldMap() {
  if (typeof window==='undefined' || typeof document==='undefined' || typeof window.fetch!=='function') return;
  const {origin,protocol,hostname}=window.location || {};
  const sameSite=['https://app.usairsoftfield.com','https://usaw-field-companion.pink-bud-3735.chatgpt.site'].includes(origin);
  const website=['https://www.usairsoftfield.com','https://usairsoftfield.com'].includes(origin);
  const mobile=origin==='https://localhost' || (protocol==='capacitor:' && hostname==='localhost');
  if (!sameSite && !website && !mobile) return;
  const url=(sameSite?'':'https://app.usairsoftfield.com')+'/api/skirmesh/field-map';
  let loading=false;
  async function refresh() {
    if (loading || document.hidden) return;
    loading=true;
    const controller=new AbortController();
    const timeout=window.setTimeout(()=>controller.abort(),15000);
    try {
      const response=await window.fetch(url,{
        credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal
      });
      if (response.ok) installFieldMap(await response.json());
    } catch {
      // A temporary outage keeps the last good map, including the offline seed.
    } finally {
      window.clearTimeout(timeout);
      loading=false;
    }
  }
  document.addEventListener('visibilitychange',refresh);
  window.setInterval(refresh,120000);
  refresh();
}
watchFieldMap();

export const timedCalls = id => id==='skirmesh-crosswire'||id==='skirmesh-switchback';
function checkObjectives(value,modeId,allowPending) {
  if (!value || typeof value!=='object'||Array.isArray(value)||(modeId!==getaway.id&&!isLayoutMode(modeId))||value.modeId!==modeId) return false;
  const keys=locationKeys(modeId);
  if (Object.keys(value).some(k=>k!=='modeId' && k!=='call' && !keys.includes(k)) || !Number.isInteger(value.call) ||
      value.call<0 || value.call>(timedCalls(modeId)?4:0)) return false;
  const ids=keys.map(k=>locationId(value,k));
  if (!ids.every(id=>Number.isInteger(id) && id>=0 && id<512 && (sites[id] ?
    !isSpawn(id,sites[id][0]) : allowPending))) return false;
  // Some landmarks (e.g. separate floors) share a single map position.
  return new Set(ids.map(id=>sites[id] ? sites[id].slice(1).join(',') : id)).size===ids.length;
}
export function validObjectives(value,modeId) {
  return checkObjectives(value,modeId,false);
}
// A saved round can arrive before the public map fetch. Preserve its payload
// for the next revision, without allowing unresolved IDs through validation.
export function pendingObjectives(value,modeId) {
  return checkObjectives(value,modeId,true) && locationKeys(modeId).some(key=>!sites[locationId(value,key)]);
}
export function normalizeObjectives(value,modeId) {
  const result=defaultObjectives(modeId);
  if(result && validObjectives(value,modeId)){
    for(const key of locationKeys(modeId)){
      const id=locationId(value,key);
      if(modeId===getaway.id || id!==conexDefaults[key]) result[key]=id;
    }
    result.call=value.call;
  }
  return result;
}
export function objectivePoints(value) {
  const finale=value.modeId===getaway.id;
  const preset=finale ? getaway : presets.find(p=>p.id===value.modeId);
  return locationKeys(value.modeId).map((key,i)=>{
    const id=locationId(value,key);
    const [title,x,y]=sites[id];
    const letter='ABCDEFGHIJ'[i];
    const role=preset?.roles?.[i] || playtestRole(value,letter);
    const cache=value.modeId==='skirmesh-dead-drop' && i>=2;
    const defaults=finale ? getaway.locations : preset;
    return {letter,id,name:title,x:x/3000,y:y/1688,
      key, role, suggested:!!preset?.suggested?.includes(key) && defaults[key]===id,
      device:cache||i>=4 ? null : ['8B 1E','8B 20','8B 34','8B 47'][i]};
  });
}
export const objectiveNames = value => objectivePoints(value).map(p=>p.name);
export const scoringPairs = [['AC','BD'],['AD','BC'],['AC','BD'],['AD','BC'],['AB','CD']];
export const switchbackCalls = ['A','D','B','C','ABCD'];
function playtestRole({modeId,call},letter) {
  switch(modeId){
    case 'skirmesh-crosswire': {
      const pair=scoringPairs[call].find(link=>link.includes(letter));
      return 'Link with '+pair.replace(letter,'');
    }
    case 'skirmesh-switchback': return switchbackCalls[call].includes(letter)?'Scoring now':'Standby';
    case 'skirmesh-crown-jewel': return letter==='D'?'Crown · 2×':'Capture · 1×';
    case 'skirmesh-full-sweep': return 'Collect';
    case 'skirmesh-failsafe': return 'AB'.includes(letter)?'Site A or B':'Site C or D';
    default: return '';
  }
}
export function objectiveCaption(objectives) {
  const {call,modeId}=objectives;
  const minutes=(call+1)*5+' min';
  switch(modeId) {
    case getaway.id: return 'Bank $10,000 all game · At 5:00 left, bags 05–06 enter play and $20,000 extraction opens';
    case 'skirmesh-gridlock': return 'Hold any of the four points · All score equally';
    case 'skirmesh-dead-drop': return 'Six packs per cache · Bank one at a time at your team’s drop';
    case 'skirmesh-ghost-run': return 'Enter at C → visit A and B in either order → exit at D within 20 min';
    case 'skirmesh-last-reserves': return 'Hold A and B · Each pack delivered to your drop adds 4 tickets';
    case 'skirmesh-vault-shift': return 'Collect at A or B · Bank drives at your vault for 300 points each';
    case 'skirmesh-shield-down': return 'At 15 min, most relays wins the attack · Wait for the ref to open D';
    case 'sticky-bomb': return 'Keep your prop on the opposing target for 3 minutes';
    case 'skirmesh-crosswire': return minutes+' · Link '+scoringPairs[call].map(pair=>pair.split('').join(' + ')).join(' and ');
    case 'skirmesh-switchback': return minutes+' · '+(call===4?'All four boxes score':'Only '+switchbackCalls[call]+' scores');
    case 'skirmesh-crown-jewel': return 'D scores 2× · A, B and C score 1×';
    case 'skirmesh-full-sweep': return 'Scan for 5 seconds · Once per box in any order';
    case 'skirmesh-failsafe': return 'Detonate one site from each pair per attack · A or B, plus C or D';
    default: return '';
  }
}
