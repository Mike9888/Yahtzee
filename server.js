import express from 'express'; import http from 'http'; import fs from 'fs'; import crypto from 'crypto'; import {Server} from 'socket.io';
const app=express(), srv=http.createServer(app), io=new Server(srv,{maxHttpBufferSize:4096});
app.get('/',(q,res)=>res.sendFile(new URL('./index.html',import.meta.url).pathname));
const FILE=process.env.DATA_FILE||'rooms.json', rooms=new Map();
try{for(const r of JSON.parse(fs.readFileSync(FILE))){r.players.forEach(p=>p.online=false);rooms.set(r.code,r)}}catch{}
let timer;const save=()=>{clearTimeout(timer);timer=setTimeout(()=>fs.writeFile(FILE,JSON.stringify([...rooms.values()]),()=>{}),300)};
const CATS=['ones','twos','threes','fours','fives','sixes','k3','k4','fh','ss','ls','yz','ch'];
const total=p=>{const up=CATS.slice(0,6).reduce((a,c)=>a+(p.scores[c]||0),0);return Object.values(p.scores).reduce((a,b)=>a+b,0)+(up>=63?35:0)+p.extra};
// Legal categories and their scores, including the official Joker rules
export function options(scores,d){
 const n=[0,0,0,0,0,0,0];d.forEach(v=>n[v]++);const sum=d.reduce((a,b)=>a+b),max=Math.max(...n),u=[...new Set(d)].sort().join('');
 const joker=max===5&&'yz' in scores;
 const s=[1,2,3,4,5,6].map(i=>n[i]*i).concat(max>=3?sum:0,max>=4?sum:0,joker||(n.includes(3)&&n.includes(2))?25:0,joker||/1234|2345|3456/.test(u)?30:0,joker||/12345|23456/.test(u)?40:0,max===5?50:0,sum);
 let open=CATS.filter(c=>!(c in scores));
 if(joker){const up=CATS[d[0]-1],low=open.filter(c=>CATS.indexOf(c)>5);open=open.includes(up)?[up]:low.length?low:open}
 return Object.fromEntries(open.map(c=>[c,s[CATS.indexOf(c)]]))}
const turnStart=r=>{r.dice=[1,2,3,4,5];r.held=[false,false,false,false,false];r.rolls=0};
const log=(r,text,chat)=>{r.feed.push({text,chat});r.feed=r.feed.slice(-60)};
const view=(r,id)=>({...r,banned:undefined,you:id,players:r.players.map(({token,...p})=>({...p,total:total(p)})),spectators:undefined,opts:r.phase==='game'&&r.rolls?options(r.players[r.turn].scores,r.dice):{}});
async function push(r){r.touched=Date.now();save();for(const s of await io.in(r.code).fetchSockets())s.emit('state',view(r,s.data.id))}
function finish(r){if(r.phase!=='game'||!r.players.every(p=>CATS.every(c=>c in p.scores)))return;r.phase='over';const w=[...r.players].sort((a,b)=>total(b)-total(a)),best=total(w[0]),names=w.filter(p=>total(p)===best).map(p=>p.name).join(' & ');r.history.push({names,score:best});log(r,`🏆 ${names} won with ${best}`)}
function remove(r,p){const i=r.players.indexOf(p);r.players.splice(i,1);log(r,`${p.name} left`);
 if(!r.players.length)return rooms.delete(r.code);
 if(r.host===p.id)r.host=r.players[0].id;
 if(r.phase==='game'){if(i<r.turn)r.turn--;else if(i===r.turn){r.turn%=r.players.length;turnStart(r)}finish(r)}}
