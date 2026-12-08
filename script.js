'use strict';
const $=id=>document.getElementById(id), esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])), q=x=>JSON.stringify(x), ascii=s=>s.replace(/[^\x20-\x7e]/g,'').slice(0,120);
const chapters=[
['rle','Run-Length Encoding','Count consecutive identical bytes. A run is a symbol plus its repetition count. With one byte for each, runs longer than two save space; singleton runs double their size. A count byte allows up to 255 repetitions, so longer runs are split.','AAAAAABBBBCCCCCC',`ENCODE(data):
  if empty(data): return []
  current = data[0]; count = 1; output = []
  for byte in data[1:]:
    if byte == current and count < 255:
      count += 1
    else:
      emit (current, count)
      current = byte; count = 1
  emit (current, count)
  return output`,`DECODE(tokens):
  output = []
  for (byte, count) in tokens:
    append byte to output count times
  return output`,'Linear time; constant auxiliary state excluding output. Works well for flat bitmap regions and zero-filled data, poorly for alternating patterns. More advanced variants use literal blocks.'],
['lz77','LZ77 — Sliding window','Search earlier bytes for a matching sequence. Emit a literal or MATCH(distance, length). Overlap is allowed: ABC + MATCH(3,9) reconstructs ABCABCABCABC. The window limits how far back a reference may point.','ABCABCABCXYZABC',`ENCODE(data, W, L):
  p = 0
  while p < length(data):
    best = (0, 0)
    for d = 1 to min(W, p):
      n = 0
      while p+n < length(data) and n < L
            and data[p+n] == data[p-d+n]:
        n += 1
      if n > best.length: best = (d, n)
    if best.length >= 3:
      emit MATCH(best.distance, best.length)
      p += best.length
    else:
      emit LITERAL(data[p]); p += 1`,`DECODE(tokens):
  output = []
  for token in tokens:
    if literal: append token.value
    else:
      repeat token.length times:
        append output[length(output)-token.distance]
  return output`,'Naive search upper bound O(n × W × L); decoding is linear in output size. Real match finders use hashes and trees. This is a modern literal/match variant, not the original three-field token format.'],
['lz78','LZ78 — Explicit dictionary','Build an indexed dictionary as the input is processed. Each token (index, symbol) extends an existing phrase by one symbol. The decoder builds exactly the same dictionary, so it need not be transmitted separately.','ABABABA',`ENCODE(data):
  dictionary = {empty: 0}; phrase = empty
  for symbol in data:
    candidate = phrase + symbol
    if candidate in dictionary:
      phrase = candidate
    else:
      emit (dictionary[phrase], symbol)
      dictionary[candidate] = size(dictionary)
      phrase = empty
  if phrase != empty:
    emit (dictionary[phrase], EOF)`,`DECODE(tokens):
  dictionary = [empty]; output = empty
  for (index, symbol) in tokens:
    if symbol == EOF:
      append dictionary[index]; break
    phrase = dictionary[index] + symbol
    append phrase to output
    append phrase to dictionary
  return output`,'The dictionary may grow until reset or limited. LZW, used by GIF, is a derivative. EOF here is a conceptual special marker; a real format must serialize it and indices.'],
['huffman','Huffman coding','Frequent symbols receive shorter binary codes. Count frequencies, repeatedly merge the two lightest nodes, then label left edges 0 and right edges 1. The resulting prefix-free codes can be decoded without separators.','AAAAABBBCCD',`ENCODE(data):
  count frequency of each symbol
  queue = min-priority queue of leaf nodes
  while size(queue) > 1:
    a = pop_min(queue); b = pop_min(queue)
    push node(weight=a.weight+b.weight, left=a, right=b)
  tree = remaining node
  traverse tree, assigning left=0, right=1
  use code 0 if tree contains only one symbol
  emit code for each input symbol
  return tree, original_length, bitstream`,`DECODE(tree, bits, original_length):
  if empty input: return empty
  if tree is leaf: return its symbol original_length times
  node = root
  for bit in bits:
    node = node.left if bit == 0 else node.right
    if node is leaf:
      emit node.symbol; node = root
      if output length == original_length: stop`,'Tree construction O(k log k) with a heap; input scan O(n). Huffman is optimal among binary symbol-by-symbol prefix codes. Codebook and padding add overhead; tie-breaking can produce different equally optimal codes.'],
['deflate','DEFLATE — LZ77 + Huffman','First replace repeated sequences with LZ77 tokens, then encode literal/length and distance symbols with Huffman codes. DEFLATE supports stored, fixed-Huffman and dynamic-Huffman blocks. The maximum distance is 32 KiB; matches are 3–258 bytes.','ABCABCABCABCABC',`ENCODE(data):
  for each block:
    tokens = LZ77(block, window=32768, max_length=258)
    count literal/length and distance symbols
    include end-of-block symbol 256
    build length-limited canonical Huffman tables
    estimate stored, fixed and dynamic block costs
    choose a mode and write block header
    if stored: align and write LEN, NLEN, raw bytes
    else:
      if dynamic: write encoded code-length tables
      encode tokens, including length/distance extra bits
      encode end-of-block
  return bitstream`,`DECODE(stream):
  repeat:
    read final flag and block type
    if stored:
      align; read and validate LEN/NLEN; copy bytes
    else:
      load fixed or read dynamic Huffman tables
      repeat:
        symbol = decode literal/length code
        if symbol < 256: emit byte
        else if symbol == 256: break
        else:
          length = decode length and extra bits
          distance = decode distance and extra bits
          copy length bytes from distance back
  until final flag`,'Used in gzip, ZIP and PNG. Dynamic tables add overhead; stored blocks avoid expensive expansion on incompressible data. The simulator uses one fixed-Huffman block and greedy matching, not a full compressor.'],
['lzma','LZMA — Advanced dictionary + range coding','LZMA combines a larger dictionary, cost-aware parsing, four recent match distances, contextual adaptive probability models and binary range coding. LZMA2 adds chunking and reset/uncompressed options.','ABCABCABCXYZABC',`ENCODE(data):
  initialize window, state, recent distances, models
  initialize range encoder
  while input remains:
    find ordinary matches and recent-distance matches
    consider literal, match, repeat and short repeat
    choose low estimated cost token/path
    range-encode token decisions using context models
    update state, recent distances and dictionary
    advance by consumed bytes
  finalize range encoder`,`DECODE(stream, properties, output_size):
  initialize matching decoder state and models
  while output length < output_size:
    decode token type using range decoder and models
    if literal: decode and emit byte
    else: decode length/distance or repeat index
          copy bytes from dictionary, allowing overlap
    update state, recent distances and dictionary
  return output`,'High-level architecture only. A compatible implementation requires exact state transitions, literal contexts, distance slots, carry handling and termination rules. Compression can be slow because parsing evaluates alternative paths.']
];
function rle(s){let a=[];for(const c of s){let t=a.at(-1);if(t&&t.c===c&&t.n<255)t.n++;else a.push({c,n:1});}return a;}
function lz(s,w=32768){let a=[],p=0;while(p<s.length){let n=0,d=0;for(let k=1;k<=Math.min(w,p);k++){let j=0;while(p+j<s.length&&j<258&&s[p+j]===s[p-k+j])j++;if(j>n){n=j;d=k;}}let t=n>=3?{p,d,n}:{p,d:0,n:1,c:s[p]};a.push(t);p+=t.n;}return a;}
function l78(s){let dict=[''],p='',a=[];for(let i=0;i<s.length;i++){let c=s[i],w=p+c,j=dict.indexOf(w);if(j>=0){p=w;a.push({pos:i+1,p,dict:[...dict],token:null});}else{let token=[dict.indexOf(p),c];dict.push(w);p='';a.push({pos:i+1,p,dict:[...dict],token});}}if(p)a.push({pos:s.length,p:'',dict:[...dict],token:[dict.indexOf(p),null]});return a;}
function huff(s){let f=new Map;for(let c of s)f.set(c,(f.get(c)||0)+1);let id=0,queue=[...f].map(([c,w])=>({c,w,id:id++})),merges=[];while(queue.length>1){queue.sort((a,b)=>a.w-b.w||a.id-b.id);let l=queue.shift(),r=queue.shift(),n={l,r,w:l.w+r.w,id:id++};queue.push(n);merges.push(`${l.c??l.w} (${l.w}) + ${r.c??r.w} (${r.w}) → ${n.w}`);}let root=queue[0],codes=new Map;function walk(n,p){if(!n)return;if(n.c!==undefined)codes.set(n.c,p||'0');else{walk(n.l,p+'0');walk(n.r,p+'1');}}walk(root,'');return {f,codes,root,merges,bits:[...s].map(c=>codes.get(c)).join('')};}
const lb=[3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258],le=[0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0],db=[1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
function fixed(t){if(!t.d)return {bits:t.c.charCodeAt(0)<=143?8:9,desc:'Literal '+t.c.charCodeAt(0)};let l=lb.findLastIndex(v=>v<=t.n),d=db.findLastIndex(v=>v<=t.d),lc=257+l;return {bits:(lc<=279?7:8)+le[l]+5+(d<4?0:Math.floor(d/2)-1),desc:`Length symbol ${lc}, distance symbol ${d}`};}
const tok=t=>t.d?`MATCH(${t.d}, ${t.n})`:q(t.c), pair=t=>`(${t[0]}, ${t[1]===null?'EOF':q(t[1])})`, chips=(a)=>`<div class="tokens">${a.map(x=>`<span class="token">${esc(x)}</span>`).join('')||'Empty'}</div>`, metrics=a=>`<div class="metrics">${a.map(([k,v])=>`<div><small>${esc(k)}</small><strong>${esc(v)}</strong></div>`).join('')}</div>`, table=(head,rows)=>`<table><thead><tr>${head.map(x=>`<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(x=>`<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
function chars(s,p,n=1,w=0){return `<div class="tokens">${[...s].map((c,i)=>`<span class="token ${i>=p&&i<p+n?'current':i<p&&i>=p-w?'history':i<p?'done':''}">${esc(c)}</span>`).join('')}</div>`;}
function controls(el,max,step,change){const box=document.createElement('div');box.innerHTML=`<label>Step ${step} / ${max}</label><input aria-label="Simulation step" type="range" min="0" max="${Math.max(1,max)}" value="${step}" ${max===0?'disabled':''}><div class="controls"><button>Reset</button><button ${step===0?'disabled':''}>Previous</button><button class="next" ${step>=max?'disabled':''}>Next step →</button></div>`;el.append(box);box.querySelector('input').oninput=e=>change(Math.min(max,+e.target.value));let b=box.querySelectorAll('button');b[0].onclick=()=>change(0);b[1].onclick=()=>change(step-1);b[2].onclick=()=>change(step+1);}
function setup(id,initial,render,extra=''){let el=$(id+'Lab'),step=0,mode='encode';el.innerHTML=`<label for="${id}Input">ASCII input (up to 120 bytes)</label><input id="${id}Input" type="text" value="${esc(initial)}" maxlength="120"><div class="controls presets"><button data-v="${esc(initial)}">Example</button><button data-v="AAAAAAAAAAAAAAAA">Runs</button><button data-v="ABCDABCDABCDABCD">Patterns</button><button data-v="ABCDEFGHIJKLMNOP">Unique</button></div>${extra}<div class="controls"><button class="enc next">Encode</button><button class="dec">Decode</button></div><div class="simulation" aria-live="polite"></div>`;let input=$(id+'Input'),sim=el.querySelector('.simulation');function draw(){render(sim,input.value,step,mode, v=>{step=v;draw();},el);}input.oninput=()=>{input.value=ascii(input.value);step=0;draw();};el.querySelectorAll('[data-v]').forEach(b=>b.onclick=()=>{input.value=b.dataset.v;step=0;draw();});for(const m of ['encode','decode'])el.querySelector(m==='encode'?'.enc':'.dec').onclick=()=>{mode=m;step=0;el.querySelector('.enc').classList.toggle('next',m==='encode');el.querySelector('.dec').classList.toggle('next',m==='decode');draw();};el.querySelectorAll('input[type=range],select').forEach(x=>x.oninput=()=>{step=0;draw();});draw();}
function rleView(el,s,step,mode,change){let a=rle(s),max=mode==='encode'?s.length:a.length;step=Math.min(step,max);let partial=mode==='encode'?rle(s.slice(0,step)):a.slice(0,step);let decoded=partial.map(t=>t.c.repeat(t.n)).join('');el.innerHTML=chars(s,mode==='encode'?step:decoded.length,mode==='encode'?1:0)+`<div class="stepmsg">${mode==='encode'?'Count the current run; a new symbol starts another run.':'Expand each symbol by its stored count.'}</div>`+chips(partial.map(t=>`${q(t.c)} × ${t.n}`))+(mode==='decode'?`<p>Decoded: <code>${esc(decoded)}</code></p>`:'')+metrics([['Original',s.length+' B'],['Final encoded',a.length*2+' B'],['Reduction',s.length?(100*(1-a.length*2/s.length)).toFixed(1)+'%':'—']]);controls(el,max,step,change);}
function lzView(el,s,step,mode,change,parent){let w=+parent.querySelector('.window').value;parent.querySelector('.windowValue').textContent=w;let a=lz(s,w),p=a.slice(0,step).reduce((n,t)=>n+t.n,0),t=a[step],out='';for(let x of a.slice(0,step)){if(x.d)for(let i=0;i<x.n;i++)out+=out[out.length-x.d];else out+=x.c;}el.innerHTML=chars(s,p,t?.n||0,w)+`<div class="stepmsg">${t?(t.d?`Copy ${t.n} bytes from distance ${t.d}. Overlap is permitted.`:`No selected match: emit ${esc(q(t.c))}.`):'Complete.'}</div>`+chips(a.slice(0,step).map(tok))+(mode==='decode'?`<p>Decoded: <code>${esc(out)}</code></p>`:'')+metrics([['Position',p],['Distance',t?.d||'—'],['Match length',t?.d?t.n:'—']]);controls(el,a.length,step,change);}
function l78View(el,s,step,mode,change){let a=l78(s),tokens=a.filter(x=>x.token).map(x=>x.token),max=mode==='encode'?a.length:tokens.length;let d=[''],p='',out='',em=[];if(mode==='encode'){let x=a[step-1];if(x){d=x.dict;p=x.p;}em=a.slice(0,step).filter(x=>x.token).map(x=>x.token);}else{em=tokens.slice(0,step);for(let [i,c] of em){let w=d[i]+(c??'');out+=w;if(c!==null)d.push(w);}}el.innerHTML=(mode==='encode'?chars(s,a[step-1]?.pos||0):'')+`<p>Current phrase: <code>${esc(p||'∅')}</code></p>`+table(['Index','Dictionary phrase'],d.map((x,i)=>[i,x||'∅']))+chips(em.map(pair))+(mode==='decode'?`<p>Decoded: <code>${esc(out)}</code></p>`:'');controls(el,max,step,change);}
function treeSVG(root){if(!root)return '';let nodes=[],edges=[],leaves=0,maxDepth=0;function walk(n,depth){maxDepth=Math.max(depth,maxDepth);let x;if(n.c!==undefined)x=leaves++*52+26;else{let a=walk(n.l,depth+1),b=walk(n.r,depth+1);x=(a.x+b.x)/2;edges.push([x,depth*55+22,a.x,a.y,'0'],[x,depth*55+22,b.x,b.y,'1']);}let item={x,y:depth*55+22,t:n.c!==undefined?`${n.c}:${n.w}`:n.w};nodes.push(item);return item;}walk(root,0);return `<svg role="img" aria-label="Huffman tree" viewBox="0 0 ${Math.max(52,leaves*52)} ${maxDepth*55+45}">${edges.map(([x,y,a,b,t])=>`<path d="M${x} ${y} L${a} ${b}" stroke="currentColor" opacity=".45"/><text x="${(x+a)/2+5}" y="${(y+b)/2}" fill="currentColor" font-size="10">${t}</text>`).join('')}${nodes.map(n=>`<rect x="${n.x-20}" y="${n.y-13}" width="40" height="26" rx="5" fill="var(--surface)" stroke="var(--accent)"/><text x="${n.x}" y="${n.y+4}" font-size="10" text-anchor="middle" fill="currentColor">${esc(n.t)}</text>`).join('')}</svg>`;}
function hfView(el,s,step,mode,change){let h=huff(s),max=mode==='encode'?h.merges.length:h.bits.length,out='',p='';if(mode==='decode'){let inverse=new Map([...h.codes].map(([c,b])=>[b,c]));for(let b of h.bits.slice(0,step)){p+=b;if(inverse.has(p)){out+=inverse.get(p);p='';}}}el.innerHTML=(mode==='encode'?`<div class="stepmsg">${esc(step?h.merges[step-1]:'Start with frequency-weighted leaves.')}</div>${step===max?treeSVG(h.root):chips(h.merges.slice(0,step))}`:`<p>Bits read: <code>${esc(h.bits.slice(0,step))}</code></p><p>Current prefix: ${esc(p||'root')} · Decoded: <code>${esc(out)}</code></p>${treeSVG(h.root)}`)+table(['Symbol','Frequency','Code','Total bits'],[...h.f].map(([c,n])=>[q(c),n,h.codes.get(c),n*h.codes.get(c).length]))+`<p>Encoded payload: <code style="overflow-wrap:anywhere">${esc(h.bits)}</code></p>`+metrics([['ASCII',s.length*8+' bits'],['Huffman payload',h.bits.length+' bits']])+`<small>Excludes tree and padding. The code table shows the completed tree.</small>`;controls(el,max,step,change);}
function dfView(el,s,step,mode,change){let a=lz(s),b=a.map(fixed),total=10+b.reduce((x,t)=>x+t.bits,0),n=mode==='encode'?3:a.length,out='';for(let x of a.slice(0,step)){if(x.d)for(let i=0;i<x.n;i++)out+=out[out.length-x.d];else out+=x.c;}el.innerHTML=mode==='decode'?chips(a.slice(0,step).map(tok))+`<p>Decoded: <code>${esc(out)}</code></p>`:step===0?`<p>Original input</p>${chars(s,0,0)}`:step===1?`<p>LZ77 tokens</p>${chips(a.map(tok))}`:step===2?table(['Token','Fixed code description','Bits'],[['Header','BFINAL + BTYPE',3],...a.map((t,i)=>[tok(t),b[i].desc,b[i].bits]),['End of block','Symbol 256',7]]):`<p>Choose the smaller of fixed and stored modes (dynamic not modeled).</p>`+metrics([['Original',s.length+' B'],['Fixed',Math.ceil(total/8)+' B'],['Stored',s.length+5+' B']])+`<p>Fixed stream: ${total} bits before final byte padding.</p>`;controls(el,n,step,change);}
function lmView(el,s,step,mode,change,parent){let w=+parent.querySelector('.window').value;parent.querySelector('.windowValue').textContent=w;let a=lz(s,w),recent=[],labels=[],out='';for(let t of a){let i=recent.indexOf(t.d);labels.push(t.d?(i>=0?`REP${i} (length ${t.n})`:tok(t)):tok(t));if(t.d){recent=[t.d,...recent.filter(x=>x!==t.d)].slice(0,4);}}let p=0;for(let t of a.slice(0,step)){p+=t.n;if(t.d)for(let i=0;i<t.n;i++)out+=out[out.length-t.d];else out+=t.c;}el.innerHTML=chars(s,p,a[step]?.n||0,w)+`<div class="stepmsg">${esc(labels[step]||'Complete.')} — conceptual match/repeat parsing</div>`+chips(labels.slice(0,step))+(mode==='decode'?`<p>Decoded: <code>${esc(out)}</code></p>`:'')+`<small>Greedy educational parser; not a real LZMA bitstream or exact state machine.</small>`;controls(el,a.length,step,change);}
const windowControl=`<label>Dictionary window: <span class="windowValue">16</span> bytes</label><input aria-label="Dictionary window" class="window" type="range" min="3" max="120" value="16">`;
$('chapters').innerHTML=chapters.map(([id,title,desc,input,enc,dec,notes],i)=>`<section id="${id}"><div class="eyebrow">MODULE 0${i+1}</div><h2>${title}</h2><p>${desc}</p><h3>Algorithm pseudocode</h3><details open><summary>Encoder</summary><pre><code>${esc(enc)}</code></pre></details><details><summary>Decoder</summary><pre><code>${esc(dec)}</code></pre></details><h3>Interactive simulation</h3><div class="panel" id="${id}Lab"></div><p class="note">${notes}</p>${id==='lzma'?`<h3>Dictionary reach</h3><div class="panel" id="reach"></div><h3>Arithmetic coding: narrowing an interval</h3><p>Instead of assigning a whole number of bits to each symbol, arithmetic coding narrows a numerical interval according to probabilities. A tag inside the final interval identifies the sequence when the model and length are known.</p><pre><code>ENCODE(data, model):
  low = 0; high = 1
  for symbol in data:
    width = high - low
    (a, b) = cumulative probabilities of symbol
    (low, high) = (low + width*a, low + width*b)
    update model
  return midpoint(low, high), length(data)

DECODE(tag, length, model):
  low = 0; high = 1
  repeat length times:
    x = (tag - low) / (high - low)
    find symbol whose cumulative interval contains x
    emit symbol; narrow interval exactly as encoder
    update model</code></pre><div class="panel" id="arith"></div><h3>Adaptive binary range coding</h3><p>LZMA represents the probability of zero on a scale of 2048. Each observed bit changes its context model. Encoder and decoder must update identical models.</p><pre><code>ENCODE_BIT(bit, model):
  bound = (range >> 11) * model.p
  if bit == 0:
    range = bound
    model.p += (2048-model.p) >> 5
  else:
    low += bound; range -= bound
    model.p -= model.p >> 5
  if range &lt; 2^24:
    range &lt;&lt;= 8; shift_low_and_emit_bytes()

DECODE_BIT(model):
  bound = (range >> 11) * model.p
  if code &lt; bound:
    bit = 0; range = bound
    model.p += (2048-model.p) >> 5
  else:
    bit = 1; code -= bound; range -= bound
    model.p -= model.p >> 5
  if range &lt; 2^24:
    range &lt;&lt;= 8; code = (code &lt;&lt; 8) OR read_byte()
  return bit</code></pre><div class="panel" id="adaptive"></div><p>These are core range-coder operations; initialization, carry propagation, flushing and finite-width arithmetic are omitted.</p>`:''}</section>`).join('');
setup('rle',chapters[0][3],rleView);setup('lz77',chapters[1][3],lzView,windowControl);setup('lz78',chapters[2][3],l78View);setup('huffman',chapters[3][3],hfView);setup('deflate',chapters[4][3],dfView);setup('lzma',chapters[5][3],lmView,windowControl);
$('reach').innerHTML=`<label>Distance to earlier pattern (KiB)</label><input id="distance" type="range" min="1" max="65536" value="5120"><label>Dictionary size (MiB)</label><select id="dict"><option>1</option><option>8</option><option selected>32</option><option>64</option></select><div id="reachResult"></div>`;function reach(){let d=+$('distance').value,w=+$('dict').value*1024;$('reachResult').innerHTML=metrics([['Distance',d+' KiB'],['DEFLATE (32 KiB)',d<=32?'In reach':'Out of reach'],['LZMA',d<=w?'In reach':'Out of reach']]);}$('distance').oninput=$('dict').onchange=reach;reach();
$('arith').innerHTML=`<label for="arInput">Binary alphabet (A/B, up to 12 symbols)</label><input id="arInput" type="text" value="AABA"><label>Probability of A: <span id="arP"></span>%</label><input id="arProb" type="range" min="10" max="90" value="75" step="5"><div class="controls"><button id="arEncode" class="next">Encode</button><button id="arDecode">Decode</button></div><div id="arResult"></div>`;let arStep=0,arMode='encode';function arithmetic(){let s=$('arInput').value,p=+$('arProb').value/100,l=0,h=1,states=[[l,h]];$('arP').textContent=p*100;for(let c of s){let m=l+(h-l)*p;if(c==='A')h=m;else l=m;states.push([l,h]);}let tag=(l+h)/2;let [a,b]=states[arStep],split=a+(b-a)*p;let el=$('arResult');el.innerHTML=`<div class="barlabel">Current interval on [0, 1)</div><div class="track"><i style="margin-left:${a*100}%;width:${(b-a)*100}%"></i></div><div class="barlabel">Magnified interval: A / B</div><div class="track" style="background:var(--accent2)"><i style="width:${p*100}%"></i></div>${metrics([['Low',a.toPrecision(9)],['High',b.toPrecision(9)],['Split',split.toPrecision(9)],['Ideal cost',(-Math.log2(b-a)).toFixed(3)+' bits']])}<p>${arMode==='decode'?'Tag: '+tag.toPrecision(12)+' · Decoded: '+esc(s.slice(0,arStep)):'Encoded prefix: '+esc(s.slice(0,arStep))}</p>${arStep===s.length?`<p>Valid tag (midpoint): <code>${tag.toPrecision(12)}</code></p>`:''}<small>Fixed probabilities and floating-point illustration; not actual integer range-coded output.</small>`;if(arMode==='decode'){let dl=0,dh=1,out='';for(let i=0;i<arStep;i++){let m=dl+(dh-dl)*p;if(tag<m){out+='A';dh=m;}else{out+='B';dl=m;}}el.querySelector('p').textContent='Tag: '+tag.toPrecision(12)+' · Decoded: '+out;}controls(el,s.length,arStep,v=>{arStep=v;arithmetic();});}$('arInput').oninput=()=>{$('arInput').value=$('arInput').value.toUpperCase().replace(/[^AB]/g,'').slice(0,12);arStep=0;arithmetic();};$('arProb').oninput=()=>{arStep=0;arithmetic();};for(let m of ['Encode','Decode'])$('ar'+m).onclick=()=>{arMode=m.toLowerCase();arStep=0;$('arEncode').classList.toggle('next',m==='Encode');$('arDecode').classList.toggle('next',m==='Decode');arithmetic();};arithmetic();
let history=[1024],bits='';function adaptive(){let p=history.at(-1),el=$('adaptive');el.innerHTML=metrics([['P(0)',(p/2048*100).toFixed(2)+'%'],['P(1)',(100-p/2048*100).toFixed(2)+'%'],['Internal model',p+' / 2048']])+`<div class="track" style="background:var(--accent2)"><i style="width:${p/2048*100}%"></i></div><svg viewBox="0 0 400 120" aria-label="Probability history" role="img"><path d="M0 60 H400" stroke="currentColor" opacity=".2"/><polyline fill="none" stroke="var(--accent)" stroke-width="2" points="${history.slice(-120).map((v,i,a)=>`${i*400/Math.max(1,a.length-1)},${120-v/2048*120}`).join(' ')}"/></svg><p>Recent bits: <code>${bits.slice(-100)||'None'}</code></p><div class="controls"><button data-bit="0">Feed 0</button><button data-bit="1">Feed 1</button><button data-bit="0" data-count="32">32 zeros</button><button data-bit="1" data-count="32">32 ones</button><button id="resetProb">Reset</button></div>`;el.querySelectorAll('[data-bit]').forEach(b=>b.onclick=()=>{for(let i=0;i<+(b.dataset.count||1);i++){let v=history.at(-1);history.push(b.dataset.bit==='0'?v+((2048-v)>>5):v-(v>>5));bits+=b.dataset.bit;}adaptive();});$('resetProb').onclick=()=>{history=[1024];bits='';adaptive();};}adaptive();
$('compare').innerHTML=`<label for="cmpInput">Input</label><input id="cmpInput" type="text" value="ABCDABCDABCDABCD"><div class="controls"><button data-v="AAAAAAAAAAAAAAAA">Runs</button><button data-v="ABCDABCDABCDABCD">Patterns</button><button data-v="ABACABADABACABAD">Skewed</button><button data-v="ABCDEFGHIJKLMNOP">Unique</button></div><div id="cmpResult"></div>`;function compare(){let s=$('cmpInput').value,a=lz(s),h=huff(s),l=l78(s).filter(x=>x.token),f=10+a.reduce((n,t)=>n+fixed(t).bits,0);$('cmpResult').innerHTML=table(['Algorithm','Result','Representation'],[['RLE',rle(s).length*2+' B',rle(s).map(t=>`${q(t.c)}×${t.n}`).join(' ')],['LZ77',a.length+' tokens',a.map(tok).join(' ')],['LZ78',l.length+' tokens',l.map(x=>pair(x.token)).join(' ')],['Huffman',h.bits.length+' payload bits',h.bits],['DEFLATE',Math.min(Math.ceil(f/8),s.length+5)+' B','Fixed or stored block (no wrapper)'],['LZMA','Not estimated','Depends on adaptive contexts and parsing']]);}$('cmpInput').oninput=()=>{$('cmpInput').value=ascii($('cmpInput').value);compare();};$('compare').querySelectorAll('[data-v]').forEach(b=>b.onclick=()=>{$('cmpInput').value=b.dataset.v;compare();});compare();
$('entropyLab').innerHTML=`<label>P(A): <span id="entropyP"></span>%</label><input id="entropySlider" type="range" min="0" max="100" value="90"><div id="entropyResult"></div>`;function entropy(p){return p===0||p===1?0:-p*Math.log2(p)-(1-p)*Math.log2(1-p);}function drawEntropy(){let p=+$('entropySlider').value/100,h=entropy(p);$('entropyP').textContent=Math.round(p*100);$('entropyResult').innerHTML=`<svg viewBox="0 0 400 185" role="img" aria-label="Binary entropy curve"><path d="M35 10 V150 H390" stroke="currentColor" fill="none" opacity=".5"/><path d="M${Array.from({length:101},(_,i)=>`${35+i*3.55} ${150-135*entropy(i/100)}`).join(' L')}" fill="none" stroke="var(--accent2)" stroke-width="2.5"/><circle cx="${35+355*p}" cy="${150-135*h}" r="5" fill="var(--accent)"/><text x="10" y="20" fill="currentColor" font-size="11">1</text><text x="35" y="170" fill="currentColor" font-size="11">0%</text><text x="200" y="170" fill="currentColor" font-size="11">50%</text><text x="360" y="170" fill="currentColor" font-size="11">100%</text></svg>`+metrics([['Entropy',h.toFixed(4)+' bits/symbol'],['1 million symbols',Math.round(h*1e6).toLocaleString()+' ideal bits']]);}$('entropySlider').oninput=drawEntropy;drawEntropy();
const ids=[...chapters.map(c=>c[0]),'lab','entropy','practice'];const titles=['RLE','LZ77','LZ78','Huffman','DEFLATE','LZMA','Comparison lab','Entropy','Linux practice'];let completed=new Set;try{completed=new Set(JSON.parse(localStorage.getItem('compression-progress')||'[]').filter(x=>ids.includes(x)));if(localStorage.getItem('compression-theme')==='dark')document.body.classList.add('dark');}catch(e){}$('nav').innerHTML='<a href="#intro">Overview</a>'+ids.map((id,i)=>`<a href="#${id}">${String(i+1).padStart(2,'0')} · ${titles[i]}</a>`).join('');function progress(){ $('progress').value=completed.size;$('progressText').textContent=`${completed.size} / 9 modules completed`;for(let id of ids){let b=$(id).querySelector('.complete');b.textContent=completed.has(id)?'✓ Completed — click to undo':'Mark module complete';b.classList.toggle('checked',completed.has(id));}try{localStorage.setItem('compression-progress',JSON.stringify([...completed]));}catch(e){}}for(let id of ids){let b=document.createElement('button');b.className='complete';b.onclick=()=>{if(completed.has(id))completed.delete(id);else completed.add(id);progress();};$(id).append(b);}progress();$('theme').onclick=()=>{document.body.classList.toggle('dark');try{localStorage.setItem('compression-theme',document.body.classList.contains('dark')?'dark':'light');}catch(e){}};if('IntersectionObserver'in window){let observer=new IntersectionObserver(entries=>{for(let e of entries)if(e.isIntersecting){document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.hash==='#'+e.target.id));}},{rootMargin:'-10% 0px -65% 0px'});document.querySelectorAll('main section').forEach(s=>observer.observe(s));}
