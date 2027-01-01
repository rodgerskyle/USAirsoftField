import { boundaries } from './skirmesh-boundaries.js';
import { defaultObjectives, normalizeObjectives, objectiveChoices, isPlaytestMode, objectivePoints, objectiveCaption, scoringPairs, switchbackCalls, timedCalls, validObjectives } from './skirmesh-layouts.js';
import { mountReferee } from './skirmesh-referee.js';

export const objectiveCSS = `
.rbm {container-type:inline-size}
.rbm-stage [data-landmark]{fill-opacity:.5;stroke-linejoin:round}
.rbm-stage [data-landmark][data-standby=true]{fill-opacity:.14;stroke-dasharray:8 6}
@keyframes rbmBeacon{0%,100%{fill-opacity:.28;stroke-opacity:.88}50%{fill-opacity:.72;stroke-opacity:1}}
@keyframes rbmLink{to{stroke-dashoffset:var(--link-shift)}}
@media(prefers-reduced-motion:no-preference){
  .rbm-stage [data-landmark][data-standby=false]{animation:rbmBeacon 2.4s ease-in-out infinite}
  .rbm-stage .rbm-link{animation:rbmLink 1.6s linear infinite}
}
.rbm-objectives,.rbm-placement {box-sizing:border-box;flex:none;min-width:0;background:#0b1d2f;color:#f5f8fc;font:600 1rem/1.3 system-ui,sans-serif}
.rbm-objectives {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.3em;padding:.45em}
.rbm-objectives strong {grid-column:1/-1;color:#ffdf69;text-align:center;font-size:1.08em}
.rbm-objectives span {display:flex;gap:.45em;align-items:center;padding:.25em .45em;background:#1b334b;border-radius:.3em;overflow-wrap:anywhere}
.rbm-objectives b {background:#f5f8fc;color:#102437;flex:none;border-radius:50%;width:1.65em;line-height:1.65;text-align:center}
.rbm-objectives[data-items="2"]{grid-template-columns:repeat(2,minmax(0,1fr))}
.rbm-objectives[data-items="6"]{grid-template-columns:repeat(3,minmax(0,1fr))}
.rbm-objectives[data-items="10"]{grid-template-columns:repeat(2,minmax(0,1fr));text-align:left}
.rbm-objectives[data-items="10"] strong{text-align:center}
.rbm-objectives[data-items="10"] small{font-weight:700;color:var(--pin-color)}
@container (min-width:940px){
  .rbm-objectives[data-items="10"]{grid-template-columns:repeat(5,minmax(0,1fr));grid-template-rows:auto auto auto;grid-auto-flow:column}
}
#event-briefing .rbm-objectives[data-items="10"]{grid-template-columns:repeat(5,minmax(0,1fr));grid-template-rows:auto auto auto;grid-auto-flow:column;font-size:1.16em}
.rbm-objectives span b{background:var(--pin-color,#f5f8fc)}
.rbm-objectives small{display:block;font-size:.8em;color:#bad0e5;font-weight:500;line-height:1.1}
.rbm-objectives span>div{min-width:0}
.rbm-placement button:focus-visible,.rbm-placement select:focus-visible{outline:2px solid #ffdf69}
.rbm-objectives span[data-highlight=true]{box-shadow:inset 0 0 0 2px #55f3cf}
.round-brief-tv .rbm-objectives {font-size:clamp(13px,2.05vh,3rem);padding:.25em .6em}
.rbm-placement {padding:.65rem;display:flex;align-items:end;gap:.5rem;flex-wrap:wrap}
.rbm-loading-locations .rbm-placement,.rbm-loading-locations .skm-ref{display:none}
.rbm-placement label {flex:1 1 12rem;min-width:0;color:#e3edfa;font:600 .9rem/1.4 system-ui,sans-serif}
.rbm-placement button,.rbm-placement select {border:1px solid #58728d;background:#203c57;color:#fff;font:600 .95rem system-ui,sans-serif;min-height:44px;cursor:pointer;border-radius:.45rem;padding:.45rem;margin:0}
.rbm-placement select {display:block;width:100%;margin-top:.2rem}
.rbm-placement button[aria-pressed=true]{color:#0b1d2f;background:#ffdf69}
.rbm-placement small {width:100%;color:#c5d9ee;line-height:1.5}
.rbm-placement small[data-warning=true] {color:#ffdf69}
.rbm-placement [role=group] {display:flex;gap:.3em;width:100%;flex-wrap:wrap}
.rbm-placement [role=group] button {flex:1}
${typeof window !== 'undefined' && window.CSS?.supports?.('container-type','inline-size') ? '@container (max-width:720px){.rbm-objectives[data-items]{grid-template-columns:repeat(2,minmax(0,1fr));font-size:.86rem}.rbm-placement [role=group] button{padding:.3rem;font-size:.82rem}}' : ''}
@media(max-width:720px){.rbm-objectives[data-items]{grid-template-columns:repeat(2,minmax(0,1fr));font-size:.86rem}.rbm-placement [role=group] button{padding:.3rem;font-size:.82rem}}
`;

