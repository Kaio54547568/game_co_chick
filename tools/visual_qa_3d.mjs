/**
 * Run after npm run build. Uses fresh Chromium contexts and synthetic profiles.
 * Requires a local Playwright install: npm i --no-save --package-lock=false playwright pngjs
 * npx playwright install chromium; node tools/visual_qa_3d.mjs
 * QA_CHROMIUM=/path/to/chrome QA_SOFTWARE=1 selects SwiftShader (not a GPU benchmark).
 * QA_OUT=/path/out, QA_OFFLINE=0 (opt into external fonts/TTS), QA_ONLY=telemetry or
 * QA_ONLY=order (sentence regression), QA_ONLY=shots,combat,mobile,dist are useful for diagnosis, not full sign-off.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createServer, preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const { PNG } = createRequire(import.meta.url)('pngjs');
const out = path.resolve(process.env.QA_OUT || 'tools/qa_3d_screenshots');
const selected = process.env.QA_ONLY?.split(',');
assert(!selected || selected.every(item=>['telemetry','shots','combat','mobile','dist','order'].includes(item)), 'Unknown QA_ONLY section');
const run = part => !selected || selected.includes(part);
const software = process.env.QA_SOFTWARE === '1';
const offline = process.env.QA_OFFLINE !== '0';
const desktop = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };
const landscape = { width: 844, height: 390 };
const world = '#game-container[data-world="ready"] > canvas';
const stage = '[data-combat-stage="3d"] canvas';
const saveKey = 'phuong_chick_english_wulin_save_v1';
const host = '127.0.0.1', dev = 'http://127.0.0.1:3000/?qa3d=1';
const caps = { low: [80, 50000, 120, 40], medium: [120, 100000, 180, 60], high: [160, 160000, 250, 80] };
const metrics = ['drawCalls','triangles','geometries','textures'];
const report = { selected: selected || 'full', software, offline, screens: [], units: [], samples: [], fps: [], errors: [], warnings: [] };
let server, production, browser, page;
const note = (...args) => console.log(new Date().toISOString().slice(11,19), ...args);
function error(text) { report.errors.push(text); console.error(text); }
const trace = async () => fs.writeFile(path.join(out, (selected?.join('-') || 'report') + '.json'), JSON.stringify(report, null, 2));
async function fresh(viewport = desktop, timed = false) {
  await page?.context().close();
  page = await browser.newPage({ viewport, hasTouch: viewport !== desktop, deviceScaleFactor: 1 });
  page.setDefaultTimeout(40000);
  page.on('pageerror', e => error(String(e.stack || e)));
  page.on('crash', () => error('The browser renderer process crashed'));
  page.on('console', msg => {
    if (msg.type() === 'error' || /THREE\..*Error|GL_INVALID|WebGL: INVALID|WebGL: OUT_OF_MEMORY|Shader Error/i.test(msg.text())) error(msg.text()+' '+msg.location().url);
    else if (msg.type() === 'warning') report.warnings.push(msg.text().slice(0, 300));
  });
  page.on('response', r => {
    if (!r.url().startsWith('http://127.0.0.1:')) return;
    if (r.status() >= 400 || (/\/assets\/game\/.*\.(png|gif|webp|jpe?g)$/i.test(r.url()) &&
      r.status() === 200 && !r.headers()['content-type']?.startsWith('image/'))) error(r.status() + ' ' + r.url());
  });
  page.on('requestfailed', r => {
    if (r.url().includes('/assets/game/') && !r.failure()?.errorText.includes('ERR_ABORTED')) error(r.url() + ' ' + r.failure()?.errorText);
  });
  // Do not send traffic from synthetic QA sessions to analytics services.
  await page.route('https://va.vercel-scripts.com/**', r => r.fulfill({contentType:'text/javascript',body:''}));
  await page.route('**/_vercel/insights/**', r => r.fulfill({contentType:'text/javascript',body:''}));
  if (offline) await page.route('https://translate.google.com/translate_tts**', r => r.fulfill({status:204}));
  if (offline) await page.route('https://fonts.googleapis.com/**', r => r.fulfill({contentType:'text/css',body:'/* offline system fallback */'}));
  if (timed) await page.clock.install();
}
async function start() {
  await page.goto(dev, { waitUntil:'domcontentloaded' });
  await page.locator('[data-start-scene="3d"]').waitFor();
}
async function seed(unitId='g10-u01', progress=34, gender='female', quality='high') {
  // Build a legal non-empty v1 save using only the local game modules. Never
  // seed via addInitScript: reload must read the result of real gameplay.
  await page.evaluate(async ({ unitId, progress, gender, quality }) => {
    const { createDefaultProfile, StorageService } = await import('/src/services/storage.ts');
    const { INITIAL_ITEMS } = await import('/src/data/itemsData.ts');
    const { getLevelConfig } = await import('/src/game/levels/levelConfig.ts');
    const { saveGraphicsSettings } = await import('/src/game3d/core/QualityManager.ts');
    const profile = createDefaultProfile(gender === 'female' ? 'Linh Lung' : 'Tiêu Dao', gender);
    const config = getLevelConfig(unitId), state = profile.unitStates[unitId];
    for (const prev of Object.values(profile.unitStates)) {
      if (prev.grade === state.grade && prev.unitNumber < state.unitNumber) prev.progress = 76;
    }
    const defeatedEnemyIds = [config.enemies.at(-1).encounterId], completedPropIds = [config.props.at(-1).id];
    Object.assign(state, { progress, defeatedEnemyIds, defeatedMobs:1, completedPropIds });
    Object.assign(profile, { id:'fixture-legacy', selectedGrade:state.grade, selectedUnitId:unitId,
      quests:state.quests, unitProgress:progress, defeatedEnemyIds, defeatedMobs:1, completedPropIds });
    profile.stats.hp = 103;
    profile.inventory.push(INITIAL_ITEMS.novice_sword);
    profile.equipment.weapon = INITIAL_ITEMS.novice_sword;
    saveGraphicsSettings({ quality, cameraMode:'isometric3d', showFps:false });
    StorageService.saveProfile(profile);
  }, {unitId, progress, gender, quality});
  await page.reload({ waitUntil:'domcontentloaded' });
}
async function frames(n=3) {
  await page.evaluate(n => new Promise((resolve,reject) => {
    const off = window.qa.bus.on('world3DFrame', () => { if (!--n) { off(); clearTimeout(timer); resolve(); } });
    const timer=setTimeout(() => { off(); reject(Error("World stopped rendering")); }, 20000);
  }), n);
  assert.equal(await page.locator(world).count(), 1);
}
async function resume(unitId, progress, gender, quality) {
  await seed(unitId, progress, gender, quality);
  await page.evaluate(async () => {
    const {eventBus:bus} = await import('/src/game/EventBus.ts');
    const data = window.qa = {bus, frame:0};
    bus.on('world3DFrame', s => { data.frame++; data.stats=s; });
    bus.on('playerMoved', pos => data.pos = pos);
    bus.on('nearInteractiveZone', ({zone}) => data.near = zone?.id);
    bus.on('cameraModeChanged', mode => data.mode=mode);
  });
  await page.getByRole('button',{name:'Chơi tiếp',exact:true}).click();
  await page.locator(world).waitFor();
  await frames();
  await page.waitForFunction(() => window.qa.frame > 0);
}
async function emit(event, payload) {
  await page.evaluate(([e, p]) => window.qa.bus.emit(e, p), [event,payload]);
}
async function warp(x, y, yaw=0, count=3) {
  await emit('debugWorldWarp',{x,y,yaw});
  await frames(count);
  const p = await page.evaluate(() => window.qa.pos);
  assert(Math.abs(p.x-x)+Math.abs(p.y-y) <= 2, 'Unwalkable sample ' + JSON.stringify({x,y,p}));
}
async function probe(location, quality, extra={}) {
  const stats = await page.evaluate(() => window.qa.stats);
  const sample = { location, quality, ...extra, ...stats };
  report.samples.push(sample);
  for (const [i,key] of metrics.entries()) {
    if (!Number.isFinite(stats[key]) || stats[key]<=0 || stats[key] > caps[quality][i])
      error(JSON.stringify(sample) + ' outside budget: ' + key);
  }
  return stats;
}
async function measureFPS(quality) {
  const fps = await page.evaluate(() => new Promise((resolve, reject) => {
    const start = performance.now(); let count = 0;
    const watchdog = setTimeout(() => { off(); reject(Error('No frames during FPS sampling')); }, 30000);
    const off = window.qa.bus.on('world3DFrame', stats => {
      const dt = performance.now() - start; count++;
      if (dt >= 2500 && count>=4) {
        off(); clearTimeout(watchdog);
        resolve({ fps: +(1000*count/dt).toFixed(2), elapsedMs: Math.round(dt), count, engineFPS:stats.fps });
      }
    });
  }));
  const target = page.viewportSize().width===phone.width ? (quality==='low'?30:45) : 60;
  const sample = { quality, ...page.viewportSize(), ...fps, target,
    scope: software ? 'software rasterization; hardware unverified' : 'local browser; mobile viewport is emulated' };
  if (!software && Math.round(fps.fps)<target) error('Below local FPS goal: '+JSON.stringify(sample));
  report.fps.push(sample);
  note('wall-clock',sample);
}
async function telemetry() {
  await fresh();
  await start();
  await resume('g10-u03', 74, 'female', 'low');
  report.renderer = await page.locator(world).evaluate(canvas => {
    const gl = canvas.getContext('webgl2'), ext=gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  });
  const units = await page.evaluate(async () => {
    const { ALL_LEVEL_CONFIGS } = await import('/src/game/levels/levelConfig.ts');
    const { getBiomePreset } = await import('/src/game3d/world/BiomeCatalog.ts');
    return Object.keys(ALL_LEVEL_CONFIGS).sort().map(unitId => {
      const preset = getBiomePreset(unitId);
      if (unitId !== preset.unitId) throw Error('Unexpected biome fallback: '+unitId);
      const {x,y,encounterId} = ALL_LEVEL_CONFIGS[unitId].enemies[0];
      return {unitId, family:preset.family, x,y,encounterId};
    });
  });
  assert.equal(units.length,30);
  note('All-unit pass',report.renderer);
  for (const unit of [...units, ...units.slice(0,10)]) {
    await emit('changeUnit',{unitId:unit.unitId, unitProgress:74, defeatedEnemyIds:[]});
    await frames(2);
    await probe(unit.unitId+':spawn','low');
    // A stale renderer can also emit frames. Confirm this lesson's actual
    // patrol ID is selected after each change, not merely the same landmark.
    await warp(unit.x,unit.y-24,0,2);
    assert.equal(await page.evaluate(()=>window.qa.near),unit.encounterId);
    const stats = await probe(unit.unitId+':patrol','low');
    const first = report.units.find(s => s.unitId===unit.unitId);
    if (first) for (const key of ['textures','geometries']) assert(stats[key] <= 1.2*first[key], 'Memory trend: '+key);
    report.units.push({...unit, ...stats});
    if (report.units.length%5===0) { note('units',report.units.length,unit.unitId,stats); await trace(); }
  }
  const warm = report.units.slice(3,13), last = report.units.slice(-10);
  for (const key of ['textures','geometries']) {
    const avg = values => values.reduce((s,v) => s+v[key],0)/values.length;
    assert(avg(last)<=avg(warm)*1.2,'Memory growth: '+key);
  }
  await emit('changeUnit',{unitId:'g10-u03',unitProgress:74,defeatedEnemyIds:[]});
  await frames();
  await page.locator(world).evaluate(canvas => {
    const ext = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
    canvas.addEventListener('webglcontextlost', () => {
      window.qa.lost=true;
      setTimeout(() => ext.restoreContext(), 200);
    },{once:true});
    canvas.addEventListener('webglcontextrestored', () => window.qa.restored=true,{once:true});
    ext.loseContext();
  });
  await page.waitForFunction(() => window.qa.lost && window.qa.restored);
  await frames(5);
  await assertGL('context restore');
  report.restored = await probe('restored','low');
  for (const quality of Object.keys(caps)) {
    await emit('setQualityLevel',quality);
    await emit('setCameraMode','isometric3d');
    await warp(450,560);
    await measureFPS(quality);
    for (const [key,x,y,yaw] of [['spawn',450,560,0],['seal',1150,596,0],['dojo',2630,778,0],['gate',1600,1595,Math.PI],['avenue',1580,950,.68]]) {
      await warp(x,y,yaw);
      await probe(key, quality);
    }
    await emit('setCameraMode','thirdPerson');
    await warp(1580,950,.68);
    await probe('third',quality);
    await emit('setCameraMode','tactical');
    await warp(1600,1595,Math.PI);
    await probe('tactical',quality);
    await trace();
  }
  // A renderer may re-upload successfully and still hold old-context handles
  // until an outgoing unit's materials and injected uniforms are disposed.
  const transfer = units.find(unit => unit.unitId==='g11-u03');
  await emit('setQualityLevel','low');
  await emit('setCameraMode','isometric3d');
  await emit('changeUnit',{unitId:transfer.unitId, unitProgress:74, defeatedEnemyIds:[]});
  await frames(3);
  await warp(transfer.x,transfer.y-24);
  assert.equal(await page.evaluate(()=>window.qa.near),transfer.encounterId);
  await assertGL('first unit switch after context restore');
  report.afterRestoreSwitch = await probe(transfer.unitId+':afterRestore','low');
}

