/**
 * Google Sheets vocabulary loader for BINGO 3D Online.
 *
 * Loading priority:
 * 1. Authenticated `gsheets` CLI (reads user's private Google Sheet directly without making it public).
 * 2. Public Google Sheets GViz endpoint (if a public sheet URL/ID is configured when deployed standalone).
 * 3. Built-in 110 Thai + 110 English elementary vocabulary fallback.
 */

const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

const DEFAULT_SPREADSHEET_ID =
  process.env.GOOGLE_SHEET_ID || '1Xg0o5PWx3IZIxCbXvIn-anwFNNkIyM0Q1EsG6KVfqsU';

const CACHE_TTL_MS = 25 * 1000;

const FALLBACK_TABS = {
  ภาษาไทย: [
    ['แมว', 'สัตว์'], ['หมา', 'สัตว์'], ['ช้าง', 'สัตว์'], ['สิงโต', 'สัตว์'], ['เสือ', 'สัตว์'],
    ['กระต่าย', 'สัตว์'], ['ปลา', 'สัตว์'], ['นก', 'สัตว์'], ['เป็ด', 'สัตว์'], ['ไก่', 'สัตว์'],
    ['เต่า', 'สัตว์'], ['กบ', 'สัตว์'], ['ลิง', 'สัตว์'], ['ม้า', 'สัตว์'], ['วัว', 'สัตว์'],
    ['หมู', 'สัตว์'], ['แพะ', 'สัตว์'], ['แกะ', 'สัตว์'], ['หมี', 'สัตว์'], ['ยีราฟ', 'สัตว์'],
    ['ม้าลาย', 'สัตว์'], ['โลมา', 'สัตว์'], ['วาฬ', 'สัตว์'], ['ผีเสื้อ', 'สัตว์'], ['ผึ้ง', 'สัตว์'],
    ['แอปเปิล', 'ผลไม้'], ['กล้วย', 'ผลไม้'], ['ส้ม', 'ผลไม้'], ['มะม่วง', 'ผลไม้'], ['แตงโม', 'ผลไม้'],
    ['องุ่น', 'ผลไม้'], ['สับปะรด', 'ผลไม้'], ['มะละกอ', 'ผลไม้'], ['ทุเรียน', 'ผลไม้'], ['เงาะ', 'ผลไม้'],
    ['มังคุด', 'ผลไม้'], ['มะพร้าว', 'ผลไม้'], ['สตรอว์เบอร์รี', 'ผลไม้'], ['เชอร์รี', 'ผลไม้'], ['ชมพู่', 'ผลไม้'],
    ['ข้าวผัด', 'อาหาร'], ['ไข่เจียว', 'อาหาร'], ['ก๋วยเตี๋ยว', 'อาหาร'], ['ขนมปัง', 'อาหาร'], ['ไอศกรีม', 'อาหาร'],
    ['เค้ก', 'อาหาร'], ['พิซซ่า', 'อาหาร'], ['นมสด', 'อาหาร'], ['น้ำส้ม', 'อาหาร'], ['ลูกอม', 'อาหาร'],
    ['ดินสอ', 'อุปกรณ์การเรียน'], ['ยางลบ', 'อุปกรณ์การเรียน'], ['ไม้บรรทัด', 'อุปกรณ์การเรียน'], ['สมุด', 'อุปกรณ์การเรียน'], ['หนังสือ', 'อุปกรณ์การเรียน'],
    ['ปากกา', 'อุปกรณ์การเรียน'], ['สีเทียน', 'อุปกรณ์การเรียน'], ['กรรไกร', 'อุปกรณ์การเรียน'], ['กระเป๋า', 'อุปกรณ์การเรียน'], ['โต๊ะ', 'ของใช้'],
    ['เก้าอี้', 'ของใช้'], ['นาฬิกา', 'ของใช้'], ['ร่ม', 'ของใช้'], ['แก้วน้ำ', 'ของใช้'], ['ช้อน', 'ของใช้'],
    ['ส้อม', 'ของใช้'], ['จาน', 'ของใช้'], ['หมอน', 'ของใช้'], ['ผ้าห่ม', 'ของใช้'], ['แปรงสีฟัน', 'ของใช้'],
    ['สบู่', 'ของใช้'], ['รองเท้า', 'ของใช้'], ['หมวก', 'ของใช้'], ['แว่นตา', 'ของใช้'], ['ลูกบอล', 'ของเล่น'],
    ['ดวงอาทิตย์', 'ธรรมชาติ'], ['ดวงจันทร์', 'ธรรมชาติ'], ['ดาว', 'ธรรมชาติ'], ['ก้อนเมฆ', 'ธรรมชาติ'], ['สายรุ้ง', 'ธรรมชาติ'],
    ['ฝน', 'ธรรมชาติ'], ['ต้นไม้', 'ธรรมชาติ'], ['ดอกไม้', 'ธรรมชาติ'], ['ภูเขา', 'ธรรมชาติ'], ['ทะเล', 'ธรรมชาติ'],
    ['แม่น้ำ', 'ธรรมชาติ'], ['น้ำตก', 'ธรรมชาติ'], ['ใบไม้', 'ธรรมชาติ'], ['ลม', 'ธรรมชาติ'], ['หิมะ', 'ธรรมชาติ'],
    ['บ้าน', 'สถานที่'], ['โรงเรียน', 'สถานที่'], ['ตลาด', 'สถานที่'], ['วัด', 'สถานที่'], ['สวนสัตว์', 'สถานที่'],
    ['โรงพยาบาล', 'สถานที่'], ['สนามเด็กเล่น', 'สถานที่'], ['รถยนต์', 'ยานพาหนะ'], ['รถไฟ', 'ยานพาหนะ'], ['เครื่องบิน', 'ยานพาหนะ'],
    ['เรือ', 'ยานพาหนะ'], ['จักรยาน', 'ยานพาหนะ'], ['รถเมล์', 'ยานพาหนะ'], ['จรวด', 'ยานพาหนะ'], ['คุณครู', 'อาชีพ'],
    ['คุณหมอ', 'อาชีพ'], ['ตำรวจ', 'อาชีพ'], ['พยาบาล', 'อาชีพ'], ['ชาวนา', 'อาชีพ'], ['พ่อครัว', 'อาชีพ'],
  ],
  English: [
    ['Cat', 'แมว'], ['Dog', 'สุนัข'], ['Bird', 'นก'], ['Fish', 'ปลา'], ['Duck', 'เป็ด'],
    ['Pig', 'หมู'], ['Cow', 'วัว'], ['Lion', 'สิงโต'], ['Tiger', 'เสือ'], ['Bear', 'หมี'],
    ['Frog', 'กบ'], ['Bee', 'ผึ้ง'], ['Ant', 'มด'], ['Monkey', 'ลิง'], ['Rabbit', 'กระต่าย'],
    ['Turtle', 'เต่า'], ['Horse', 'ม้า'], ['Sheep', 'แกะ'], ['Goat', 'แพะ'], ['Snake', 'งู'],
    ['Panda', 'แพนด้า'], ['Zebra', 'ม้าลาย'], ['Whale', 'วาฬ'], ['Shark', 'ฉลาม'], ['Elephant', 'ช้าง'],
    ['Apple', 'แอปเปิล'], ['Banana', 'กล้วย'], ['Orange', 'ส้ม'], ['Mango', 'มะม่วง'], ['Grape', 'องุ่น'],
    ['Melon', 'เมลอน'], ['Lemon', 'มะนาว'], ['Peach', 'ลูกพีช'], ['Cherry', 'เชอร์รี'], ['Pear', 'ลูกแพร์'],
    ['Rice', 'ข้าว'], ['Egg', 'ไข่'], ['Bread', 'ขนมปัง'], ['Cake', 'เค้ก'], ['Milk', 'นม'],
    ['Water', 'น้ำ'], ['Juice', 'น้ำผลไม้'], ['Pizza', 'พิซซ่า'], ['Candy', 'ลูกอม'], ['Cookie', 'คุกกี้'],
    ['Cheese', 'ชีส'], ['Soup', 'ซุป'], ['Salad', 'สลัด'], ['Ice cream', 'ไอศกรีม'], ['Honey', 'น้ำผึ้ง'],
    ['Book', 'หนังสือ'], ['Pen', 'ปากกา'], ['Pencil', 'ดินสอ'], ['Ruler', 'ไม้บรรทัด'], ['Eraser', 'ยางลบ'],
    ['Bag', 'กระเป๋า'], ['Desk', 'โต๊ะเรียน'], ['Chair', 'เก้าอี้'], ['Paper', 'กระดาษ'], ['Crayon', 'สีเทียน'],
    ['Clock', 'นาฬิกา'], ['Cup', 'ถ้วย'], ['Spoon', 'ช้อน'], ['Fork', 'ส้อม'], ['Plate', 'จาน'],
    ['Bed', 'เตียง'], ['Lamp', 'โคมไฟ'], ['Door', 'ประตู'], ['Window', 'หน้าต่าง'], ['Key', 'กุญแจ'],
    ['Hat', 'หมวก'], ['Shoe', 'รองเท้า'], ['Sock', 'ถุงเท้า'], ['Umbrella', 'ร่ม'], ['Ball', 'ลูกบอล'],
    ['Sun', 'ดวงอาทิตย์'], ['Moon', 'ดวงจันทร์'], ['Star', 'ดาว'], ['Cloud', 'ก้อนเมฆ'], ['Rain', 'ฝน'],
    ['Wind', 'ลม'], ['Snow', 'หิมะ'], ['Rainbow', 'สายรุ้ง'], ['Tree', 'ต้นไม้'], ['Flower', 'ดอกไม้'],
    ['Leaf', 'ใบไม้'], ['Grass', 'หญ้า'], ['River', 'แม่น้ำ'], ['Sea', 'ทะเล'], ['Mountain', 'ภูเขา'],
    ['House', 'บ้าน'], ['School', 'โรงเรียน'], ['Park', 'สวนสาธารณะ'], ['Zoo', 'สวนสัตว์'], ['Shop', 'ร้านค้า'],
    ['Farm', 'ฟาร์ม'], ['Beach', 'ชายหาด'], ['Car', 'รถยนต์'], ['Bus', 'รถบัส'], ['Train', 'รถไฟ'],
    ['Bike', 'จักรยาน'], ['Boat', 'เรือ'], ['Plane', 'เครื่องบิน'], ['Rocket', 'จรวด'], ['Teacher', 'คุณครู'],
    ['Doctor', 'คุณหมอ'], ['Nurse', 'พยาบาล'], ['Police', 'ตำรวจ'], ['Farmer', 'ชาวนา'], ['Chef', 'พ่อครัว'],
  ],
};

