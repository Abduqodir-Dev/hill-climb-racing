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
    fuel=Math.max(0,fuel-dt*(.30+throttle*.42+speed*.00018));
    if(fuel<=0){finish("fuel");return;}

    // Longitudinal engine/brake forces with a speed-dependent power curve.
    const driveForce=throttle*(560-Math.min(260,speed*.48));
    const brakeForce=brake*(Math.abs(car.vx)>18?Math.sign(car.vx)*760:0);
    const rollingDrag=car.vx*0.72;
    car.vx+=(driveForce-brakeForce-rollingDrag)*dt;
    car.vx=Math.max(-150,Math.min(520,car.vx));

    // Semi-implicit rigid-body integration. The two wheels act as independent
    // spring-damper contacts, applying both lift and pitch torque to the chassis.
    const mass=1, inertia=4300, springK=235, damperC=25;
    let verticalForce=mass*gravity;
    let pitchTorque=0;
    let contacts=0;
    const wheelOffsets=[-car.wheelBase/2,car.wheelBase/2];
    for(const off of wheelOffsets) {
      const c=Math.cos(car.angle), s=Math.sin(car.angle);
      const localY=18;
      const wx=car.x+off*c-localY*s;
      const wy=car.y+off*s+localY*c;
      const groundCenter=terrain(wx)-car.wheelR;
      const restGap=28;
      const gap=groundCenter-wy;
      const compression=restGap-gap;
      if(compression>0) {
        const pointVy=car.vy+car.av*off;
        const springForce=Math.max(0,Math.min(5200,springK*compression-damperC*pointVy));
        verticalForce-=springForce;
        pitchTorque+=-off*springForce;
        contacts++;
        // Tire traction couples wheel contact to forward movement.
        car.vx*=Math.pow(.9992,dt*60);
      }
    }
    car.grounded=contacts>0;
    car.vy+=(verticalForce/mass)*dt;
    car.av+=(pitchTorque/inertia)*dt;

    // Mid-air pitch control: gas rotates nose-down, brake rotates nose-up.
    if(!car.grounded) car.av+=(brake-throttle)*2.25*dt;
    car.av*=Math.pow(car.grounded?.965:.992,dt*60);
    car.vy=Math.min(car.vy,1050);
    car.x+=car.vx*dt;
    car.y+=car.vy*dt;
    car.angle+=car.av*dt;
    if(car.angle>Math.PI*4)car.angle-=Math.PI*2;
    if(car.angle< -Math.PI*4)car.angle+=Math.PI*2;
    car.wheelSpin+=car.vx/car.wheelR*dt;

    // Prevent deep terrain tunnelling at high speed with a conservative body check.
    const bodyGround=terrain(car.x)-car.y;
    if(bodyGround<22 && car.vy>0) {
      car.y=terrain(car.x)-22;
      car.vy=Math.min(0,-car.vy*.12);
    }
    if(Math.abs(car.angle)>2.65 && car.grounded && speed>90) {finish("crash");return;}
    if(speed>130 && car.grounded && Math.random()<dt*8)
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