async function assertGL(step) {
  await page.locator(world).evaluate((canvas, label) => {
    const gl = canvas.getContext('webgl2');
    const code = gl.getError();
    if (gl.isContextLost() || code!==gl.NO_ERROR) throw Error('GL error '+code+' after '+label);
  }, step);
}

async function snap(name, selector = world) {
  const { width, height } = page.viewportSize();
  const box = await page.locator(selector).boundingBox();
  assert(box?.width > 100 && box.height > 80, name + ' missing visible 3D canvas');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight), name+' overflow');
  if (selector===world) {
    const obstructed = await page.evaluate(() => {
      const hud = document.querySelector('.game-controls').getBoundingClientRect();
      return Array.from(document.querySelectorAll('#game-container button[data-zone-id]')).filter(el => {
        const r = el.getBoundingClientRect();
        return r.width && r.height && r.right>hud.left && r.bottom>hud.top && r.left<hud.right && r.top<hud.bottom;
      }).map(el => el.dataset.zoneId);
    });
    assert.deepEqual(obstructed, [], name+' nameplate under controls: '+obstructed);
  }
  const png = await page.screenshot({path:path.join(out,name+'.png'),timeout:30000});
  assert.equal(png.readUInt32BE(16),width);
  assert.equal(png.readUInt32BE(20),height);
  // Sample the composited screenshot, not an already-cleared GL backbuffer.
  const {data} = PNG.sync.read(png), palette = new Set();
  for(let y=0;y<60;y++) for(let x=0;x<80;x++) {
    const col = Math.floor(box.x+(x+.5)*box.width/80), row = Math.floor(box.y+(y+.5)*box.height/60);
    const i=4*(row*width+col);
    palette.add((data[i]>>3)*1024+(data[i+1]>>3)*32+(data[i+2]>>3));
  }
  const colors = palette.size;
  assert(colors>50, name+' blank or nearly blank');
  const record = {name,width,height,colors};
  if (selector===world) Object.assign(record,await page.evaluate(() => ({pos:window.qa.pos,near:window.qa.near,mode:window.qa.mode,...window.qa.stats})));
  note('captured',name,colors, record.near || '');
  report.screens.push(record);
  await trace();
}
async function shots() {
  await fresh(); await start();
  await page.waitForTimeout(1050);
  await snap('01_start_screen_desktop','[data-start-scene="3d"] canvas');
  await page.getByRole('button',{name:'Nữ Linh Lung',exact:true}).click();
  await page.locator('[data-hero="female"][data-start-scene="3d"]').waitFor();
  await page.locator('.wulin-spin').press('ArrowRight');
  await page.locator('.wulin-spin').blur();
  await page.waitForTimeout(900);
  await snap('16_start_female','[data-start-scene="3d"] canvas');
  await resume('g10-u01',34,'male');
  await snap('02_son_mon_spawn_desktop');
  await warp(1150,596);
  assert.equal(await page.evaluate(()=>window.qa.near),'tang_kinh_cac_seal');
  await snap('03_tang_kinh_cac_seal');
  await page.keyboard.press('c');
  await page.waitForFunction(()=>window.qa.mode === 'thirdPerson');
  await warp(1580,950,.68);
  await snap('04_camera_third_person');
  await emit('setCameraMode','isometric3d');
  await warp(2630,778);
  await snap('05_vo_luyen_dai_bamboo');
  await resume('g10-u03',34);
  await warp(1600,1562,Math.PI);
  assert.match(await page.locator('[data-action=interact]').innerText(),/điều kiện/);
  await snap('06_cam_dia_locked');
  await resume('g10-u03',74);
  await warp(1600,1562,Math.PI);
  assert.match(await page.locator('[data-action=interact]').innerText(),/Quyết Chiến/);
  await snap('07_cam_dia_unlocked');
  await warp(1580,950);
  await page.keyboard.press('F2');
  await frames();
  await snap('13_debug_f2_overlay');
  for (const [name,id,x,y,yaw] of [
    ['10_biome_g11_u03_cyber','g11-u03',450,560,0],
    ['11_biome_g11_u06_heritage','g11-u06',1150,596,0],
    ['12_biome_g12_u10_finale','g12-u10',1600,1562,Math.PI],
    ['17_biome_g10_u02_forest','g10-u02',2630,778,0],
    ['18_biome_g11_u01','g11-u01',575,1350,0],
    ['19_biome_g12_u01','g12-u01',450,560,0],
    ['20_biome_g12_u05','g12-u05',1150,596,0],
  ]) {
    await resume(id,74);
    await warp(x,y,yaw);
    await snap(name);
  }
}
async function mobile() {
  await fresh(phone); await start();
  await resume('g10-u01',34,'female','low');
  await measureFPS('low');
  await probe('portrait','low');
  await emit('setQualityLevel','medium');
  await frames();
  await measureFPS('medium');
  await probe('portrait','medium');
  for(const [name,vp] of [['14_mobile_portrait',phone],['15_mobile_landscape',landscape]]) {
    await page.setViewportSize(vp);
    await frames();
    for (const sel of ['.game-joystick','[data-action="interact"]','nav[aria-label="Công cụ"]']) {
      const r = await page.locator(sel).boundingBox();
      assert(r && r.x>=-1 && r.y>=-1 && r.x+r.width<=vp.width+1 && r.y+r.height<=vp.height+1, sel+' clipped');
    }
    await snap(name);
  }
  const joy = await page.locator('.game-joystick').boundingBox();
  const client=await page.context().newCDPSession(page);
  const startPos=await page.evaluate(()=>window.qa.pos);
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:joy.x+joy.width/2,y:joy.y+joy.height/2+36}]});
  await frames(4);
  await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  const endPos=await page.evaluate(()=>window.qa.pos);
  assert(endPos.y>startPos.y,'Joystick did not move');
  report.touchDelta=endPos.y-startPos.y;
  await warp(450,560);
  await page.locator('[data-action="interact"]').tap();
  await page.locator('img[alt="Bang Chủ"]').waitFor();
}