const COLORS=['#f2b84b','#5ec8b0','#ef7d8b','#7fa8ff','#c792ea','#9ccc65','#ff9f68','#4dd0e1'];
io.on('connection',s=>{
 s.on('join',async(m,ack)=>{if(typeof ack!=='function')return;const name=String(m?.name||'').trim().slice(0,16),token=String(m?.token||'');let code=String(m?.code||'').toUpperCase(),r=rooms.get(code);
  if(token.length<16)return ack({error:'Reload the page and try again.'});
  if(code&&!r)return ack({error:'No room with that code. It may have closed.'});
  if(!r){if(!name)return ack({error:'Enter your name first.'});do code=Array.from({length:5},()=>'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[crypto.randomInt(31)]).join('');while(rooms.has(code));
   r={code,host:null,phase:'lobby',players:[],spectators:[],banned:[],allowSpec:true,feed:[],history:[],turn:0,rollId:0,party:0};turnStart(r);rooms.set(code,r)}
  if(r.banned.includes(token))return ack({error:'The host removed you from this room.'});
  let p=r.players.find(p=>p.token===token);
  if(!p){if(r.phase==='lobby'&&r.players.length<8){if(!name)return ack({needName:true});
     p={id:crypto.randomUUID(),token,name,color:COLORS.find(c=>!r.players.some(q=>q.color===c)),ready:false,scores:{},extra:0};r.players.push(p);r.host||=p.id;log(r,`${name} joined`)}
    else if(!r.allowSpec)return ack({error:'This game is full or already started, and spectators are off.'})}
  if(s.data.code&&s.data.code!==code)s.leave(s.data.code);
  Object.assign(s.data,{code,token,id:p?.id||null});s.join(code);if(p)p.online=true;ack({code});push(r)});
 s.on('act',async m=>{const r=rooms.get(s.data.code),p=r?.players.find(p=>p.id===s.data.id);if(!p||!m)return;
  const host=r.host===p.id,mine=r.phase==='game'&&r.players[r.turn]===p;
  if(m.type==='ready'&&r.phase==='lobby')p.ready=!p.ready;
  else if(m.type==='start'&&host&&r.phase==='lobby'&&r.players.length>1&&r.players.every(q=>q.ready||q.id===r.host)){r.phase='game';r.turn=0;turnStart(r);log(r,'The game started')}
  else if(m.type==='roll'&&mine&&r.rolls<3){r.dice=r.dice.map((v,i)=>r.held[i]?v:crypto.randomInt(1,7));r.rolls++;r.rollId++;if(r.dice.every(v=>v===r.dice[0])){r.party++;log(r,`🎉 ${p.name} rolled a Yahtzee!`)}}
  else if(m.type==='hold'&&mine&&r.rolls>0&&r.rolls<3&&[0,1,2,3,4].includes(m.i))r.held[m.i]=!r.held[m.i];
  else if(m.type==='score'&&mine&&r.rolls){const o=options(p.scores,r.dice);if(!Object.hasOwn(o,m.cat))return;
   if(r.dice.every(v=>v===r.dice[0])&&p.scores.yz===50){p.extra+=100;log(r,`✨ ${p.name} earned a 100 point Yahtzee bonus`)}
   p.scores[m.cat]=o[m.cat];log(r,`${p.name} scored ${o[m.cat]}`);r.turn=(r.turn+1)%r.players.length;turnStart(r);finish(r)}
  else if(m.type==='chat'){const t=String(m.text||'').trim().slice(0,200);if(!t)return;log(r,`${p.name}: ${t}`,true)}
  else if(m.type==='spec'&&host){r.allowSpec=!r.allowSpec;if(!r.allowSpec)for(const x of await io.in(r.code).fetchSockets())if(!x.data.id){x.emit('gone','Spectators were turned off.');x.leave(r.code)}}
  else if(m.type==='rematch'&&host&&r.phase==='over'){r.phase='lobby';r.players.forEach(q=>Object.assign(q,{scores:{},extra:0,ready:false}));turnStart(r)}
  else if((m.type==='kick'&&host&&m.id!==p.id)||m.type==='leave'){const q=m.type==='leave'?p:r.players.find(q=>q.id===m.id);if(!q)return;if(m.type==='kick')r.banned.push(q.token);
   for(const x of await io.in(r.code).fetchSockets())if(x.data.id===q.id){x.emit('gone',m.type==='kick'?'The host removed you.':'');x.leave(r.code);x.data.id=null}remove(r,q)}
  else if(m.type==='close'&&host){io.to(r.code).emit('gone','The host closed the room.');io.socketsLeave(r.code);rooms.delete(r.code);return save()}
  else return;
  push(r)});
 s.on('disconnect',async()=>{const r=rooms.get(s.data.code),p=r?.players.find(p=>p.id===s.data.id);if(!p)return;if((await io.in(r.code).fetchSockets()).some(x=>x.data.id===p.id))return;p.online=false;push(r)})});
setInterval(()=>{for(const [c,r] of rooms)if(Date.now()-r.touched>6*36e5){io.to(c).emit('gone','This room expired.');rooms.delete(c);save()}},6e5);
srv.listen(process.env.PORT||3000,()=>console.log('http://localhost:'+(process.env.PORT||3000)));
