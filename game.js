export const CATS=['1','2','3','4','5','6','k3','k4','fh','ss','ls','yz','ch'];
const sum=a=>a.reduce((x,y)=>x+y,0);
const counts=d=>[1,2,3,4,5,6].map(n=>d.filter(x=>x===n).length);
export function base(d,c,joker=false){
  const n=counts(d),max=Math.max(...n),run=k=>n.map(x=>x?1:0).join('').includes('1'.repeat(k));
  if(+c) return n[c-1]*c;
  return {k3:max>=3?sum(d):0,k4:max>=4?sum(d):0,
    fh:joker||(n.includes(3)&&n.includes(2))?25:0,
    ss:joker||run(4)?30:0,ls:joker||run(5)?40:0,yz:max===5?50:0,ch:sum(d)}[c];
}
/** Toegestane categorieën met punten, volgens de officiële (verplichte) jokerregel. */
export function options(d,card){
  let open=CATS.filter(c=>!(c in card)),joker=false;
  if(new Set(d).size===1&&'yz' in card){
    joker=true;
    const up=String(d[0]),lower=open.filter(c=>!+c);
    if(open.includes(up)) open=[up]; else if(lower.length) open=lower;
  }
  return Object.fromEntries(open.map(c=>[c,base(d,c,joker)]));
}
export const bonusYahtzee=(d,card)=>new Set(d).size===1&&card.yz>=50;
export function totals(card,extra=0){
  const up=sum(CATS.slice(0,6).map(c=>card[c]||0)),bonus=up>=63?35:0;
  return {up,bonus,extra,total:sum(Object.values(card))+bonus+extra};
}