async function enterDuel(mode, x, y) {
  await warp(x, y, y>1500 ? Math.PI : 0);
  await page.keyboard.press('e');
  await page.locator('[data-combat-mode='+mode+']').waitFor();
  await page.locator(stage).waitFor();
  const question = await page.evaluate(async ({mode,saveKey}) => {
    const {UnitContentService} = await import('/src/services/unitContentService.ts');
    const id = JSON.parse(localStorage.getItem(saveKey)).selectedUnitId;
    return UnitContentService.getUnitCombatQuestions(id).find(q=>q.combatMode===mode);
  },{mode,saveKey});
  await page.locator('.duel-briefing button').evaluate(b=>b.click());
  await page.locator('.duel-questions').waitFor();
  return question;
}
async function orderTiles({correctAnswer}) {
  const board = page.locator('[data-order-mode]');
  const remaining = board.getByRole('group',{name:'Mảnh còn lại'}).getByRole('button');
  const target = await page.evaluate(async raw => {
    const {orderLesson} = await import('/src/services/sentenceOrder.ts');
    return orderLesson(raw).target;
  }, correctAnswer);
  // Match the visible tiles, whether this round is by phrase or by word.
  // Never address React state or depend on one unique button per spelling.
  let rest = target;
  while (rest) {
    const available = await remaining.allTextContents();
    const i = available.findIndex(tile => rest === tile || rest.startsWith(tile+' '));
    assert(i !== -1, 'Missing tile for: '+rest);
    await remaining.nth(i).evaluate(b=>b.click());
    rest = rest.slice(available[i].length).trimStart();
  }
}
async function answer(q) {
  // Resolve through the actual question controls, not private component
  // state or the game's victory bus. Handles duplicate sentence tokens.
  const button = (text,exact=true) => page.locator('.duel-questions').getByRole('button',{name:text,exact}).last();
  const click = async (text,exact) => button(text,exact).evaluate(b => {
    if(b.disabled) throw Error('Disabled answer: '+b.innerText);
    b.click();
  });
  switch(q.combatMode) {
    case 'triple_combo':
      await click(q.comboSteps[0].correctAnswer);
      await click(q.comboSteps[1].correctAnswer);
      await orderTiles(q.comboSteps[2]);
      await click('Xuất Chiêu Phá Trận',false);
      break;
    case 'unseal':
      await orderTiles(q);
      await click('Xuất Chiêu Phá Ấn',false);
      break;
    case 'deception_pierce':
      await click('['+q.evidenceSentenceIndex+']',false);
      await click(q.correctAnswer);
      await click('Phá Khiên Ảo Ảnh',false);
      break;
    case 'escort_dialogue': await click(q.correctAnswer,false); break;
    default: await click(q.correctAnswer);
  }
}
async function claim(mode) {
  await page.locator('.duel-result button').filter({hasText:'Thu Nhận Chiến Lợi Phẩm'}).evaluate(b=>b.click());
  await page.locator(stage).waitFor({state:'detached'});
  note('victory',mode);
  report.victories.push(mode);
}
async function combat() {
  // The clock is only stepped for two sub-second VFX screenshots. Real
  // renderer telemetry is taken on another page with the original clock.
  await fresh(desktop, true); await start();
  report.victories=[];
  await resume('g10-u01',34,'male','low');
  const mob=await enterDuel('lost_word',1450,1020);
  const freeze = async () => page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now()+300)));
  const step = async count => {for(let i=0;i<count;i++) await page.clock.fastForward(48);};
  await freeze();
  await answer(mob);
  await step(10);
  assert.equal(await page.locator(stage).getAttribute('data-stage-action'),'player_attack');
  assert.equal(await page.locator('.duel-critical').count(),1);
  assert.match(await page.locator('.duel-feedback').innerText(),/130 sát thương/);
  // CSS animations run on the compositor, outside Playwright's JS clock.
  // Sample the same point of the real damage animation as the JS effect.
  await page.locator('.duel-critical').evaluate(el => {
    for(const animation of el.getAnimations()) { animation.pause(); animation.currentTime=480; }
  });
  await snap('08_combat_3d_mob_crit',stage);
  await page.clock.resume();
  await claim('lost_word');
  await frames();
  for(const [mode,x,y] of [['listening_pursuit',1950,1045],['unseal',2450,1145],
    ['deception_pierce',2850,1295],['escort_dialogue',1750,1375]]) {
    const q=await enterDuel(mode,x,y);
    await answer(q);
    await claim(mode);
    await frames();
  }
  await resume('g10-u03',74,'female','low');
  const before = await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),saveKey);
  const boss=await enterDuel('triple_combo',1600,1580);
  await freeze();
  await answer(boss);
  await step(25);
  assert.equal(await page.locator(stage).getAttribute('data-stage-action'),'boss_phase2');
  assert.equal(await page.locator(stage).getAttribute('data-stage-phase'),'2');
  await page.getByText('Boss chuyển sang giai đoạn 2',{exact:true}).waitFor();
  await snap('09_combat_3d_boss_phase2',stage);
  await page.clock.resume();
  await page.locator('.duel-questions[data-question="1"]').waitFor();
  await answer(boss);
  await page.getByRole('button',{name:/Kiếm Chiêu Tiếp Theo/}).click();
  await page.locator('.duel-questions[data-question="2"]').waitFor();
  await answer(boss);
  await claim('triple_combo');
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).unitProgress===100,saveKey);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Chơi tiếp',exact:true}).click();
  await page.locator(world).waitFor();
  const after = await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),saveKey);
  assert.equal(before.unitProgress,74);
  assert.equal(after.unitProgress,100);
  assert.equal(after.bossDefeated,true);
  assert.deepEqual(after.equipment,before.equipment);
  assert(before.defeatedEnemyIds.every(id=>after.defeatedEnemyIds.includes(id)));
  assert(before.completedPropIds.every(id=>after.unitStates[before.selectedUnitId].completedPropIds.includes(id)));
  report.bossReload={ before:before.unitProgress, after:after.unitProgress, preserved:true };
}
// Optional targeted regression (QA_ONLY=order). Exercise the real world,
// components and saves; no dispatch of internal mastery or victory events.
async function ordering() {
  await fresh(phone); await start(); await resume('g10-u01',34,'female','low');
  const board=page.locator('[data-order-mode]');
  const bank=board.getByRole('group',{name:'Mảnh còn lại'}).getByRole('button');
  const chosen=board.getByRole('group',{name:'Câu bạn xếp'}).getByRole('button');
  const button=(name)=>page.getByRole('button',{name,exact:true});
  const stored=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),saveKey);
  const checkBoard=async mode=>{
    await board.waitFor();
    assert.equal(await board.getAttribute('data-order-mode'),mode);
    assert(await board.evaluate(el=>{
      const rect=el.getBoundingClientRect();
      return rect.left>=0 && rect.right<=window.innerWidth && el.scrollWidth<=el.clientWidth+1 &&
        [...el.querySelectorAll('button')].every(b=>b.getBoundingClientRect().height>=40);
    }),'Ordering controls overflow or are too small');
  };
  const answerWrong=async submit=>{
    // A fresh bank is never the solution. Submit exactly once, even on two clicks.
    const count=await bank.count();
    assert(count>=3);
    for(let i=0;i<count;i++) await bank.first().evaluate(b=>b.click());
    await button(submit).evaluate(b=>{if(b.disabled) throw Error('Incomplete'); b.click(); b.click();});
    await page.locator('summary').filter({hasText:'Xem câu mẫu'}).waitFor();
    assert.equal(await page.locator('details[open]').count(),0);
  };
  const q=await enterDuel('unseal',2450,1145);
  const kid=q.knowledgeItemIds[0];
  await checkBoard('phrases');
  const initial=await bank.allTextContents();
  await bank.first().tap();
  assert.equal(await chosen.count(),1);
  assert(await button('Xuất Chiêu Phá Ấn').isDisabled());
  await button('Hoàn tác').tap();
  assert.deepEqual(await bank.allTextContents(),initial);
  await button('Từng từ').tap(); await checkBoard('words');
  await button('Theo cụm').tap();
  await button('Gợi ý').tap();
  assert(!(await board.innerText()).includes(q.correctAnswer));
  await snap('order_mobile_hint',stage);
  await answerWrong('Xuất Chiêu Phá Ấn');
  await button('Luyện Lại Chiêu Này').tap();
  await checkBoard('phrases');
  assert.equal(await chosen.count(),0);
  assert.equal((await stored()).knowledgeMastery[kid].timesIncorrect,1);
  report.victories=[];
  await answer(q); await claim('unseal'); await frames();
  assert.equal((await stored()).knowledgeMastery[kid].timesCorrect,1);
  note('order: undo, hint, wrong, retry and victory OK');

  await warp(1910,560);
  await page.keyboard.press('e');
  await button('Bài tập').tap();
  await checkBoard('phrases');
  await answerWrong('Kiểm tra câu');
  assert(await button('Kiểm tra câu').isDisabled());
  await button('Xếp lại').tap();
  const npc=await page.evaluate(async()=>{
    const {GuardianService}=await import('/src/services/guardianService.ts');
    return GuardianService.getGuardianQuestData('ho_phap_dang_tran_ha','g10-u01').exercise;
  });
  await orderTiles(npc);
  await button('Kiểm tra câu').tap();
  await button('Báo Công & Thu Nhận Phần Thưởng').tap();
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).guardianQuestStates?.['g10-u01']?.ho_phap_dang_tran_ha==='rewarded',saveKey);
  const saved=await stored();
  const mastery=saved.knowledgeMastery[npc.knowledgeItemIds[0]];
  assert.equal(mastery.timesIncorrect,1);
  assert.equal(mastery.timesCorrect,1);
  await button('Ôn Luyện Lại (Không Cần Đánh Quái)').tap();
  await checkBoard('words');
  assert.equal(await chosen.count(),0);
  await orderTiles(npc); await button('Kiểm tra câu').tap();
  await page.getByText('Tuyệt chiêu chuẩn xác!',{exact:true}).waitFor();
  assert.equal(await button('Báo Công & Thu Nhận Phần Thưởng').count(),0);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Chơi tiếp',exact:true}).click();
  await page.locator(world).waitFor();
  const reloaded=await stored();
  assert.equal(reloaded.stats.xp,saved.stats.xp);
  assert.equal(reloaded.knowledgeMastery[npc.knowledgeItemIds[0]].timesCorrect,2);
  assert.equal(reloaded.guardianQuestStates['g10-u01'].ho_phap_dang_tran_ha,'rewarded');
  note('order: NPC reward, practice, mastery and save reload OK');

  await page.setViewportSize({width:320,height:640});
  await resume('g10-u03',74,'female','low');
  const boss=await enterDuel('triple_combo',1600,1580);
  for(const step of boss.comboSteps.slice(0,2)) await button(step.correctAnswer).evaluate(b=>b.click());
  await checkBoard('phrases');
  const timer=await page.getByText(/^Thời gian: \d+s$/).innerText();
  assert(parseInt(timer.match(/\d+/)[0],10)>40,'Ordering needs a fresh clock');
  await answerWrong('Xuất Chiêu Phá Trận');
  await button('Xếp lại · Giữ hai chiêu trước').tap();
  await checkBoard('phrases');
  assert.equal(await chosen.count(),0);
  await orderTiles(boss.comboSteps[2]);
  await button('Xuất Chiêu Phá Trận').evaluate(b=>b.click());
  await page.locator('.duel-questions[data-question="1"]').waitFor();
  for(const step of boss.comboSteps.slice(0,2)) await button(step.correctAnswer).evaluate(b=>b.click());
  await checkBoard('words');
  await snap('order_small_boss',stage);
  const state=await stored();
  for(const id of boss.knowledgeItemIds) {
    assert.equal(state.knowledgeMastery[id].timesIncorrect,1);
    assert.equal(state.knowledgeMastery[id].timesCorrect,1);
  }
  report.ordering={standalone:true, npc:true, comboRetry:true, save:true};
  note('order: boss retry, phase 2 words and single grading OK');
}

