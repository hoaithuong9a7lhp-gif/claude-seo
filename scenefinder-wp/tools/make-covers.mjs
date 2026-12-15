/**
 * make-covers.mjs: draws an illustrated cover (600x900 webp) and a share card (1200x630 jpg) for every movie
 * in the catalogue, plus the site-wide share card. Original artwork only: an icon, a colour and the title.
 * No studio posters, stills or actor likenesses.
 *
 * Usage:  cd scenefinder-wp/tools && npm install && node make-covers.mjs [slug-prefix]
 * Output: JSON summary on stdout. Icons: Phosphor (MIT). Fonts: Anton, Inter (SIL OFL 1.1).
 * To add a movie: add one line to the table A below (icon name from phosphoricons.com, hue 0-359, accent colour).
 */
// Renders original illustrated covers (600x900 webp) and share images (1200x630 jpg) for every movie in the catalogue.
import { chromium } from 'playwright'; import sharp from 'sharp'; import fs from 'fs'; import { fileURLToPath } from 'url';
const core = fileURLToPath(new URL('../plugin/scenefinder-core', import.meta.url));
const nm = fileURLToPath(new URL('./node_modules', import.meta.url));
const cat = JSON.parse(fs.readFileSync(core + '/data/catalogue.json', 'utf8'));
const only = process.argv[2];
// slug prefix -> [icon, background hue, accent colour]
const A = {
 'white-chicks':['handbag-simple',320,'#ff7ac3'],'step-brothers':['bed',205,'#ffd23f'],'superbad':['identification-badge',28,'#ff9f1c'],
 'the-hangover':['sunglasses',42,'#ffcf40'],'mean-girls':['high-heel',330,'#ff5fa2'],'anchorman':['microphone-stage',12,'#f4b942'],
 'dumb-and-dumber':['van',195,'#ff8c42'],'bridesmaids':['champagne',300,'#f7a8d8'],'21-jump-street':['police-car',220,'#4cc9f0'],
 'the-other-guys':['siren',215,'#ff4d4d'],'mrs-doubtfire':['broom',265,'#c9a0ff'],'home-alone':['house-line',355,'#ffd166'],
 'liar-liar':['scales',225,'#6ecbff'],'ace-ventura':['paw-print',155,'#ffb703'],'the-mask':['mask-happy',140,'#7dff6a'],
 'big-daddy':['baby',200,'#ffd23f'],'happy-gilmore':['golf',130,'#f9f871'],'the-waterboy':['football-helmet',20,'#ffa62b'],
 'grown-ups':['campfire',25,'#ff9e3d'],'meet-the-parents':['airplane-takeoff',210,'#9ad1ff'],'zoolander':['camera',190,'#5ef0ff'],
 'dodgeball':['volleyball',0,'#ff5a4f'],'wedding-crashers':['confetti',280,'#ffc857'],'elf':['tree-evergreen',145,'#ff4d5e'],
 'talladega-nights':['flag-checkered',5,'#ffd60a'],'tropic-thunder':['bomb',100,'#ff7b1c'],'napoleon-dynamite':['boot',35,'#f6c453'],
 'scary-movie':['ghost',270,'#c4f1ff'],'rush-hour':['hand-fist',8,'#ffb627'],'bad-boys':['shield-star',230,'#ff6b35'],
 'coming-to-america':['crown',45,'#ffd700'],'the-nutty-professor':['flask',170,'#9dff8a'],'friday':['couch',85,'#ffb347'],
 'central-intelligence':['barbell',215,'#ff595e'],'were-the-millers':['steering-wheel',160,'#ffca3a'],'game-night':['game-controller',250,'#8ecae6'],
 'legally-blonde':['graduation-cap',325,'#ff8fc7'],'miss-congeniality':['crown-simple',340,'#ffd6e8'],'school-of-rock':['guitar',355,'#ffb703'],
 'the-40-year-old-virgin':['bird',185,'#ffd166'],
};
const b64 = f => fs.readFileSync(f).toString('base64');
const font = n => `@font-face{font-family:${n[0]};src:url(data:font/woff2;base64,${b64(n[1])}) format('woff2');font-weight:${n[2]}}`;
const fonts = [['Anton',nm + '/@fontsource/anton/files/anton-latin-400-normal.woff2',400],['Inter',nm + '/@fontsource/inter/files/inter-latin-600-normal.woff2',600],['Inter',nm + '/@fontsource/inter/files/inter-latin-800-normal.woff2',800]].map(font).join('');
const icon = n => fs.readFileSync(`${nm}/@phosphor-icons/core/assets/fill/${n}-fill.svg`, 'utf8').replace('<svg ', '<svg class="ic" ');
const esc = s => s.replace(/&/g,'&amp;').replace(/</g,'&lt;');
const grain = `<svg class="grain" xmlns="http://www.w3.org/2000/svg"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="7"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .55 0"/></filter><rect width="100%" height="100%" filter="url(#n)"/></svg>`;
const css = `${fonts}*{box-sizing:border-box;margin:0}body{background:#000}
.p{position:relative;width:600px;height:900px;overflow:hidden;color:#fff;font-family:Inter,sans-serif;
 background:radial-gradient(120% 70% at 50% 28%,hsl(var(--h) 62% 34%) 0%,hsl(var(--h) 58% 17%) 46%,hsl(calc(var(--h) + 24) 55% 6%) 100%)}
.p::before{content:"";position:absolute;inset:-20%;background:repeating-conic-gradient(from 0deg at 50% 36%,rgba(255,255,255,.075) 0 5deg,transparent 5deg 15deg);mask:radial-gradient(60% 46% at 50% 36%,#000 0,transparent 100%)}
.p::after{content:"";position:absolute;inset:0;background:radial-gradient(circle,rgba(255,255,255,.16) 1.6px,transparent 2px) 0 0/14px 14px;mask:linear-gradient(180deg,transparent 30%,#000 62%,transparent 86%);opacity:.5}
.disc{position:absolute;left:50%;top:36%;width:430px;height:430px;margin:-215px;border-radius:50%;background:radial-gradient(circle at 35% 30%,hsl(var(--h) 70% 52%),hsl(var(--h) 66% 30%));box-shadow:0 0 0 14px rgba(255,255,255,.06),0 0 120px 30px hsl(var(--h) 80% 50%/.45),inset 0 -30px 60px rgba(0,0,0,.35)}
.icw{position:absolute;left:50%;top:36%;width:330px;height:330px;margin:-165px;transform:rotate(-9deg)}
.ic{position:absolute;inset:0;width:100%;height:100%;color:var(--a);filter:drop-shadow(10px 12px 0 rgba(0,0,0,.42)) drop-shadow(0 0 26px rgba(0,0,0,.25))}
.top{position:absolute;top:34px;left:0;right:0;text-align:center;font-weight:800;font-size:19px;letter-spacing:.34em;text-transform:uppercase;color:rgba(255,255,255,.82)}
.bot{position:absolute;left:0;right:0;bottom:0;height:400px;padding:0 38px 40px;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;text-align:center;background:linear-gradient(180deg,transparent,rgba(0,0,0,.78) 55%,rgba(0,0,0,.92));z-index:2}
.t{font-family:Anton,sans-serif;text-transform:uppercase;line-height:.98;letter-spacing:.01em;font-size:128px;text-shadow:0 5px 0 rgba(0,0,0,.55);max-width:100%;overflow-wrap:normal}
.s{font-family:Anton,sans-serif;text-transform:uppercase;font-size:30px;letter-spacing:.06em;color:var(--a);margin-top:12px;line-height:1.1}
.y{margin-top:20px;font-weight:800;font-size:20px;letter-spacing:.3em;color:#000;background:var(--a);padding:6px 14px 6px 20px;border-radius:99px}
.grain{position:absolute;inset:0;width:100%;height:100%;opacity:.16;mix-blend-mode:overlay;z-index:3;pointer-events:none}
.o{position:relative;width:1200px;height:630px;overflow:hidden;color:#fff;font-family:Inter,sans-serif;background:radial-gradient(90% 120% at 22% 50%,hsl(var(--h) 60% 26%),hsl(var(--h) 55% 9%) 55%,#07070a)}
.o .card{position:absolute;left:84px;top:60px;width:340px;height:510px;border-radius:18px;overflow:hidden;transform:rotate(-4deg);box-shadow:0 30px 70px rgba(0,0,0,.6),0 0 0 2px rgba(255,255,255,.12)}
.o .card .p{transform:scale(.5667);transform-origin:0 0}
.o .tx{position:absolute;left:500px;right:64px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center}
.o .e{font-weight:800;font-size:22px;letter-spacing:.24em;text-transform:uppercase;color:var(--a)}
.o .t{font-size:104px;margin-top:18px;text-shadow:0 4px 0 rgba(0,0,0,.5)}
.o .l{margin-top:26px;font-weight:600;font-size:31px;line-height:1.3;color:rgba(255,255,255,.9)}
.o .b{margin-top:34px;display:flex;align-items:center;gap:14px;font-weight:800;font-size:26px}
.o .b i{width:16px;height:16px;border-radius:50%;background:#d7263d;display:block}`;
function split(title){ const i = title.indexOf(': '); return i > 0 ? [title.slice(0,i), title.slice(i+2)] : [title, '']; }
function poster(m, a){ const [t,s] = split(m.title);
 return `<div class="p" style="--h:${a[1]};--a:${a[2]}"><div class="top">Comedy</div><div class="disc"></div><div class="icw">${icon(a[0])}</div><div class="bot"><div class="t" data-fit="${s?150:270}">${esc(t)}</div>${s?`<div class="s">${esc(s)}</div>`:''}<div class="y">${m.year}</div></div>${grain}</div>`; }