const HEADER_LABELS = new Set([
  'คำศัพท์',
  'word',
  'words',
  'vocab',
  'vocabulary',
  'item',
  'คำ',
  'ชื่อ',
]);

let cache = {
  spreadsheetId: DEFAULT_SPREADSHEET_ID,
  source: 'fallback',
  fetchedAt: 0,
  tabs: buildFallbackTabs(),
};

function normalizeRows(rows) {
  const seen = new Set();
  const items = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row) || row.length === 0) continue;
    const rawWord = String(row[0] ?? '').trim();
    if (!rawWord) continue;
    if (i === 0 && HEADER_LABELS.has(rawWord.toLowerCase())) continue;
    const key = rawWord.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const hint = String(row[1] ?? '').trim();
    items.push({ word: rawWord, hint });
  }
  return items;
}

function buildFallbackTabs() {
  const result = {};
  for (const [tabName, rows] of Object.entries(FALLBACK_TABS)) {
    result[tabName] = normalizeRows(rows);
  }
  return result;
}

function parseGsheetsReadAllOutput(stdout) {
  const tabs = {};
  const sections = stdout.split(/^--- (.+?) ---$/gm);
  // sections = [preamble, tabName1, json1, tabName2, json2, ...]
  for (let i = 1; i < sections.length; i += 2) {
    const tabName = sections[i].trim();
    const rawJson = (sections[i + 1] || '').trim();
    if (!tabName || !rawJson) continue;
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed)) {
        const items = normalizeRows(parsed);
        if (items.length > 0) {
          tabs[tabName] = items;
        }
      }
    } catch {
      // Skip malformed tab section
    }
  }
  return tabs;
}