async function dist() {
  await fresh(); await start();
  await seed('g10-u03',74,'female','low');
  const synthetic = await page.evaluate(key=>localStorage.getItem(key),saveKey);
  await fresh();
  production=await preview({logLevel:'error',preview:{host,port:4173,strictPort:true}});
  const base='http://127.0.0.1:4173/';
  report.previewStatus={};
  for(const dir of ['source','references']) {
    const res=await fetch(base+'assets/'+dir+'/');
    report.previewStatus[dir]={status:res.status,contentType:res.headers.get('content-type')};
    if(res.status!==403 && res.status!==404) {
      assert((await res.text()).includes('id="root"'), 'Raw directory unexpectedly exposed');
      report.warnings.push('Preview returns SPA fallback HTML, not 403, for '+dir);
    }
  }
  await page.goto(base,{waitUntil:'domcontentloaded'});
  await page.locator('[data-start-scene="3d"]').waitFor();
  await page.evaluate(([key,value])=>localStorage.setItem(key,value),[saveKey,synthetic]);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Chơi tiếp',exact:true}).click();
  await page.locator(world).waitFor();
  await page.locator('[data-action=interact]').click();
  await page.locator('img[alt="Bang Chủ"]').waitFor();
  const actual = await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),saveKey);
  assert.equal(actual.stats.hp,103); assert.equal(actual.selectedUnitId,'g10-u03'); assert.equal(actual.unitProgress,74);
  const files=await fs.readdir('dist/assets',{recursive:true});
  assert(!files.some(s=>/^(?:references|source)(?:[\\/]|$)/i.test(s)));
  const urls=files.map(s=>s.replaceAll('\\','/')).filter(s=>s.startsWith('game/') && /\.(?:png|jpe?g|gif|webp)$/i.test(s));
  assert(urls.length>0);
  // Check all emitted images, including unused fallbacks. SPA fallback HTML
  // must fail even when the HTTP response is 200.
  for (let i=0;i<urls.length;i+=10) {
    await page.evaluate(async batch=>Promise.all(batch.map(async url=>{
      const res=await fetch('/assets/'+url);
      if(!res.ok || !res.headers.get('content-type')?.startsWith('image/')) throw Error('Image MIME: '+url);
      const bitmap = await createImageBitmap(await res.blob());
      if (!bitmap.width || !bitmap.height) throw Error('Image decode: '+url);
      bitmap.close();
    })),urls.slice(i,i+10));
  }
  report.production={ decoded:urls.length, resume:true, portrait:true, privateDirsAbsent:true };
  note('dist',report.production);
}


