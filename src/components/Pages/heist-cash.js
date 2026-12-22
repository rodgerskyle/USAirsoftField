// Deposits remain counts in the event service. Only the Getaway uses heist cash.
const wholeDollars = new Intl.NumberFormat('en-US', {style:'currency',currency:'USD',maximumFractionDigits:0});
export const cashLabel = value => wholeDollars.format(value);
export const heistCash = bags => bags ? bags.bank*10000 + bags.extract*20000 : 0;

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
