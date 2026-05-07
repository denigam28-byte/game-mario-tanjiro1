/* Tanjiro Runner – Mario-like Platformer (HTML5 Canvas)
 * - Character: Tanjiro-like chibi (original, non-copyrighted shapes)
 * - Chiptune music + SFX via WebAudio (no external files)
 * - Mobile touch controls & camera follow
 */
(() => {
  // Canvas & UI
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const scoreEl = document.getElementById('score');
  const livesEl = document.getElementById('lives');
  const levelEl = document.getElementById('level');
  const msgEl = document.getElementById('message');
  const btnMusic = document.getElementById('btnMusic');
  const btnPause = document.getElementById('btnPause');
  const btnRestart = document.getElementById('btnRestart');

  // DPR scale
  function fitCanvas(){
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = Math.floor(w*dpr); canvas.height = Math.floor(h*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
  }
  fitCanvas(); addEventListener('resize', fitCanvas);

  // World constants
  const TILE = 32;
  const GRAV = 2200;
  const RUN_SPEED = 260;
  const JUMP_V = 780;
  const MAX_FALL = 1400;

  // Input
  const input = { left:false, right:false, jump:false };
  let wantJump = false;
  const keyMap = { 'arrowleft':'left','a':'left','arrowright':'right','d':'right','arrowup':'jump','w':'jump','z':'jump',' ':'jump' };
  addEventListener('keydown', e=>{ const k=(e.key||'').toLowerCase(); if(keyMap[k]){ input[keyMap[k]]=true; if(keyMap[k]==='jump') wantJump=true; } });
  addEventListener('keyup',   e=>{ const k=(e.key||'').toLowerCase(); if(keyMap[k]) input[keyMap[k]]=false; });

  // Touch
  function bindTouch(id, onDown, onUp){
    const el = document.getElementById(id);
    el.addEventListener('touchstart', e=>{e.preventDefault(); onDown();});
    el.addEventListener('touchend', e=>{e.preventDefault(); onUp();});
  }
  bindTouch('btnLeft', ()=> input.left=true, ()=> input.left=false);
  bindTouch('btnRight', ()=> input.right=true, ()=> input.right=false);
  bindTouch('btnJump', ()=> { wantJump=true; }, ()=> {});

  // WebAudio (music + sfx)
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  let actx = null, masterGain = null, musicOn = false, musicClock = 0, musicNextTime = 0, musicPlaying = false;
  const tempo = 160; // chiptune fast & cheerful
  const secPerBeat = 60/tempo;

  function initAudio(){
    if (actx) return;
    actx = new AudioCtx();
    masterGain = actx.createGain(); masterGain.gain.value = 0.5; masterGain.connect(actx.destination);
  }
  function beep(freq=440, dur=0.1, type='square', vol=0.2){
    if(!actx) initAudio();
    const t = actx.currentTime;
    const o = actx.createOscillator(); const g = actx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq,t);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t+dur);
    o.connect(g); g.connect(masterGain); o.start(t); o.stop(t+dur);
  }
  // SFX
  const sfx = {
    jump(){ beep(660, .08, 'square', .25); beep(990, .08, 'square', .18); },
    coin(){ beep(880, .06, 'square', .22); beep(1320,.06,'square', .18); },
    stomp(){ beep(220, .12, 'square', .25); },
    hit(){ beep(160, .08, 'square', .25); },
    win(){ beep(784, .12,'square', .22); beep(988,.12,'square', .2); beep(1319,.18,'square', .2); },
    over(){ beep(330, .2, 'square', .22); beep(247,.25,'square', .18); }
  };

  // Simple pattern music (loop)
  // Two channels: bass & lead. Key: C major-ish
  const bass = [48,48,48,48, 55,55,55,55, 53,53,53,53, 50,50,50,50];
  const lead = [72,76,79,76, 72,76,79,83, 74,77,81,77, 69,72,76,79];
  function midiToFreq(n){ return 440*Math.pow(2,(n-69)/12); }

  function scheduleMusic(){
    if(!musicOn || !actx) return;
    const now = actx.currentTime;
    if (musicNextTime < now + 0.1){
      // schedule 2 beats ahead
      for(let i=0;i<4;i++){
        const stepIndex = (musicClock % bass.length);
        const t = musicNextTime;
        // bass
        tone(midiToFreq(bass[stepIndex]), t, 0.18, 0.12, 'triangle', 0.15);
        // lead (shorter)
        const li = (musicClock % lead.length);
        tone(midiToFreq(lead[li]), t, 0.1, 0.08, 'square', 0.12);
        musicClock++;
        musicNextTime += secPerBeat/2; // 8th notes
      }
    }
    if (musicOn) requestAnimationFrame(scheduleMusic);
  }
  function tone(freq, start, dur, decay, type, vol){
    const o = actx.createOscillator(); const g = actx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, start);
    g.gain.setValueAtTime(vol, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start+decay);
    o.connect(g); g.connect(masterGain); o.start(start); o.stop(start+dur);
  }

  btnMusic.onclick = () => {
    initAudio();
    musicOn = !musicOn;
    btnMusic.textContent = musicOn ? '🔈 Musik ON' : '🔇 Musik OFF';
    if (musicOn && !musicPlaying){
      musicPlaying = true;
      musicClock = 0; musicNextTime = actx.currentTime + 0.05;
      scheduleMusic();
    }
  };

  // World / Level
  const world = { w: 240, h: 17, tiles: [], coins: [], enemies: [], startX: 2*TILE, endX: 228*TILE };

  function genLevel(){
    const {w,h} = world;
    world.tiles = new Array(h).fill(0).map(()=> new Array(w).fill(0));
    // ground
    for(let x=0;x<w;x++){ for(let y=h-3;y<h;y++) world.tiles[y][x]=1; }
    // bumps & gaps
    for(let x=8;x<w-10;x+=12){
      if(Math.random()<0.25){ for(let y=h-3;y<h;y++){ world.tiles[y][x]=0; world.tiles[y][x+1]=0; } }
      const py = 6 + Math.floor(Math.random()*6);
      world.tiles[py][x+4]=2; world.tiles[py][x+5]=2;
      if (Math.random()<0.6) world.tiles[py-1][x+5]=4;
    }
    // pipes
    for(let x=24;x<w-20;x+=28){
      const height = 2 + Math.floor(Math.random()*3);
      for(let y=h-3-height;y<h-3;y++){ world.tiles[y][x]=5; world.tiles[y][x+1]=5; }
    }
    // coin trails
    for(let x=14; x<w-12; x+=7){
      const y = 5 + (x%14===0?1:0);
      if(Math.random()<0.8) world.tiles[y][x]=4;
    }
    // flag
    const fx = w-6;
    for(let y=h-4;y>2;y--) world.tiles[y][fx]=8;
    world.tiles[2][fx]=9;

    // coins array
    world.coins = [];
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) if(world.tiles[y][x]===4) world.coins.push({x:x*TILE+TILE/2, y:y*TILE+TILE/2, taken:false});
    // enemies
    world.enemies = [];
    for(let i=0;i<14;i++){
      const ex = 20 + Math.floor(Math.random()*(w-40));
      world.enemies.push({x: ex*TILE, y: 0, vx: Math.random()<0.5?-70:70, vy:0, alive:true});
    }
  }
  genLevel();

  const player = { x: world.startX, y: 0, w: 24, h: 30, vx:0, vy:0, facing:1, onGround:false, inv:0, lives:3, score:0 };

  let camX = 0, paused = false, over = false, winState = false;

  btnPause.onclick = () => { paused = !paused; msgEl.textContent = paused? 'Jeda' : ''; };
  btnRestart.onclick = () => reset();

  function reset(){
    genLevel();
    Object.assign(player, { x:world.startX, y:0, vx:0, vy:0, onGround:false, inv:0, lives:3, score:0, facing:1 });
    camX = 0; paused = false; over = false; winState=false; msgEl.textContent='Siap!';
  }

  function tileAt(px,py){
    const tx = Math.floor(px/TILE), ty = Math.floor(py/TILE);
    if (tx<0||ty<0||tx>=world.w||ty>=world.h) return 1;
    return world.tiles[ty][tx];
  }
  const solidTile = t => (t===1||t===2||t===5);

  function hitsSolid(x,y,w,h){
    const pts = [[x+1,y+1],[x+w-2,y+1],[x+1,y+h-2],[x+w-2,y+h-2]];
    for(const [px,py] of pts){ if (solidTile(tileAt(px,py))) return true; }
    return false;
  }
  function rectHit(ax,ay,aw,ah,bx,by,bw,bh){
    return ax < bx+bw && ax+aw > bx && ay < by+bh && ay+ah > by;
  }

  let prev, dt=0;
  function loop(ts){
    if(prev===undefined) prev = ts;
    dt = Math.min((ts-prev)/1000, 1/30); prev = ts;
    if(!paused){ update(dt); }
    render();
    requestAnimationFrame(loop);
  }

  function update(dt){
    // input
    player.vx = 0;
    if (input.left)  { player.vx -= RUN_SPEED; player.facing = -1; }
    if (input.right) { player.vx += RUN_SPEED; player.facing = 1; }

    // gravity
    player.vy += GRAV*dt; if (player.vy > MAX_FALL) player.vy = MAX_FALL;

    // jump
    if (wantJump && player.onGround){
      player.vy = -JUMP_V; player.onGround=false; sfx.jump();
    }
    wantJump = false;

    // horizontal
    const nx = player.x + player.vx*dt;
    if (!hitsSolid(nx, player.y, player.w, player.h)) player.x = nx;

    // vertical
    const ny = player.y + player.vy*dt;
    if (!hitsSolid(player.x, ny, player.w, player.h)){
      player.y = ny; player.onGround=false;
    } else {
      if (player.vy > 0) player.onGround = true;
      player.vy = 0;
    }

    // coins
    for(const c of world.coins){
      if(c.taken) continue;
      if (Math.abs((c.x) - (player.x+player.w/2)) < 18 && Math.abs((c.y) - (player.y+player.h/2)) < 22){
        c.taken = true; player.score += 10; sfx.coin();
      }
    }

    // enemies
    for(const e of world.enemies){
      if(!e.alive) continue;
      // gravity
      e.vy += GRAV*dt; if (e.vy > MAX_FALL) e.vy = MAX_FALL;
      // horizontal move
      let enx = e.x + e.vx*dt;
      if (hitsSolid(enx, e.y, 28, 28)) e.vx *= -1; else e.x = enx;
      // vertical
      let eny = e.y + e.vy*dt;
      if (!hitsSolid(e.x, eny, 28, 28)) e.y = eny; else e.vy = 0;
      // collide with player
      if (rectHit(player.x,player.y,player.w,player.h, e.x,e.y,28,28)){
        if (player.vy > 120){ e.alive=false; player.vy = -JUMP_V*0.55; player.score += 50; sfx.stomp(); }
        else if (player.inv<=0){
          player.lives--; player.inv = 1.2; sfx.hit();
          if (player.lives<=0){ gameOver(); return; }
          player.vy = -320; player.vx = -player.facing*200;
        }
      }
    }

    // camera
    camX = player.x - canvas.clientWidth/2; camX = Math.max(0, Math.min(camX, world.w*TILE - canvas.clientWidth));

    // win flag
    const tmid = tileAt(player.x+player.w/2, player.y+player.h/2);
    if (tmid===8 || tmid===9 || player.x > world.endX) { win(); }

    // inv timer
    if (player.inv>0) player.inv -= dt;

    // update HUD
    scoreEl.textContent = player.score;
    livesEl.textContent = player.lives;
    levelEl.textContent = '1-1';
  }

  function gameOver(){
    over = true; paused = true; msgEl.textContent = '💀 Game Over — tekan Ulang'; sfx.over();
  }
  function win(){
    if (winState) return;
    winState = true; paused = true; msgEl.textContent = '🎉 Menang!'; sfx.win();
  }

  // RENDER
  function render(){
    const W = canvas.clientWidth, H = canvas.clientHeight;
    ctx.clearRect(0,0,W,H);

    // background parallax (mountains/waves motif for Demon Slayer vibe)
    drawParallax(0.2, '#ffffff22', 120);
    drawParallax(0.5, '#ffffff18', 80);

    // clouds
    drawClouds(W,H);

    // subtle grid
    ctx.save(); ctx.globalAlpha=.05; ctx.fillStyle='#0b3a6a';
    for(let x=-(camX%24); x<W; x+=24) ctx.fillRect(x,0,1,H);
    for(let y=0; y<H; y+=24) ctx.fillRect(0,y,W,1);
    ctx.restore();

    // tiles in view
    const tx0 = Math.max(0, Math.floor(camX/TILE)-2);
    const tx1 = Math.min(world.w, Math.floor((camX+W)/TILE)+2);
    for(let ty=0; ty<world.h; ty++){
      for(let tx=tx0; tx<tx1; tx++){
        const t = world.tiles[ty][tx];
        if (t===0) continue;
        const x = tx*TILE - camX, y = ty*TILE;
        switch(t){
          case 1: drawGround(x,y); break;
          case 2: drawBrick(x,y); break;
          case 4: drawCoin(x+TILE/2, y+TILE/2); break;
          case 5: drawPipe(x,y); break;
          case 8: drawFlag(x,y,false); break;
          case 9: drawFlag(x,y,true); break;
        }
      }
    }

    // coins (floating)
    for(const c of world.coins){
      if(c.taken) continue;
      drawCoin(c.x - camX, c.y + Math.sin(perf()*6)*2);
    }

    // enemies
    for(const e of world.enemies){
      if(!e.alive) continue;
      drawDemon(e.x - camX, e.y);
    }

    // player (Tanjiro chibi) with simple animation
    const px = W/2 - player.w/2, py = Math.round(player.y);
    const blink = (player.inv>0) && (Math.floor(perf()*20)%2===0);
    if (!blink) drawTanjiro(px, py, player.facing, !player.onGround ? 'jump' : (Math.abs(player.vx)>1?'run':'idle'));
  }

  function perf(){ return performance.now()/1000; }

  // Drawing helpers
  function drawParallax(speed, color, count){
    const W = canvas.clientWidth, H = canvas.clientHeight;
    const off = (camX * speed) % W;
    ctx.fillStyle = color;
    for(let i=-1;i<count;i++){
      const x = (i*37 + off) % W;
      const y = (i*53) % (H*0.6);
      ctx.fillRect(x, y, 2, 2);
    }
  }
  let cloudSeed = Array.from({length:12}, (_,i)=>({x:i*180, y:40+Math.random()*120, w:80+Math.random()*80, h:24+Math.random()*16}));
  function drawClouds(W,H){
    ctx.fillStyle = 'rgba(255,255,255,.14)';
    for(const c of cloudSeed){
      const x = (c.x - (camX*0.3)) % (W+240);
      ctx.beginPath(); ctx.ellipse(x, c.y, c.w, c.h, 0, 0, Math.PI*2); ctx.fill();
    }
  }
  function drawGround(x,y){
    ctx.fillStyle = '#2f855a'; ctx.fillRect(x,y,TILE,TILE);
    ctx.fillStyle = '#22543d'; ctx.fillRect(x,y+TILE-6,TILE,6);
  }
  function drawBrick(x,y){
    ctx.fillStyle = '#b5651d'; ctx.fillRect(x,y,TILE,TILE);
    ctx.fillStyle = '#8a4b13'; for(let i=0;i<4;i++) ctx.fillRect(x, y+i*8+6, TILE, 2);
    for(let i=1;i<4;i+=2) ctx.fillRect(x+i*8, y, 2, TILE);
  }
  function drawPipe(x,y){
    ctx.fillStyle = '#22c55e'; ctx.fillRect(x,y,TILE*2,TILE);
    ctx.fillRect(x, y-TILE/2, TILE*2, TILE/2);
  }
  function drawFlag(x,y,top){
    if(top){
      ctx.fillStyle = '#16a34a'; ctx.beginPath(); ctx.moveTo(x+3,y+4); ctx.lineTo(x+23,y+10); ctx.lineTo(x+3,y+16); ctx.closePath(); ctx.fill();
    } else {
      ctx.fillStyle = '#e2e8f0'; ctx.fillRect(x+3, y, 3, TILE);
    }
  }
  function drawCoin(x,y){
    ctx.save(); ctx.translate(x,y);
    ctx.fillStyle = '#facc15';
    ctx.beginPath(); ctx.ellipse(0,0, 8, 10, 0, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = '#a16207'; ctx.fillRect(-1, -6, 2, 12);
    ctx.restore();
  }
  function drawDemon(x,y){
    ctx.save(); ctx.translate(x,y);
    ctx.fillStyle = '#6b21a8'; ctx.fillRect(2,6,24,20);
    ctx.fillStyle = '#000'; ctx.fillRect(6,12,4,4); ctx.fillRect(18,12,4,4);
    ctx.fillStyle = '#1f2937'; ctx.fillRect(0,26,28,4);
    ctx.restore();
  }

  // Tanjiro-like chibi (original, simple shapes)
  function drawTanjiro(x,y,dir,state){
    ctx.save(); ctx.translate(x,y);
    // flip horizontally if facing left
    if(dir<0){ ctx.translate(24,0); ctx.scale(-1,1); }

    // robe green-black checker
    ctx.fillStyle = '#10b981'; ctx.fillRect(0, 10, 24, 18);
    ctx.fillStyle = '#0f172a'; for(let i=0;i<3;i++) ctx.fillRect(0, 10+i*6, 24, 3);

    // head
    ctx.fillStyle = '#fde68a'; ctx.fillRect(4, 0, 16, 12);
    // hair (reddish)
    ctx.fillStyle = '#991b1b'; ctx.fillRect(2, -2, 20, 6);
    ctx.fillRect(1, 2, 4, 4); ctx.fillRect(19, 2, 4, 4);

    // eyes
    ctx.fillStyle = '#000'; ctx.fillRect(8, 5, 2, 2); ctx.fillRect(14, 5, 2, 2);

    // sword (nichirin) on back
    ctx.fillStyle = '#1f2937'; ctx.fillRect(20, 6, 2, 14);

    // legs animation
    if (state==='run'){
      const t = Math.sin(perf()*16);
      ctx.fillStyle = '#1f2937'; ctx.fillRect(2, 28, 8, 4);
      ctx.fillRect(14, 28, 8, 4);
      ctx.translate(0, t*1.2);
    } else if (state==='jump'){
      ctx.fillStyle = '#1f2937'; ctx.fillRect(4, 28, 16, 4);
    } else {
      ctx.fillStyle = '#1f2937'; ctx.fillRect(3, 28, 18, 4);
    }

    ctx.restore();
  }

  // start
  requestAnimationFrame(loop);
})();
