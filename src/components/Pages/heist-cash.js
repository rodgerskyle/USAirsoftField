// Shared by the staff desk and the authoritative event service. Amounts are
// whole dollars. Each numbered slip has a single owner, or none if unbanked.
const wholeDollars = new Intl.NumberFormat('en-US', {style:'currency',currency:'USD',maximumFractionDigits:0});
export const cashLabel = value => wholeDollars.format(value);
export const heistCash = bags => typeof bags==='number' ? bags : bags ? bags.bank*10000 + bags.extract*20000 : 0;

export function roundCash(round,index) {
  const cash={camo:0,solid:0};
  if (!round || round.result==='skip') return cash;
  if (index===5) {
    cash.camo=heistCash(round.loot?.camo);
    cash.solid=heistCash(round.loot?.solid);
  } else if (round.result==='draw') {
    cash.camo=cash.solid=12500;
  } else if (round.result==='camo'||round.result==='solid') {
    cash[round.result]=25000;
  }
  round.stash?.slips.forEach((side,i)=>{
    if (side) cash[side]+=i<6?1000:2000;
  });
  const jackpot=round.stash?.jackpot;
  if (jackpot) cash[jackpot]+=5000;
  return cash;
}

export function heistTotals(rounds) {
  return rounds.reduce((total,round,index)=>{
    const cash=roundCash(round,index);
    total.camo+=cash.camo;
    total.solid+=cash.solid;
    return total;
  },{camo:0,solid:0});
}

// Each view owns its previous targets. Clock ticks, repeated polls and restored
// connections must never credit an old deposit a second time.
export function cashMeters() {
  const last = new Map();
  return (key,loot,container) => {
    if (!key) { last.clear(); return; }
    for (const side of ['camo','solid']) {
      const node=container.querySelector('[data-cash="'+side+'"]');
      if (!node) { last.delete(side); continue; }
      const target=heistCash(loot?.[side]);
      const prior=last.get(side);
      const from=prior?.key===key ? prior.target : target;
      if (prior?.node===node && prior.key===key && from===target) continue;
      last.set(side,{key,target,node});
      const gain=target-from;
      const increase=gain>0;
      const rolling=increase && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const amount=cashLabel(target);
      const previous=cashLabel(from).padStart(amount.length,'0');
      node.textContent='';
      node.setAttribute('aria-label',amount);
      const digits=document.createElement('span');
      digits.className='heist-digits';
      digits.setAttribute('aria-hidden','true');
      for (let i=0;i<amount.length;i++) {
        const c=amount[i];
        if (!/\d/.test(c)) {digits.append(c);continue;}
        const digit=document.createElement('span');
        digit.className='heist-wheel';
        digit.textContent=c;
        if (rolling) {
          // Spin each reel upward from the old digit and land on the
          // authoritative new one. The extra turns are visual only.
          const start=Number(previous[i])||0;
          const steps=(Number(c)-start+10)%10 + 10;
          digit.dataset.run=Array.from({length:steps},(_,n)=>(start+n)%10).join('\n');
          digit.style.setProperty('--travel',steps+'em');
          digit.style.setProperty('--delay',((amount.length-i)*41)+'ms');
        }
        digits.append(digit);
      }
      node.append(digits);
      const gainNode=node.parentElement.querySelector('[data-gain]');
      if (gainNode) {
        gainNode.textContent='';
        if (increase) {
          const flash=document.createElement('span');
          flash.textContent='+'+cashLabel(gain);
          gainNode.append(flash);
        }
      }
    }
  };
}