function add(parent,tag,text,attrs={}) {
  const node=document.createElement(tag);
  if (text) node.textContent=text;
  for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
  parent.append(node);
  return node;
}

function pinColor(point) {
  if(point.role.startsWith('Camo')) return '#ffdf50';
  if(point.role.startsWith('Solid')) return '#7fceff';
  if(point.role.startsWith('Bag')) return 'EF'.includes(point.letter)?'#ffab87':'#6de7cd';
  if(point.role.startsWith('Cache')) return '#6de7cd';
  if(point.role==='Entry') return '#69e7b7';
  if(point.role==='Exit' || point.role.startsWith('Shield')) return '#ffab87';
  return 'AB'.includes(point.letter)?'#f5f8fc':'#ffdf69';
}

function highlight(value,letter) {
  if(value.modeId==='skirmesh-switchback') return switchbackCalls[value.call].includes(letter);
  return value.modeId==='skirmesh-crown-jewel' && letter==='D';
}

// Prefer a short vertical leader. Move to another side if the badge would hide
// a second objective, touch another letter, or run off the edge of the field.
function badgePosition({id,x,y},points,occupied,zoom){
  const shape=boundaries[id];
  if(!shape) return {cx:x,cy:y};
  const dx=shape.halfWidth*1600/3000+56/zoom;
  const dy=shape.halfHeight*900/1688+56/zoom;
  const gap=52/zoom;
  const candidates=[[0,-dy],[0,dy],[-dx,0],[dx,0],[-dx,-dy],[dx,-dy],[-dx,dy],[dx,dy]];
  let best,cost=Infinity;
  for(const [mx,my] of candidates){
    const cx=x+mx,cy=y+my;
    if(cx<gap || cx>1600-gap || cy<gap || cy>900-gap) continue;
    let penalty=occupied.some(b=>Math.hypot(cx-b.cx,cy-b.cy)<2*gap)?1000:0;
    for(const p of points){
      const other=boundaries[p.id];
      if(other && Math.abs(cx-p.x)<other.halfWidth*1600/3000+gap &&
        Math.abs(cy-p.y)<other.halfHeight*900/1688+gap) penalty+=100;
    }
    if(penalty<cost){cost=penalty;best={cx,cy};}
    if(!cost) break;
  }
  return best || {cx:x,cy:y};
}

