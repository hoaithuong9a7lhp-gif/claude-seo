/**
 * make-covers.mjs: draws an illustrated cover (600x900 webp) and a share card (1200x630 jpg) for every movie
 * in the catalogue, plus the site-wide share card. Original artwork only: cute made-up characters that evoke the premise, a prop icon, a colour and the title.
 * No studio posters, stills or actor likenesses (characters are generic on purpose).
 *
 * Usage:  cd scenefinder-wp/tools && npm install && node make-covers.mjs [slug-prefix]
 * Output: JSON summary on stdout. Icons: Phosphor (MIT). Fonts: Anton, Inter (SIL OFL 1.1).
 * To add a movie: add one line to table A (icon, hue 0-359, accent colour) and one to table C (characters).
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

// Cute original characters that evoke each film's premise (hair, outfit, prop). Deliberately NOT portraits of the actors.
// Fields: s skin 1-5, h fringe, hb back hair, hc hair colour, o outfit, oc outfit colour, m mouth, x extras, hat, k scale.
const C = {
 'white-chicks':[{s:4,h:'mid',hb:'long',hc:'y',o:'dress',oc:'#ff7ac3',m:'grin'},{s:4,h:'bangs',hb:'bob',hc:'y',o:'dress',oc:'#c45cff',m:'smirk'}],
 'step-brothers':[{s:1,h:'short',hb:'curly',hc:'n',o:'stripe',oc:'#3fa76b',m:'grin'},{s:1,h:'side',hc:'d',o:'tee',oc:'#ff8c42',m:'o'}],
 'superbad':[{s:1,h:'buzz',hb:'curly',hc:'n',o:'hoodie',oc:'#5b6ee1',m:'smile'},{s:1,h:'bangs',hc:'b',o:'tee',oc:'#e8e2d0',x:['glasses'],m:'smirk'}],
 'the-hangover':[{s:1,h:'short',hc:'d',o:'tee',oc:'#8d99ae',x:['beard','shades'],m:'smile'},{s:1,h:'side',hc:'b',o:'suit',oc:'#2b2d42',x:['glasses'],m:'o'}],
 'mean-girls':[{s:1,h:'mid',hb:'long',hc:'y',o:'dress',oc:'#ff5fa2',m:'smirk'},{s:1,h:'side',hb:'long',hc:'r',o:'tee',oc:'#ffc2dd',m:'smile'}],
 'anchorman':[{s:1,h:'side',hc:'b',o:'suit',oc:'#8c1c2c',tie:'#f4b942',x:['mustache'],m:'smirk'}],
 'dumb-and-dumber':[{s:1,h:'bangs',hc:'b',o:'tux',oc:'#ff8c42',m:'grin'},{s:1,h:'spiky',hb:'bob',hc:'y',o:'tux',oc:'#8fd3ff',m:'o'}],
 'bridesmaids':[{s:1,h:'side',hb:'long',hc:'y',o:'dress',oc:'#f7a8d8',m:'grin'},{s:2,h:'bangs',hb:'bob',hc:'d',o:'dress',oc:'#b56bff',m:'smile'}],
 '21-jump-street':[{s:1,h:'short',hb:'curly',hc:'b',o:'police',oc:'#2f4fa8',m:'grin'},{s:1,h:'buzz',hc:'n',o:'police',oc:'#2f4fa8',m:'smirk'}],
 'the-other-guys':[{s:1,h:'side',hc:'b',o:'suit',oc:'#6b7280',x:['glasses'],m:'smile'},{s:1,h:'short',hc:'d',o:'suit',oc:'#1f2937',tie:'#ff4d4d',m:'smirk'}],
 'mrs-doubtfire':[{s:1,h:'mid',hb:'bun',hc:'g',o:'sweater',oc:'#c9a0ff',x:['glasses'],m:'smile'}],
 'home-alone':[{s:1,h:'swoop',hc:'y',o:'sweater',oc:'#d7263d',m:'o'}],
 'liar-liar':[{s:1,h:'side',hc:'d',o:'suit',oc:'#274690',tie:'#ffd23f',m:'grin'}],
 'ace-ventura':[{s:1,h:'swoop',hc:'b',o:'stripe',oc:'#ff5a4f',m:'grin'}],
 'the-mask':[{s:1,h:'side',hc:'k',o:'suit',oc:'#f4c20d',tie:'#111',m:'grin',hat:'fedora'}],
 'big-daddy':[{s:1,h:'short',hc:'d',o:'tee',oc:'#4d7cc3',x:['stubble'],m:'smile'},{s:1,h:'bangs',hc:'y',o:'stripe',oc:'#ffd23f',m:'grin',k:.72}],
 'happy-gilmore':[{s:1,h:'short',hc:'b',o:'jersey',oc:'#2d6a4f',m:'grin',hat:'cap',hatc:'#f9f871'}],
 'the-waterboy':[{s:1,h:'short',hc:'b',o:'jersey',oc:'#ff7b1c',m:'o',hat:'helmet',hatc:'#ff7b1c'}],
 'grown-ups':[{s:1,h:'short',hc:'d',o:'tee',oc:'#3a86ff',m:'grin'},{s:4,h:'buzz',hc:'k',o:'tee',oc:'#ff9e3d',m:'smile'}],
 'meet-the-parents':[{s:1,h:'short',hc:'k',o:'suit',oc:'#3d5a80',m:'o'},{s:1,h:'side',hc:'g',o:'sweater',oc:'#6b705c',m:'smirk'}],
 'zoolander':[{s:1,h:'spiky',hc:'k',o:'suit',oc:'#b8c0cc',tie:'#5ef0ff',m:'smirk',hat:'band',hatc:'#5ef0ff'}],
 'dodgeball':[{s:1,h:'short',hc:'b',o:'jersey',oc:'#d62828',m:'grin',hat:'band',hatc:'#ffd23f'},{s:1,h:'swoop',hb:'bob',hc:'y',o:'jersey',oc:'#6a4c93',x:['mustache'],m:'smirk'}],
 'wedding-crashers':[{s:1,h:'short',hc:'b',o:'tux',oc:'#1b1b2f',m:'grin'},{s:1,h:'side',hc:'y',o:'tux',oc:'#1b1b2f',m:'smirk'}],
 'elf':[{s:1,h:'short',hb:'curly',hc:'n',o:'tee',oc:'#2fa84f',m:'grin',hat:'elf'}],
 'talladega-nights':[{s:1,h:'short',hc:'b',o:'jersey',oc:'#f5f5f5',m:'grin',hat:'cap',hatc:'#d62828'}],
 'tropic-thunder':[{s:1,h:'short',hc:'k',o:'tee',oc:'#6b8e23',m:'smirk',hat:'band',hatc:'#d62828'},{s:1,h:'side',hc:'y',o:'tee',oc:'#556b2f',x:['beard'],m:'o'}],
 'napoleon-dynamite':[{s:1,h:'buzz',hb:'curly',hc:'r',o:'tee',oc:'#e8e2d0',x:['glasses'],m:'flat'}],
 'scary-movie':[{s:1,h:'mid',hb:'long',hc:'d',o:'tee',oc:'#c4f1ff',m:'o'}],
 'rush-hour':[{s:2,h:'bangs',hc:'k',o:'suit',oc:'#1f2937',tie:'#d62828',m:'smile'},{s:4,h:'buzz',hc:'k',o:'suit',oc:'#7a5c2e',tie:'#ffb627',m:'grin'}],
 'bad-boys':[{s:4,h:'buzz',hc:'k',o:'tee',oc:'#1f2937',x:['shades'],m:'smirk'},{s:5,h:'bald',hc:'k',o:'tee',oc:'#ff6b35',x:['mustache'],m:'grin'}],
 'coming-to-america':[{s:4,h:'buzz',hc:'k',o:'tee',oc:'#c99700',x:['mustache'],m:'grin',hat:'crown'}],
 'the-nutty-professor':[{s:4,h:'buzz',hc:'k',o:'lab',oc:'#2a9d8f',x:['glasses'],m:'grin'}],
 'friday':[{s:4,h:'buzz',hc:'k',o:'stripe',oc:'#3d405b',m:'flat'},{s:5,h:'buzz',hb:'afro',hc:'k',o:'tee',oc:'#ffb347',m:'grin'}],
 'central-intelligence':[{s:4,h:'bald',hc:'k',o:'tee',oc:'#48cae4',m:'grin'},{s:5,h:'buzz',hc:'k',o:'suit',oc:'#374151',x:['glasses'],m:'o',k:.8}],
 'were-the-millers':[{s:1,h:'short',hc:'d',o:'tee',oc:'#e9c46a',x:['stubble'],m:'smirk'},{s:1,h:'side',hb:'long',hc:'y',o:'tee',oc:'#f4a261',m:'smile'}],
 'game-night':[{s:1,h:'short',hc:'b',o:'sweater',oc:'#457b9d',m:'o'},{s:1,h:'side',hb:'long',hc:'y',o:'tee',oc:'#e63946',m:'grin'}],
 'legally-blonde':[{s:1,h:'side',hb:'long',hc:'y',o:'suit',oc:'#ff5fa2',tie:'#fff',m:'grin'}],
 'miss-congeniality':[{s:1,h:'mid',hb:'long',hc:'b',o:'dress',oc:'#e63973',m:'grin',hat:'tiara'}],
 'school-of-rock':[{s:1,h:'swoop',hb:'bob',hc:'k',o:'suit',oc:'#5c4033',tie:'#d62828',x:['stubble'],m:'grin'}],
 'the-40-year-old-virgin':[{s:1,h:'side',hc:'b',o:'tee',oc:'#f2cc8f',m:'smile'}],
};
const SK = {1:'#ffdcbc',2:'#f3c49c',3:'#d9a273',4:'#a8693d',5:'#7b4a2b'};
const HC = {k:'#1d1a1f',b:'#5a3a22',d:'#3b2a22',y:'#f6d365',r:'#c8553d',g:'#d8d8e0',n:'#8a5a34'};
const FR = {short:'M30,20H170V90Q158,56 118,60Q92,66 72,56Q46,60 38,92L30,92Z', side:'M30,20H170V96Q164,62 120,56Q84,58 62,82Q46,88 36,96L30,96Z',
 bangs:'M30,20H170V98H158Q156,74 100,74Q44,74 42,98H30Z', buzz:'M30,20H170V74Q100,46 30,74Z', mid:'M30,20H170V100Q160,70 100,52Q40,70 30,100Z',
 spiky:'M30,20H170V92L150,66L138,84L120,60L104,80L88,58L72,82L56,64L40,92H30Z', swoop:'M30,20H170V84Q140,50 96,58Q60,64 44,96L30,96Z'};
let uid = 0;
function chibi(c) {
  const sk = SK[c.s], hc = HC[c.hc || 'k'], ol = '#20141f', oc = c.oc, st = `stroke="${ol}" stroke-width="4" stroke-linejoin="round"`, id = 'c' + (++uid), x = c.x || [];
  let o = '';
  // back hair
  if (c.hb === 'long') o += `<path d="M34,95Q30,28 100,28Q170,28 166,95L174,196Q100,210 26,196Z" fill="${hc}" ${st}/>`;
  if (c.hb === 'bob') o += `<path d="M32,95Q30,28 100,28Q170,28 168,95L172,142Q100,160 28,142Z" fill="${hc}" ${st}/>`;
  if (c.hb === 'afro') o += `<circle cx="100" cy="78" r="80" fill="${hc}" ${st}/>`;
  if (c.hb === 'curly') o += [[44,62],[58,40],[80,28],[104,24],[128,30],[146,44],[158,64],[36,88],[164,88]].map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="19" fill="${hc}" ${st}/>`).join('');
  if (c.hb === 'bun') o += `<circle cx="100" cy="24" r="24" fill="${hc}" ${st}/>`;
  // body
  const body = 'M50,226Q48,160 100,156Q152,160 150,226Z';
  o += `<rect x="87" y="138" width="26" height="26" fill="${sk}" ${st}/>`;
  if (c.o === 'dress') o += `<path d="${body}" fill="${sk}" ${st}/><path d="M60,226Q60,182 76,170Q100,188 124,170Q140,182 140,226Z" fill="${oc}" ${st}/>`;
  else o += `<path d="${body}" fill="${c.o === 'lab' ? '#fff' : oc}" ${st}/>`;
  if (c.o === 'suit' || c.o === 'tux' || c.o === 'lab') o += `<path d="M82,159L100,196L118,159Z" fill="${c.o === 'lab' ? oc : '#fff'}" ${st}/>`;
  if (c.o === 'suit') o += `<path d="M95,166h10l3,24-8,9-8-9z" fill="${c.tie || '#d7263d'}" stroke="${ol}" stroke-width="3"/>`;
  if (c.o === 'tux') o += `<path d="M100,172l-15,-9v18zM100,172l15,-9v18z" fill="#111" stroke="${ol}" stroke-width="2"/><circle cx="100" cy="172" r="4" fill="#111"/>`;
  if (c.o === 'lab') o += `<path d="M95,166h10l3,20-8,8-8-8z" fill="#ffd23f" stroke="${ol}" stroke-width="3"/>`;
  if (['tee','stripe','jersey','police','sweater','hoodie'].includes(c.o)) o += `<path d="M84,158Q100,176 116,158" fill="${sk}" ${st}/>`;
  if (c.o === 'stripe') o += `<path d="M53,188H147M51,206H149" stroke="#fff" stroke-width="8" opacity=".85"/>`;
  if (c.o === 'jersey') o += `<text x="100" y="212" text-anchor="middle" font-family="Anton" font-size="34" fill="${oc === '#f5f5f5' ? '#d62828' : '#fff'}">1</text>`;
  if (c.o === 'police') o += `<circle cx="124" cy="190" r="9" fill="#ffd23f" stroke="${ol}" stroke-width="3"/><path d="M70,176h18" stroke="#ffd23f" stroke-width="6"/>`;
  if (c.o === 'sweater') o += `<path d="M54,196l12,-10 12,10 12,-10 12,10 12,-10 12,10 12,-10 8,8" fill="none" stroke="#fff" stroke-width="5" opacity=".9"/>`;
  if (c.o === 'hoodie') o += `<path d="M92,172v24M108,172v24" stroke="#fff" stroke-width="4"/>`;
  // head
  o += `<circle cx="41" cy="100" r="11" fill="${sk}" ${st}/><circle cx="159" cy="100" r="11" fill="${sk}" ${st}/><circle cx="100" cy="95" r="60" fill="${sk}" ${st}/>`;
  o += `<clipPath id="${id}h"><circle cx="100" cy="95" r="58"/></clipPath>`;
  if (x.includes('beard') || x.includes('stubble')) o += `<path clip-path="url(#${id}h)" d="M30,112Q100,136 170,112V170H30Z" fill="${hc}" opacity="${x.includes('beard') ? 1 : .3}"/>`;
  if (c.h && c.h !== 'bald') o += `<clipPath id="${id}f"><path d="${FR[c.h]}"/></clipPath><circle cx="100" cy="95" r="62" fill="${hc}" clip-path="url(#${id}f)"/>`;
  // face
  o += `<ellipse cx="62" cy="120" rx="11" ry="7" fill="#ff6b81" opacity=".45"/><ellipse cx="138" cy="120" rx="11" ry="7" fill="#ff6b81" opacity=".45"/>`;
  if (x.includes('shades')) o += `<rect x="58" y="92" width="36" height="22" rx="8" fill="#111"/><rect x="106" y="92" width="36" height="22" rx="8" fill="#111"/><path d="M94,100h12M58,100L42,94M142,100L158,94" stroke="#111" stroke-width="4"/><path d="M66,98l8,-3M114,98l8,-3" stroke="#fff" stroke-width="3" opacity=".7"/>`;
  else o += `<circle cx="78" cy="103" r="8" fill="${ol}"/><circle cx="122" cy="103" r="8" fill="${ol}"/><circle cx="81" cy="100" r="3" fill="#fff"/><circle cx="125" cy="100" r="3" fill="#fff"/>`;
  if (x.includes('glasses')) o += `<circle cx="78" cy="103" r="16" fill="#fff" fill-opacity=".22" stroke="${ol}" stroke-width="4"/><circle cx="122" cy="103" r="16" fill="#fff" fill-opacity=".22" stroke="${ol}" stroke-width="4"/><path d="M94,103h12" stroke="${ol}" stroke-width="4"/>`;
  const my = x.includes('mustache') ? 6 : 0;
  if (c.m === 'grin') o += `<path d="M84,${120+my}Q100,${146+my} 116,${120+my}Z" fill="#6b1f2a" ${st}/><path d="M89,${122+my}h22v5h-22z" fill="#fff"/>`;
  else if (c.m === 'o') o += `<ellipse cx="100" cy="${128+my}" rx="8" ry="10" fill="#6b1f2a" ${st}/>`;
  else if (c.m === 'smirk') o += `<path d="M88,${126+my}Q104,${134+my} 116,${120+my}" fill="none" ${st} stroke-linecap="round"/>`;
  else if (c.m === 'flat') o += `<path d="M90,${128+my}H110" fill="none" ${st} stroke-linecap="round"/>`;
  else o += `<path d="M86,${122+my}Q100,${138+my} 114,${122+my}" fill="none" ${st} stroke-linecap="round"/>`;
  if (x.includes('mustache')) o += `<path d="M78,121Q100,106 122,121Q110,130 100,122Q90,130 78,121Z" fill="${hc}" stroke="${ol}" stroke-width="3"/>`;
  // hats
  const hcol = c.hatc || '#ffd23f';
  if (c.hat === 'elf') o += `<path d="M42,64Q66,-4 156,-12Q122,26 158,64Q100,44 42,64Z" fill="#2fa84f" ${st}/><path d="M42,66Q100,44 158,66" fill="none" stroke="#ffd23f" stroke-width="11"/><circle cx="156" cy="-10" r="9" fill="#ffd23f" ${st}/>`;
  if (c.hat === 'cap') o += `<path d="M40,72Q42,24 100,24Q158,24 160,72Q100,54 40,72Z" fill="${hcol}" ${st}/><path d="M150,62Q196,58 200,78Q172,84 152,76Z" fill="${hcol}" ${st}/>`;
  if (c.hat === 'crown') o += `<path d="M60,46L64,6L84,30L100,0L116,30L136,6L140,46Z" fill="#ffd23f" ${st}/><circle cx="100" cy="30" r="5" fill="#d62828"/>`;
  if (c.hat === 'tiara') o += `<path d="M72,42L79,22L90,35L100,12L110,35L121,22L128,42Z" fill="#fff3a8" ${st}/>`;
  if (c.hat === 'helmet') o += `<path d="M34,104Q28,24 100,24Q172,24 166,104L152,104Q152,70 100,68Q48,70 48,104Z" fill="${hcol}" ${st}/><path d="M100,24V68" stroke="#fff" stroke-width="7"/><path d="M50,122H150M56,138H144" stroke="#e5e5e5" stroke-width="6" stroke-linecap="round"/>`;
  if (c.hat === 'band') o += `<path d="M41,78Q100,54 159,78" fill="none" stroke="${ol}" stroke-width="16"/><path d="M41,78Q100,54 159,78" fill="none" stroke="${hcol}" stroke-width="10"/>`;
  if (c.hat === 'fedora') o += `<path d="M58,52Q60,6 100,8Q140,6 142,52Z" fill="#f4c20d" ${st}/><path d="M24,58Q100,30 176,58Q100,70 24,58Z" fill="#f4c20d" ${st}/><path d="M60,44Q100,34 140,44" fill="none" stroke="#111" stroke-width="8"/>`;
  return o;
}
function cast(list) {
  const pos = list.length === 1 ? [[100, 0, 1.5, 0]] : [[36, 14, 1.12, -5], [164, 14, 1.12, 5]];
  const g = list.map((c, i) => { const [cx, dy, k0, r] = pos[i], k = k0 * (c.k || 1);
    return `<g transform="translate(${cx - 100 * k} ${dy + 20 + (c.k ? 250 * (k0 - k) : 0)}) scale(${k}) rotate(${r} 100 120)">${chibi(c)}</g>`; });
  return `<svg class="cast" viewBox="-40 -20 380 380" xmlns="http://www.w3.org/2000/svg"><g transform="translate(50 0)">${(list.length === 2 ? g : g).join('')}</g></svg>`;
}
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
.cast{position:absolute;left:50%;top:60px;width:560px;height:560px;margin-left:-280px;filter:drop-shadow(8px 10px 0 rgba(0,0,0,.35))}.prop{position:absolute;right:40px;top:92px;width:96px;height:96px;border-radius:50%;background:rgba(0,0,0,.45);box-shadow:0 0 0 4px var(--a);transform:rotate(10deg);z-index:1}.prop .ic{inset:20px;width:56px;height:56px;filter:none}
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
 return `<div class="p" style="--h:${a[1]};--a:${a[2]}"><div class="top">Comedy</div><div class="disc"></div>${cast(C[m.key])}<div class="prop">${icon(a[0])}</div><div class="bot"><div class="t" data-fit="${s?150:270}">${esc(t)}</div>${s?`<div class="s">${esc(s)}</div>`:''}<div class="y">${m.year}</div></div>${grain}</div>`; }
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
  const a = A[key]; m.key = key;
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
