// Map Maker, USAW Modern Field Map (3000 × 1688), 23 December 2026.
// These numeric IDs are persisted in briefing JSON. Append new entries, never renumber.
// The unplaced Location 25 has no coordinates. FOB labels are not objectives.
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
  ["City Hall",1255,1255], // 14
  ["City Hall Locker Bay",1250,1274], // 15
  ["Meat Grinder Hallway",1254,1175], // 16
  ["UPS",1464,1151], // 17
  ["Movie Theater",1559,1117], // 18
  ["Sports Shop",1611,1266], // 19
  ["Church",1752,1311], // 20
  ["School House",1760,1188], // 21
  ["Gas Station",1762,1441], // 22
  ["Dinner",1575,1533], // 23
  ["West Side Snake",1175,1392], // 24
  ["East Side Snake",1332,1393], // 25
  ["Tire Shop",1026,1406], // 26
  ["US Airsoft Shop",939,1412], // 27
  ["Bank",1101,1557], // 28
  ["Fire Station",939,1538], // 29
  ["General Store (1st floor Inside)",958,1175], // 30
  ["General Store (Outside Side Door)",1047,1139], // 31
  ["General Store Stairway",849,1205], // 32
  ["General Store (Inside 2nd Floor)",958,1175], // 33
  ["Garage",942,1112], // 34
  ["Ticket Box",873,309], // 35
  ["Bridge",753,362], // 36
  ["Zulu",934,832], // 37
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
  ["East Back Hallways",1503,1579], // 67
  ["Police Station Spawn/FOB",825,1071], // 68
  ["Aaron's Corner Spawn/FOB",1822,1036], // 69
  ["Stone's Slaughter House FOB",1497,411], // 70
];
const presets = [
  {"id":"skirmesh-crosswire","name":"Crosswire","c":38,"d":49},
  {"id":"skirmesh-switchback","name":"Switchback","c":38,"d":47},
  {"id":"skirmesh-crown-jewel","name":"Crown Jewel","c":36,"d":47},
  {"id":"skirmesh-full-sweep","name":"Full Sweep","c":36,"d":52},
  {"id":"skirmesh-failsafe","name":"Failsafe","c":44,"d":52},
];
export const layoutModes = presets.map(({id,name})=>({id,name}));
export const isLayoutMode = id => presets.some(p=>p.id===id);
export function resolveLayoutMode(modeId,title) {
  if (modeId) return isLayoutMode(modeId) ? modeId : null;
  const value = typeof title === 'string' ? title.trim().toLowerCase() : '';
  return presets.find(p=>p.name.toLowerCase()===value || p.id===value)?.id || null;
}
export function defaultObjectives(modeId) {
  const p = presets.find(a=>a.id===modeId);
  return p ? {modeId,c:p.c,d:p.d,call:0} : null;
}
const reserved = new Set([0,1,2,3,7,8,9,68,69,70]);
export const objectiveChoices = sites.map(([name],id)=>({id,name:name.replace(/^\d+ /,'')}))
  .filter(site=>!reserved.has(site.id)).sort((a,b)=>a.name.localeCompare(b.name));
export const timedCalls = id => id==='skirmesh-crosswire'||id==='skirmesh-switchback';
export function validObjectives(value,modeId) {
  if (!value || typeof value!=='object'||Array.isArray(value)||!isLayoutMode(modeId)||value.modeId!==modeId) return false;
  const {c,d,call} = value;
  return Object.keys(value).length===4 && c!==d && [c,d].every(id=>Number.isInteger(id)&&!!sites[id]&&!reserved.has(id))
    && Number.isInteger(call)&&call>=0&&call<=(timedCalls(modeId)?4:0);
}
export function normalizeObjectives(value,modeId) {
  return validObjectives(value,modeId) ? {modeId,c:value.c,d:value.d,call:value.call} : defaultObjectives(modeId);
}
export function objectivePoints({c,d}) {
  return [8,9,c,d].map((id,i)=>{
    const [title,x,y]=sites[id];
    return {letter:'ABCD'[i],id,name:title.replace(/^\d+ /,''),x:x/3000,y:y/1688,device:['8B 1E','8B 20','8B 34','8B 47'][i]};
  });
}
export const objectiveNames = value => objectivePoints(value).map(p=>p.name);
export const scoringPairs = [['AC','BD'],['AD','BC'],['AC','BD'],['AD','BC'],['AB','CD']];
export const switchbackCalls = ['A','D','B','C','ABCD'];
export function objectiveCaption(objectives) {
  const {call,modeId}=objectives;
  const minutes=(call+1)*5+' min';
  switch(modeId) {
    case 'skirmesh-crosswire': return minutes+' · Link '+scoringPairs[call].map(pair=>pair.split('').join(' + ')).join(' and ');
    case 'skirmesh-switchback': return minutes+' · '+(call===4?'All four boxes score':'Only '+switchbackCalls[call]+' scores');
    case 'skirmesh-crown-jewel': return 'D scores 2× · A, B and C score 1×';
    case 'skirmesh-full-sweep': return 'Scan for 5 seconds · Once per box in any order';
    case 'skirmesh-failsafe': return 'One Conex (A or B) and one field site (C or D) per attack';
    default: return '';
  }
}