async function loadViaGsheetsCli(spreadsheetId) {
  const { stdout } = await execFileAsync(
    'gsheets',
    ['readonly', 'read-all', spreadsheetId, '--json'],
    { timeout: 15000, maxBuffer: 5 * 1024 * 1024 }
  );
  const tabs = parseGsheetsReadAllOutput(stdout);
  if (Object.keys(tabs).length === 0) {
    throw new Error('No tabs parsed from gsheets CLI');
  }
  return tabs;
}

async function loadViaPublicGviz(spreadsheetId) {
  // Discover tab names from public htmlview, then fetch each tab via gviz JSON
  const htmlRes = await fetch(
    `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/htmlview`,
    { signal: AbortSignal.timeout(8000) }
  );
  if (!htmlRes.ok) {
    throw new Error(`Sheet htmlview HTTP ${htmlRes.status}`);
  }
  const html = await htmlRes.text();
  const tabNames = [];
  const regex = /items\.push\(\{name:\s*"([^"]+)"/g;
  let match;
  while ((match = regex.exec(html)) !== null) {
    try {
      tabNames.push(JSON.parse(`"${match[1]}"`));
    } catch {
      tabNames.push(match[1]);
    }
  }
  const namesToTry = tabNames.length > 0 ? tabNames : ['ภาษาไทย', 'English'];
  const tabs = {};

  for (const tabName of namesToTry) {
    const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?tqx=out:json&sheet=${encodeURIComponent(tabName)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) continue;
    const text = await res.text();
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end === -1) continue;
    const payload = JSON.parse(text.slice(start, end + 1));
    const rows = (payload?.table?.rows || []).map((r) =>
      (r.c || []).map((cell) => (cell && cell.v != null ? String(cell.v) : ''))
    );
    const items = normalizeRows(rows);
    if (items.length > 0) {
      tabs[tabName] = items;
    }
  }
  if (Object.keys(tabs).length === 0) {
    throw new Error('No tabs loaded from public Google Sheet');
  }
  return tabs;
}

