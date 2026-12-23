import { defaultObjectives, objectiveChoices, objectivePoints, objectiveCaption, scoringPairs, switchbackCalls, timedCalls, validObjectives } from './skirmesh-layouts.js';
import { mountReferee } from './skirmesh-referee.js';

export const objectiveCSS = `
.rbm {container-type:inline-size}
.rbm-objectives,.rbm-placement {box-sizing:border-box;flex:none;min-width:0;background:#0b1d2f;color:#f5f8fc;font:600 1rem/1.3 system-ui,sans-serif}
.rbm-objectives {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.3em;padding:.45em}
.rbm-objectives strong {grid-column:1/-1;color:#ffdf69;text-align:center;font-size:1.08em}
.rbm-objectives span {display:flex;gap:.45em;align-items:center;padding:.25em .45em;background:#1b334b;border-radius:.3em;overflow-wrap:anywhere}
.rbm-objectives b {background:#f5f8fc;color:#102437;flex:none;border-radius:50%;width:1.65em;line-height:1.65;text-align:center}
.rbm-objectives span:nth-last-child(-n+2) b {background:#ffdf69}
.rbm-objectives span[data-highlight=true]{box-shadow:inset 0 0 0 2px #55f3cf}
.round-brief-tv .rbm-objectives {font-size:clamp(13px,2.05vh,3rem);padding:.25em .6em}
.rbm-placement {padding:.65rem;display:flex;align-items:end;gap:.5rem;flex-wrap:wrap}
.rbm-placement label {flex:1 1 12rem;min-width:0;color:#e3edfa;font:600 .9rem/1.4 system-ui,sans-serif}
.rbm-placement button,.rbm-placement select {border:1px solid #58728d;background:#203c57;color:#fff;font:600 .95rem system-ui,sans-serif;min-height:44px;cursor:pointer;border-radius:.45rem;padding:.45rem;margin:0}
.rbm-placement select {display:block;width:100%;margin-top:.2rem}
.rbm-placement button[aria-pressed=true]{color:#0b1d2f;background:#ffdf69}
.rbm-placement small {width:100%;color:#c5d9ee;line-height:1.5}
.rbm-placement small[data-warning=true] {color:#ffdf69}
.rbm-placement [role=group] {display:flex;gap:.3em;width:100%;flex-wrap:wrap}
.rbm-placement [role=group] button {flex:1}
${typeof window !== 'undefined' && window.CSS?.supports?.('container-type','inline-size') ? '@container (max-width:720px){.rbm-objectives{grid-template-columns:repeat(2,minmax(0,1fr));font-size:.86rem}.rbm-placement [role=group] button{padding:.3rem;font-size:.82rem}}' : ''}
@media(max-width:720px){.rbm-objectives{grid-template-columns:repeat(2,minmax(0,1fr));font-size:.86rem}.rbm-placement [role=group] button{padding:.3rem;font-size:.82rem}}
`;

function add(parent,tag,text,attrs={}) {
  const node=document.createElement(tag);
  if (text) node.textContent=text;
  for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
  parent.append(node);
  return node;
}

function highlight(value,letter) {
  if(value.modeId==='skirmesh-switchback') return switchbackCalls[value.call].includes(letter);
  return value.modeId==='skirmesh-crown-jewel' && letter==='D';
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
        d,fill:'none',stroke,'stroke-width':w/zoom,'stroke-dasharray':(16/zoom)+' '+(12/zoom),'stroke-linecap':'round'
      }));
    }
  }
  for(const {letter,x,y,name} of positions){
    const group=svg('g',{'data-box':letter,transform:'translate('+x+' '+y+') scale('+1/zoom+')'});
    const title=svg('title',{});
    title.textContent=letter+' · '+name;
    group.append(title);
    if(highlight(value,letter)) group.append(svg('circle',{r:47,fill:'#55f3cf',stroke:'#081624','stroke-width':4}));
    group.append(svg('circle',{r:35,fill:'AB'.includes(letter)?'#f5f8fc':'#ffdf69',stroke:'#081624','stroke-width':6}));
    const text=svg('text',{y:15,fill:'#081624','text-anchor':'middle','font-size':43,'font-weight':900});
    text.textContent=letter;
    group.append(text);
    layer.append(group);
  }
}

// Player-facing artwork has no staff controls, device IDs or score data.
export function mountObjectives({outer,legend,layer,svg,editable,scoreKey,initial,onChange}) {
  let current=initial,referee,note;
  const banner=document.createElement('div');
  banner.className='rbm-objectives';
  legend.after(banner);
  const selects=[],calls=[];
  const modeId=initial.modeId;
  const change=patch=>{
    const next={...current,...patch};
    if(validObjectives(next,modeId)) onChange(next);
  };
  const onCall=call=>change({call});
  if(editable){
    const tools=add(outer,'div','',{class:'rbm-placement'});
    for(const [key,device] of [['c','C · 8B 34'],['d','D · 8B 47']]){
      const select=add(add(tools,'label',device),'select','',{'data-objective':key});
      for(const {id,name} of objectiveChoices) add(select,'option',name,{value:id});
      select.addEventListener('change',()=>change({[key]:Number(select.value)}));
      selects.push(select);
    }
    add(tools,'button','Reset locations',{type:'button'}).addEventListener('click',()=>{
      const {c,d}=defaultObjectives(modeId);
      change({c,d});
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
  function update(value,pins,zoom){
    current=value;
    const points=objectivePoints(value);
    drawObjectives(layer,points,value,zoom,svg);
    banner.replaceChildren();
    add(banner,'strong',objectiveCaption(value));
    for(const p of points){
      const item=add(banner,'span','',{'data-highlight':highlight(value,p.letter)});
      add(item,'b',p.letter);
      item.append(document.createTextNode(p.name));
    }
    if(editable){
      const {c,d,call}=value;
      selects.forEach((select,i)=>{
        select.value=String(i?d:c);
        for(const opt of select.options) opt.disabled=Number(opt.value)===(i?c:d);
      });
      calls.forEach((btn,i)=>btn.setAttribute('aria-pressed',String(i===call)));
      const close=(a,b)=>Math.hypot((a.x-b.x)*1600,(a.y-b.y)*900)<75;
      const near=points.some((p,i)=>points.slice(i+1).some(q=>close(p,q)) ||
        Object.values(pins||{}).some(q=>q && close(p,q)));
      const preset=defaultObjectives(modeId);
      note.dataset.warning=String(near||c!==preset.c||d!==preset.d);
      note.textContent=(near?'Check nearby pins for overlap. Zoom in to inspect. ':'')+
        'A · 8B 1E and B · 8B 20 stay in the blue Conexes. Changes apply to this briefing only. Move C and D and match their locations in Skirmesh before play.';
    }
    if(scoreKey){
      const names=points.map(p=>p.name);
      if(!referee) referee=mountReferee(outer,{scoreKey,objectives:value,names,onCall});
      else referee.update(value,names);
    }
  }
  return {update,destroy(){referee?.destroy();banner.remove();}};
}
