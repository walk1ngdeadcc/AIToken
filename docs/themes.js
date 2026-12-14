// Plain script so the dashboard also works directly from file://.
const dashboardOverview = (() => {
  const byId = id => document.getElementById(id);
  const root = document.documentElement;
  const selector = byId('themeSelect');
  const motion = byId('motionBtn');
  const canvas = byId('scene');
  const ctx = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  function read(key) {
    try { return localStorage.getItem('aitoken.' + key); } catch { return null; }
  }
  function save(key, value) {
    try { localStorage.setItem('aitoken.' + key, value); } catch {}
  }
  const saved = read('theme');
  if ([...selector.options].some(o => o.value === saved)) selector.value = saved;
  let enabled = read('motion') ? read('motion') === 'on' : !reduced.matches;
  let visible = false, width = 0, height = 0, pointer = 0;
  let frame, last = 0, time = 0;
  const tau = 2 * Math.PI;
  const stars = Array.from({length:260}, () => [Math.random(), Math.random(), Math.random()]);

  function glow(x, y, radius, color) {
    const g = ctx.createRadialGradient(x,y,0,x,y,radius);
    g.addColorStop(0,color);
    g.addColorStop(1,color.slice(0,7)+'00');
    ctx.fillStyle = g;
    ctx.fillRect(x-radius,y-radius,2*radius,2*radius);
  }
  function line(x,y,X,Y,color) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(x,y);
    ctx.lineTo(X,Y);
    ctx.stroke();
  }
  function arc(x,y,r,start,end,color,size) {
    ctx.beginPath();
    ctx.arc(x,y,r,start,end);
    ctx.lineWidth = size;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.lineWidth = 1;
  }

  const scenes = {
    mint(w,h,t) {
      glow(w*.77,h*.56,h,'#05ecac35');
      for (let j=0;j<26;j++) {
        ctx.fillStyle = 'rgba(85,255,190,' + (.22+j*.025) + ')';
        ctx.beginPath();
        for (let x=0;x<w;x+=6) {
          const u=x/w;
          const y=h*(.96-.59*u+.009*j+.18*Math.sin(11*u+j*.105+t)
            +.1*Math.sin(17*u-t+j*.07)+pointer*.14*Math.cos(u*8));
          ctx.rect(x,y,1+j*.036,1+j*.036);
        }
        ctx.fill();
      }
    },
    neon(w,h,t) {
      const x=w*.78, y=h*.62, r=h*.32;
      glow(x,y-r*.7,r*2,'#ff0a9eb0');
      const sun=ctx.createLinearGradient(0,y-1.7*r,0,y);
      sun.addColorStop(0,'#ff7b60');
      sun.addColorStop(1,'#ff00cd');
      ctx.save();
      ctx.beginPath();
      ctx.arc(x,y-.7*r,r,0,tau);
      ctx.clip();
      ctx.fillStyle=sun;
      for(let i=0;i<14;i++) ctx.fillRect(x-r,y-1.7*r+i*r*.13,2*r,r*(.14-i*.004));
      ctx.restore();
      for(let j=0;j<2;j++){
        ctx.beginPath();
        ctx.moveTo(0,y);
        for(let a=0;a<w+10;a+=10) {
          const b=Math.min(1,Math.abs(a-x)/r);
          ctx.lineTo(a,y-b*h*(.23-j*.1+.09*Math.sin(a*.04+j+t*.3)+.04*Math.cos(a*.16)));
        }
        ctx.lineTo(w,y);
        ctx.fillStyle='#230831';
        ctx.fill();
        ctx.strokeStyle=j?'#ff29ca':'#aa47ff';
        ctx.stroke();
      }
      line(0,y,w,y,'#ff8be9');
      for(let i=-26;i<16;i++) line(x+i*13,y,x+i*80,h,'#d128ed88');
      for(let i=0;i<10;i++){
        const z=y+(h-y)*((i+t*1.9%1)/10)**2;
        line(0,z,w,z,'#ec38ffaf');
      }
    },
    glass(w,h,t) {
      glow(w*.72,h*.4,h*1.6,'#acd9ff');
      ['#7d9eff','#ffb586','#a898ff','#4daaff'].forEach((c,i)=>{
        const y=h*(.48+i*.11);
        const g=ctx.createLinearGradient(0,y-h*.35,0,h);
        g.addColorStop(0,c+'cb');
        g.addColorStop(1,'#ffffff66');
        ctx.beginPath();
        ctx.moveTo(0,h);
        for(let x=0;x<=w+3;x+=3) {
          ctx.lineTo(x,y+h*(.24*Math.sin(x/w*8+t*.45+i)+.11*Math.cos(x/w*14-t*.27+i)));
        }
        ctx.lineTo(w,h);
        ctx.fillStyle=g;
        ctx.fill();
        ctx.strokeStyle='#ffffffcf';
        ctx.stroke();
      });
    },
    hud(w,h,t) {
      const x=w*.8, y=h/2, r=Math.min(h*.43,w*.21);
      glow(x,y,r*1.6,'#00ceff55');
      ctx.translate(x,y);
      for(let i=0;i<100;i++){
        ctx.rotate(tau/100);
        line(0,r*.91,0,r*(i%5?.96:1),'#82eeff');
      }
      for(let j=0;j<4;j++){
        const a=t*(j%2?-1:1)*(.25+.13*j);
        for(let i=0;i<3;i++){
          const b=a+i*tau/3;
          arc(0,0,r*(.82-j*.14),b,b+1.5,j===1&&i===0?'#ffb333':'#20dcff',j%2?2:5);
        }
      }
      const sweep=ctx.createConicGradient(t,0,0);
      sweep.addColorStop(.78,'#02e8ff00');
      sweep.addColorStop(1,'#02e8ff9c');
      ctx.fillStyle=sweep;
      ctx.beginPath();
      ctx.arc(0,0,r*.77,0,tau);
      ctx.fill();
      arc(0,0,r*.19,0,tau,'#8cffff',2);
    },
    space(w,h,t) {
      glow(w*.74,h*.6,h*1.45,'#8b54f5ac');
      for(const [a,b,c] of stars) {
        ctx.fillStyle='rgba(255,244,255,'+(.6+.37*Math.sin(t*1.6+30*c))+')';
        ctx.fillRect((a*w+c*t*3)%w,b*h,1+c,1+c);
      }
      const x=w*.86,y=h*1.35,r=h*1.06;
      const planet=ctx.createRadialGradient(x,y,0,x,y,r);
      planet.addColorStop(0,'#080820');
      planet.addColorStop(.82,'#211d52');
      planet.addColorStop(.97,'#6154ab');
      planet.addColorStop(1,'#d9cdff');
      ctx.shadowBlur=23;
      ctx.shadowColor='#ad94ff';
      ctx.fillStyle=planet;
      ctx.beginPath();
      ctx.arc(x,y,r,0,tau);
      ctx.fill();
      ctx.shadowBlur=0;
      glow(x-r*.67,y-r*.74,58+6*Math.sin(t),'#ffd5ad');
      const u=t%7;
      if(u<1.3) {
        const a=w*.8-u*180,b=u*90;
        const trail=ctx.createLinearGradient(a,b,a+80,b-40);
        trail.addColorStop(0,'white');
        trail.addColorStop(1,'#ffffff00');
        line(a,b,a+80,b-40,trail);
      }
    }
  };

  function draw() {
    if (!ctx || !width || !height) return;
    ctx.clearRect(0,0,width,height);
    ctx.save();
    scenes[selector.value](width,height,time);
    ctx.restore();
  }
  function tick(now) {
    if(now-last>=32) {
      time+=Math.min(now-last,64)/1000;
      last=now;
      draw();
    }
    frame=requestAnimationFrame(tick);
  }
  function refresh() {
    cancelAnimationFrame(frame);
    root.dataset.theme=selector.value;
    root.dataset.motion=enabled?'on':'off';
    motion.textContent=enabled?'暂停动效':'开启动效';
    draw();
    if(enabled && visible && !document.hidden) frame=requestAnimationFrame(tick);
  }
  selector.onchange=()=>{ save('theme',selector.value); refresh(); };
  motion.onclick=()=>{ enabled=!enabled; save('motion',enabled?'on':'off'); refresh(); };
  reduced.onchange=()=>{enabled=!reduced.matches; refresh();};
  canvas.parentElement.onpointermove=e=>{
    if(enabled) pointer=(e.clientY-canvas.getBoundingClientRect().top)/height-.5;
  };
  canvas.parentElement.onpointerleave=()=>{pointer=0;};
  document.addEventListener('visibilitychange',refresh);
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;refresh();}).observe(canvas);
  new ResizeObserver(()=>{
    width=canvas.clientWidth;
    height=canvas.clientHeight;
    const scale=Math.min(devicePixelRatio,2);
    canvas.width=width*scale;
    canvas.height=height*scale;
    ctx?.scale(scale,scale);
    draw();
  }).observe(canvas);
  refresh();

  const names={codex:'Codex',deepseek:'DeepSeek',antigravity:'Antigravity',claude:'Claude Code'};
  const colors={codex:'series',deepseek:'second',antigravity:'third',claude:'fourth'};
  let counter, current=0;
  return (records,metric,label,date,formatVal,scopeHint)=>{
    const totals=new Map();
    for (const r of records) totals.set(r.source,(totals.get(r.source)||0)+metric(r));
    const rows=[...totals].sort((a,b)=>b[1]-a[1]);
    const sum=rows.reduce((n,row)=>n+row[1],0);
    byId('measure').textContent=label==='总 Token'?'累计 Token':label;
    byId('scope').textContent=(date||'当前筛选范围')+(scopeHint ?? (label==='总 Token'?' · 含缓存读取':''));
    cancelAnimationFrame(counter);
    const start=performance.now(), from=current;
    function count(now) {
      const progress=enabled && from!==sum ? Math.min(1,Math.max(0,now-start)/520) : 1;
      current=sum+(from-sum)*(1-progress)**3;
      byId('amount').textContent=formatVal ? formatVal(current) : Math.round(current).toLocaleString('en-US');
      if(progress<1) counter=requestAnimationFrame(count);
    }
    count(start);
    const box=byId('distribution');
    if(!sum){box.textContent='当前筛选范围暂无用量';return;}
    const list=document.createElement('ul');
    let offset=0, arcs='';
    for(const [source,value] of rows) {
      const percent=value/sum*100;
      const color='var(--'+(colors[source]||'accent')+')';
      arcs+='<circle cx="50" cy="50" r="40" pathLength="100" fill="none" stroke="'+color+
        '" stroke-width="13" stroke-dasharray="'+percent+' 100" stroke-dashoffset="'+(-offset)+'"/>';
      offset+=percent;
      const item=document.createElement('li');
      const dot=document.createElement('i'), number=document.createElement('b');
      dot.style.background=color;
      number.textContent=percent.toFixed(2)+'%';
      item.title=formatVal ? formatVal(value) : Math.round(value).toLocaleString();
      item.append(dot,names[source]||source,number);
      list.append(item);
    }
    box.innerHTML='<svg aria-hidden="true" viewBox="0 0 100 100">'+arcs+'</svg>';
    box.append(list);
  };
})();