try {
  await fs.mkdir(out,{recursive:true});
  server=await createServer({logLevel:'error',server:{host,port:3000,strictPort:true,watch:null}});
  await server.listen();
  for(const dir of ['source','references']) assert.equal((await fetch(dev.split('?')[0]+'assets/'+dir+'/')).status,403);
  report.restricted403=true;
  browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM || undefined,
    args:software ? ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'] : []});
  if(run('telemetry')) await telemetry();
  if(run('combat')) await combat();
  if(selected?.includes('order')) await ordering();
  if(run('shots')) await shots();
  if(run('mobile')) await mobile();
  if(run('dist')) await dist();
  if (!selected) {
    const required = new Set(report.screens.map(s => Number(s.name.slice(0,2))));
    for (let index=1;index<=14;index++) assert(required.has(index),'Missing shot '+index);
    assert.equal(report.victories.length,6);
    assert.equal(report.units.length,40);
  }
  assert.deepEqual(report.errors,[]);
  note('Completed',out);
} catch(e) {
  if (page && !page.isClosed()) note((await page.locator('body').innerText({timeout:1500}).catch(()=>'' )).slice(0,1300));
  error(String(e.stack || e));
  process.exitCode=1;
} finally {
  await browser?.close();
  await production?.close();
  await server?.close();
  await trace();
}
