import {mountBriefingMap} from './round-briefing-map.js';
import {layoutModes, isLayoutMode, defaultObjectives} from './skirmesh-layouts.js';

// The planner owns private drafts. Only the mode explicitly sent from this
// desk follows edits, and another TV selection always revokes that link.
export function createMapPlanner(trigger, imageUrl, request) {
  const drafts = new Map();
  const deskHide=trigger.parentElement.querySelector('[data-console-quick-hide]');
  const deskStatus=trigger.parentElement.querySelector('[data-console-quick-status]');
  const label=id=>layoutModes.find(mode=>mode.id===id)?.name;
  let dialog, canvas, lastMode, revision, quick, scheduled, running, locked=true;
  let linked, flight, queued, timer, error='';
  const canShow=()=>request && !locked && !scheduled && !running && Number.isSafeInteger(revision);
  const current=()=>drafts.get(lastMode) || {
    marks:[],view:{zoom:1,x:.5,y:.5},objectives:defaultObjectives(lastMode),
  };
  function pause(){
    clearTimeout(timer);
    linked=null;
    queued=null;
  }
  function paint(){
    const onAir=quick ? label(quick.modeId)+' on Barracks TV' : '';
    const busy=!!flight;
    const sending=busy || !!queued;
    const stopDisabled=locked || busy || scheduled || running;
    deskHide.hidden=!quick || !request;
    deskHide.disabled=!!stopDisabled;
    const message=error || onAir;
    if(deskStatus.textContent!==message) deskStatus.textContent=message;
    deskStatus.hidden=!message;
    if(!dialog) return;
    const show=dialog.querySelector('[data-quick-show]');
    const hide=dialog.querySelector('[data-quick-hide]');
    const status=dialog.querySelector('[data-quick-status]');
    const live=linked===lastMode && quick?.modeId===lastMode;
    const same=quick?.modeId===lastMode;
    const details=error || (locked ? 'Waiting for the staff board.' :
      scheduled ? 'A scheduled briefing is on TV. Hide that briefing before showing this map.' :
      running ? 'A game is in progress. You can preview maps here.' :
      sending ? 'Updating Barracks TV…' :
      live ? onAir+'. Edits appear live. Closing leaves the map on TV.' :
      quick ? onAir+'. This preview stays private until you send it.' :
      'Private preview. Only the player map will appear on TV.');
    if(status.textContent!==details) status.textContent=details;
    status.dataset.live=String(live && !error);
    status.dataset.error=String(!!error);
    show.hidden=!!live;
    show.disabled=!canShow() || sending;
    const action=same?'Update Barracks TV':'Show on Barracks TV';
    if(show.textContent!==action) show.textContent=action;
    hide.hidden=!quick;
    hide.disabled=!!stopDisabled;
    dialog.querySelector('[data-quick-tools]').hidden=!request;
  }
  function update(board,now,disabled,inPlay){
    locked=disabled;
    running=inPlay;
    const next=board.briefingDisplayRevision;
    if (Number.isSafeInteger(next) && (revision==null || next>=revision)){
      const incoming=board.quickBriefing;
      const showing=incoming && Date.parse(incoming.expiresAt)>now && !board.briefingGameId && !running;
      // A poll can see our own write just before its acknowledgement. Only
      // that acknowledgement may keep the editor linked across revisions.
      if(!flight && (next!==revision || !showing)) pause();
      if(next!==revision && !flight) error='';
      revision=next;
      scheduled=!!board.briefingGameId;
      quick=showing?incoming:null;
    }
    if(locked || running || scheduled) pause();
    paint();
  }
  async function send(map){
    if(!canShow() || flight || (!map && !quick)) return;
    clearTimeout(timer);
    queued=null;
    error='';
    const controller=new AbortController();
    flight=controller;
    const body=map ? {action:'showQuickBriefing',displayRevision:revision,map} :
      {action:'hideQuickBriefing',displayRevision:revision};
    const timeout=setTimeout(()=>controller.abort(),10000);
    paint();
    try {
      const result=await request('/api/live-games',{method:'POST',body,signal:controller.signal});
      if(flight!==controller) return;
      if(!result?.ok || result.displayRevision!==body.displayRevision+1 ||
          result.displayRevision<revision || (map ? result.quickBriefing?.modeId!==map.objectives.modeId : result.quickBriefing!=null)){
        throw Error('The TV selection changed. Check the latest map before sending again.');
      }
      revision=result.displayRevision;
      quick=result.quickBriefing;
      scheduled=false;
    } catch(problem){
      if(flight!==controller) return;
      pause();
      error=problem?.name==='AbortError'?'TV update timed out. Check the display before trying again.':
        (problem?.message || 'Could not confirm the TV change. Check the connection and try again.');
    } finally {
      clearTimeout(timeout);
      if(flight===controller){
        flight=null;
        paint();
        // A final edit to the on-air map can arrive during the last send.
        // Finish it even if the picker has moved on to a private preview.
        if(queued && canShow()){
          if(linked) schedule(queued);
          else void send(queued);
        }
      }
    }
  }
  function schedule(map){
    if(!linked || linked!==map.objectives.modeId || !canShow()) return;
    queued=map;
    clearTimeout(timer);
    if(!flight) timer=setTimeout(()=>send(map),300);
    paint();
  }
  function showMap(){
    if(!canShow() || flight || queued) return;
    linked=lastMode;
    void send(current());
  }
  function hideMap(){
    if(!quick || flight || !canShow()) return;
    pause();
    void send(null);
  }
  deskHide.addEventListener('click',hideMap);
  function close() {
    if (!dialog) return;
    canvas?.destroy();
    canvas = null;
    const current = dialog;
    dialog = null;
    if (current.open) current.close?.();
    current.remove();
    if (trigger.isConnected && !trigger.closest('[hidden]')) trigger.focus({preventScroll:true});
  }
  function open(selectedMode) {
    if (dialog) return;
    dialog = document.createElement('dialog');
    dialog.className = 'skm-planner';
    dialog.setAttribute('aria-label','Skirmesh map planner');
    dialog.innerHTML = `<style>
      dialog.skm-planner{box-sizing:border-box;margin:auto;background:#0c1c2d;color:#f1f7ff;width:min(1120px,97vw);max-width:100%;max-height:95vh;max-height:95dvh;padding:0;border:1px solid #42607c;border-radius:14px;overflow:auto;overscroll-behavior:contain;text-align:left;font:16px/1.35 system-ui,sans-serif}
      .skm-planner::backdrop{background:rgba(3,11,20,.8)}
      .skm-planner [hidden]{display:none!important}
      .skm-planner .skm-tv{display:flex;align-items:center;gap:.5rem;flex-wrap:wrap;padding:.5rem 1rem;border-bottom:1px solid #304b64}
      .skm-tv [data-quick-status]{font-size:.9rem;flex:1 1 16rem;color:#d3e3f4}
      .skm-tv [data-live=true]{font-weight:700;color:#70f1ca}
      .skm-tv [data-error=true]{color:#ffcd9c}
      .skm-tv button{background:#ffdc65;color:#0b1a2b;border:1px solid #ffdc65;border-radius:8px;font:700 .96rem/1.2 system-ui,sans-serif;padding:.55rem .85rem;min-height:44px;cursor:pointer}
      .skm-tv [data-quick-hide]{background:#1a344d;border-color:#89a8c6;color:white}
      .skm-tv button:disabled{opacity:.55;cursor:default}
      .skm-tv button:focus-visible{outline:3px solid white;outline-offset:2px}
      @media(max-width:670px){.skm-planner .skm-tv{padding:.45rem .55rem}.skm-tv button{flex:1 1 auto;padding:.4rem .55rem}}
      .skm-planner .skm-top{display:flex;flex-wrap:wrap;align-items:center;gap:.6rem;justify-content:space-between;padding:.75rem 1rem;background:#13283d}
      .skm-planner .skm-title{flex:1 1 17rem;min-width:0}
      .skm-planner .skm-title strong{display:block;color:#fff;font-size:1.1rem;font-weight:750}
      .skm-planner .skm-title small{color:#c2d7ed;display:block;font-size:.84rem;margin:.12rem 0 0}
      .skm-planner .skm-top label{display:grid;min-width:0;flex:1 1 12rem;color:#c2d7ed;margin:0;font:600 .84rem/1.4 system-ui,sans-serif;gap:.2rem}
      .skm-planner .skm-top button,.skm-planner .skm-top select{box-sizing:border-box;color:#f6fbff;border:1px solid #577592;background:#1d3954;border-radius:8px;min-height:44px;padding:.45rem .75rem;cursor:pointer;margin:0;font:650 .95rem/1.25 system-ui,sans-serif}
      .skm-planner .skm-top select{width:100%;min-width:0;color:#102338;background:#f4f8ff;font-size:1rem}
      .skm-planner .skm-top button[aria-pressed=true]{background:#ffdb61;color:#081625}
      .skm-planner .skm-top :focus-visible{outline:3px solid #ffdc65;outline-offset:2px}
      .skm-planner [data-planner-surface]{margin:.6rem}
      .skm-planner [data-planner-surface] .rbm:not(.rbm-edit){max-width:min(100%,125vh);margin:auto}
      @media(max-width:670px){.skm-planner .skm-top{padding:.55rem;gap:.45rem}.skm-planner .skm-title{flex-basis:65%}.skm-planner .skm-top label{order:3;flex-basis:54%}.skm-planner [data-player-view]{order:4;align-self:end}.skm-planner [data-planner-surface]{margin:.25rem}}
    </style>
    <div class="skm-top"><div class="skm-title"><strong>Skirmesh map planner</strong>
    <small>No round required. TV maps clear after 30 minutes without edits or when play starts.</small></div>
    <label>Skirmesh game<select aria-label="Skirmesh game" data-planner-mode></select></label>
    <button type="button" data-player-view aria-pressed="false">Player view</button>
    <button type="button" data-planner-close>Close</button></div>
    <div class="skm-tv" data-quick-tools hidden>
      <span role="status" data-quick-status></span>
      <button type="button" data-quick-show>Show on Barracks TV</button>
      <button type="button" data-quick-hide hidden>Hide from TV</button>
    </div>
    <div data-planner-surface></div>`;
    const picker=dialog.querySelector('[data-planner-mode]');
    const player=dialog.querySelector('[data-player-view]');
    const host=dialog.querySelector('[data-planner-surface]');
    for (const mode of layoutModes) {
      const option=document.createElement('option');
      option.textContent=mode.name;
      option.value=mode.id;
      picker.append(option);
    }
    dialog.querySelector('[data-quick-show]').addEventListener('click',showMap);
    dialog.querySelector('[data-quick-hide]').addEventListener('click',hideMap);
    if(quick && !drafts.has(quick.modeId)) drafts.set(quick.modeId,quick.map);
    picker.value=lastMode || quick?.modeId || (isLayoutMode(selectedMode) ? selectedMode : 'skirmesh-gridlock');
    let editable=true;
    function render(){
      const modeId=picker.value;
      if(!isLayoutMode(modeId)) return;
      if(modeId!==lastMode){
        if(queued && !flight) void send(queued);
        linked=null;
      }
      lastMode=modeId;
      canvas?.destroy();
      canvas=mountBriefingMap(host,{imageUrl,modeId,editable,map:drafts.get(modeId),
        onChange:next=>{drafts.set(modeId,next);schedule(next);}});
      player.setAttribute('aria-pressed',String(!editable));
      player.textContent=editable?'Player view':'Edit map';
      paint();
      dialog.scrollTop=0;
    }
    picker.addEventListener('change',render);
    player.addEventListener('click',()=>{editable=!editable;render();});
    dialog.querySelector('[data-planner-close]').addEventListener('click',close);
    dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
    dialog.addEventListener('close',event=>{if(dialog===event.target) close();});
    document.body.append(dialog);
    render();
    if(typeof dialog.showModal==='function') dialog.showModal();
    else dialog.setAttribute('open','');
  }
  function clear(){
    locked=true;
    pause();
    flight?.abort();
    flight=null;
    close();
    drafts.clear();
    lastMode=null;
    quick=null;
    error='';
    revision=undefined;
    paint();
  }
  return {open,close,clear,update,get displayRevision(){return revision;}};

}