const fit = `document.querySelectorAll('[data-fit]').forEach(e=>{let f=parseFloat(getComputedStyle(e).fontSize);const maxH=+e.dataset.fit,w=e.parentElement.clientWidth-parseFloat(getComputedStyle(e.parentElement).paddingLeft)*2;
 const longest=()=>{const r=document.createRange();let m=0;e.textContent.split(' ').forEach(wd=>{const s=document.createElement('span');s.style.cssText='font:inherit;position:absolute;visibility:hidden;white-space:nowrap;text-transform:uppercase';s.textContent=wd;e.appendChild(s);m=Math.max(m,s.offsetWidth);s.remove()});return m};
 while(f>30&&(e.scrollHeight>maxH||longest()>w)){f-=2;e.style.fontSize=f+'px'}});`;
const page = body => `<!doctype html><meta charset="utf-8"><style>${css}</style><body>${body}<script>document.fonts.ready.then(()=>{${fit};document.body.dataset.ok=1})</script>`;
const br = await chromium.launch(); const pg = await br.newPage({ viewport:{width:1200,height:900}, deviceScaleFactor:1 });
const out = { posters: core + '/assets/posters', og: core + '/assets/og' }; Object.values(out).forEach(d => fs.mkdirSync(d,{recursive:true}));
let n = 0, bytes = 0; const missing = [];
for (const m of cat.movies) {
  if (only && !m.slug.startsWith(only)) continue;
  const key = Object.keys(A).filter(k => m.slug.startsWith(k)).sort((x,y)=>y.length-x.length)[0];
  if (!key) { missing.push(m.slug); continue; }
  const a = A[key];
  await pg.setContent(page(poster(m,a))); await pg.waitForSelector('body[data-ok]');
  let buf = await pg.screenshot({ clip:{x:0,y:0,width:600,height:900} });
  let f = `${out.posters}/${m.slug}.webp`; await sharp(buf).webp({quality:78}).toFile(f); bytes += fs.statSync(f).size;
  const [t] = split(m.title);
  await pg.setContent(page(`<div class="o" style="--h:${a[1]};--a:${a[2]}"><div class="card">${poster(m,a)}</div><div class="tx"><div class="e">Saw a scene? Find the movie.</div><div class="t" data-fit="330">${esc(t)}</div><div class="l">Where to watch it, plus the scenes everyone quotes.</div><div class="b"><i></i>SceneFinder</div></div>${grain}</div>`));
  await pg.waitForSelector('body[data-ok]');
  buf = await pg.screenshot({ clip:{x:0,y:0,width:1200,height:630} });
  f = `${out.og}/${m.slug}.jpg`; await sharp(buf).jpeg({quality:82,mozjpeg:true}).toFile(f); bytes += fs.statSync(f).size; n++;
}
// Site-wide share image: a wall of the covers behind the tagline.
if (!only) {
  const imgs = cat.movies.slice(0,16).map(m => `<img src="data:image/webp;base64,${b64(`${out.posters}/${m.slug}.webp`)}">`).join('');
  await pg.setContent(page(`<style>.w{position:relative;width:1200px;height:630px;overflow:hidden;background:#07070a;color:#fff;font-family:Inter}.w .g{position:absolute;inset:-60px -40px;display:grid;grid-template-columns:repeat(8,1fr);gap:14px;transform:rotate(-7deg) scale(1.12);opacity:.5}.w img{width:100%;border-radius:10px;display:block}.w .sh{position:absolute;inset:0;background:radial-gradient(70% 90% at 50% 50%,rgba(7,7,10,.72),rgba(7,7,10,.93))}.w .c{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}.w h1{font-family:Anton;font-size:118px;text-transform:uppercase;line-height:1;font-weight:400}.w h1 b{color:#ff3b52;font-weight:400}.w p{font-weight:600;font-size:32px;margin-top:22px;color:rgba(255,255,255,.9)}.w .b{margin-top:34px;display:flex;gap:14px;align-items:center;font-weight:800;font-size:28px}.w .b i{width:16px;height:16px;border-radius:50%;background:#d7263d}</style><div class="w"><div class="g">${imgs}</div><div class="sh"></div><div class="c"><h1>Saw a scene?<br><b>Find the movie.</b></h1><p>Describe the scene. Get the title and where to watch.</p><div class="b"><i></i>SceneFinder</div></div></div>`));
  await pg.waitForSelector('body[data-ok]'); await pg.waitForTimeout(300);
  const buf = await pg.screenshot({ clip:{x:0,y:0,width:1200,height:630} });
  await sharp(buf).jpeg({quality:84,mozjpeg:true}).toFile(`${out.og}/default.jpg`); bytes += fs.statSync(`${out.og}/default.jpg`).size;
}
await br.close();
console.log(JSON.stringify({ rendered:n, missing, total_kb: Math.round(bytes/1024) }));