function drawObjectives(layer,points,value,zoom,svg) {
  layer.replaceChildren();
  const positions=points.map(p=>({...p,x:p.x*1600,y:p.y*900}));
  if(value.modeId==='skirmesh-crosswire'){
    for(const pair of scoringPairs[value.call]){
      const [a,b]=[...pair].map(letter=>positions.find(p=>p.letter===letter));
      const dy=pair==='AD'?-200:pair==='BC'?200:pair==='CD'?205:0;
      const cy=Math.max(30,Math.min(870,(a.y+b.y)/2+dy));
      const d='M'+a.x+','+a.y+' Q'+(a.x+b.x)/2+','+cy+' '+b.x+','+b.y;
      for(const [stroke,w] of [['#081624',15],['#55f3cf',8]]) layer.append(svg('path',{
        d,class:'rbm-link',fill:'none',stroke,'stroke-width':w/zoom,style:'--link-shift:'+(-28/zoom),'stroke-dasharray':(16/zoom)+' '+(12/zoom),'stroke-linecap':'round'
      }));
    }
  }
  // Boundaries scale with the field. Keep the keylines and badges legible at every zoom.
  const occupied=[];
  for(const point of positions){
    const footprint=boundaries[point.id];
    if (!footprint) continue;
    const active=highlight(value,point.letter);
    const color=active?'#55f3cf':pinColor(point);
    const shape={d:footprint.d,transform:'scale('+1600/3000+' '+900/1688+')','stroke-linejoin':'round'};
    layer.append(svg('path',{...shape,fill:'none',stroke:'#06131e','stroke-width':18/zoom}));
    layer.append(svg('path',{...shape,fill:color,stroke:color,'stroke-width':(active?11:8)/zoom,
      'data-landmark':point.id,'data-standby':value.modeId==='heist-last-getaway'
        ? 'CDEF'.includes(point.letter) : value.modeId==='skirmesh-switchback' && !active}));
  }
  for(const point of positions){
    const {letter,x,y,name,role}=point;
    const {cx,cy}=badgePosition(point,positions,occupied,zoom);
    occupied.push({cx,cy});
    if(cx!==x || cy!==y){
      for(const [stroke,width] of [['#081624',10],[pinColor(point),4]]){
        layer.append(svg('line',{x1:x,y1:y,x2:cx,y2:cy,stroke,'stroke-width':width/zoom,'stroke-linecap':'round'}));
      }
    }
    const group=svg('g',{'data-box':letter,transform:'translate('+cx+' '+cy+') scale('+1/zoom+')'});
    const title=svg('title',{});
    title.textContent=[letter,role,name].filter(Boolean).join(' · ');
    group.append(title);
    if(highlight(value,letter)) group.append(svg('circle',{r:47,fill:'#55f3cf',stroke:'#081624','stroke-width':4}));
    group.append(svg('circle',{r:35,fill:pinColor(point),stroke:'#081624','stroke-width':6}));
    const text=svg('text',{y:15,fill:'#081624','text-anchor':'middle','font-size':43,'font-weight':900});
    text.textContent=letter;
    group.append(text);
    layer.append(group);
  }
}

