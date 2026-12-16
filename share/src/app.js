/* =========================================================
   이유식 가이드북 — 동작
   ========================================================= */
(function () {
  'use strict';

  /* ---------- 저장 ---------- */
  const KEY = 'weaning-share-2026-v1';
  const DEFAULT_START = '2026-11-27';

  const defaultState = () => ({
    v: 1,
    start: DEFAULT_START,
    name: '우리 아기',
    avoid: true,
    milk: 'formula',
    style: 'jar',
    foods: {},   // id -> {s:'safe'|'warn', date:'', note:''}
    days: {},    // 'YYYY-MM-DD' -> {done:1, note:'', amount:''}
    custom: {},  // 'YYYY-MM-DD' -> [{id, n, r, m, t}]  직접 추가한 먹인 것
    checks: {},  // 체크리스트 id -> true
    open: {},    // 아코디언 상태
    tab: 'today',
    calYm: null, // 달력에 보이는 달 'YYYY-MM'
    calSel: null // 달력에서 고른 날 'YYYY-MM-DD'
  });

  let state = load();
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return defaultState();
      const o = JSON.parse(raw);
      return Object.assign(defaultState(), o, {
        foods: o.foods || {}, days: o.days || {}, custom: o.custom || {}, checks: o.checks || {}, open: o.open || {}
      });
    } catch (e) { return defaultState(); }
  }
  let saveTimer = null;
  function save(now) {
    clearTimeout(saveTimer);
    const run = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} };
    if (now) run(); else saveTimer = setTimeout(run, 250);
  }

  /* ---------- 날짜 ---------- */
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  function parseD(s) { const p = String(s).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2], 12, 0, 0, 0); }
  function ymd(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function addD(d, n) { const x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function diffD(a, b) { return Math.round((parseD(ymd(a)) - parseD(ymd(b))) / 86400000); }
  function fmtMD(d) { return (d.getMonth() + 1) + '/' + d.getDate(); }
  function fmtKo(d) { return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + WD[d.getDay()] + ')'; }
  function fmtFull(d) { return d.getFullYear() + '. ' + (d.getMonth() + 1) + '. ' + d.getDate() + '. (' + WD[d.getDay()] + ')'; }

  const HOLIDAYS = new Set([
    // 2026
    '2026-01-01','2026-02-16','2026-02-17','2026-02-18','2026-03-01','2026-03-02',
    '2026-05-05','2026-05-24','2026-05-25','2026-06-06','2026-08-15','2026-08-17',
    '2026-09-24','2026-09-25','2026-09-26','2026-10-03','2026-10-05','2026-10-09','2026-12-25',
    // 2027
    '2027-01-01','2027-02-06','2027-02-07','2027-02-08','2027-03-01','2027-05-05','2027-05-13',
    '2027-06-06','2027-08-15','2027-08-16','2027-09-14','2027-09-15','2027-09-16','2027-10-03',
    '2027-10-04','2027-10-09','2027-12-25'
  ]);

  /* ---------- 재료 도우미 ---------- */
  const FOOD_MAP = {};
  FOODS.forEach(f => { FOOD_MAP[f.id] = f; });
  const ORDERED = FOODS.slice().sort((a, b) => a.order - b.order);
  const short = n => String(n).replace(/\s*\(.*?\)\s*/g, '');

  /* 조리법 배지 (찌기·데치기·삶기·그대로…) */
  const COOK_MAP = {};
  (typeof COOKS !== 'undefined' ? COOKS : []).forEach(c => { COOK_MAP[c.key] = c; });
  function cookInfo(f) {
    if (!f || !f.cook) return null;
    const c = COOK_MAP[f.cook] || { key: f.cook, name: '', emoji: '🍳', cls: 'boil' };
    return { key: c.key, cls: c.cls, lbl: f.cookLbl || (c.emoji + ' ' + c.name), why: f.why || '' };
  }
  function cookBadge(f) {
    const ci = cookInfo(f);
    return ci ? '<span class="cb ' + ci.cls + '">' + ci.lbl + '</span>' : '';
  }
  function cookLine(f) {
    const ci = cookInfo(f);
    if (!ci) return '';
    return '<div class="cookline"><span class="cb ' + ci.cls + '">' + ci.lbl + '</span>' +
      '<span class="cw">' + esc(ci.why) + '</span></div>';
  }

  function stageOf(dayIdx) {
    for (const s of STAGES) if (dayIdx >= s.from && dayIdx <= s.to) return s;
    return STAGES[STAGES.length - 1];
  }

  /* ---------- 식단 생성 ---------- */
  let planCache = { key: '', data: null };
  function getPlan() {
    const key = state.start + '|' + (state.avoid ? 1 : 0);
    if (planCache.key === key && planCache.data) return planCache.data;
    const start = parseD(state.start);
    const plan = [];
    const introduced = new Set();
    let fi = 0;
    const TOTAL = 240;

    for (let i = 1; i <= TOTAL; i++) {
      const date = addD(start, i - 1);
      const st = stageOf(i);
      const dow = date.getDay();
      const isHoliday = HOLIDAYS.has(ymd(date));
      const eligible = !state.avoid || (dow !== 0 && dow !== 6 && !isHoliday);

      let food = null;
      if (eligible && fi < ORDERED.length) { food = ORDERED[fi++]; }
      if (food) introduced.add(food.id);

      const menu = buildMenu(i, st, introduced, food, date);
      plan.push({
        i, date, dkey: ymd(date), st, food,
        review: !food,
        menu,
        amount: amountFor(st, i),
        amountShort: amountShort(st, i),
        spoon: spoonFor(st, i),
        milk: milkFor(st, i),
        meals: mealsFor(st, i),
        time: timeFor(st, i),
        test: food ? (food.risk === 'high' ? 'allergy' : food.risk === 'mid' ? 'watch' : 'new') : null
      });
    }
    planCache = { key, data: plan };
    return plan;
  }

  const pick = (arr, n) => (arr.length ? arr[((n % arr.length) + arr.length) % arr.length] : null);
  const has = (set, id) => set.has(id);

  /* 메뉴에 쓰는 짧은 이름 — 괄호 설명은 떼고, 메뉴에서 자연스러운 말로 */
  const MENU_TOKEN = { rice: '쌀', oat: '오트밀', wheat: '밀가루', kelp: '다시마 육수' };
  const menuToken = f => MENU_TOKEN[f.id] || short(f.name);
  /* 고기 자리를 대신 차지할 수 있는 재료. 생선·콩·달걀은 소고기에 곁들여 따로 확인해요. */
  const MEAT_IDS = ['beef', 'chicken', 'pork'];
  const MIX_GRAIN_IDS = ['barley', 'brownrice', 'sorghum'];

  /* 추천 식단 — 그날 처음 만나는 '새 재료'는 반드시 그날 식단에 들어갑니다.
     · 곡물 → 그날 미음·죽의 곡물에 함께 (쌀·오트밀·보리)
     · 채소·뿌리 → 그 끼니의 채소 자리
     · 고기 → 그 끼니의 고기 자리
     · 과일 → 간식·후식 자리
     · 달걀·콩·유제품·견과·생선 → 소량을 따로 곁들여 반응을 봐요
     통과한 재료는 계속 돌아가며 다시 나오고, 알레르기 재료는 주 1회씩 유지해요. */
  function buildMenu(i, st, intro, food, date) {
    const nf = food ? menuToken(food) : '';
    const isNew = id => !!food && food.id === id;
    const vegAll = FOODS.filter(f => (f.cat === 'leaf' || f.cat === 'root') && intro.has(f.id));
    const fruitAll = FOODS.filter(f => f.cat === 'fruit' && intro.has(f.id));
    const meatAll = MEAT_IDS.filter(x => intro.has(x)).map(x => short(FOOD_MAP[x].name));
    const grainOat = intro.has('oat');
    /* 오늘 처음 만나는 재료는 돌아가는 목록에서 빼서 같은 재료가 두 번 들어가지 않게 해요 */
    const veg = vegAll.filter(v => !isNew(v.id)).map(v => short(v.name));
    const fruits = fruitAll.filter(f => !isNew(f.id)).map(f => short(f.name));
    /* 통과한 달걀·콩·견과·유제품은 주 1회씩 계속 만나게 (알레르기 유지) */
    const maint = FOODS.filter(f => (f.cat === 'dairy' || f.cat === 'nut' || f.cat === 'soy') &&
      intro.has(f.id) && !isNew(f.id)).map(f => menuToken(f));
    /* 중기 이후 곁들이는 두부·생선·치즈·견과·김 — 골고루 돌아가며 */
    const sides = FOODS.filter(f => (f.cat === 'soy' || f.cat === 'fish' || f.cat === 'dairy' || f.cat === 'nut') &&
      intro.has(f.id) && !isNew(f.id) && f.cook !== 'broth' && ['egg', 'milk', 'yogurt'].indexOf(f.id) < 0)
      .map(f => menuToken(f));

    /* 새로 만나는 곡물은 그날 미음·죽의 곡물에 함께 넣어요 */
    const grainNew = !!food && (isNew('rice') || isNew('oat') || MIX_GRAIN_IDS.indexOf(food.id) >= 0);
    const fruitNew = !!food && food.cat === 'fruit';
    /* 과일·요거트는 간식 자리에 (끼니에 섞지 않아요) */
    const snackNew = fruitNew || isNew('yogurt');
    const vegNew = !!food && (food.cat === 'leaf' || food.cat === 'root');
    const meatNew = !!food && MEAT_IDS.indexOf(food.id) >= 0;
    /* 곡물·과일·채소·고기로 제 자리가 있는 재료 말고는 끼니에 한 번 따로 넣어요 */
    const extraNew = !!food && !grainNew && !fruitNew && !vegNew && !meatNew;
    const otherMeat = pick(meatAll.filter(x => x !== nf), i + 1) || (meatNew ? '소고기' : null);

    const grains = ['쌀'];
    if (grainOat) grains.push('오트밀');
    if (grainNew && MIX_GRAIN_IDS.indexOf(food.id) >= 0) grains.push(nf);
    const base = grains.join('·');

    if (st.key === 's1' || st.key === 's2') {
      const bits = [base + ' 미음'];
      const add = x => { if (x && bits.indexOf(x) < 0) bits.push(x); };
      add(meatNew ? nf : (intro.has('beef') ? '소고기' : ''));
      if (vegNew) add(nf);
      if (veg.length) add(veg[i % veg.length]);
      if (!vegNew && !extraNew && veg.length > 2) add(veg[(i + 2) % veg.length]);
      if (extraNew && !isNew('yogurt')) add(nf);
      if (i % 7 === 0) add(pick(maint, i));
      let s = bits.join(' + ');
      if (st.key === 's2' && intro.has('wheat') && i % 4 === 0) {
        s = s.replace('미음', '죽');
        if (s.indexOf('밀가루') < 0) s += ' + 밀가루';
      }
      if (i <= 2) s = base + ' 미음 (양만 조금씩 늘리기)';
      if (fruitNew) s += ' / ' + nf + '(으깬 것)';
      else if (fruits.length && i % 2 === 0) s += ' / ' + fruits[i % fruits.length] + '(으깬 것)';
      if (isNew('yogurt')) s += ' / ' + nf;
      return s;
    }

    if (st.key === 'm') {
      const m1 = meatNew ? nf : (pick(meatAll, i) || '소고기');
      const m2 = otherMeat || m1;
      const v1 = vegNew ? nf : (pick(veg, i) || '애호박');
      const v2 = pick(veg, i + 3) || '양배추';
      const side = snackNew ? nf : (fruits.length ? pick(fruits, i) : '플레인 요거트');
      let one = base + '죽 + ' + m1 + ' + ' + v1;
      if (extraNew) one += ' + ' + nf;
      let two = base + '죽 + ' + m2 + ' + ' + v2;
      const sd = pick(sides, i + 1);
      if (sd && one.indexOf(sd) < 0 && two.indexOf(sd) < 0) two += ' + ' + sd;
      return '1끼 ' + one + ' / 2끼 ' + two + ' / 간식 ' + side;
    }

    if (st.key === 'l') {
      const m1 = meatNew ? nf : (pick(meatAll, i) || '소고기');
      const m2 = otherMeat || m1;
      const fish = intro.has('cod') ? '대구' : null;
      const v1 = vegNew ? nf : (pick(veg, i) || '브로콜리');
      const v2 = pick(veg, i + 4) || '당근';
      const side = snackNew ? nf : (fruits.length ? pick(fruits, i + 1) : '요거트');
      const p3 = fish && i % 2 === 0 ? fish : m2;
      let brk = base + '죽 + ' + m1 + ' + ' + v1;
      if (extraNew && !isNew('egg')) brk += ' + ' + nf;
      let lunch = '점심 진밥 + ' + p3 + ' + ' + v2;
      const sd = pick(sides, i + 1);
      if (sd && brk.indexOf(sd) < 0 && lunch.indexOf(sd) < 0) lunch += ' + ' + sd;
      return '아침 ' + brk + ' / ' + lunch + ' / 저녁 ' + base + '죽 + 달걀 + 채소 / 간식 ' + side;
    }

    const m1 = meatNew ? nf : (pick(meatAll, i) || '소고기');
    const p2 = intro.has('cod') ? pick(['대구', '연어'], i) : (otherMeat || m1);
    const v1 = vegNew ? nf : (pick(veg, i) || '애호박');
    const v2 = pick(veg, i + 2) || '당근';
    const side = snackNew ? nf : (fruits.length ? pick(fruits, i + 2) : '과일');
    const rice = grainNew ? base + '진밥' : '진밥';
    let brk = '아침 ' + rice + ' + ' + m1 + ' + ' + v1;
    if (extraNew && !isNew('egg')) brk += ' + ' + nf;
    let lunch = '점심 진밥 + ' + p2 + ' + ' + v2;
    const sd = pick(sides, i + 2);
    if (sd && brk.indexOf(sd) < 0 && lunch.indexOf(sd) < 0) lunch += ' + ' + sd;
    return brk + ' / ' + lunch + ' / 저녁 진밥 + 달걀찜 + 나물 / 간식 ' + side + '·요거트';
  }

  function amountFor(st, i) {
    if (st.key === 's1') return i <= 3 ? '5~10g (티스푼 1~2개)' : i <= 7 ? '15~20g (티스푼 3~4개)' : i <= 10 ? '20~25g' : '25~30g';
    if (st.key === 's2') return i <= 21 ? '30~40g' : i <= 30 ? '50~60g' : '70~80g';
    if (st.key === 'm') return '1회 70~100g · 하루 2회';
    if (st.key === 'l') return '1회 100~150g · 하루 3회';
    return '1회 120~180g · 하루 3회';
  }
  function amountShort(st, i) {
    if (st.key === 's1') return i <= 3 ? '5~10g' : i <= 7 ? '15~20g' : i <= 10 ? '20~25g' : '25~30g';
    if (st.key === 's2') return i <= 21 ? '30~40g' : i <= 30 ? '50~60g' : '70~80g';
    if (st.key === 'm') return '70~100g';
    if (st.key === 'l') return '100~150g';
    return '120~180g';
  }
  function spoonFor(st, i) {
    if (st.key === 's1') return '티스푼 1~2개부터';
    if (st.key === 's2') return '유아용 숟가락 5~8개';
    if (st.key === 'm') return '유아용 숟가락 10~13개';
    if (st.key === 'l') return '하루 3끼';
    return '하루 3끼 + 간식 2회';
  }

  function milkFor(st, i) {
    if (st.key === 's1') return '800~1,000ml · 4~6회';
    if (st.key === 's2') return i <= 28 ? '800~1,000ml · 4~6회' : '700~800ml · 3~5회';
    if (st.key === 'm') return '700~800ml · 3~5회 (5~6시간 텀)';
    if (st.key === 'l') return '600~800ml · 2~3회';
    return '400~600ml · 2회 (오전·오후)';
  }
  function mealsFor(st, i) {
    if (st.key === 's1') return '이유식 1회';
    if (st.key === 's2') return i <= 28 ? '이유식 1회' : '이유식 2회';
    if (st.key === 'm') return '이유식 2회 + 간식 1회';
    if (st.key === 'l') return '이유식 3회 + 간식 1회';
    return '이유식 3회 + 간식 2회';
  }
  function timeFor(st, i) {
    if (st.key === 's1') return '오전 10시 전후';
    if (st.key === 's2') return i <= 28 ? '오전 10시 전후' : '오전 10시 · 오후 4~5시';
    if (st.key === 'm') return '오전 10시 · 오후 4~5시 (+간식 오후 2시)';
    if (st.key === 'l') return '9~10시 · 13~14시 · 17~18시 (+간식)';
    return '아침·점심·저녁 + 간식 2회';
  }

  /* ---------- 오늘 ---------- */
  function todayInfo() {
    const plan = getPlan();
    const today = parseD(ymd(new Date()));
    const start = parseD(state.start);
    const idx = diffD(today, start) + 1;
    let day = null;
    if (idx >= 1 && idx <= plan.length) day = plan[idx - 1];
    return { plan, today, start, idx, day };
  }

  /* ---------- HTML 조각 ---------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const riskLbl = r => r === 'high' ? '주의' : r === 'mid' ? '관찰' : '낮음';
  const riskCls = r => r === 'high' ? 'high' : r === 'mid' ? 'mid' : 'low';
  const foodState = id => (state.foods[id] || {}).s || '';
  const dayLog = dk => state.days[dk] || {};

  /* ---------- 추천 식단 vs 실제 먹인 식단 ---------- */
  let menuEdit = {};   // dkey -> true (편집 중)
  let menuDraft = {};  // dkey -> 저장 전 입력값

  const actualMenu = dk => String((state.days[dk] || {}).menu || '').trim();
  const normMenu = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

  function planByDkey(dk) {
    const i = diffD(parseD(dk), parseD(state.start)) + 1;
    const plan = getPlan();
    return i >= 1 && i <= plan.length ? plan[i - 1] : null;
  }

  /* 추천 식단은 언제나 위에 그대로, 그 아래에 실제 먹인 식단을 적고 고친다 */
  function menuBlock(day, dk) {
    const original = day.menu;
    const edited = actualMenu(dk);
    const editing = !!menuEdit[dk];
    const draft = menuDraft[dk] !== undefined ? menuDraft[dk] : (edited || original);

    let h = '<div class="mbox">';

    /* 1) 추천 식단 — 수정해도 절대 사라지지 않는 원본 */
    h += '<div class="mrow reco">' +
      '<div class="mlab"><span class="mtag">추천 식단</span><span class="mnote">가이드 원본 · 그대로 남아요</span></div>' +
      '<div class="mtxt">' + esc(original) + '</div>' +
      '</div>';

    /* 2) 실제 먹인 식단 */
    if (editing) {
      h += '<div class="mrow actual editing">' +
        '<div class="mlab"><span class="mtag act">실제 먹인 식단</span><span class="mnote">고쳐서 저장해요</span></div>' +
        '<textarea class="minput" rows="2" maxlength="200" data-act="menu-input" data-dkey="' + esc(dk) + '" placeholder="실제로 먹인 메뉴를 적어 주세요">' + esc(draft) + '</textarea>' +
        '<div class="mbtns">' +
          '<button class="mbtn save" data-act="menu-save" data-dkey="' + esc(dk) + '">저장</button>' +
          '<button class="mbtn" data-act="menu-cancel" data-dkey="' + esc(dk) + '">취소</button>' +
        '</div>' +
        '</div>';
    } else if (edited) {
      h += '<div class="mrow actual edited">' +
        '<div class="mlab"><span class="mtag act">실제 먹인 식단</span><span class="mnote">내가 적은 기록</span></div>' +
        '<div class="mtxt">' + esc(edited) + '</div>' +
        '<div class="mbtns">' +
          '<button class="mbtn" data-act="menu-edit" data-dkey="' + esc(dk) + '">✏️ 수정</button>' +
          '<button class="mbtn ghost" data-act="menu-reset" data-dkey="' + esc(dk) + '">원래대로</button>' +
        '</div>' +
        '</div>';
    } else {
      h += '<div class="mrow actual">' +
        '<div class="mlab"><span class="mtag act">실제 먹인 식단</span><span class="mnote">아직 그대로예요</span></div>' +
        '<div class="mbtns"><button class="mbtn" data-act="menu-edit" data-dkey="' + esc(dk) + '">✏️ 실제 먹인 걸로 수정</button></div>' +
        '</div>';
    }
    return h + '</div>';
  }

  function focusMenuInput(dk) {
    const list = document.querySelectorAll('[data-act="menu-input"][data-dkey="' + dk + '"]');
    let target = null;
    list.forEach(x => { if (!target && x.offsetParent !== null) target = x; });
    if (!target) return;
    const sc = window.scrollY;
    try { target.focus({ preventScroll: true }); } catch (e) { try { target.focus(); } catch (e2) {} }
    try { target.setSelectionRange(target.value.length, target.value.length); } catch (e) {}
    window.scrollTo(0, sc);
    /* 저장·취소 버튼이 하단 고정 탭에 가리지 않게 위로 올려 둔다 */
    const row = target.closest('.mrow') || target;
    const nav = document.querySelector('.nav');
    const navH = nav ? nav.getBoundingClientRect().height : 70;
    const limit = window.innerHeight - navH - 14;
    const bottom = row.getBoundingClientRect().bottom;
    if (bottom > limit) window.scrollBy(0, bottom - limit);
  }

  /* ---------- 직접 추가한 먹인 것 ---------- */
  const customOf = dk => state.custom[dk] || [];
  const CUSTOM_R = { good: ['😋', '잘 먹었어요'], watch: ['👀', '반응 있었어요'], new: ['🆕', '처음 먹어봄'] };

  function customItems(dk) {
    const arr = customOf(dk);
    if (!arr.length) return '';
    return '<div class="clist">' + arr.map(it => {
      const r = CUSTOM_R[it.r];
      return '<div class="citem"><span class="cn">' + esc(it.n) +
        (it.m ? '<small>' + esc(it.m) + '</small>' : '') + '</span>' +
        (r ? '<span class="badge ' + (it.r === 'watch' ? 'rose' : it.r === 'new' ? 'butter' : '') + '">' + r[0] + ' ' + r[1] + '</span>' : '') +
        '<button class="cdel" data-act="custom-del" data-dkey="' + esc(dk) + '" data-id="' + esc(it.id) + '" aria-label="삭제">✕</button></div>';
    }).join('') + '</div>';
  }

  function customAddBox(dk, opts) {
    opts = opts || {};
    let h = '<div class="addwrap">' +
      '<div class="addrow"><input class="cinput" type="text" maxlength="40" autocomplete="off" enterkeyhint="done" placeholder="' +
        esc(opts.ph || '예: 배 퓨레, 감자수프') + '">' +
      '<button class="addbtn" data-act="custom-add" data-dkey="' + esc(dk) + '">추가</button></div>';
    if (!opts.compact) {
      h += '<div class="rcs">' +
        Object.keys(CUSTOM_R).map(k => '<button class="rc" data-act="custom-react" data-v="' + k + '">' + CUSTOM_R[k][0] + ' ' + CUSTOM_R[k][1] + '</button>').join('') +
        '</div>' +
        '<input class="cmemo" type="text" maxlength="80" placeholder="메모 (선택) — 예: 반 그릇 잘 먹음">';
    }
    return h + '</div>';
  }

  /* 오늘 화면용 카드 */
  function renderCustomCard(dk) {
    return '<div class="card custom">' +
      '<div class="sec-title"><span class="em">🥄</span>추가로 이것도 먹였어요!<span class="hint">자동 저장</span></div>' +
      '<div class="sub" style="margin-bottom:9px">가이드에 없는 메뉴·간식·시판 이유식도 여기에 바로 적어 두세요. ' + esc(fmtKo(parseD(dk))) + ' 기록이에요.</div>' +
      customAddBox(dk) +
      (customOf(dk).length ? customItems(dk)
        : '<div class="cempty">아직 비어 있어요 — 먹인 걸 적고 <b>추가</b>를 눌러 주세요.</div>') +
      '</div>';
  }

  /* 재료 탭: 날짜별 전체 보기 + 빠른 추가 */
  function renderCustomAll() {
    const today = ymd(new Date());
    const dates = Object.keys(state.custom).filter(d => (state.custom[d] || []).length).sort().reverse();
    const total = dates.reduce((n, d) => n + state.custom[d].length, 0);
    const group = d => {
      const dt = parseD(d);
      return '<div class="cgroup"><span class="cd">' + fmtMD(dt) + ' (' + WD[dt.getDay()] + ')' +
        (d === today ? ' · 오늘' : '') + '</span>' + customItems(d) + '</div>';
    };
    let list;
    if (!total) {
      list = '<div class="cempty">아직 없어요 — 오늘 먹인 것부터 하나씩 쌓아 보세요.</div>';
    } else {
      const recent = dates.slice(0, 3), older = dates.slice(3);
      list = recent.map(group).join('') +
        (older.length ? '<details class="cmore"><summary>이전 기록 ' +
          older.reduce((n, d) => n + state.custom[d].length, 0) + '개 더 보기</summary>' +
          older.map(group).join('') + '</details>' : '');
    }
    return '<div class="card flat custom">' +
      '<div class="sec-title"><span class="em">🥄</span>내가 직접 먹인 것<span class="hint">' + total + '개 기록</span></div>' +
      '<div class="sub" style="margin-bottom:8px">재료 도감에 없는 메뉴·간식도 날짜별로 모여 있어요.</div>' +
      customAddBox(today, { compact: true, ph: '직접 먹인 음식·메뉴 추가 (오늘로 기록)' }) +
      '<div style="margin-top:10px">' + list + '</div>' +
      '</div>';
  }

  function stageBadge(st) {
    return '<span class="badge" style="background:' + st.bg + ';color:' + st.color + '">' + esc(st.name) + '</span>';
  }

  /* ================= 탭 1: 오늘 ================= */
  function renderToday() {
    const { idx, day, today } = todayInfo();
    const nameTxt = state.name ? state.name : '우리 아기';
    let html = '';

    /* 설정 */
    html += '<div class="card flat">' +
      '<details class="setup"' + (state.open.setup ? ' open' : '') + ' id="setupBox">' +
        '<summary><span>⚙️</span> 시작일·아기 설정 <span class="chev">▼</span></summary>' +
        '<div class="field"><label for="inpStart">이유식 시작일</label>' +
          '<input type="date" id="inpStart" value="' + esc(state.start) + '">' +
          '<div class="desc">이 날짜를 바꾸면 D+일수와 모든 일정 날짜가 다시 계산돼요.</div></div>' +
        '<div class="field"><label for="inpName">아기 이름·애칭 (선택)</label>' +
          '<input type="text" id="inpName" maxlength="12" placeholder="예: 태명·애칭" value="' + esc(state.name) + '"></div>' +
        '<label class="switch" for="inpAvoid"><input type="checkbox" id="inpAvoid"' + (state.avoid ? ' checked' : '') + '>' +
          '<span class="track"></span><span class="txt">주말·공휴일에는 새 재료를 피할게요<br><span style="color:var(--muted);font-weight:600">병원 진료가 가능한 평일 오전에 맞춰 자동으로 미뤄요</span></span></label>' +
        '<div class="field"><label for="inpStyle">이유식 방식</label>' +
          '<select id="inpStyle">' +
            ['jar:시판 위주', 'mix:시판 + 직접 조리', 'home:직접 조리'].map(o => {
              const [v, t] = o.split(':');
              return '<option value="' + v + '"' + (state.style === v ? ' selected' : '') + '>' + t + '</option>';
            }).join('') +
          '</select></div>' +
        '<div class="field"><label for="inpMilk">수유 형태</label>' +
          '<select id="inpMilk">' +
            ['formula:분유', 'breast:모유', 'mixed:혼합'].map(o => {
              const [v, t] = o.split(':');
              return '<option value="' + v + '"' + (state.milk === v ? ' selected' : '') + '>' + t + '</option>';
            }).join('') +
          '</select></div>' +
      '</details></div>';

    /* 오늘 카드 */
    if (!day) {
      if (idx < 1) {
        html += '<div class="hero"><div class="hero-top"><div class="hero-day">D-' + (1 - idx) + '</div>' +
          '<div class="hero-meta"><div class="baby">' + esc(nameTxt) + '</div>' +
          '<div class="date">' + esc(fmtKo(today)) + '</div>' +
          '<div class="stage-tag">🍼 시작까지 ' + (1 - idx) + '일 남았어요</div></div></div>' +
          '<div class="today-box"><div class="lbl">시작 전 준비</div>' +
          '<div class="today-menu">' + esc(fmtKo(parseD(state.start))) + '부터 이유식이 시작돼요. 그전에 숟가락·그릇·턱받이를 꺼내 두고, 준비 신호 5가지를 확인해 보세요.</div>' +
          '<div class="today-grid"><div class="mini wide"><div class="k">미리 해두면 좋아요</div><div class="v">준비물 체크 · 첫 재료 3일분 준비 · 수유 텀 기록</div></div></div></div></div>';
        html += '<div class="card"><div class="sec-title"><span class="em">📖</span>가이드 탭에서 먼저 볼 것</div>' +
          '<div class="sub">· 언제 시작할까 — 준비 신호 5가지<br>· 준비물 체크리스트<br>· 첫 3일은 이렇게 (스케줄 탭)</div></div>';
      } else {
        html += '<div class="card"><div class="empty-state"><div class="big">🌿</div>' +
          '<div class="tt">' + esc(nameTxt) + '는 이유식 여정을 한 바퀴 돌았어요</div>' +
          '<div class="dd">시작일로부터 240일이 지났어요. 이제는 가족 식사로 넘어갈 때예요.<br>가이드 탭의 완료기 안내를 참고하세요.</div></div></div>';
      }
      html += renderRoadmap(idx);
      return html;
    }

    const st = day.st;
    const food = day.food;
    const dlog = dayLog(day.dkey);
    const dnum = idx;

    /* D-day 칩 */
    html += '<div class="hero">' +
      '<div class="hero-top">' +
        '<div class="hero-day">D+' + dnum + '</div>' +
        '<div class="hero-meta">' +
          '<div class="baby">' + esc(nameTxt) + (state.name ? ' · 생후 약 ' + Math.round((180 + dnum - 1) / 30.4) + '개월' : '') + '</div>' +
          '<div class="date">' + esc(fmtKo(today)) + '</div>' +
          '<div class="stage-tag">' + stageBadge(st) + ' <span style="color:var(--muted)">' + esc(st.when) + '</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="today-box">' +
        '<div class="spread"><span class="lbl">' + (food ? '오늘의 새 재료' : '오늘은 복습일') + '</span>' +
          (food && day.test === 'allergy' ? '<span class="badge rose">🚨 알레르기 테스트</span>' :
           food && day.test === 'watch' ? '<span class="badge butter">👀 관찰 필요</span>' :
           food ? '<span class="badge">새 재료</span>' : '<span class="badge grey">🔁 복습</span>') +
        '</div>' +
        (food
          ? '<div class="today-new"><span class="fi">' + food.emoji + '</span><span class="nm">' + esc(food.name) + '</span></div>'
          : '<div class="today-new"><span class="fi">🔁</span><span class="nm review">먹던 재료로 한 번 더</span></div>') +
        cookLine(food) +
        menuBlock(day, day.dkey) +
        '<div class="today-grid">' +
          '<div class="mini"><div class="k">한 끼 양</div><div class="v">' + esc(day.amountShort || day.amount) + '<br><small>' + esc(day.spoon || '') + '</small></div></div>' +
          '<div class="mini"><div class="k">횟수·시간</div><div class="v">' + esc(day.meals) + '<br><small>' + esc(day.time) + '</small></div></div>' +
          '<div class="mini wide"><div class="k">수유 가이드</div><div class="v">' + esc(day.milk) + '</div></div>' +
          (food && day.test === 'allergy'
            ? '<div class="mini wide" style="background:#FFF7F3;border-color:#F3CEC0"><div class="k" style="color:#B14A38">🚨 알레르기 테스트 날</div><div class="v" style="font-size:12.5px;font-weight:600;color:#8E3A2B">' + esc(food.tip) + '<br>먹인 뒤 2시간은 곁에서 지켜보고, 이상 신호는 안전 탭의 신호등 표를 보세요.</div></div>'
            : food && day.test === 'watch'
              ? '<div class="mini wide" style="background:#FFFDF3;border-color:#F0E0B4"><div class="k" style="color:#8E6B1E">👀 관찰이 필요한 재료</div><div class="v" style="font-size:12.5px;font-weight:600;color:#79601C">' + esc(food.tip) + '</div></div>'
              : food
                ? '<div class="mini wide"><div class="k' + '">재료 팁</div><div class="v" style="font-size:12.5px;font-weight:600">' + esc(food.tip) + '</div></div>'
                : '<div class="mini wide"><div class="k">복습일이란</div><div class="v" style="font-size:12.5px;font-weight:600">새 재료 없이 먹던 재료만으로 먹는 날이에요. 양을 늘리거나 질감을 조금 올려 보기 좋아요.</div></div>') +
        '</div>' +
        '<div class="sub" style="margin-top:9px">' + (state.style === 'home' ? '🍳' : '🛒') + ' ' + esc(state.style === 'home' ? st.homeTip : st.jarTip) + '</div>' +
      '</div>' +
      '<div class="logbox">' +
        '<div class="checkrow' + (dlog.done ? ' done' : '') + '" data-act="toggle-day" data-dkey="' + day.dkey + '">' +
          '<span class="cbox">' + (dlog.done ? '✓' : '') + '</span>' +
          '<span class="t">오늘 먹였어요<small>' + (dlog.done ? '기록됨 · 고치려면 다시 눌러요' : '눌러서 완료 체크 (날짜별로 저장돼요)') + '</small></span>' +
        '</div>' +
      '</div>' +
    '</div>';

    /* 직접 추가 */
    html += renderCustomCard(day.dkey);

    /* 오늘 기록 */
    html += '<div class="card">' +
      '<div class="sec-title"><span class="em">✎</span>오늘 기록<span class="hint">자동 저장</span></div>' +
      '<div class="field" style="margin-top:0"><label>먹인 양</label>' +
        '<input type="text" data-act="day-amount" data-dkey="' + day.dkey + '" placeholder="예: 30g 중 20g" value="' + esc(dlog.amount || '') + '"></div>' +
      '<div class="field"><label>반응·메모</label>' +
        '<textarea data-act="day-note" data-dkey="' + day.dkey + '" placeholder="예: 잘 먹음 / 입 주변 살짝 붉었다가 10분 뒤 사라짐">' + esc(dlog.note || '') + '</textarea></div>' +
      (food ? '<div class="divider"></div>' +
        '<div class="sub" style="margin-bottom:7px"><b>' + esc(food.name) + '</b> 상태 — 재료 탭과 함께 저장돼요</div>' +
        stateBtns(food.id) : '') +
    '</div>';

    /* 다음 신재료 */
    const plan = getPlan();
    const next = plan.filter(d => d.i > dnum && d.food).slice(0, 3);
    const safeCnt = Object.values(state.foods).filter(f => f.s === 'safe').length;
    html += '<div class="card flat">' +
      '<div class="sec-title"><span class="em">🧭</span>이어지는 일정</div>' +
      '<div class="row wrap-r" style="gap:6px">' +
        next.map(d => '<span class="badge grey">D+' + d.i + ' · ' + fmtMD(d.date) + ' ' + d.food.emoji + ' ' + esc(short(d.food.name)) + '</span>').join('') +
      '</div>' +
      '<div class="divider"></div>' +
      '<div class="spread"><span class="sub">먹여본 재료</span><span class="strong" style="font-size:13px">' + safeCnt + ' / ' + FOODS.length + '가지</span></div>' +
    '</div>';

    html += renderRoadmap(dnum);
    return html;
  }

  function stateBtns(id) {
    const cur = foodState(id);
    return '<div class="states" data-fid="' + id + '">' +
      '<button data-act="fstate" data-fid="' + id + '" data-s="" class="' + (cur === '' ? 'on' : '') + '">미시도</button>' +
      '<button data-act="fstate" data-fid="' + id + '" data-s="safe" class="s1 ' + (cur === 'safe' ? 'on' : '') + '">먹여봄 ✓</button>' +
      '<button data-act="fstate" data-fid="' + id + '" data-s="warn" class="s2 ' + (cur === 'warn' ? 'on' : '') + '">반응 주의</button>' +
    '</div>';
  }

  /* 로드맵 */
  function renderRoadmap(curIdx) {
    const plan = getPlan();
    let html = '<div class="section"><div class="sec-title"><span class="em">🗺</span>전체 타임라인<span class="hint">단계 → 주차 → 하루</span></div>';

    STAGES.forEach(st => {
      const days = plan.filter(d => d.i >= st.from && d.i <= Math.min(st.to, plan.length));
      if (!days.length) return;
      const isNow = curIdx >= st.from && curIdx <= st.to;
      const open = state.open['ph-' + st.key] !== undefined ? state.open['ph-' + st.key] : isNow;

      html += '<div class="phase' + (open ? ' open' : '') + '" data-phase="' + st.key + '">' +
        '<div class="phase-h" data-act="toggle-phase" data-phase="' + st.key + '">' +
          '<span class="ico" style="background:' + st.bg + ';color:' + st.color + '">' + (st.key === 's1' ? '🌱' : st.key === 's2' ? '🌿' : st.key === 'm' ? '🥣' : st.key === 'l' ? '🍚' : '🍽') + '</span>' +
          '<span class="tx"><span class="tt">' + esc(st.name) + '</span><span class="st">' + esc(st.when) + ' · ' + days.length + '일</span></span>' +
          (isNow ? '<span class="now">NOW</span>' : '') +
          '<span class="ar">▼</span>' +
        '</div><div class="phase-b">';

      // 주차 묶음
      const weeks = {};
      days.forEach(d => {
        const w = Math.ceil(d.i / 7);
        (weeks[w] = weeks[w] || []).push(d);
      });
      Object.keys(weeks).forEach(w => {
        const arr = weeks[w];
        const wk = 'wk-' + arr[0].i;
        const wOpen = state.open[wk] !== undefined ? state.open[wk] : (curIdx >= arr[0].i && curIdx <= arr[arr.length - 1].i);
        const doneCnt = arr.filter(d => dayLog(d.dkey).done).length;
        html += '<div class="week' + (wOpen ? ' open' : '') + '">' +
          '<div class="week-h" data-act="toggle-week" data-week="' + wk + '">' +
            '<span class="wn">' + w + '주차</span>' +
            '<span>' + fmtMD(arr[0].date) + '~' + fmtMD(arr[arr.length - 1].date) + '</span>' +
            '<span class="wr">' + doneCnt + '/' + arr.length + '</span>' +
            '<span class="ar">▼</span>' +
          '</div><div class="week-b">';
        if (wOpen) arr.forEach(d => { html += dayCard(d, curIdx); });
        html += '</div></div>';
      });
      html += '</div></div>';
    });

    html += '<div class="footnote">240일까지 일정이 자동 생성돼요. 표는 가이드이고, 하루 이틀 밀려도 괜찮아요.</div></div>';
    return html;
  }

  function dayCard(d, curIdx) {
    const lg = dayLog(d.dkey);
    const isToday = d.i === curIdx;
    const act = actualMenu(d.dkey);
    const dotColor = d.food ? (d.food.risk === 'high' ? '#E2725F' : d.food.risk === 'mid' ? '#E0B860' : '#8FAE93') : '#CFC4B8';
    return '<div class="day' + (isToday ? ' today' : '') + (lg.done ? ' done' : '') + '" data-day="' + d.i + '">' +
      '<div class="day-h" data-act="toggle-daycard" data-day="' + d.i + '">' +
        '<span class="day-n">D+' + d.i + '</span>' +
        '<span class="day-d">' + fmtMD(d.date) + '</span>' +
        '<span class="day-new"><span class="dot" style="background:' + dotColor + '"></span>' +
          (d.food ? esc(short(d.food.name)) : '<span style="color:var(--muted)">복습일</span>') + '</span>' +
        '<span class="day-ck" data-act="toggle-day" data-dkey="' + d.dkey + '">' + (lg.done ? '✓' : '') + '</span>' +
      '</div>' +
      '<div class="day-menu"' + (act ? ' style="opacity:.72"' : '') + '>' + (act ? '추천 · ' : '') + esc(d.menu) + ' · ' + esc(d.amount) + '</div>' +
      (act ? '<div class="day-actual">✏️ 실제 · ' + esc(act) + '</div>' : '') +
      (customOf(d.dkey).length
        ? '<div class="day-cust">' + customOf(d.dkey).map(it => '<span class="cchip">' + esc(it.n) + '</span>').join('') + '</div>'
        : '') +
      '<div class="day-extra">' +
        '<input class="day-note" type="text" data-act="day-amount" data-dkey="' + d.dkey + '" placeholder="먹인 양 (예: 25g)" value="' + esc(lg.amount || '') + '">' +
        '<input class="day-note" style="margin-top:5px" type="text" data-act="day-note" data-dkey="' + d.dkey + '" placeholder="반응·메모" value="' + esc(lg.note || '') + '">' +
        (d.food ? '<div class="day-tools">' + stateBtns(d.food.id).replace('class="states"', 'class="states" style="margin-top:6px"') + '</div>' : '') +
        '<div class="mini-add">' + customAddBox(d.dkey, { compact: true, ph: '추가로 먹인 것' }) + '</div>' +
      '</div>' +
    '</div>';
  }

  /* ================= 탭 2: 재료 ================= */
  let foodFilter = { state: 'all', cat: 'all', cook: 'all', q: '' };

  function renderFoods() {
    const tried = FOODS.filter(f => foodState(f.id)).length;
    const safe = FOODS.filter(f => foodState(f.id) === 'safe').length;
    const warn = FOODS.filter(f => foodState(f.id) === 'warn').length;
    const pct = Math.round(tried / FOODS.length * 100);

    let html = '<div class="progress-card">' +
      '<div class="spread"><div><div class="prog-num">' + safe + '<small>가지 먹여봄</small></div>' +
      '<div class="sub" style="margin-top:2px">전체 ' + FOODS.length + '가지 중 · 반응 주의 ' + warn + ' · 미시도 ' + (FOODS.length - tried) + '</div></div>' +
      '<div style="font-size:26px">🥣</div></div>' +
      '<div class="bar"><i style="width:' + Math.max(pct, 2) + '%"></i></div>' +
      '<div class="sub" style="margin-top:7px">' + (pct < 30 ? '시작이 반이에요. 새 재료는 하루에 하나씩!' : pct < 70 ? '절반을 향해 가고 있어요 👏' : '거의 다 만나 봤어요. 통과한 재료는 주 1회씩 유지해 주세요!') + '</div>' +
    '</div>';

    /* 조리법 한눈에 보기 (접힌 요약) */
    const cookCnt = {};
    FOODS.forEach(f => { cookCnt[f.cook] = (cookCnt[f.cook] || 0) + 1; });
    const sumTxt = COOKS.filter(c => cookCnt[c.key]).slice(0, 4).map(c => c.name + ' ' + cookCnt[c.key]).join(' · ');
    html += '<details class="cooksum"><summary><span class="em">🧑‍🍳</span>재료별 조리법 한눈에' +
      '<span class="cnt">' + esc(sumTxt) + '</span><span class="ar">▼</span></summary><div class="cooksum-b">' +
      COOKS.filter(c => cookCnt[c.key]).map(c => {
        const names = FOODS.filter(f => f.cook === c.key).map(f => short(f.name));
        return '<div class="cookrow"><span class="cb ' + c.cls + '">' + c.emoji + ' ' + c.name + '</span>' +
          '<div class="cd">' + esc(c.desc) + '<span class="cf">' + esc(names.join(', ')) + '</span></div></div>';
      }).join('') +
      '<div class="sub" style="margin-top:9px">데치거나 삶은 물은 질산염·옥살산이 빠져나오니 육수로 쓰지 말고 버려요. 콩류는 5시간 이상 불린 뒤 30분 이상 푹 삶고, 고기·생선·달걀은 속까지 완전히 익혀요.</div>' +
      '</div></details>';

    html += renderCustomAll();

    html += '<div class="searchbar"><span class="ic">🔍</span><input type="search" id="foodSearch" placeholder="재료 이름 검색 (예: 소고기)" value="' + esc(foodFilter.q) + '"></div>';

    html += '<div class="filters" id="stateFilters">' +
      [['all', '전체'], ['none', '미시도'], ['safe', '먹여봄'], ['warn', '반응 주의']].map(([v, t]) =>
        '<button class="pill' + (foodFilter.state === v ? ' on sage' : '') + '" data-act="fstate-filter" data-v="' + v + '">' + t + '</button>').join('') +
    '</div>';

    html += '<div class="filters" id="catFilters">' +
      '<button class="pill' + (foodFilter.cat === 'all' ? ' on' : '') + '" data-act="fcat" data-v="all">전체 재료</button>' +
      CATS.map(c => '<button class="pill' + (foodFilter.cat === c.key ? ' on' : '') + '" data-act="fcat" data-v="' + c.key + '">' + c.emoji + ' ' + esc(c.name) + '</button>').join('') +
    '</div>';

    html += '<div class="filters" id="cookFilters">' +
      '<button class="pill' + (foodFilter.cook === 'all' ? ' on' : '') + '" data-act="fcook" data-v="all">🍳 조리법 전체</button>' +
      COOKS.map(c => '<button class="pill' + (foodFilter.cook === c.key ? ' on' : '') + '" data-act="fcook" data-v="' + c.key + '">' + c.emoji + ' ' + esc(c.name) + '</button>').join('') +
    '</div>';

    const q = foodFilter.q.trim();
    const list = FOODS.filter(f => {
      if (foodFilter.cat !== 'all' && f.cat !== foodFilter.cat) return false;
      if (foodFilter.cook !== 'all' && f.cook !== foodFilter.cook) return false;
      const s = foodState(f.id);
      if (foodFilter.state === 'none' && s) return false;
      if (foodFilter.state === 'safe' && s !== 'safe') return false;
      if (foodFilter.state === 'warn' && s !== 'warn') return false;
      if (q && !f.name.replace(/\s/g, '').includes(q.replace(/\s/g, ''))) return false;
      return true;
    });

    if (!list.length) {
      html += '<div class="empty">조건에 맞는 재료가 없어요.<br>필터를 풀어 보세요.</div>';
    } else {
      let curCat = null;
      list.forEach(f => {
        if (f.cat !== curCat) {
          curCat = f.cat;
          const c = CATS.find(x => x.key === f.cat);
          const cnt = list.filter(x => x.cat === f.cat).length;
          html += '<div class="cat-head"><span>' + c.emoji + ' ' + esc(c.name) + '</span><span class="cnt">' + cnt + '</span></div>';
        }
        const s = foodState(f.id);
        const rec = state.foods[f.id] || {};
        html += '<div class="food' + (s === 'safe' ? ' s-safe' : s === 'warn' ? ' s-warn' : '') + '" data-food="' + f.id + '">' +
          '<div class="food-h">' +
            '<span class="fi">' + f.emoji + '</span>' +
            '<span class="nm" data-act="toggle-food" data-fid="' + f.id + '">' + esc(f.name) +
              '<small>' + esc(f.when) + ' 도입</small></span>' +
            '<span class="risk ' + riskCls(f.risk) + '">알레르기 ' + riskLbl(f.risk) + '</span>' +
          '</div>' +
          (cookInfo(f)
            ? '<div class="cookb"><span class="cb ' + cookInfo(f).cls + '">' + cookInfo(f).lbl + '</span>' +
              '<span class="cw">' + esc(cookInfo(f).why) + '</span></div>'
            : '') +
          '<div class="tip"><b>조리 팁</b> ' + esc(f.tip) + '</div>' +
          stateBtns(f.id) +
          '<div class="food-log">' +
            '<input type="date" data-act="food-date" data-fid="' + f.id + '" value="' + esc(rec.date || '') + '">' +
            '<input type="text" data-act="food-note" data-fid="' + f.id + '" placeholder="먹인 날 메모 (양·반응)" value="' + esc(rec.note || '') + '">' +
          '</div>' +
        '</div>';
      });
    }
    html += '<div class="footnote">알레르기 ‘주의’ 재료는 첫 시도 전에 안전 탭의 테스트 순서를 확인하세요.<br>조리법은 질병관리청·식약처 안내와 옥살산·비타민 보존 연구, 콩류 렉틴 안내를 바탕으로 정리했어요.</div>';
    return html;
  }

  /* ================= 탭 3: 가이드 ================= */
  function renderGuide() {
    const acc = (id, em, title, body, open) =>
      '<details class="acc"' + (open ? ' open' : '') + ' data-acc="' + id + '"><summary><span class="em">' + em + '</span>' + title + '<span class="ar">▼</span></summary><div class="acc-b">' + body + '</div></details>';

    let html = '<div class="card" style="background:linear-gradient(150deg,#fff,#FFF6EC)">' +
      '<div class="sec-title"><span class="em">📖</span>2026 최신판 이유식 가이드</div>' +
      '<div class="sub">질병관리청 · 아이사랑 · 대한소아청소년과학회의 2026년 안내를 한곳에. 숫자는 평균값이니 우리 아기 속도에 맞춰 조절하세요.</div></div>';

    /* 1. 언제 시작 */
    const signals = [
      {id:'sig1', t:'고개를 혼자 똑바로 들고 흔들림 없이 유지해요'},
      {id:'sig2', t:'받쳐 주면 상체를 세운 자세로 앉아 있을 수 있어요'},
      {id:'sig3', t:'어른이 먹는 모습을 빤히 보거나 손을 뻗어요'},
      {id:'sig4', t:'숟가락을 입에 대면 혀로 밀어내기만 하지 않고 입을 벌려요'},
      {id:'sig5', t:'입에 들어온 음식을 목 뒤로 넘기려는 움직임이 있어요'}
    ];
    const sigDone = signals.filter(s => state.checks[s.id]).length;
    html += acc('start', '🍼', '1. 언제 시작할까?', 
      '<p>보통 <b>생후 약 6개월(180일)</b>에 시작해요. 모유만 먹인다면 6개월 이후, 분유를 먹인다면 4~6개월 사이가 일반적이에요. 4개월 전은 이르고, 7개월이 넘도록 미루면 태어날 때 받은 철분이 바닥나 빈혈·성장 부진 위험이 커져요.</p>' +
      '<p>개월 수보다 중요한 건 아기 몸의 신호예요. 다섯 가지 중 네 가지 이상이 보이면 시작해도 좋아요.</p>' +
      '<div class="cklist">' + signals.map(s =>
        '<div class="ck' + (state.checks[s.id] ? ' on' : '') + '" data-act="chk" data-id="' + s.id + '"><span class="b">' + (state.checks[s.id] ? '✓' : '') + '</span><span class="x">' + s.t + '</span></div>').join('') +
      '</div>' +
      '<div class="callout sage" style="margin-top:10px">체크 ' + sigDone + '/5 — ' + (sigDone >= 4 ? '준비 신호가 충분해요! 시작일을 정해 보세요.' : '조금 더 기다려도 괜찮아요. 1~2주 뒤 다시 확인해 보세요.') + '</div>' +
      '<div class="callout butter">아토피가 심하거나 이미 다른 음식에 반응을 보인 아기라면 시작 전에 소아청소년과와 상의하세요. 미루라는 뜻이 아니라, 안전한 방법으로 시작하자는 뜻이에요.</div>', false);

    /* 2. 토핑 vs 죽 vs 시판 */
    html += acc('style', '🍱', '2. 토핑 vs 죽 vs 시판, 뭘로 시작할까?',
      '<div class="cmp">' +
      [
        ['만들기', '🥣 베이스·고기·채소를 따로 익혀 큐브로', '🍲 쌀·고기·채소를 한 냄비에 함께'],
        ['반응 확인', '재료가 분리돼 원인 찾기 쉬움', '섞여 있어 원인 찾기 어려움'],
        ['취향 파악', '무엇을 좋아하는지 금방 보임', '전체를 먹거나 통째로 거부'],
        ['시간', '소분 손이 많이 감', '한 번에 끝나 간단'],
        ['보관', '큐브·용기가 필수', '용기만 있으면 됨'],
        ['맛', '재료 하나하나의 맛', '어우러진 맛, 대체로 더 잘 먹음']
      ].map(r => '<div class="cr"><span class="k">' + r[0] + '</span><div class="v"><p><b>토핑</b> ' + r[1] + '</p><p><b>죽</b> ' + r[2] + '</p></div></div>').join('') +
      '</div>' +
      '<p><b>가장 편한 답은 섞어 쓰기예요.</b> 새 재료는 따로 소량(토핑) 주고, 이미 통과한 재료끼리는 죽으로 한 번에 끓여요. 이렇게 하면 확인은 확실하게, 수고는 줄어요.</p>' +
      '<div class="callout peach"><b>시판 이유식만 먹이는 집이라면</b><br>· 팩에 <b>어떤 재료가 들었는지</b> 잘 보이는 제품을 고르세요. 원재료명이 세분화된 제품이 좋아요.<br>· 영양성분·첨가물·포장 상태·유통기한을 확인하고, 나트륨·당류 표시를 봐요.<br>· 처음엔 1단계 3~4종만 사서 3일씩 반응을 봐요. 한 번에 많이 사면 입자 단계가 안 맞을 수 있어요.<br>· 단계 전환은 월령보다 <b>아기의 삼킴</b>을 기준으로. 7배죽을 편하게 넘기면 다음 단계로.<br>· 새 재료 테스트는 팩에 섞지 말고 따로 소량 곁들여요.</div>', false);

    /* 3. 준비물 */
    const prepBlock = (title, arr, em) =>
      '<div class="sub" style="font-weight:800;color:var(--ink);margin:10px 0 6px">' + em + ' ' + title + '</div>' +
      '<div class="cklist">' + arr.map(p =>
        '<div class="ck' + (state.checks[p.id] ? ' on' : '') + '" data-act="chk" data-id="' + p.id + '"><span class="b">' + (state.checks[p.id] ? '✓' : '') + '</span><span class="x"><b>' + esc(p.t) + '</b><br><span style="font-weight:500;color:var(--muted)">' + esc(p.d) + '</span></span></div>').join('') + '</div>';
    html += acc('prep', '🧺', '3. 준비물 체크리스트',
      '<p>다 사지 않아도 돼요. <b>스푼·그릇·턱받이·물컵</b> 네 가지면 첫 주는 충분해요.</p>' +
      prepBlock('어떤 방식이든 필요한 것', PREP.common, '🔹') +
      prepBlock('직접 조리한다면', PREP.homemade, '🍳') +
      prepBlock('시판으로 먹인다면', PREP.jar, '🛒'), false);

    /* 4. 단계별 */
    html += acc('stage', '📊', '4. 단계별 한눈에 보기',
      '<p>단계는 월령보다 <b>아기의 삼킴</b>을 기준으로 넘겨요. 7배죽을 편하게 넘기면 중기, 알갱이를 씹어 넘기면 후기로 가요. 아래 숫자는 평균값이라 우리 아기 속도에 맞추면 돼요.</p>' +
      STAGES.map(s => '<div class="stagecard"><div class="sh"><span class="n">' + esc(s.name) + '</span><span class="when">' + esc(s.when) + '</span></div>' +
        '<div class="kv">' +
          '<span class="k">횟수</span><span class="v">' + esc(s.meals) + '</span>' +
          '<span class="k">한 끼</span><span class="v">' + esc(s.amount) + '</span>' +
          '<span class="k">질감</span><span class="v">' + esc(s.texture) + '</span>' +
          '<span class="k">수유</span><span class="v">' + esc(s.milk) + '</span>' +
          '<span class="k">목표</span><span class="v">' + esc(s.focus) + '</span>' +
        '</div>' +
        '<div class="tip sub" style="margin-top:7px">' + s.tips.map(t => '· ' + esc(t)).join('<br>') + '</div>' +
        '</div>').join('') +
      '<div class="callout butter">양은 아이마다 달라요. 아이사랑·질병관리청 모두 “정해진 양을 맞추기보다 아이의 식욕과 성장에 맞춰 천천히”라고 안내해요. 절반만 먹어도 숟가락을 잘 받으면 잘하고 있는 거예요.</div>', false);

    /* 5. 보관 */
    html += acc('keep', '🧊', '5. 보관·해동·위생 규칙',
      '<table class="tbl"><tr><th>구분</th><th>기준</th></tr>' +
      '<tr><td>냉장</td><td><b>24시간 이내</b> (질병관리청 기준). 48시간까지 두는 집도 있지만 공식 기준은 하루예요.</td></tr>' +
      '<tr><td>냉동</td><td><b>1주일 이내</b>. 1회분씩 나눠 날짜를 적어요.</td></tr>' +
      '<tr><td>실온</td><td>조리 후 2시간 안에 먹이고, 남으면 바로 냉장·냉동.</td></tr>' +
      '<tr><td>먹다 남은 것</td><td>침이 섞여 상하기 쉬워요. <b>다시 먹이지 말고 버려요.</b></td></tr>' +
      '<tr><td>재냉동</td><td>한 번 녹인 것은 다시 얼리지 않아요.</td></tr>' +
      '<tr><td>해동</td><td>전날 밤 냉장실로 옮기기. 급하면 중탕. 전자레인지는 섞은 뒤 손목에 떨어뜨려 온도 확인.</td></tr></table>' +
      '<div class="callout rose"><b>위생 4가지</b><br>① 만들기 전 손 씻기 ② <b>칼·도마는 고기용과 채소용 분리</b> ③ 육류·생선·달걀은 속까지 완전히 익히기 ④ 용기·숟가락은 매번 깨끗이</div>' +
      '<p>시판 제품은 개봉 후 냉장 보관하고, 팩에 적힌 개봉 후 기한을 지켜요. 팩째 전자레인지에 돌리는 건 피하세요.</p>', false);

    /* 6. 물 */
    html += acc('water', '💧', '6. 물 마시기 — 언제, 얼마나',
      '<p><b>시작은 이유식과 같은 때(약 6개월).</b> 그전에는 모유·분유만으로 수분이 충분해요. 물을 많이 주면 배가 불러 수유량이 줄고 전해질 균형이 흔들릴 수 있어요.</p>' +
      '<table class="tbl"><tr><th>월령</th><th>하루 물</th><th>방법</th></tr>' +
      '<tr><td>0~5개월</td><td>주지 않음</td><td>모유·분유만</td></tr>' +
      '<tr><td>6~8개월</td><td>한두 모금 ~ 120ml</td><td>이유식 때 컵으로 조금씩</td></tr>' +
      '<tr><td>9~11개월</td><td>최대 240ml</td><td>식사·간식 때 컵으로</td></tr>' +
      '<tr><td>12~24개월</td><td>240~960ml</td><td>활동량·날씨에 맞춰 자유롭게</td></tr></table>' +
      '<p><b>컵 연습 순서</b> — 빨대컵으로 물이 나오는 걸 알려 주고 → 자기주도컵(기울이면 조금씩 나오는 컵)으로 직접 잡기 → 매 끼니 같은 자리에 두고 루틴 만들기. 일반컵은 턱·입 근육 발달에 좋지만 처음엔 무리예요.</p>' +
      '<div class="callout sage">끓여서 식힌 물이나 아기용 물을 쓰고, 젖병으로 물을 주는 건 피하세요. 소변 기저귀가 하루 5~6번 이상 젖고 잘 놀면 수분은 충분해요.</div>', false);

    /* 7. Q&A */
    html += acc('qa', '💬', '7. 자주 묻는 질문',
      QA.map((q, i) => '<details class="acc" style="box-shadow:none;margin-bottom:6px"><summary style="padding:11px 12px;font-size:12.5px"><span class="em" style="font-size:13px">Q' + (i + 1) + '</span>' + esc(q.q) + '<span class="ar">▼</span></summary><div class="acc-b" style="padding:10px 12px 12px"><p style="font-size:12.5px">' + esc(q.a) + '</p></div></details>').join(''), false);

    /* 8. 출처 */
    html += '<div class="card flat" style="margin-top:12px"><div class="sec-title" style="font-size:13px"><span class="em">📚</span>참고한 자료</div>' +
      '<div class="sub">· 질병관리청 국가건강정보포털 「식이영양(영유아)」 「이유기보충식(이유식)」 (2026년 업데이트)<br>' +
      '· 임신육아종합포털 아이사랑 월령별 수유·영양 (초기·중기·후기·완료기)<br>' +
      '· 대한소아청소년과학회 「이유식의 시작」<br>' +
      '· WHO 보완식 권고, 미국소아과학회(AAP) 영유아 영양 안내<br>' +
      '· 재료별 조리법 — 질병관리청 「이유식 만들고 보관하는 방법」(육류·생선·달걀 충분히 익히기), 식약처 식중독 예방 수칙<br>' +
      '· 옥살산 데치기(Chai &amp; Liebman, 2005), 찌기 비타민 C 보존(Yuan et al., 2009; Lee et al., 2017), 콩류 렉틴 불활성화(BfR·EFSA)<br><br>' +
      '이 가이드는 일반적인 육아 정보이며 의료적 진단·처방을 대신하지 않아요. 아기의 상태에 따른 판단은 소아청소년과 선생님과 상의해 주세요.</div></div>';
    return html;
  }

  /* ================= 탭 4: 안전 ================= */
  function renderSafe() {
    let html = '<div class="card" style="background:linear-gradient(150deg,#fff,#FFF5F1);border-color:#F6DDD3">' +
      '<div class="sec-title"><span class="em">🚨</span>알레르기 & 금지 음식</div>' +
      '<div class="sub">예전에는 “달걀은 돌 이후, 땅콩은 세 돌 이후”라고 미뤘지만, 지금은 정반대예요. <b>미루지 말고, 이르게, 꾸준히.</b></div></div>';

    html += '<div class="card">' +
      '<div class="sec-title"><span class="em">🔄</span>달라진 것</div>' +
      '<table class="tbl"><tr><th></th><th>예전</th><th>지금</th></tr>' +
      '<tr><td>시작</td><td>돌 이후, 늦게</td><td>적응되면 바로, 돌 전까지</td></tr>' +
      '<tr><td>달걀·땅콩</td><td>맨 마지막</td><td>이르게 (7개월 전)</td></tr>' +
      '<tr><td>통과 후</td><td>가끔</td><td><b>주 1~2회 계속</b></td></tr>' +
      '<tr><td>피부 테스트</td><td>피부에 먼저</td><td>하지 않음</td></tr></table>' +
      '<div class="callout sage"><b>핵심 6가지</b><br>① 6개월 무렵, 준비 신호가 보일 때 시작<br>② 한 끼에 새 알레르기 식품은 <b>딱 하나</b><br>③ 완숙 달걀·땅콩은 이르게<br>④ 나머지 주요 식품도 돌 전까지 하나씩<br>⑤ 통과한 식품은 주 1~2회 계속<br>⑥ 한 식품에 반응이 있어도 나머지는 계속 진행</div>' +
      '<div class="sub">근거: 질병관리청(알레르기 예방을 위한 지연은 권장하지 않음), 대한소아청소년과학회(4~6개월 이후 도입이 알레르기를 예방한다는 증거 없음), 국제 지침(LEAP 등)의 조기 도입 권고.</div>' +
    '</div>';

    html += '<div class="card">' +
      '<div class="sec-title"><span class="em">🧪</span>집에서 하는 테스트 5단계</div>' +
      '<table class="tbl"><tr><th>단계</th><th>하는 일</th></tr>' +
      '<tr><td>① 첫 맛보기</td><td>이미 잘 먹는 죽에 <b>아주 소량</b>(티스푼 끝에 묻을 만큼)만 섞어요</td></tr>' +
      '<tr><td>② 지켜보기</td><td>먹인 뒤 <b>최소 2시간</b> 곁에서 피부·호흡·컨디션 확인</td></tr>' +
      '<tr><td>③ 양 늘리기</td><td>반응이 없으면 다음 날부터 조금씩 늘려요</td></tr>' +
      '<tr><td>④ 확인</td><td>2~3일 문제없으면 ‘통과’</td></tr>' +
      '<tr><td>⑤ 계속</td><td>통과 후 <b>주 1~2회</b> 식단에 넣기</td></tr></table>' +
      '<div class="callout sage"><b>관찰 기간</b> — 새 식품을 시작한 뒤 <b>3~7일</b>은 같은 식품을 조금씩 주며 반응을 봐요. 질병관리청 기준은 3~7일, 아이사랑은 초기 4일·8개월 이후 2~3일 간격을 안내해요. 아이가 잘 먹고 반응이 없으면 간격을 조금 당겨도 괜찮아요.</div>' +
      '<div class="callout butter"><b>언제?</b> 평일 오전, 아기가 아프지 않고 컨디션 좋은 날. 예방접종 당일과 다음 날은 피하세요. 주말·공휴일 전날도 피하면 좋아요 — 스케줄 탭의 토글이 자동으로 미뤄 줘요.</div>' +
      '<div class="sub"><b>식품별 요령</b><br>🥚 달걀 — 완숙으로. 흰자·노른자를 함께 테스트해요.<br>🌾 밀 — 밀가루를 물에 풀어 충분히 익혀 소량부터.<br>🥜 땅콩 — 무가당·무염 땅콩버터를 묽게 풀어서. 통땅콩 금지.<br>🫘 두부·콩 — 데쳐 으깨서 소량.<br>🐟 생선 — 완전히 익혀 가시 확인.<br>🥛 유제품 — 요거트·치즈는 소량, 마시는 우유는 12개월 이후.</div>' +
    '</div>';

    html += '<div class="card">' +
      '<div class="sec-title"><span class="em">🚦</span>반응 신호등</div>' +
      '<div class="light g"><div class="lh">🟢 초록 — 지켜보기</div><p>입 주변만 살짝 빨개지고 다른 증상이 없어요. 음식이 피부에 닿아 생긴 자극일 수 있어요. 사진을 찍어 두고, 다음에 다시 시도해 보세요. 두 번째에 몸까지 번지면 진료를 받아요.</p></div>' +
      '<div class="light y"><div class="lh">🟡 노랑 — 중단하고 소아과 상담</div><p>얼굴·몸에 두드러기, 눈·입술이 조금 붓기, 구토 1~2회, 설사. 먹이던 것을 멈추고 사진과 시간·양을 기록해 진료받으세요. 다시 먹이기 전에 꼭 상담해요.<br>먹고 1~4시간 뒤 반복 구토·축 처짐도 노랑 — 지연형일 수 있어 바로 진료.</p></div>' +
      '<div class="light r"><div class="lh">🔴 빨강 — 즉시 119</div><p>숨쉬기 힘들어함·쌕쌕거림·심한 기침, 얼굴·입술이 급격히 붓기, 창백하고 축 늘어짐, 의식이 흐려짐. 아나필락시스일 수 있어요. 119에 연락하고 아이를 눕혀 다리를 살짝 올려 주세요.</p></div>' +
      '<div class="callout rose">반응이 나면 <b>피부 사진 + 먹은 음식·양·시간</b>을 남겨 두세요. 진료 때 가장 큰 도움이 돼요.</div>' +
    '</div>';

    html += '<div class="card">' +
      '<div class="sec-title"><span class="em">⛔</span>첫돌 전 절대 피할 것</div>' +
      FORBIDDEN.map(f => '<div class="forbid"><span class="em">' + f.em + '</span><span class="tx"><b>' + esc(f.t) + '</b>' + esc(f.d) + '</span></div>').join('') +
    '</div>';

    html += '<div class="card">' +
      '<div class="sec-title"><span class="em">😮</span>질식 위험 — 모양을 바꿔 주세요</div>' +
      CHOKING.map(f => '<div class="forbid"><span class="em">' + f.em + '</span><span class="tx"><b>' + esc(f.t) + '</b>' + esc(f.d) + '</span></div>').join('') +
      '<div class="callout butter">아기는 <b>앉은 자세</b>에서, 어른이 지켜보는 가운데 먹여요. 먹는 중에는 웃기거나 재우지 말고, 20~30분을 넘기면 정리해 주세요.</div>' +
    '</div>';

    html += '<div class="card">' +
      '<div class="sec-title"><span class="em">🏥</span>먼저 상담하고 시작할 아기</div>' +
      '<ul style="padding-left:18px">' +
      '<li>넓은 부위에 반복되는 <b>심한 아토피</b>가 있어요</li>' +
      '<li>이미 다른 음식에 <b>알레르기 반응</b>을 보인 적이 있어요</li>' +
      '<li>형제·부모에게 <b>심한 알레르기 병력</b>이 있어요</li></ul>' +
      '<p class="sub" style="margin-top:8px">이 경우가 오히려 <b>조기 도입이 중요한 그룹</b>이에요. 미루라는 뜻이 아니라, 안전한 방법(필요하면 병원에서 첫 시도)으로 이르게 시작하자는 의미예요.</p>' +
      '<div class="callout rose">응급 상황이 의심되면 망설이지 말고 <b>119</b>. 가까운 응급실과 소아청소년과 번호를 미리 저장해 두면 마음이 놓여요.</div>' +
    '</div>';

    html += '<div class="footnote">이 화면의 내용은 일반적인 안내이며, 아이의 상태에 따른 진단·치료는 의료진의 판단이 우선이에요.</div>';
    return html;
  }

  /* ================= 탭: 달력 ================= */
  function shiftYm(ym, n) {
    const p = ym.split('-').map(Number);
    const d = new Date(p[0], p[1] - 1 + n, 1, 12);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  function calView() {
    const today = parseD(ymd(new Date()));
    const todayKey = ymd(today);
    const ym = /^\d{4}-\d{2}$/.test(state.calYm || '') ? state.calYm : todayKey.slice(0, 7);
    const sel = /^\d{4}-\d{2}-\d{2}$/.test(state.calSel || '') ? state.calSel : todayKey;
    return { today, todayKey, ym, sel };
  }

  function renderCalendar() {
    const { todayKey, ym, sel } = calView();
    const Y = Number(ym.slice(0, 4)), M = Number(ym.slice(5, 7));
    const start = parseD(state.start);
    const lead = new Date(Y, M - 1, 1, 12).getDay();
    const lastDay = new Date(Y, M, 0, 12).getDate();

    /* 이 달 기록 요약 */
    let doneCnt = 0, custCnt = 0, editCnt = 0;
    for (let d = 1; d <= lastDay; d++) {
      const dk = ym + '-' + String(d).padStart(2, '0');
      if (dayLog(dk).done) doneCnt++;
      custCnt += customOf(dk).length;
      if (actualMenu(dk)) editCnt++;
    }

    /* 날짜 칸 */
    let cells = '';
    for (let i = 0; i < lead; i++) cells += '<div class="cal-c out" aria-hidden="true"></div>';
    for (let d = 1; d <= lastDay; d++) {
      const dt = new Date(Y, M - 1, d, 12);
      const dk = ymd(dt);
      const dn = diffD(dt, start) + 1;
      const lg = dayLog(dk);
      const cnt = customOf(dk).length;
      const edited = !!actualMenu(dk);
      const cls = ['cal-c'];
      if (dk === todayKey) cls.push('today');
      if (dk === sel) cls.push('sel');
      if (lg.done) cls.push('done');
      const dnTxt = dn >= 1 && dn <= 240 ? 'D+' + dn : '';
      cells += '<button class="' + cls.join(' ') + '" data-act="cal-sel" data-dkey="' + dk + '" aria-label="' + fmtKo(dt) + (lg.done ? ' 먹였어요' : '') + '">' +
        '<span class="cal-d">' + d + '</span>' +
        '<span class="cal-i">' + dnTxt + '</span>' +
        '<span class="cal-dt">' + (lg.done ? '<i class="d1"></i>' : '') + (cnt ? '<i class="d2"></i>' : '') + (edited ? '<i class="d3"></i>' : '') + '</span>' +
        '</button>';
    }

    let html = '<div class="card cal-card">' +
      '<div class="cal-head">' +
        '<button class="cal-arrow" data-act="cal-prev" aria-label="이전 달">‹</button>' +
        '<div class="cal-title">' + Y + '년 ' + M + '월<small>' + (doneCnt ? '먹였어요 ' + doneCnt + '일' : '아직 기록 전') + (custCnt ? ' · 추가 ' + custCnt + '개' : '') + (editCnt ? ' · 수정 ' + editCnt + '일' : '') + '</small></div>' +
        '<button class="cal-arrow" data-act="cal-next" aria-label="다음 달">›</button>' +
        '<button class="cal-today-btn" data-act="cal-today">오늘</button>' +
      '</div>' +
      '<div class="cal-wd">' + WD.map((w, i) => '<span class="' + (i === 0 ? 'sun' : i === 6 ? 'sat' : '') + '">' + w + '</span>').join('') + '</div>' +
      '<div class="cal-grid">' + cells + '</div>' +
      '<div class="cal-legend"><span><i class="d1"></i>먹였어요</span><span><i class="d2"></i>추가로 먹인 것</span><span><i class="d3"></i>실제 식단 수정</span><span>D+ 일차</span></div>' +
      '</div>';

    html += renderCalDetail(sel);
    html += '<div class="footnote">날짜를 누르면 그날 먹인 이유식과 직접 추가한 음식이 보여요. 모든 기록은 오늘·재료 탭과 같은 곳에 저장돼요.</div>';
    return html;
  }

  function renderCalDetail(sel) {
    const dt = parseD(sel);
    const start = parseD(state.start);
    const dn = diffD(dt, start) + 1;
    const plan = getPlan();
    const day = dn >= 1 && dn <= plan.length ? plan[dn - 1] : null;
    const lg = dayLog(sel);
    const todayKey = ymd(new Date());

    const head = '<div class="cd-head">' +
      '<div><div class="cd-date">' + esc(fmtKo(dt)) + (sel === todayKey ? ' <span class="cd-now">오늘</span>' : '') + '</div>' +
      '<div class="cd-dn">' + (dn >= 1 ? 'D+' + dn : 'D-' + (1 - dn)) + (day ? ' · ' + esc(day.st.short) : '') + '</div></div>' +
      '</div>';

    let html = '<div class="card cal-detail" id="calDetail">' + head;

    if (!day) {
      if (dn < 1) {
        html += '<div class="callout peach" style="margin-top:10px"><b>이유식 시작 전이에요</b><br>' +
          esc(fmtKo(start)) + '부터 시작해요. ' + (1 - dn) + '일 남았어요.</div>' +
          '<div class="sub" style="margin-top:8px">시작일을 바꾸려면 오늘 탭의 ⚙️ 시작일·아기 설정에서 고를 수 있어요.</div>';
        return html + '</div>';
      }
      html += '<div class="callout sage" style="margin-top:10px"><b>240일 여정이 끝난 날이에요</b><br>이제는 가족 식사로 넘어갈 때예요.</div>';
      html += renderCalCustom(sel, true);
      return html + '</div>';
    }

    const food = day.food;
    html += '<div class="cd-new">' +
      '<span class="fi">' + (food ? food.emoji : '🔁') + '</span>' +
      '<span class="nm">' + (food ? esc(short(food.name)) : '먹던 재료로 복습') + '</span>' +
      (food && day.test === 'allergy' ? '<span class="badge rose">알레르기 테스트</span>' :
       food && day.test === 'watch' ? '<span class="badge butter">관찰 필요</span>' :
       food ? '<span class="badge">새 재료</span>' : '<span class="badge grey">복습일</span>') +
      '</div>' +
      cookLine(food) +
      menuBlock(day, day.dkey) +
      '<div class="today-grid" style="margin-top:9px">' +
        '<div class="mini"><div class="k">한 끼 양</div><div class="v">' + esc(day.amountShort || day.amount) + '</div></div>' +
        '<div class="mini"><div class="k">횟수·시간</div><div class="v">' + esc(day.meals) + '<br><small>' + esc(day.time) + '</small></div></div>' +
      '</div>' +
      '<div class="checkrow' + (lg.done ? ' done' : '') + '" data-act="toggle-day" data-dkey="' + sel + '" style="margin-top:11px">' +
        '<span class="cbox">' + (lg.done ? '✓' : '') + '</span>' +
        '<span class="t">이 날 먹였어요<small>' + (lg.done ? '기록됨 · 고치려면 다시 눌러요' : '눌러서 완료 체크 (날짜별로 저장돼요)') + '</small></span>' +
      '</div>' +
      '<div class="field"><label>먹인 양</label>' +
        '<input type="text" data-act="day-amount" data-dkey="' + sel + '" placeholder="예: 30g 중 20g" value="' + esc(lg.amount || '') + '"></div>' +
      '<div class="field"><label>반응·메모</label>' +
        '<input type="text" data-act="day-note" data-dkey="' + sel + '" placeholder="예: 잘 먹음 / 입 주변이 살짝 붉었다가 사라짐" value="' + esc(lg.note || '') + '"></div>';

    html += renderCalCustom(sel, false);
    return html + '</div>';
  }

  function renderCalCustom(sel, quiet) {
    const arr = customOf(sel);
    return '<div class="divider"></div>' +
      '<div class="sec-title" style="font-size:13px;margin-bottom:8px"><span class="em">🥄</span>추가로 이것도 먹였어요!<span class="hint">자동 저장</span></div>' +
      customAddBox(sel) +
      (arr.length ? customItems(sel)
        : '<div class="cempty">' + (quiet ? '이 날 기록은 아직 없어요.' : '가이드에 없는 간식·시판 이유식도 여기에 적어 두세요.') + '</div>');
  }

  /* ================= 렌더 ================= */
  const el = id => document.getElementById(id);
  function render() {
    const { idx } = todayInfo();

    el('t-today').innerHTML = renderToday();
    el('t-cal').innerHTML = renderCalendar();
    el('t-food').innerHTML = renderFoods();
    el('t-guide').innerHTML = renderGuide();
    el('t-safe').innerHTML = renderSafe();

    const chip = el('chipD');
    if (idx >= 1) { chip.textContent = 'D+' + idx; chip.className = 'dchip'; }
    else { chip.textContent = 'D-' + (1 - idx); chip.className = 'dchip pre'; }

    const title = el('title');
    title.innerHTML = (state.name ? esc(state.name) + '의 이유식' : '이유식 가이드북') + '<small>2026 최신판 · 하루 한 끼씩</small>';

    document.querySelectorAll('.nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === state.tab));
    ['today', 'cal', 'food', 'guide', 'safe'].forEach(t => el('tab-' + t).classList.toggle('on', t === state.tab));
  }

  function rerender() {
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
  }

  function toast(msg) {
    const t = el('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._tm);
    t._tm = setTimeout(() => t.classList.remove('show'), 1800);
  }

  /* ================= 이벤트 ================= */
  document.addEventListener('click', e => {
    const nav = e.target.closest('.nav button');
    if (nav) {
      state.tab = nav.dataset.tab;
      save();
      window.scrollTo({ top: 0, behavior: 'auto' });
      render();
      return;
    }

    const a = e.target.closest('[data-act]');
    if (!a) {
      // 재료 카드 아무 곳이나 눌러도 펼치기
      const f = e.target.closest('.food');
      if (f && !e.target.closest('button,input,textarea')) { f.classList.toggle('open'); }
      return;
    }
    const act = a.dataset.act;

    if (act === 'cal-sel') {
      state.calSel = a.dataset.dkey;
      state.calYm = a.dataset.dkey.slice(0, 7);
      save(); rerender();
      const dd = el('calDetail');
      if (dd) {
        const r = dd.getBoundingClientRect();
        if (r.top > window.innerHeight - 240) {
          window.scrollTo({ top: Math.max(0, window.scrollY + r.top - 110), behavior: 'smooth' });
        }
      }
      return;
    }
    if (act === 'cal-prev' || act === 'cal-next') {
      const { ym, sel } = calView();
      const nym = shiftYm(ym, act === 'cal-next' ? 1 : -1);
      state.calYm = nym;
      if (sel.slice(0, 7) !== nym) {
        const p = nym.split('-').map(Number);
        const lastDay = new Date(p[0], p[1], 0, 12).getDate();
        state.calSel = nym + '-' + String(Math.min(Number(sel.slice(8, 10)) || 1, lastDay)).padStart(2, '0');
      }
      save(); rerender(); return;
    }
    if (act === 'cal-today') {
      const t = ymd(new Date());
      state.calYm = t.slice(0, 7); state.calSel = t;
      save(); rerender(); return;
    }
    if (act === 'toggle-phase') {
      const k = 'ph-' + a.dataset.phase;
      state.open[k] = !state.open[k];
      save(); rerender(); return;
    }
    if (act === 'toggle-week') {
      const k = a.dataset.week;
      state.open[k] = !state.open[k];
      save(); rerender(); return;
    }
    if (act === 'toggle-daycard') {
      const card = a.closest('.day');
      card.classList.toggle('open');
      return;
    }
    if (act === 'toggle-day') {
      e.stopPropagation();
      const dk = a.dataset.dkey;
      const cur = state.days[dk] || {};
      if (cur.done) { delete cur.done; } else { cur.done = 1; }
      state.days[dk] = cur;
      save(); rerender();
      if (cur.done) toast('기록 완료 ✓');
      return;
    }
    if (act === 'menu-edit') {
      const dk = a.dataset.dkey;
      menuEdit[dk] = true;
      delete menuDraft[dk];
      rerender();
      focusMenuInput(dk);
      return;
    }
    if (act === 'menu-cancel') {
      const dk = a.dataset.dkey;
      delete menuEdit[dk]; delete menuDraft[dk];
      rerender(); return;
    }
    if (act === 'menu-save') {
      const dk = a.dataset.dkey;
      const ta = a.closest('.mrow') && a.closest('.mrow').querySelector('.minput');
      const v = normMenu(ta ? ta.value : (menuDraft[dk] || '')).slice(0, 200);
      const day = planByDkey(dk);
      const rec = state.days[dk] || {};
      if (!v || (day && v === normMenu(day.menu))) {
        delete rec.menu;
        if (!rec.done && !rec.note && !rec.amount) delete state.days[dk];
        else state.days[dk] = rec;
        save(true); delete menuEdit[dk]; delete menuDraft[dk]; rerender();
        toast(v ? '추천 식단과 같아서 원래대로 두었어요' : '내용이 비어 있어 원래대로 두었어요');
        return;
      }
      rec.menu = v;
      state.days[dk] = rec;
      save(true); delete menuEdit[dk]; delete menuDraft[dk]; rerender();
      toast('실제 먹인 식단으로 저장했어요 ✓');
      return;
    }
    if (act === 'menu-reset') {
      const dk = a.dataset.dkey;
      const rec = state.days[dk] || {};
      delete rec.menu;
      if (!rec.done && !rec.note && !rec.amount) delete state.days[dk];
      else state.days[dk] = rec;
      delete menuEdit[dk]; delete menuDraft[dk];
      save(true); rerender();
      toast('추천 식단으로 되돌렸어요');
      return;
    }
    if (act === 'custom-react') {
      const was = a.classList.contains('on');
      a.parentNode.querySelectorAll('.rc').forEach(b => b.classList.remove('on'));
      if (!was) a.classList.add('on');
      return;
    }
    if (act === 'custom-add') {
      const box = a.closest('.addwrap');
      const inp = box && box.querySelector('.cinput');
      const nm = (inp ? inp.value : '').replace(/\s+/g, ' ').trim().slice(0, 40);
      if (!nm) { if (inp) inp.focus(); toast('먹인 음식 이름을 적어 주세요'); return; }
      const on = box.querySelector('.rc.on');
      const memo = box.querySelector('.cmemo');
      const dk = a.dataset.dkey;
      const arr = state.custom[dk] || (state.custom[dk] = []);
      arr.push({
        id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        n: nm, r: on ? on.dataset.v : '', m: memo ? memo.value.replace(/\s+/g, ' ').trim().slice(0, 80) : '', t: Date.now()
      });
      save(true); rerender();
      toast('「' + nm + '」 기록했어요' + (dk === ymd(new Date()) ? '' : ' · ' + fmtMD(parseD(dk))));
      return;
    }
    if (act === 'custom-del') {
      const dk = a.dataset.dkey, arr = state.custom[dk] || [];
      const i = arr.findIndex(x => String(x.id) === a.dataset.id);
      if (i < 0) return;
      arr.splice(i, 1);
      if (!arr.length) delete state.custom[dk];
      save(true); rerender(); toast('지웠어요');
      return;
    }
    if (act === 'fstate') {
      const id = a.dataset.fid, s = a.dataset.s;
      const rec = state.foods[id] || {};
      if ((rec.s || '') === s) { delete rec.s; } else { rec.s = s; }
      if (rec.s && !rec.date) rec.date = ymd(new Date());
      state.foods[id] = rec;
      save(); rerender(); return;
    }
    if (act === 'toggle-food') {
      const f = a.closest('.food');
      f.classList.toggle('open');
      return;
    }
    if (act === 'fstate-filter') { foodFilter.state = a.dataset.v; rerender(); return; }
    if (act === 'fcat') { foodFilter.cat = a.dataset.v; rerender(); return; }
    if (act === 'fcook') { foodFilter.cook = a.dataset.v; rerender(); return; }
    if (act === 'chk') {
      const id = a.dataset.id;
      state.checks[id] = !state.checks[id];
      save(); rerender(); return;
    }
  });

  document.addEventListener('input', e => {
    if (e.target.id === 'foodSearch') {
      foodFilter.q = e.target.value;
      const pos = window.scrollY;
      const v = e.target.value;
      render();
      const s2 = el('foodSearch');
      if (s2) { s2.focus(); s2.setSelectionRange(v.length, v.length); }
      window.scrollTo(0, pos);
      return;
    }
    if (e.target.id === 'inpName') {
      state.name = e.target.value.slice(0, 12);
      save();
      el('title').innerHTML = (state.name ? esc(state.name) + '의 이유식' : '이유식 가이드북') + '<small>2026 최신판 · 하루 한 끼씩</small>';
      return;
    }
    const a = e.target.closest('[data-act]');
    if (!a) return;
    const act = a.dataset.act;

    if (act === 'menu-input') {
      menuDraft[a.dataset.dkey] = a.value;
      return;
    }
    if (act === 'day-note' || act === 'day-amount') {
      const dk = a.dataset.dkey;
      const rec = state.days[dk] || {};
      rec[act === 'day-note' ? 'note' : 'amount'] = a.value;
      state.days[dk] = rec;
      save();
      return;
    }
    if (act === 'food-note' || act === 'food-date') {
      const id = a.dataset.fid;
      const rec = state.foods[id] || {};
      rec[act === 'food-note' ? 'note' : 'date'] = a.value;
      state.foods[id] = rec;
      save();
      return;
    }
  });

  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'inpStart') {
      if (!t.value) return;
      state.start = t.value;
      planCache = { key: '', data: null };
      save(true); render();
      toast(fmtKo(parseD(state.start)) + ' 기준으로 다시 계산했어요');
      return;
    }
    if (t.id === 'inpAvoid') { state.avoid = t.checked; planCache = { key: '', data: null }; save(true); render(); toast(state.avoid ? '주말·공휴일은 쉬어 갈게요' : '매일 새 재료로 진행할게요'); return; }
    if (t.id === 'inpMilk') { state.milk = t.value; save(true); return; }
    if (t.id === 'inpStyle') { state.style = t.value; save(true); render(); return; }
    if (t.id === 'inpStart') return;
  });

  // 직접 추가 입력칸에서 Enter → 추가
  document.addEventListener('keydown', e => {
    if (e.target.classList && e.target.classList.contains('minput')) {
      const dk = e.target.dataset.dkey;
      if (e.key === 'Escape') { e.preventDefault(); delete menuEdit[dk]; delete menuDraft[dk]; rerender(); return; }
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        const btn = document.querySelector('[data-act="menu-save"][data-dkey="' + dk + '"]');
        if (btn) btn.click();
        return;
      }
    }
    if (e.key !== 'Enter' || !e.target.classList || !e.target.classList.contains('cinput')) return;
    e.preventDefault();
    const box = e.target.closest('.addwrap');
    const btn = box && box.querySelector('[data-act="custom-add"]');
    if (btn) btn.click();
  });

  // 설정 아코디언 열림 저장
  document.addEventListener('toggle', e => {
    if (e.target.id === 'setupBox') { state.open.setup = e.target.open; save(); }
  }, true);

  /* 시작 */
  render();
  window.__weaning = { get state() { return state; }, get plan() { return getPlan(); }, render, save };
})();
