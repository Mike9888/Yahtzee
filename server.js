import express from 'express';
import {createServer} from 'node:http';
import {Server} from 'socket.io';
import {randomBytes,randomInt} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {options,bonusYahtzee,totals,CATS} from './game.js';

const app=express(),http=createServer(app),io=new Server(http,{maxHttpBufferSize:2000});
const rooms=new Map(),GRACE=+process.env.GRACE_MS||120000;
app.disable('x-powered-by');
app.get('/health',(_,r)=>r.send('ok'));
app.use(express.static(fileURLToPath(new URL('public',import.meta.url))));
app.get('/room/:code',(_,r)=>r.sendFile(fileURLToPath(new URL('public/index.html',import.meta.url))));

const fresh=()=>({card:{},extra:0});
const turnReset=r=>{r.dice=[1,1,1,1,1];r.held=[false,false,false,false,false];r.rolls=0;r.v++;};
const view=r=>({code:r.code,phase:r.phase,host:r.host,turn:r.turn,dice:r.dice,held:r.held,rolls:r.rolls,v:r.v,
  options:r.phase==='game'&&r.rolls?options(r.dice,r.players.find(p=>p.id===r.turn).card):{},
  players:r.players.map(({token,socket,timer,...p})=>({...p,online:!!socket,...totals(p.card,p.extra)}))});
const send=r=>io.to(r.code).emit('state',view(r));
const done=p=>p.left||CATS.every(c=>c in p.card);
function next(r){
  const i=r.players.findIndex(p=>p.id===r.turn);
  for(let k=1;k<=r.players.length;k++){
    const p=r.players[(i+k)%r.players.length];
    if(!done(p)){r.turn=p.id;return turnReset(r);}
  }
  r.phase='end';r.v++;
}
function migrate(r){
  if(!r.players.find(p=>p.id===r.host&&p.socket)) r.host=r.players.find(p=>p.socket)?.id??r.host;
}
function remove(r,p){
  clearTimeout(p.timer);
  if(r.phase==='game'){p.left=true;p.socket=null;if(r.turn===p.id)next(r);}
  else r.players.splice(r.players.indexOf(p),1);
  migrate(r);
  if(!r.players.some(x=>x.socket||(!x.left&&x.timer&&!x.timer._destroyed))) rooms.delete(r.code);
  else send(r);
}

io.on('connection',socket=>{
  let room,me,hits=0,since=Date.now();
  socket.use((_,nxt)=>{const t=Date.now();if(t-since>1000){since=t;hits=0;}if(++hits<=15)nxt();});

  socket.on('join',(d,ack)=>{
    if(typeof ack!=='function'||room) return;
    const name=String(d?.name??'').trim().slice(0,16);
    const code=String(d?.code??'').toUpperCase();
    let r=rooms.get(code);
    if(code&&!r) return ack({error:'Deze kamer bestaat niet (meer).'});
    let p=r?.players.find(x=>x.token===d?.token&&!x.left);
    if(!p){
      if(!name) return ack({error:'Vul eerst je naam in.'});
      if(r&&r.phase!=='lobby') return ack({error:'Dit spel is al begonnen.'});
      if(r&&r.players.length>=8) return ack({error:'Deze kamer is vol.'});
      if(!r){
        if(rooms.size>=500) return ack({error:'De server is vol. Probeer het later.'});
        let c;do c=Array.from({length:6},()=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randomInt(32)]).join('');while(rooms.has(c));
        r={code:c,phase:'lobby',players:[],v:0};turnReset(r);rooms.set(c,r);
      }
      const used=r.players.map(x=>x.avatar);
      let avatar=Number.isInteger(d?.avatar)&&d.avatar>=0&&d.avatar<16?d.avatar:0;
      while(used.includes(avatar)) avatar=(avatar+1)%16;
      p={id:randomBytes(6).toString('hex'),token:randomBytes(24).toString('hex'),name,avatar,...fresh()};
      r.players.push(p);r.host??=p.id;
    }
    clearTimeout(p.timer);p.timer=null;
    if(p.socket&&p.socket!==socket){p.socket.emit('replaced');p.socket.disconnect(true);}
    p.socket=socket;room=r;me=p;socket.join(r.code);migrate(r);
    ack({id:p.id,token:p.token,code:r.code});send(r);
  });

  socket.on('act',(a,ack)=>{
    const r=room,p=me;
    if(!r||p.socket!==socket) return;
    const fail=m=>typeof ack==='function'&&ack({error:m});
    const {type,v,i,cat,msg}=a??{};
    if(type==='react'){
      if(Number.isInteger(msg)&&msg>=0&&msg<5) io.to(r.code).emit('react',{name:p.name,msg});
      return;
    }
    if(type==='leave'){socket.leave(r.code);room=null;return remove(r,p);}
    if(v!==r.v) return fail('Net te laat, probeer opnieuw.');
    if(type==='start'){
      if(p.id!==r.host||r.phase==='game') return fail('Alleen de host kan starten.');
      r.players=r.players.filter(x=>!x.left);
      if(r.players.length<2) return fail('Je hebt minimaal 2 spelers nodig.');
      r.players.forEach(x=>Object.assign(x,fresh()));
      r.phase='game';r.turn=r.players[0].id;turnReset(r);
    } else {
      if(r.phase!=='game'||r.turn!==p.id) return fail('Je bent niet aan de beurt.');
      if(type==='roll'&&r.rolls<3){
        r.dice=r.dice.map((x,k)=>r.held[k]?x:randomInt(1,7));r.rolls++;r.v++;
      } else if(type==='hold'&&r.rolls&&r.rolls<3&&Number.isInteger(i)&&i>=0&&i<5){
        r.held[i]=!r.held[i];r.v++;
      } else if(type==='score'&&r.rolls){
        const o=options(r.dice,p.card);
        if(!Object.hasOwn(o,cat)) return fail('Dit vak mag je nu niet kiezen.');
        if(bonusYahtzee(r.dice,p.card)) p.extra+=100;
        p.card[cat]=o[cat];next(r);
      } else return fail('Dat kan nu niet.');
    }
    send(r);
  });

  socket.on('disconnect',()=>{
    if(!room||me.socket!==socket) return;
    const r=room,p=me;p.socket=null;
    p.timer=setTimeout(()=>{p.timer=null;remove(r,p);},GRACE);
    migrate(r);send(r);
  });
});
http.listen(process.env.PORT||3000,()=>console.log('Dobbelhuis draait'));
