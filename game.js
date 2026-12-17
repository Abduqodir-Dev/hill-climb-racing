(() => {
  "use strict";
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const fuelFill = document.getElementById("fuelFill");
  const coinsOut = document.getElementById("coins");
  const distanceOut = document.getElementById("distance");
  const bestOut = document.getElementById("best");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlayTitle");
  const overlayText = document.getElementById("overlayText");
  const startBtn = document.getElementById("startBtn");
  const pauseBtn = document.getElementById("pauseBtn");
  const gasBtn = document.getElementById("gasBtn");
  const brakeBtn = document.getElementById("brakeBtn");

  const W = 960, H = 540;
  let scale = 1, running = false, paused = false, ended = false;
  let keys = { gas:false, brake:false };
  let cameraX = 0, lastTime = 0, accumulator = 0;
  let coins = 0, fuel = 100, distance = 0, best = Number(localStorage.getItem("hca-best") || 0);
  let pickups = [], particles = [];
  const gravity = 1500;
  const car = { x:130, y:250, vx:0, vy:0, angle:0, av:0, wheelR:24, wheelBase:104, grounded:false, wheelSpin:0, health:100 };

  bestOut.textContent = best + " m";
  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.width * 9/16 * dpr);
    scale = canvas.width / W;
    ctx.setTransform(scale,0,0,scale,0,0);
  }
  window.addEventListener("resize", resize); resize();

  function terrain(x) {
    return 390 - 55*Math.sin(x*.0041) - 23*Math.sin(x*.0107+1.4) - 9*Math.sin(x*.022+2.1) - Math.max(0, x-2600)*.006;
  }
  function slope(x) { return (terrain(x+2)-terrain(x-2))/4; }
  function worldY(x) { return terrain(x); }
  function reset() {
    car.x=130; car.y=terrain(130)-70; car.vx=0; car.vy=0; car.angle=0; car.av=0; car.grounded=false; car.wheelSpin=0;
    cameraX=0; coins=0; fuel=100; distance=0; ended=false; paused=false; running=true;
    pickups=[];
    for(let x=430;x<12000;x+=260+Math.random()*180) {
      const y=terrain(x);
      pickups.push({x,y:y-58,type:Math.random()<.19?"fuel":"coin",taken:false});
      if(Math.random()<.42) pickups.push({x:x+38,y:y-83,type:"coin",taken:false});
    }
    overlay.hidden=true; lastTime=0; accumulator=0; updateHud();
  }
  function updateHud() {
    coinsOut.textContent=coins.toLocaleString();
    distanceOut.textContent=Math.max(0,Math.floor(distance))+" m";
    fuelFill.style.width=Math.max(0,fuel)+"%";
  }
  function finish(reason) {
    running=false; ended=true;
    if(distance>best){best=Math.floor(distance);localStorage.setItem("hca-best",best);bestOut.textContent=best+" m";}
    overlayTitle.textContent=reason==="fuel"?"Out of fuel!":"Run over!";
    overlayText.textContent="Distance: "+Math.floor(distance)+" m · Coins: "+coins+". Try again and beat your best!";
    startBtn.textContent="DRIVE AGAIN"; overlay.hidden=false;
  }
  function wheelWorld(offset) {
    const c=Math.cos(car.angle), s=Math.sin(car.angle);
    return {x:car.x+offset*c, y:car.y+offset*s+24};
  }
  function update(dt) {
    if(!running || paused) return;
    const throttle=keys.gas?1:0, brake=keys.brake?1:0;
    const speed=Math.abs(car.vx);
    fuel=Math.max(0,fuel-dt*(.28+throttle*.38+speed*.00016));
    if(fuel<=0){finish("fuel");return;}

    // Forces are expressed in screen-space pixels and integrated at a fixed step.
    const mass=1.0, inertia=3900, g=1500;
    const wheelOffsets=[-car.wheelBase/2,car.wheelBase/2];
    const c=Math.cos(car.angle), s=Math.sin(car.angle);
    let forceX=0, forceY=mass*g, torque=0, contacts=0;
    const contactsInfo=[];

    // Gravity component along the local terrain slope.
    const m=slope(car.x);
    forceX += -mass*g*m/(1+m*m);

    // Wheel suspension: independent spring + damper at each wheel mount.
    // The normal force also creates chassis pitch torque around its centre of mass.
    for(const off of wheelOffsets) {
      const localX=off, localY=18;
      const rx=localX*c-localY*s;
      const ry=localX*s+localY*c;
      const wx=car.x+rx, wy=car.y+ry;
      const terrainSlope=slope(wx);
      const normalLen=Math.sqrt(1+terrainSlope*terrainSlope);
      const nx=-terrainSlope/normalLen, ny=-1/normalLen;
      const surfaceY=terrain(wx);
      const signedGap=((surfaceY-wy)-car.wheelR*normalLen)/normalLen;
      const restLength=28;
      const compression=restLength-signedGap;
      if(compression>0) {
        const pointVx=car.vx-car.av*ry;
        const pointVy=car.vy+car.av*rx;
        const normalSpeed=pointVx*nx+pointVy*ny;
        // A damper must push against the wheel's velocity along the terrain normal.
        // normalSpeed is negative while landing/falling, so subtracting it adds damping.
        const spring=180*compression;
        const damping=34*normalSpeed;
        const normalForce=Math.max(0,Math.min(4200,spring-damping));
        const fx=nx*normalForce, fy=ny*normalForce;
        forceX+=fx; forceY+=fy;
        torque+=rx*fy-ry*fx;
        contacts++;
        contactsInfo.push({wx,wy,rx,ry,nx,ny,compression});
      }
    }
    car.grounded=contacts>0;

    // Engine force follows the car's forward axis and is transferred through the tyres.
    if(car.grounded) {
      const traction=throttle*(620-Math.min(300,speed*.55));
      const braking=brake?(Math.abs(car.vx)>12?Math.sign(car.vx)*900:0):0;
      const drag=car.vx*(car.grounded?1.05:.22);
      forceX+=traction*c-braking-drag;
      forceY+=traction*s;
    } else {
      // In the air, controls provide limited pitch authority, not instant rotation.
      torque+=(brake-throttle)*620;
      forceX+=-car.vx*.18;
    }

    // Integrate linear and angular motion.
    car.vx+=forceX/mass*dt;
    car.vy+=forceY/mass*dt;
    car.av+=torque/inertia*dt;
    car.av*=Math.pow(car.grounded?.90:.985,dt*60);
    car.vx=Math.max(-170,Math.min(560,car.vx));
    car.vy=Math.max(-900,Math.min(1100,car.vy));
    car.x+=car.vx*dt;
    car.y+=car.vy*dt;
    car.angle+=car.av*dt;
    car.wheelSpin+=car.vx/car.wheelR*dt;

    // Re-check wheel overlap after integration and resolve it along the terrain normal.
    let deepest=null;
    for(const off of wheelOffsets) {
      const rx=off*c-18*s, ry=off*s+18*c;
      const wx=car.x+rx, wy=car.y+ry;
      const terrainSlope=slope(wx), nlen=Math.sqrt(1+terrainSlope*terrainSlope);
      const nx=-terrainSlope/nlen, ny=-1/nlen;
      const surfaceY=terrain(wx);
      const penetration=(wy+car.wheelR*nlen-surfaceY)/nlen;
      if(penetration>0 && (!deepest||penetration>deepest.penetration))
        deepest={penetration,nx,ny,rx,ry};
    }
    if(deepest) {
      car.x+=deepest.nx*deepest.penetration;
      car.y+=deepest.ny*deepest.penetration;
      const vn=car.vx*deepest.nx+car.vy*deepest.ny;
      if(vn<0) {car.vx-=deepest.nx*vn;car.vy-=deepest.ny*vn;}
      car.grounded=true;
    }

    // Keep the body from passing through the terrain on extreme landings.
    const bodyBottom=car.y+Math.abs(Math.cos(car.angle))*25+Math.abs(Math.sin(car.angle))*58;
    if(bodyBottom>terrain(car.x)-5 && car.vy>0) {
      car.y-=bodyBottom-(terrain(car.x)-5);
      car.vy=Math.min(0,car.vy*.15);
      car.av*=.82;
    }
    if(Math.abs(car.angle)>2.55 && car.grounded && speed>105) {finish("crash");return;}
    if(speed>125 && car.grounded && Math.random()<dt*7)
      particles.push({x:car.x-25,y:terrain(car.x)-8,vx:-car.vx*.12,vy:-35,life:.35});

    distance=Math.max(distance,(car.x-130)/10);
    for(const p of pickups) {
      if(!p.taken && Math.hypot(p.x-car.x,p.y-(car.y+20))<48) {
        p.taken=true;
        if(p.type==="fuel") fuel=Math.min(100,fuel+34);
        else coins+=1;
        for(let i=0;i<7;i++)particles.push({x:p.x,y:p.y,vx:(Math.random()-.5)*130,vy:-Math.random()*140,life:.5});
      }
    }
    particles=particles.filter(p=>p.life>0);
    for(const p of particles){p.x+=p.vx*dt;p.y+=p.vy*dt;p.vy+=250*dt;p.life-=dt;}
    cameraX += (car.x-cameraX-280)*Math.min(1,dt*4.5);
    updateHud();
  }
  function drawTerrain() {
    const start=Math.floor(cameraX/18)*18;
    ctx.beginPath();ctx.moveTo(0,H);
    for(let sx=0;sx<=W+24;sx+=12){const wx=start+sx;ctx.lineTo(sx,terrain(wx));}
    ctx.lineTo(W,H);ctx.closePath();
    const grd=ctx.createLinearGradient(0,350,0,H);grd.addColorStop(0,"#745338");grd.addColorStop(1,"#382d2b");
    ctx.fillStyle=grd;ctx.fill();
    ctx.beginPath();
    for(let sx=0;sx<=W+24;sx+=12){const wx=start+sx,y=terrain(wx);if(sx===0)ctx.moveTo(sx,y);else ctx.lineTo(sx,y);}
    ctx.strokeStyle="#5b8e32";ctx.lineWidth=13;ctx.lineJoin="round";ctx.stroke();
    ctx.strokeStyle="#a6db52";ctx.lineWidth=6;ctx.stroke();
    for(let i=0;i<80;i++){const x=(i*79+cameraX*.33)%W,y=terrain(cameraX+x)-10;ctx.fillStyle="#7ebc43";ctx.fillRect(x,y,3,2);}
  }
  function drawCar() {
    ctx.save();ctx.translate(car.x-cameraX,car.y);ctx.rotate(car.angle);
    // Original compact off-road buggy silhouette.
    ctx.fillStyle="#d84b35";ctx.strokeStyle="#542d29";ctx.lineWidth=4;
    ctx.beginPath();ctx.roundRect(-58,-22,116,35,10);ctx.fill();ctx.stroke();
    ctx.fillStyle="#f18a55";ctx.fillRect(-24,-37,45,18);
    ctx.strokeStyle="#542d29";ctx.lineWidth=4;ctx.beginPath();ctx.moveTo(-30,-22);ctx.lineTo(-20,-42);ctx.lineTo(26,-42);ctx.lineTo(39,-22);ctx.stroke();
    // driver, original stylized silhouette
    ctx.fillStyle="#f2c69a";ctx.beginPath();ctx.arc(0,-48,11,0,Math.PI*2);ctx.fill();
    ctx.fillStyle="#31465a";ctx.fillRect(-9,-39,19,18);
    ctx.fillStyle="#e9d7b2";ctx.fillRect(-7,-58,15,5);
    for(const off of [-52,52]){
      ctx.fillStyle="#18232b";ctx.beginPath();ctx.arc(off,18,car.wheelR,0,Math.PI*2);ctx.fill();
      ctx.strokeStyle="#9caab1";ctx.lineWidth=5;ctx.stroke();
      ctx.save();ctx.translate(off,18);ctx.rotate(car.wheelSpin);ctx.strokeStyle="#d5e0e3";ctx.lineWidth=3;
      for(let i=0;i<4;i++){ctx.rotate(Math.PI/2);ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(0,15);ctx.stroke();}
      ctx.restore();
      ctx.fillStyle="#657783";ctx.beginPath();ctx.arc(off,18,6,0,Math.PI*2);ctx.fill();
    }
    ctx.strokeStyle="#f4c85b";ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(-34,9);ctx.lineTo(-28,25);ctx.moveTo(34,9);ctx.lineTo(28,25);ctx.stroke();
    ctx.restore();
  }
  function drawPickups() {
    for(const p of pickups){if(p.taken||p.x<cameraX-40||p.x>cameraX+W+40)continue;
      const x=p.x-cameraX;
      if(p.type==="fuel"){
        ctx.fillStyle="#d83d32";ctx.strokeStyle="#742c2b";ctx.lineWidth=3;
        ctx.beginPath();ctx.roundRect(x-12,p.y-15,24,30,6);ctx.fill();ctx.stroke();
        ctx.fillStyle="#f7a34a";ctx.fillRect(x-5,p.y-9,10,18);
      }else{
        ctx.fillStyle="#ffc83d";ctx.strokeStyle="#d48b19";ctx.lineWidth=3;
        ctx.beginPath();ctx.arc(x,p.y,12,0,Math.PI*2);ctx.fill();ctx.stroke();
        ctx.fillStyle="#fff0a6";ctx.font="bold 12px sans-serif";ctx.textAlign="center";ctx.fillText("1",x,p.y+4);
      }
    }
  }
  function draw() {
    ctx.clearRect(0,0,W,H);
    const sky=ctx.createLinearGradient(0,0,0,H);sky.addColorStop(0,"#80d9ed");sky.addColorStop(1,"#d4f0d9");ctx.fillStyle=sky;ctx.fillRect(0,0,W,H);
    // distant soft hills
    ctx.fillStyle="#b2d9bb";
    ctx.beginPath();ctx.moveTo(0,365);
    for(let x=0;x<=W;x+=30)ctx.lineTo(x,320+28*Math.sin((x+cameraX*.18)*.006));
    ctx.lineTo(W,H);ctx.lineTo(0,H);ctx.fill();
    drawTerrain();drawPickups();drawCar();
    for(const p of particles){ctx.globalAlpha=Math.max(0,p.life*2);ctx.fillStyle="#f5d77b";ctx.beginPath();ctx.arc(p.x-cameraX,p.y,3,0,7);ctx.fill();}ctx.globalAlpha=1;
    if(!running&&!ended){ctx.fillStyle="#1a3440";ctx.font="bold 19px sans-serif";ctx.textAlign="center";ctx.fillText("HOLD GAS TO CLIMB",W/2,65);}
    if(paused){ctx.fillStyle="#12202b99";ctx.fillRect(0,0,W,H);ctx.fillStyle="white";ctx.font="bold 42px sans-serif";ctx.textAlign="center";ctx.fillText("PAUSED",W/2,H/2);}
    // Speed indicator
    ctx.fillStyle="#17313b";ctx.font="bold 15px sans-serif";ctx.textAlign="right";ctx.fillText(Math.round(Math.abs(car.vx)*.22)+" km/h",W-22,H-20);
  }
  function frame(t) {
    if(!lastTime)lastTime=t;
    let dt=Math.min((t-lastTime)/1000,.04);lastTime=t;
    if(running&&!paused){accumulator+=dt;const step=1/120;while(accumulator>=step){update(step);accumulator-=step;}}
    draw();requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  function setControl(name,on){keys[name]=on;const el=name==="gas"?gasBtn:brakeBtn;el.classList.toggle("active",on);}
  function bindPedal(el,name){
    el.addEventListener("pointerdown",e=>{e.preventDefault();el.setPointerCapture(e.pointerId);setControl(name,true);});
    ["pointerup","pointercancel","lostpointercapture"].forEach(ev=>el.addEventListener(ev,()=>setControl(name,false)));
  }
  bindPedal(gasBtn,"gas");bindPedal(brakeBtn,"brake");
  window.addEventListener("keydown",e=>{if(["ArrowRight","ArrowLeft"," "].includes(e.key))e.preventDefault();if(e.key==="ArrowRight"||e.key.toLowerCase()==="d")setControl("gas",true);if(e.key==="ArrowLeft"||e.key.toLowerCase()==="a")setControl("brake",true);if(e.key.toLowerCase()==="p")togglePause();});
  window.addEventListener("keyup",e=>{if(e.key==="ArrowRight"||e.key.toLowerCase()==="d")setControl("gas",false);if(e.key==="ArrowLeft"||e.key.toLowerCase()==="a")setControl("brake",false);});
  function togglePause(){if(!running)return;paused=!paused;pauseBtn.textContent=paused?"▶":"Ⅱ";}
  pauseBtn.addEventListener("click",togglePause);
  startBtn.addEventListener("click",reset);
  reset();requestAnimationFrame(()=>{});
})();