// Player-facing artwork has no staff controls, device IDs or score data.
export function mountObjectives({outer,legend,layer,svg,editable,scoreKey,initial,onChange,heistDrop=false}) {
  let current=initial,referee,note;
  const banner=document.createElement('div');
  banner.className='rbm-objectives';
  legend.after(banner);
  const selects=[],calls=[];
  const modeId=initial.modeId;
  const twoCaches=heistDrop && modeId==='skirmesh-dead-drop';
  const visiblePoints=value=>twoCaches ? objectivePoints(value).slice(0,4) : objectivePoints(value);
  // Keep the six-slot Dead Drop format. If a hidden slot occupies a chosen
  // landmark, trade it for the visible slot's old location in the draft only.
  function move(value,key,id) {
    const next={...value,[key]:id};
    if(twoCaches && !validObjectives(next,modeId) && validObjectives(value,modeId)){
      const previous=objectivePoints(value).find(p=>p.key===key).id;
      for(const spare of ['e','f']){
        const swapped={...next,[spare]:previous};
        if(validObjectives(swapped,modeId))return swapped;
      }
    }
    return next;
  }
  const change=patch=>{
    const next={...current,...patch};
    if(validObjectives(next,modeId)) onChange(normalizeObjectives(next,modeId));
  };
  const onCall=call=>change({call});
  if(editable){
    const tools=add(outer,'div','',{class:'rbm-placement'});
    for(const {key,letter,role,device} of visiblePoints(defaultObjectives(modeId))){
      const label=[letter,timedCalls(modeId)?'':role,device].filter(Boolean).join(' · ');
      const select=add(add(tools,'label',label),'select','',{'data-objective':key});
      select.addEventListener('change',()=>change(move(current,key,Number(select.value))));
      selects.push({select,key});
    }
    if(modeId==='sticky-bomb'){
      add(tools,'button','Use cannon sites',{type:'button'}).addEventListener('click',()=>change({c:62,d:63}));
    } else {
      add(tools,'button','Swap A and B',{type:'button'}).addEventListener('click',()=>{
        const [a,b]=objectivePoints(current);
        change({a:b.id,b:a.id});
      });
    }
    add(tools,'button','Reset locations',{type:'button'}).addEventListener('click',()=>{
      onChange({...defaultObjectives(modeId),call:current.call});
    });
    if(timedCalls(modeId)){
      const group=add(tools,'div','',{role:'group','aria-label':'Elapsed scoring call'});
      for(let i=0;i<5;i++){
        const btn=add(group,'button',((i+1)*5)+' min',{type:'button','data-call':i});
        btn.addEventListener('click',()=>onCall(i));
        calls.push(btn);
      }
    }
    note=add(tools,'small','',{role:'status'});
  }
  function update(value,pins,zoom,refreshLocations=false){
    const changed=refreshLocations || value!==current || !note?.textContent;
    current=value;
    const waiting=!validObjectives(value,modeId);
    outer.classList.toggle('rbm-loading-locations',waiting);
    if(waiting){
      // Do not draw preset sites in place of newer assignments.
      layer.replaceChildren();
      banner.replaceChildren();
      add(banner,'strong','Waiting for the latest field locations…');
      return;
    }
    const points=visiblePoints(value);
    drawObjectives(layer,points,value,zoom,svg);
    banner.replaceChildren();
    banner.dataset.items=String(points.length);
    add(banner,'strong',twoCaches?'Two caches · Four tagged cash packets each · Carry one at a time':objectiveCaption(value));
    for(const p of points){
      const item=add(banner,'span','',{'data-highlight':highlight(value,p.letter)});
      add(item,'b',p.letter);
      item.style.setProperty('--pin-color',pinColor(p));
      const description=add(item,'div','');
      if(p.role) add(description,'small',p.role);
      description.append(document.createTextNode(p.name));
    }
    if(editable){
      if(changed) {
        selects.forEach(({select,key},i)=>{
          const point=points[i];
          if(refreshLocations || !select.options.length){
            select.replaceChildren();
            for(const {id,name} of objectiveChoices) add(select,'option',name,{value:id});
          }
          // Show an existing assignment even if it left the public catalog.
          // Offer only active locations for the staff member's next choice.
          select.querySelector('[data-retired]')?.remove();
          if(!objectiveChoices.some(site=>site.id===point.id)){
            add(select,'option',point.name+' (retired)',{value:point.id,'data-retired':'',disabled:''});
          }
          select.value=String(point.id);
          for(const opt of select.options) opt.disabled=opt.hasAttribute('data-retired') ||
            !validObjectives(move(value,key,Number(opt.value)),modeId);
        });
        calls.forEach((btn,i)=>btn.setAttribute('aria-pressed',String(i===value.call)));
      }
      const close=(a,b)=>Math.hypot((a.x-b.x)*1600,(a.y-b.y)*900)<75;
      const near=points.some((p,i)=>points.slice(i+1).some(q=>close(p,q)) ||
        Object.values(pins||{}).some(q=>q && close(p,q)));
      const preset=defaultObjectives(modeId);
      const suggested=points.filter(p=>p.suggested).map(p=>p.letter);
      const detail=modeId==='sticky-bomb' ? 'Confirm both target sites with the ref.' :
        modeId==='heist-last-getaway' ? 'Confirm four opening pickups at G–J. Use A and B all game. With 5:00 left, release bags at E and F and open C and D together.' :
        twoCaches ? 'A and B are team drops. Put four tagged cash packets at C and four at D. Neither cache needs a reader.' :
        modeId==='skirmesh-dead-drop' ? 'A and B are team drops. Caches C–F use six packs each and no readers.' :
        modeId==='skirmesh-shield-down' ? 'Keep target 8B 41 with the checkpoint at D.' :
        'A and B default to the Blue Conexes. Confirm all locations before play.';
      note.dataset.warning=String(near||suggested.length>0||selects.some(({key})=>value[key]!==preset[key]));
      note.textContent=(near?'Check nearby pins for overlap. Zoom in to inspect. ':'')+
        (suggested.length?'Suggested locations for '+suggested.join(', ')+'. ':'')+
        detail+(modeId==='heist-last-getaway'
          ? ' Only A–D use readers. Match any reader changes in Skirmesh.'
          : ' Move the readers and update Skirmesh separately.');
    }
    if(scoreKey && isPlaytestMode(modeId)){
      const names=points.map(p=>p.name);
      if(!referee) referee=mountReferee(outer,{scoreKey,objectives:value,names,onCall});
      else referee.update(value,names);
    }
  }
  return {update,destroy(){referee?.destroy();banner.remove();}};
}