function extractSpreadsheetId(input) {
  if (!input) return DEFAULT_SPREADSHEET_ID;
  const trimmed = String(input).trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match) return match[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return DEFAULT_SPREADSHEET_ID;
}

async function loadVocabularyTabs(forceRefresh = false, customSheetId = null) {
  const spreadsheetId = extractSpreadsheetId(customSheetId || cache.spreadsheetId);
  const isFresh =
    !forceRefresh &&
    cache.spreadsheetId === spreadsheetId &&
    Date.now() - cache.fetchedAt < CACHE_TTL_MS &&
    cache.source !== 'fallback';

  if (isFresh) {
    return cache;
  }

  // 1. Try authenticated gsheets CLI first
  try {
    const tabs = await loadViaGsheetsCli(spreadsheetId);
    cache = {
      spreadsheetId,
      source: 'gsheets-cli',
      fetchedAt: Date.now(),
      tabs,
    };
    return cache;
  } catch (cliErr) {
    // 2. Try public Google Sheets GViz endpoint
    try {
      const tabs = await loadViaPublicGviz(spreadsheetId);
      cache = {
        spreadsheetId,
        source: 'google-public',
        fetchedAt: Date.now(),
        tabs,
      };
      return cache;
    } catch (pubErr) {
      // 3. Keep previous live cache if same sheet, otherwise fallback
      if (cache.spreadsheetId === spreadsheetId && cache.source !== 'fallback') {
        return cache;
      }
      cache = {
        spreadsheetId,
        source: 'fallback',
        fetchedAt: Date.now(),
        tabs: buildFallbackTabs(),
        warning: `ใช้คลังคำศัพท์ตั้งต้นในระบบ (${cliErr.message})`,
      };
      return cache;
    }
  }
}

