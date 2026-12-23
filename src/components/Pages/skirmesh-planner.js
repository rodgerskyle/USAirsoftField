import {mountBriefingMap} from './round-briefing-map.js';
import {layoutModes, isLayoutMode} from './skirmesh-layouts.js';

// A desk-local rehearsal. No round ID, network callback, score key or broadcast controls.
export function createMapPlanner(trigger, imageUrl) {
  const drafts = new Map();
  let dialog, canvas, lastMode;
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
    <small>Practice on this screen only. Your maps stay here until you leave Round Controls.</small></div>
    <label>Skirmesh game<select aria-label="Skirmesh game" data-planner-mode></select></label>
    <button type="button" data-player-view aria-pressed="false">Player view</button>
    <button type="button" data-planner-close>Close</button></div>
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
    picker.value=lastMode || (isLayoutMode(selectedMode) ? selectedMode : 'skirmesh-gridlock');
    let editable=true;
    function render(){
      const modeId=picker.value;
      if(!isLayoutMode(modeId)) return;
      lastMode=modeId;
      canvas?.destroy();
      canvas=mountBriefingMap(host,{imageUrl,modeId,editable,map:drafts.get(modeId),
        onChange:next=>drafts.set(modeId,next)});
      player.setAttribute('aria-pressed',String(!editable));
      player.textContent=editable?'Player view':'Edit map';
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
  return {open, close, clear(){close();drafts.clear();lastMode=null;}};
}