async function getCategories(forceRefresh = false, customSheetId = null) {
  const data = await loadVocabularyTabs(forceRefresh, customSheetId);
  const sheetTabs = Object.entries(data.tabs).map(([tabName, items]) => ({
    id: `sheet:${tabName}`,
    tabName,
    label: tabName,
    count: items.length,
    ready: items.length >= 75,
  }));

  return {
    spreadsheetId: data.spreadsheetId,
    sheetUrl: `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    source: data.source,
    fetchedAt: data.fetchedAt,
    sheetTabs,
  };
}

async function sample75WordsFromTab(tabName, customSheetId = null) {
  const data = await loadVocabularyTabs(false, customSheetId);
  let items = data.tabs[tabName];
  if (!items) {
    // Try force refresh once in case user just added a brand-new tab
    const refreshed = await loadVocabularyTabs(true, customSheetId);
    items = refreshed.tabs[tabName];
  }
  if (!items || items.length === 0) {
    throw new Error(`ไม่พบแท็บ "${tabName}" ใน Google Sheets`);
  }
  if (items.length < 75) {
    throw new Error(
      `แท็บ "${tabName}" มีคำศัพท์เพียง ${items.length} คำ (ต้องมีอย่างน้อย 75 คำเพื่อสุ่มเล่นรอบละ 75 ตัว)`
    );
  }

  // Fisher-Yates shuffle and take 75 unique words
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, 75).map((item, idx) => ({
    id: `w_${idx}_${item.word}`,
    label: item.word,
    hint: item.hint || '',
    value: item.word,
  }));
}

function getVocabTabsMetaLocal() {
  return Object.entries(cache.tabs).map(([tabName, items]) => ({
    id: `sheet:${tabName}`,
    tabName,
    label: tabName,
    count: items.length,
    ready: items.length >= 75,
  }));
}

async function getVocabTab(tabName) {
  await loadVocabularyTabs(false);
  const target = String(tabName || 'ภาษาไทย').trim();
  const items = cache.tabs[target];
  if (!items) throw new Error(`ไม่พบหมวดคำศัพท์ "${target}"`);
  return { tabName: target, items, count: items.length, tabs: getVocabTabsMetaLocal() };
}

async function addVocabWord({ tabName, word, hint }) {
  await loadVocabularyTabs(false);
  const target = String(tabName || 'ภาษาไทย').trim();
  const cleanWord = String(word || '').trim().slice(0, 40);
  const cleanHint = String(hint || '').trim().slice(0, 40);
  if (!cleanWord) throw new Error('กรุณากรอกคำศัพท์ก่อนกดเพิ่ม');
  const items = cache.tabs[target];
  if (!items) throw new Error(`ไม่พบหมวดคำศัพท์ "${target}"`);
  if (items.some((i) => i.word.toLowerCase() === cleanWord.toLowerCase())) {
    throw new Error(`มีคำศัพท์ "${cleanWord}" อยู่ในหมวด ${target} แล้ว`);
  }
  items.unshift({ word: cleanWord, hint: cleanHint });
  return { tabName: target, items, count: items.length, tabs: getVocabTabsMetaLocal() };
}

async function updateVocabWord({ tabName, oldWord, word, hint }) {
  await loadVocabularyTabs(false);
  const target = String(tabName || 'ภาษาไทย').trim();
  const prev = String(oldWord || '').trim();
  const cleanWord = String(word || '').trim().slice(0, 40);
  const cleanHint = String(hint || '').trim().slice(0, 40);
  if (!cleanWord) throw new Error('คำศัพท์ห้ามเว้นว่าง');
  const items = cache.tabs[target];
  if (!items) throw new Error(`ไม่พบหมวดคำศัพท์ "${target}"`);
  const idx = items.findIndex((i) => i.word === prev);
  if (idx === -1) throw new Error(`ไม่พบคำศัพท์ "${prev}"`);
  if (items.some((i, k) => k !== idx && i.word.toLowerCase() === cleanWord.toLowerCase())) {
    throw new Error(`มีคำศัพท์ "${cleanWord}" อยู่แล้ว ห้ามซ้ำกัน`);
  }
  items[idx] = { word: cleanWord, hint: cleanHint };
  return { tabName: target, items, count: items.length, tabs: getVocabTabsMetaLocal() };
}

async function deleteVocabWord({ tabName, word }) {
  await loadVocabularyTabs(false);
  const target = String(tabName || 'ภาษาไทย').trim();
  const cleanWord = String(word || '').trim();
  const items = cache.tabs[target];
  if (!items) throw new Error(`ไม่พบหมวดคำศัพท์ "${target}"`);
  const next = items.filter((i) => i.word !== cleanWord);
  if (next.length === items.length) throw new Error(`ไม่พบคำศัพท์ "${cleanWord}"`);
  cache.tabs[target] = next;
  return { tabName: target, items: next, count: next.length, tabs: getVocabTabsMetaLocal() };
}

module.exports = {
  DEFAULT_SPREADSHEET_ID,
  getCategories,
  sample75WordsFromTab,
  extractSpreadsheetId,
  getVocabTab,
  addVocabWord,
  updateVocabWord,
  deleteVocabWord,
};
